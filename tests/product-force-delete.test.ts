/**
 * The admin's "delete it anyway" path — a product the API refuses to
 * permanently delete because orders reference it:
 *
 * - deleteProductPermanently gains a force option that severs the order
 *   links first (the order rows keep their product_name/price/player
 *   snapshot — orders outlive the catalogue) and then deletes;
 * - the orders column must be able to hold NULL for that sever to exist
 *   (the startup migration rebuilds the table the way the wallet
 *   migration does);
 * - the client/route carry the force flag, and the refusal's status+code
 *   reach the caller so the admin page can branch;
 * - the hold-to-delete control only fires on a completed hold, animates
 *   the fill with a transform (not width), and cancels on release.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

describe("force delete — orders outlive the catalogue", () => {
  it("the permanent delete severs order links when forced, and refuses without it", () => {
    const products = read("src/lib/store/products.ts");
    assert.ok(
      products.includes("if (orderCount > 0 && !options.force)"),
      "an unforced delete with orders must still refuse",
    );
    assert.ok(
      products.includes("options: { force?: boolean } = {}"),
      "deleteProductPermanently takes the force option",
    );
    assert.ok(
      products.includes("UPDATE vanta_orders SET product_id = NULL WHERE product_id = ?"),
      "force severs the order links — the rows stay with their snapshot",
    );
  });

  it("the orders migration makes product_id nullable and self-severing", () => {
    const db = read("src/lib/store-db.ts");
    assert.ok(
      db.includes("product_id INTEGER REFERENCES vanta_products(id) ON DELETE SET NULL"),
      "the rebuild rewrites the FK to self-sever",
    );
    // The guard's literal source — a plain include, not a regex, so this
    // test can't itself become a regex-escaping exercise.
    assert.ok(
      db.includes(
        "if (createSql && /product_id\\s+INTEGER\\s+NOT\\s+NULL\\s+REFERENCES\\s+vanta_products/.test(createSql))",
      ),
      "guarded on the old NOT NULL form so the rebuild runs exactly once",
    );
    // Rebuild shape: copy the rows, then recreate the indexes (the wallet
    // migration's lesson) — a orders table without its lookup indexes is
    // the same bug twice.
    assert.ok(db.includes("idx_vanta_orders_customer"), "customer index recreated");
    assert.ok(db.includes("idx_vanta_orders_payment_state"), "payment_state index recreated");
    assert.ok(db.includes("idx_vanta_orders_created"), "created index recreated");
  });

  it("the route and client carry the force flag", () => {
    const route = read("src/app/api/store/admin/products/route.ts");
    assert.ok(route.includes('url.searchParams.get("force") === "1"'), "the route reads ?force=1");
    assert.ok(
      route.includes("deleteProductPermanently(Number(id), { force })"),
      "and passes it to the service",
    );
    const client = read("src/lib/store/client.ts");
    assert.ok(
      client.includes('permanent=1${force ? "&force=1" : ""}'),
      "the client appends force=1 only when asked",
    );
  });

  it("the failed request carries its status and code so the UI can branch", () => {
    const client = read("src/lib/store/client.ts");
    assert.ok(
      client.includes("status: response.status, code: body?.error?.code"),
      "a refusal must be distinguishable from a network error",
    );
  });
});

describe("hold-to-delete", () => {
  it("only fires when the hold completes, and cancels on release", () => {
    const hold = read("src/components/ui/HoldToDeleteButton.tsx");
    assert.ok(hold.includes("onPointerUp: stop"), "releasing cancels the fill");
    assert.ok(hold.includes("onPointerLeave: stop"), "sliding off cancels too");
    assert.ok(hold.includes("onBlur: stop"), "and a blur mid-hold");
    assert.ok(
      hold.includes('const ratio = Math.min(1, (now - startedAtRef.current) / FILL_MS)'),
      "progress is time-driven, not a fixed-duration timeout",
    );
    assert.ok(
      hold.includes("if (firedRef.current) return;"),
      "the action fires exactly once per completed hold",
    );
  });

  it("animates the fill with a transform, never a width", () => {
    const hold = read("src/components/ui/HoldToDeleteButton.tsx");
    assert.ok(hold.includes("scaleX(${progress})"), "the fill is a transform");
    assert.ok(!/style=\{\{[^}]*width:/.test(hold), "no width animation — transform only");
    assert.ok(hold.includes("origin-left"), "the sweep grows from the left edge");
    assert.ok(hold.includes("will-change-transform"), "composited");
  });

  it("wears the destructive style, not a ghost button", () => {
    const hold = read("src/components/ui/HoldToDeleteButton.tsx");
    assert.ok(hold.includes("bg-destructive"), "solid destructive fill");
    assert.ok(hold.includes("text-destructive-foreground"), "the app's destructive ink");
    assert.ok(hold.includes("active:scale-[var(--scale-medium)]"), "the app's press feedback");
  });

  it("the refusal path opens the hold instead of a dead-end toast", () => {
    const page = read("src/app/store/admin/page.tsx");
    assert.ok(
      page.includes('status === 409 && code === "product_has_orders"'),
      "the refusal is recognised by its status+code",
    );
    assert.ok(page.includes("setForceDelete({ product: p, orderCount })"), "and offers the hold");
    assert.ok(page.includes("onComplete={runForceDelete}"), "the hold runs the force delete");
    assert.ok(
      page.includes("deleteProductPermanently(forceDelete.product.id, true)"),
      "with force on",
    );
  });
});
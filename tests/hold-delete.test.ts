/**
 * Hold-to-delete: the timing rule behind the hold button, and the rules that
 * keep a forced delete deliberate (second hold only, orders removed in a safe order).
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { holdProgress } from "../src/lib/hold.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

describe("holdProgress", () => {
  it("is 0 before the press has run any time", () => {
    assert.equal(holdProgress(1000, 1000, 1500), 0);
    assert.equal(holdProgress(1000, 900, 1500), 0);
  });
  it("grows linearly across the 1.5s hold", () => {
    assert.equal(holdProgress(0, 750, 1500), 0.5);
    assert.equal(holdProgress(0, 375, 1500), 0.25);
  });
  it("reaches exactly 1 at 1.5s and stays there", () => {
    assert.equal(holdProgress(0, 1500, 1500), 1);
    assert.equal(holdProgress(0, 9000, 1500), 1);
  });
  it("completes at once for a zero or invalid duration", () => {
    assert.equal(holdProgress(0, 0, 0), 1);
    assert.equal(holdProgress(0, 0, Number.NaN), 1);
  });
  it("reads 0 when the clock values are not numbers", () => {
    assert.equal(holdProgress(Number.NaN, 100, 1500), 0);
  });
});

describe("hold-to-delete wiring", () => {
  const route = read("src/app/api/store/admin/products/route.ts");
  const products = read("src/lib/store/products.ts");
  const client = read("src/lib/store/client.ts");
  const page = read("src/app/store/admin/page.tsx");

  it("refuses a normal permanent delete with the order count", () => {
    assert.match(route, /code: "product_has_orders"/);
    assert.match(route, /orderCount: result\.orderCount/);
  });

  it("only force=1 reaches the order-deleting path", () => {
    assert.match(route, /url\.searchParams\.get\("force"\) === "1"/);
    assert.match(route, /deleteOrders: force/);
  });

  it("deletes children, then orders, then the product last", () => {
    const pay = products.indexOf("DELETE FROM vanta_payments");
    const appt = products.indexOf("DELETE FROM vanta_appointments");
    const orders = products.indexOf("DELETE FROM vanta_orders WHERE product_id");
    const product = products.indexOf("DELETE FROM vanta_products WHERE id");
    assert.ok(pay > 0 && appt > 0 && orders > 0 && product > 0);
    assert.ok(pay < orders && appt < orders, "children go before orders");
    assert.ok(orders < product, "orders go before the product");
  });

  it("keeps the normal path refusing when orders exist", () => {
    assert.match(products, /if \(orderCount > 0 && !deleteOrders\) return/);
  });

  it("audits every forced order deletion", () => {
    assert.match(route, /logAction\("admin", admin\.telegramUserId, "product\.delete_with_orders"/);
  });

  it("writes the audit entry before any order or product row is touched", () => {
    const audit = route.indexOf('"product.delete_with_orders"');
    const del = route.indexOf("deleteProductPermanently(Number(id)");
    assert.ok(audit > 0 && del > 0, "both calls present");
    assert.ok(audit < del, "audit entry is written first");
  });

  it("client keeps status and error code on thrown errors", () => {
    assert.match(client, /code: body\?\.error\?\.code/);
    assert.match(client, /status: response\.status/);
  });

  it("admin page: normal Delete stays a plain button; the forced path is a HoldButton on the refusal notice", () => {
    assert.match(page, /<HoldButton/);
    assert.match(page, /onClick=\{\(\) => void handleProductPermanentDelete\(p\)\}/);
    assert.match(page, /onConfirm=\{\(\) => void handleForceProductDelete\(p, ordersHeld\[p\.id\]\)\}/);
    assert.doesNotMatch(page, /OVERLAY_DELETE\}\s*\n\s*>\s*\n?\s*Delete\s*\n\s*<\/HoldButton>/);
    assert.match(page, /vantaApi\.deleteProductPermanently\(p\.id, \{ force: true \}\)/);
  });

  it("blocks a second forced delete while one is in flight", () => {
    assert.match(page, /const \[forcingIds, setForcingIds\]/);
    assert.match(page, /if \(forcingRef\.current\.has\(p\.id\)\) return;/);
    assert.match(page, /forcingRef\.current\.delete\(p\.id\)/);
    assert.match(page, /disabled=\{forcingIds\.includes\(p\.id\)\}/);
    assert.match(page, /finally \{\s*forcingRef\.current\.delete\(p\.id\);\s*setForcingIds/);
  });
});

describe("HoldButton fill", () => {
  const hb = read("src/components/ui/HoldButton.tsx");

  it("animates only transform and opacity, never width", () => {
    assert.match(hb, /scaleX\(\$\{progress\}\)/);
    assert.doesNotMatch(hb, /width:/);
    assert.doesNotMatch(hb, /style=\{\{ width/);
  });

  it("cancels when the pointer moves outside the button (touch keeps capture)", () => {
    assert.match(hb, /onPointerMove=\{onPointerMove\}/);
    assert.match(hb, /if \(!inside\) release\(\)/);
  });

  it("uses a non-moving fill under reduced motion", () => {
    assert.match(hb, /prefers-reduced-motion: reduce/);
    assert.match(hb, /transform: "scaleX\(1\)", opacity: progress/);
  });
});

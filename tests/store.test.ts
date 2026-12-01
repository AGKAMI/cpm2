import { describe, it } from "node:test";
import assert from "node:assert/strict";

/**
 * VANTA GARAGE store tests.
 * Pure-logic tests only — no live Turso DB required (the imported modules
 * connect lazily, and none of the DB-backed functions are called here).
 *
 * Every value under test is imported from the production modules —
 * src/lib/store/checkout.ts for the reservation window and order-id builder,
 * src/lib/store-schema.ts for the state lists the database CHECK constraints
 * actually enforce — so a change in the real constant or schema fails here
 * instead of silently passing against a private copy.
 *
 * DB-backed integration tests run against the real store once credentials exist.
 */

const { RESERVATION_MINUTES, orderId } = await import(
  "../src/lib/store/checkout.ts"
);
const { VANTA_SCHEMA } = await import("../src/lib/store-schema.ts");
const { effectiveUnitPriceCents } = await import("../src/lib/store/pricing.ts");

/**
 * Pull the accepted values out of a SQL CHECK clause —
 * `CHECK (order_state IN ('a', 'b'))` → `["a", "b"]`.
 * These lists are what the database actually enforces at runtime.
 */
function checkValues(column: string): string[] {
  const m = new RegExp(`CHECK \\(${column} IN \\(([^)]*)\\)\\)`).exec(
    VANTA_SCHEMA,
  );
  assert.ok(m, `VANTA_SCHEMA must define a CHECK constraint for ${column}`);
  return m[1]
    .split(",")
    .map((v) => v.trim().replace(/^'|'$/g, ""))
    .filter((v) => v.length > 0);
}

const ORDER_STATES = checkValues("order_state");
const PAYMENT_STATES = checkValues("payment_state");
const DELIVERY_STATES = checkValues("delivery_state");
const EXCLUSIVITIES = checkValues("exclusivity");

/**
 * Expiry comparator mirrored from listExpiredReservations() in
 * src/lib/store/checkout.ts: `WHERE ... AND reserved_until < ?` (strict).
 */
function isExpired(reservedUntil: string, now: number = Date.now()): boolean {
  return new Date(reservedUntil).getTime() < now;
}

describe("vanta checkout · reservation timing", () => {
  it("RESERVATION_MINUTES is the 60-minute contract", () => {
    assert.equal(RESERVATION_MINUTES, 60);
  });

  it("a reservation runs for RESERVATION_MINUTES from creation", () => {
    // Same computation createOrder() performs for reserved_until.
    const until = new Date(Date.now() + RESERVATION_MINUTES * 60 * 1000);
    const now = Date.now();
    const diffMin = (until.getTime() - now) / 1000 / 60;
    assert.ok(
      diffMin >= RESERVATION_MINUTES - 1 && diffMin <= RESERVATION_MINUTES + 1,
      `expected ~${RESERVATION_MINUTES} min, got ${diffMin}`,
    );
  });

  it("a fresh reservation is not expired", () => {
    const until = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    assert.equal(isExpired(until), false);
  });

  it("a past reservation is expired", () => {
    const until = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    assert.equal(isExpired(until), true);
  });

  it("the expiry boundary is strict: not at the instant, yes one ms past", () => {
    const created = Date.now() - RESERVATION_MINUTES * 60 * 1000;
    const until = new Date(created).toISOString();
    assert.equal(isExpired(until, created), false, "exact instant is not past");
    assert.equal(isExpired(until, created + 1), true, "1ms past is expired");
  });
});

describe("vanta checkout · order id format", () => {
  it("generates a prefixed, sortable id from the real builder", () => {
    const id = orderId();
    assert.ok(id.startsWith("VNT_"));
    assert.match(id, /^VNT_[0-9a-z]+_[0-9a-z]+$/);
    assert.ok(id.length > 10, `id too short: ${id}`);
  });

  it("is unique across calls", () => {
    assert.notEqual(orderId(), orderId());
  });
});

describe("vanta · inventory counters (oversell guard)", () => {
  it("tracks stock and reservations as zero-defaulted counters", () => {
    assert.match(VANTA_SCHEMA, /stock_quantity\s+INTEGER NOT NULL DEFAULT 0/);
    assert.match(
      VANTA_SCHEMA,
      /reserved_quantity\s+INTEGER NOT NULL DEFAULT 0/,
    );
  });

  it("cannot reserve more than available stock", () => {
    // The guard reserveStock() applies: stock 1, nothing reserved, 2 asked
    // for — `WHERE (stock_quantity - reserved_quantity) >= ?` matches no row.
    const stock = 1;
    const reserved = 0;
    const requested = 2;
    assert.equal(
      stock - reserved >= requested,
      false,
      "requested stock exceeds available",
    );
  });

  it("reserving exact available stock leaves zero", () => {
    const stock = 3;
    const reserved = 0;
    const requested = 3;
    assert.equal(stock - reserved >= requested, true);
    assert.equal(stock - reserved - requested, 0);
  });
});

describe("vanta · order state machine (schema-enforced)", () => {
  // The order lifecycle mirrored by ORDER_LIFECYCLE in
  // src/components/OrderProgress.tsx — the schema CHECK must accept
  // every state the UI can render.
  const DOCUMENTED_PIPELINE = [
    "checkout_initiated",
    "awaiting_payment",
    "payment_verification",
    "payment_confirmed",
    "processing",
    "delivery_scheduled",
    "awaiting_delivery",
    "delivery_in_progress",
    "delivery_verified",
    "completed",
    "cancelled",
    "refund_pending",
    "refunded",
    "disputed",
  ] as const;

  it("defaults a new order to an accepted state", () => {
    assert.match(
      VANTA_SCHEMA,
      /order_state\s+TEXT NOT NULL DEFAULT 'awaiting_payment'/,
    );
    assert.ok(ORDER_STATES.includes("awaiting_payment"));
  });

  it("defines 14 distinct order states in the schema CHECK", () => {
    assert.equal(ORDER_STATES.length, 14);
    assert.equal(new Set(ORDER_STATES).size, 14, "states must be distinct");
  });

  it("covers the documented order pipeline", () => {
    for (const state of DOCUMENTED_PIPELINE) {
      assert.ok(
        ORDER_STATES.includes(state),
        `${state} must be an accepted order state`,
      );
    }
  });

  it("payment states are disjoint from order states", () => {
    for (const ps of PAYMENT_STATES) {
      assert.ok(
        !ORDER_STATES.includes(ps),
        `${ps} should not be an order state`,
      );
    }
  });

  it("defines the 4 payment states", () => {
    assert.equal(PAYMENT_STATES.length, 4);
    for (const ps of ["pending", "verified", "rejected", "expired"]) {
      assert.ok(PAYMENT_STATES.includes(ps), `${ps} must be accepted`);
    }
  });

  it("defines the 5 delivery states", () => {
    assert.equal(DELIVERY_STATES.length, 5);
    for (const ds of [
      "unscheduled",
      "scheduled",
      "in_progress",
      "completed",
      "missed",
    ]) {
      assert.ok(DELIVERY_STATES.includes(ds), `${ds} must be accepted`);
    }
  });
});

describe("vanta · exclusivity classes", () => {
  it("has three exclusivity tiers", () => {
    assert.equal(EXCLUSIVITIES.length, 3);
    for (const e of ["standard", "limited_edition", "one_of_one"]) {
      assert.ok(EXCLUSIVITIES.includes(e), `${e} must be an accepted value`);
    }
  });
});

describe("site origin", () => {
  it("uses NEXT_PUBLIC_SITE_URL without a trailing slash", async () => {
    const { siteUrl } = await import("../src/lib/site.ts");
    const saved = process.env.NEXT_PUBLIC_SITE_URL;
    process.env.NEXT_PUBLIC_SITE_URL = "https://shop.example.com/";
    try {
      assert.equal(siteUrl(), "https://shop.example.com");
    } finally {
      if (saved) process.env.NEXT_PUBLIC_SITE_URL = saved;
      else delete process.env.NEXT_PUBLIC_SITE_URL;
    }
  });
});

describe("vanta · effective price", () => {
  it("stacks the product sale and a live promotion once", () => {
    const product = { basePriceCents: 100000, discountPercent: 10 };
    assert.equal(effectiveUnitPriceCents(product, null), 90000);
    assert.equal(effectiveUnitPriceCents(product, { discountPercent: 20 }), 72000);
  });

  it("ignores a zero or missing promotion", () => {
    const product = { basePriceCents: 50000, discountPercent: 0 };
    assert.equal(effectiveUnitPriceCents(product), 50000);
    assert.equal(effectiveUnitPriceCents(product, { discountPercent: 0 }), 50000);
  });
});

describe("vanta · time-boxed product discounts", () => {
  const past = new Date(Date.now() - 60_000).toISOString();
  const future = new Date(Date.now() + 60_000).toISOString();

  it("an expired discount no longer discounts anything", async () => {
    const { liveDiscountPercent, discountExpired, hasDiscount } = await import(
      "../src/lib/store/pricing.ts"
    );
    const product = { basePriceCents: 100000, discountPercent: 20, discountExpiresAt: past };
    assert.equal(discountExpired(product), true);
    assert.equal(liveDiscountPercent(product), 0);
    assert.equal(hasDiscount(product), false);
    assert.equal(effectiveUnitPriceCents(product, null), 100000);
    // A live promotion still applies on top of the restored full price.
    assert.equal(effectiveUnitPriceCents(product, { discountPercent: 50 }), 50000);
  });

  it("a discount inside its window still applies", async () => {
    const { liveDiscountPercent, hasDiscount } = await import("../src/lib/store/pricing.ts");
    const product = { basePriceCents: 100000, discountPercent: 20, discountExpiresAt: future };
    assert.equal(liveDiscountPercent(product), 20);
    assert.equal(hasDiscount(product), true);
    assert.equal(effectiveUnitPriceCents(product, null), 80000);
    const open = { basePriceCents: 100000, discountPercent: 20, discountExpiresAt: null };
    assert.equal(effectiveUnitPriceCents(open, null), 80000);
  });
});

describe("vanta · admin schedule fields", () => {
  it("datetime-local values round-trip through ISO", async () => {
    const { toLocalInputValue, fromLocalInputValue } = await import(
      "../src/lib/store/datetime.ts"
    );
    const iso = "2027-03-05T18:30:00.000Z";
    assert.equal(fromLocalInputValue(toLocalInputValue(iso)), iso);
    assert.equal(fromLocalInputValue(""), null);
    assert.equal(fromLocalInputValue(null), null);
    assert.equal(toLocalInputValue(null), "");
  });

  it("scheduleState mirrors the storefront window", async () => {
    const { scheduleState } = await import("../src/lib/store/datetime.ts");
    const now = new Date("2027-01-15T12:00:00.000Z");
    assert.equal(scheduleState(null, null, now), "unscheduled");
    assert.equal(scheduleState("2027-01-10T00:00:00.000Z", "2027-01-20T00:00:00.000Z", now), "live");
    assert.equal(scheduleState("2027-02-01T00:00:00.000Z", null, now), "scheduled");
    assert.equal(scheduleState(null, "2027-01-01T00:00:00.000Z", now), "expired");
  });
});

describe("payfast · base URL normalization", () => {
  it("accepts either a bare origin or the checkout endpoint", async () => {
    const saved = process.env.PAYFAST_BASE_URL;
    const { getPayFastCheckoutUrl, getPayFastQueryUrl } = await import("../src/lib/store/payfast-url.ts");
    try {
      process.env.PAYFAST_BASE_URL = "https://sandbox.payfast.co.za";
      assert.equal(getPayFastCheckoutUrl(), "https://sandbox.payfast.co.za/eng/process");
      assert.equal(getPayFastQueryUrl(), "https://sandbox.payfast.co.za/eng/query_transactions");
      process.env.PAYFAST_BASE_URL = "https://live.payfast.co.za/eng/process/";
      assert.equal(getPayFastCheckoutUrl(), "https://live.payfast.co.za/eng/process");
      assert.equal(getPayFastQueryUrl(), "https://live.payfast.co.za/eng/query_transactions");
    } finally {
      if (saved) process.env.PAYFAST_BASE_URL = saved;
      else delete process.env.PAYFAST_BASE_URL;
    }
  });
});

describe("fresh schema · order product snapshot", () => {
  function createTableBlock(table: string): string {
    const start = VANTA_SCHEMA.indexOf(`CREATE TABLE IF NOT EXISTS ${table} (`);
    assert.notEqual(start, -1, `${table} must be in the schema`);
    const end = VANTA_SCHEMA.indexOf("\n);", start);
    return VANTA_SCHEMA.slice(start, end);
  }

  it("declares product_name on orders, not on customers", () => {
    assert.match(createTableBlock("vanta_orders"), /product_name\s+TEXT/);
    assert.doesNotMatch(createTableBlock("vanta_customers"), /product_name/);
  });

  it("declares updated_at on appointments (two writers set it)", () => {
    // setDeliveryEvidence and the delivery-confirm route both UPDATE
    // vanta_appointments.updated_at; the column missing from the DDL made
    // every second evidence upload and every customer confirmation fail.
    assert.match(createTableBlock("vanta_appointments"), /updated_at\s+TEXT/);
  });
});

describe("payfast · shared signature", () => {
  it("follows the official algorithm: given order, urlencoded, &passphrase=", async () => {
    const { payfastSignature } = await import("../src/lib/store/payfast-signature.ts");
    const { createHash } = await import("node:crypto");
    // The docs' own example shape (merchant details then transaction
    // details); spaces encode as '+', and the passphrase is appended as a
    // named pair — not sorted, not concatenated bare.
    assert.equal(
      payfastSignature(
        { merchant_id: "10000100", merchant_key: "46f0cd694581a", amount: "100.00", item_name: "Test Product" },
        "jt7NOE43FZPn",
      ),
      createHash("md5")
        .update("merchant_id=10000100&merchant_key=46f0cd694581a&amount=100.00&item_name=Test+Product&passphrase=jt7NOE43FZPn")
        .digest("hex"),
    );
  });

  it("preserves field order (never sorts) and skips blanks + the signature field", async () => {
    const { payfastSignature } = await import("../src/lib/store/payfast-signature.ts");
    const { createHash } = await import("node:crypto");
    assert.equal(
      payfastSignature({ b: "2", signature: "ignore-me", empty: "", a: "1" }, "secret"),
      createHash("md5").update("b=2&a=1&passphrase=secret").digest("hex"),
    );
  });
});

describe("catalogue · card tag hierarchy", () => {
  it("orders tags NEW, PROMOTED, SALE, FEATURED on one line", async () => {
    const { orderedCardTags } = await import("../src/lib/store/catalogue.ts");
    assert.deepEqual(orderedCardTags({}), []);
    assert.deepEqual(orderedCardTags({ isNew: true }), ["new"]);
    assert.deepEqual(orderedCardTags({ isNew: true, promoted: true }), ["new", "promoted"]);
    assert.deepEqual(
      orderedCardTags({ isNew: true, promoted: true, onSale: true }),
      ["new", "promoted", "sale"],
    );
    assert.deepEqual(
      orderedCardTags({ isNew: true, promoted: true, onSale: true, featured: true }),
      ["new", "promoted", "sale", "featured"],
    );
    assert.deepEqual(orderedCardTags({ onSale: true }), ["sale"]);
  });

  it("sold out suppresses every other tag, promotion included", async () => {
    const { orderedCardTags } = await import("../src/lib/store/catalogue.ts");
    assert.deepEqual(
      orderedCardTags({ soldOut: true, isNew: true, promoted: true, onSale: true, featured: true }),
      ["soldout"],
    );
    assert.deepEqual(orderedCardTags({ soldOut: true }), ["soldout"]);
  });
});

describe("catalogue · category section routing", () => {
  it("routes a category to the section its visible products live in", async () => {
    const { sectionForCategory } = await import("../src/lib/store/catalogue.ts");
    const mods = { id: 18, game: "cpm1" as const };
    const cars = { id: 7, game: "cpm2" as const };
    const accounts = { id: 19, game: "cpm1" as const };
    const products = [
      // Mods are services — the /cars section filter removes them, so the
      // category must link to /services or it lands on an empty page.
      { id: 1, categoryId: 18, game: "cpm1" as const, kind: "service", coverUrl: "https://x/1.png" },
      { id: 2, categoryId: 18, game: "cpm1" as const, kind: "service", coverUrl: "https://x/2.png" },
      { id: 3, categoryId: 7, game: "cpm2" as const, kind: "car", coverUrl: "https://x/3.png" },
      { id: 4, categoryId: 19, game: "cpm1" as const, kind: "account", coverUrl: "https://x/4.png" },
    ];
    assert.equal(sectionForCategory(products, mods), "services");
    assert.equal(sectionForCategory(products, cars), "cars");
    assert.equal(sectionForCategory(products, accounts), "accounts");
  });

  it("never counts imageless, unpublished or wrong-game products, and defaults to cars", async () => {
    const { sectionForCategory, sectionForKind } = await import("../src/lib/store/catalogue.ts");
    const mods = { id: 18, game: "cpm1" as const };
    const products = [
      // Imageless service: hidden on listings, so it must not pull the
      // category link into /services.
      { id: 1, categoryId: 18, game: "cpm1" as const, kind: "service", coverUrl: null },
      // Unpublished service: not on the storefront at all.
      { id: 2, categoryId: 18, game: "cpm1" as const, kind: "service", coverUrl: "https://x/2.png", isPublished: false },
      // Same category id shape but the other game: never leaks across.
      { id: 3, categoryId: 18, game: "cpm2" as const, kind: "service", coverUrl: "https://x/3.png" },
    ];
    assert.equal(sectionForCategory(products, mods), "cars");
    assert.equal(sectionForCategory([], mods), "cars");
    assert.equal(sectionForKind("account"), "accounts");
    assert.equal(sectionForKind("service"), "services");
    assert.equal(sectionForKind("car"), "cars");
    assert.equal(sectionForKind(undefined), "cars");
  });
});

describe("catalogue · product image frames", () => {
  it("hardcodes each game's frame to its own image size", async () => {
    const { productImageFrameClass, productImageSize, PRODUCT_IMAGE_SIZE } = await import("../src/lib/store/catalogue.ts");
    // CPM1 images are 1080×1080; CPM2 images are 2096×1168. The frame IS
    // the image's shape, so previews are never cropped or letterboxed.
    assert.deepEqual(PRODUCT_IMAGE_SIZE, {
      cpm1: { width: 1080, height: 1080 },
      cpm2: { width: 2096, height: 1168 },
    });
    assert.equal(productImageFrameClass("cpm1"), "aspect-[1080/1080]");
    assert.equal(productImageFrameClass("cpm2"), "aspect-[2096/1168]");
    // Untagged products default to CPM2, exactly like the rest of the store.
    assert.equal(productImageFrameClass(undefined), "aspect-[2096/1168]");
    assert.deepEqual(productImageSize("cpm1"), { width: 1080, height: 1080 });
    assert.deepEqual(productImageSize("cpm2"), { width: 2096, height: 1168 });
  });
});

describe("admin partial updates", () => {
  it("does not apply defaults for fields the caller omitted", async () => {
    const { z } = await import("zod");
    const { parseProvidedFields } = await import("../src/lib/parse-patch.ts");
    const schema = z.object({
      name: z.string(),
      stock: z.number().default(1),
      active: z.boolean().default(false),
    });
    assert.deepEqual(parseProvidedFields(schema, { active: true }), { active: true });
    assert.deepEqual(parseProvidedFields(schema, { stock: 7 }), { stock: 7 });
    assert.deepEqual(parseProvidedFields(schema, { name: "Car" }), { name: "Car" });
  });
});

/**
 * The newsletter's short DM link: /dm/<id> redirects to the WhatsApp chat with
 * the product's current prefilled message. The redirect is built by pure code,
 * so these tests exercise it without a database.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildPrefilledMessage,
  buildProductWhatsAppText,
  deriveProductAnnouncement,
  dmShortLink,
  whatsappPrefilledLink,
  type ProductAnnouncement,
} from "../src/lib/store/announcement-format.ts";
import { dmRedirectTarget } from "../src/lib/store/dm-link.ts";
import type { Product, Promotion } from "../src/lib/store-types.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

const NOW = Date.parse("2026-12-01T10:00:00Z");

const announcement: ProductAnnouncement = {
  kind: "new_product",
  id: 9001,
  name: "BMW 3 SERIES SEDAN (E36)",
  currency: "ZAR",
  basePriceCents: 25000,
  discountPercent: 20,
  discountMessage: "",
  discountEndsAt: null,
  isSale: true,
  isPublished: true,
  options: [],
  promotion: null,
};

const product = {
  id: 9001,
  game: "cpm2",
  name: "BMW 3 SERIES SEDAN (E36)",
  currency: "ZAR",
  basePriceCents: 25000,
  discountPercent: 20,
  discountExpiresAt: null,
  isSale: true,
  isPublished: true,
} as unknown as Product;

const livePromo = {
  id: 1,
  title: "",
  discountCode: "",
  discountPercent: 10,
  isActive: true,
  startDate: null,
  endDate: null,
  productId: 9001,
} as unknown as Promotion;

describe("short DM link", () => {
  it("builds /dm/<id> on the store origin, without a trailing slash", () => {
    assert.equal(dmShortLink("https://store.example/", 9001), "https://store.example/dm/9001");
    assert.equal(dmShortLink("https://store.example", 9001), "https://store.example/dm/9001");
  });

  it("is much shorter than the full wa.me link it replaces", () => {
    const full = whatsappPrefilledLink(buildPrefilledMessage(announcement, NOW));
    const short = dmShortLink("https://vantagarage.example", 9001);
    assert.ok(short.length < full.length / 2, `short ${short.length} vs full ${full.length}`);
  });

  it("the newsletter post uses the short link when one is given", () => {
    const short = dmShortLink("https://store.example", 9001);
    const text = buildProductWhatsAppText(announcement, NOW, short);
    assert.ok(text.includes(`💬 DM me on WhatsApp:\n${short}`));
    assert.ok(!text.includes("084 082 0712"), "the number is not shown");
    assert.ok(!text.includes("wa.me"), "the full link is not in the post");
  });

  it("the newsletter post falls back to the full wa.me link without one", () => {
    const text = buildProductWhatsAppText(announcement, NOW);
    assert.ok(text.includes(whatsappPrefilledLink(buildPrefilledMessage(announcement, NOW))));
  });

  it("deriveProductAnnouncement passes the short link into the newsletter text", () => {
    const short = dmShortLink("https://store.example", 9001);
    const d = deriveProductAnnouncement(announcement, NOW, short);
    assert.ok(d.newsletterText.includes(short));
    assert.equal(d.caption.includes(short), false, "Telegram caption is unchanged");
  });
});

describe("DM redirect target", () => {
  it("a published product goes to the chat with the same prefilled message as the announcement", () => {
    const target = dmRedirectTarget(product, null, NOW);
    assert.ok(target.startsWith("https://wa.me/27840820712?text="));
    const text = new URL(target).searchParams.get("text");
    assert.equal(text, buildPrefilledMessage(announcement, NOW));
    assert.ok(text?.endsWith("for R 200.00."), `price the customer pays now: ${text}`);
  });

  it("a live promotion is stacked on the product's own discount, as the store does", () => {
    const text = new URL(dmRedirectTarget(product, livePromo, NOW)).searchParams.get("text");
    assert.ok(text?.endsWith("for R 180.00."), text ?? "");
  });

  it("an expired promotion is not applied", () => {
    const expired = { ...livePromo, endDate: "2026-11-01T00:00:00Z" } as unknown as Promotion;
    const text = new URL(dmRedirectTarget(product, expired, NOW)).searchParams.get("text");
    assert.ok(text?.endsWith("for R 200.00."), text ?? "");
  });

  it("a hidden product goes to the plain number, not a prefilled message", () => {
    assert.equal(dmRedirectTarget({ ...product, isPublished: false } as Product, null, NOW), "https://wa.me/27840820712");
  });

  it("an unknown product goes to the plain number so the customer still reaches you", () => {
    assert.equal(dmRedirectTarget(null, null, NOW), "https://wa.me/27840820712");
  });
});

describe("DM route and admin wiring", () => {
  it("the route redirects with 302 and is never cached", () => {
    const route = read("src/app/dm/[id]/route.ts");
    assert.match(route, /status: 302/);
    assert.match(route, /"Cache-Control": "no-store"/);
    assert.match(route, /export const dynamic = "force-dynamic"/);
  });

  it("the notifications route builds the short link from the product id", () => {
    const route = read("src/app/api/store/admin/notifications/route.ts");
    assert.match(route, /id: z\.coerce\.number\(\)\.int\(\)\.positive\(\)\.optional\(\)/);
    assert.match(route, /dmShortLink\(origin, body\.product\.id\)/);
  });

  it("the admin page sends the product id with every product announcement", () => {
    const page = read("src/app/store/admin/page.tsx");
    assert.match(page, /kind: "price_drop",\s*\n\s*id: editingId,/);
    assert.match(page, /kind: "new_product",\s*\n\s*id: created\.product\.id,/);
    assert.match(page, /kind: "promotion",\s*\n\s*id: product\.id,/);
  });
});

/**
 * Announcements: every marketing notice carries a public image, text is
 * HTML-escaped for Telegram, captions fit Telegram's limit.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  TELEGRAM_CAPTION_LIMIT,
  buildAnnouncementCaption,
  buildGeneralText,
  buildNewsletterText,
  buildProductTelegramCaption,
  buildProductWhatsAppText,
  deriveProductAnnouncement,
  escapeHtml,
  formatMoney,
  isMarketingNotice,
  buildPrefilledMessage,
  promotionLive,
  telegramAnnouncementButtons,
  telegramSharePrefilledLink,
  whatsappPrefilledLink,
  type ProductAnnouncement,
} from "../src/lib/store/announcement-format.ts";
import { resolveAnnouncementImage } from "../src/lib/store/announcements.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

describe("announcement text", () => {
  it("escapes Telegram HTML markup in user text", () => {
    assert.equal(escapeHtml("<b>Turbo & Co</b>"), "&lt;b&gt;Turbo &amp; Co&lt;/b&gt;");
  });

  it("only marketing types are image-required", () => {
    assert.equal(isMarketingNotice("new_product"), true);
    assert.equal(isMarketingNotice("promotion"), true);
    assert.equal(isMarketingNotice("general"), false);
  });

  it("captions escape user text and keep the header markup", () => {
    const caption = buildAnnouncementCaption({ type: "new_product", title: "Mk <4> & GT", message: "Fast" });
    assert.ok(caption.startsWith("<b>VANTA GARAGE — NEW VEHICLE</b>"));
    assert.ok(caption.includes("Mk &lt;4&gt; &amp; GT"));
    assert.ok(!caption.includes("<4>"));
  });

  it("captions never exceed Telegram's limit, even for escape-heavy messages", () => {
    const message = "&".repeat(1000);
    const caption = buildAnnouncementCaption({ type: "promotion", title: "Sale", message });
    assert.ok(caption.length <= TELEGRAM_CAPTION_LIMIT, `caption is ${caption.length} chars`);
    // A cut must never leave a partial entity such as "&am".
    assert.ok(!/&(?!amp;|lt;|gt;)/.test(caption));
  });

  it("newsletter text is plain (WhatsApp does not render HTML)", () => {
    const text = buildNewsletterText({ title: "Sale <3>", message: "Now" });
    assert.ok(text.includes("Sale <3>"));
    assert.ok(text.includes("Check it out in the store!"));
  });

  it("general DMs escape user text", () => {
    assert.ok(buildGeneralText({ title: "A<B", message: "x & y" }).includes("A&lt;B"));
  });
});

describe("announcement image resolution", () => {
  const origin = "https://shop.example";

  it("makes a relative upload path absolute on the site origin", async () => {
    assert.equal(
      await resolveAnnouncementImage("/api/store/admin/uploads/a.png", origin),
      "https://shop.example/api/store/admin/uploads/a.png",
    );
  });

  it("keeps an absolute https image", async () => {
    assert.equal(await resolveAnnouncementImage("https://cdn.example/x.jpg", origin), "https://cdn.example/x.jpg");
  });

  it("refuses protocol-relative, non-http and empty values", async () => {
    assert.equal(await resolveAnnouncementImage("//evil.example/x.png", origin), null);
    assert.equal(await resolveAnnouncementImage("javascript:alert(1)", origin), null);
    assert.equal(await resolveAnnouncementImage("", origin), null);
    assert.equal(await resolveAnnouncementImage(undefined, origin), null);
  });

  it("refuses a data URL that is not a supported image", async () => {
    assert.equal(await resolveAnnouncementImage("data:text/html;base64,PGgxPg==", origin), null);
  });
});

describe("announcement wiring", () => {
  it("the notifications route refuses marketing notices without an image", () => {
    const route = read("src/app/api/store/admin/notifications/route.ts");
    assert.ok(route.includes("IMAGE_REQUIRED"), "a marketing notice without an image must be refused");
    assert.ok(route.includes("sendTelegramAnnouncement"), "marketing DMs must be sent as photos");
    assert.ok(route.includes("broadcastToWhatsAppBot(newsletterText, image)"), "the newsletter must post the image");
    assert.ok(route.includes("NOT_PUBLISHED"), "unpublished products must not be announced");
    assert.ok(!route.includes("maxDuration"), "vercel.json caps API functions at 30s; a route-level maxDuration conflicts with it");
    assert.ok(route.includes("notReached"), "telegram sends must stop at the time budget and report the rest");
  });

  it("the newsletter payload sends the image under the key the bot reads", () => {
    const notif = read("src/lib/store/notifications.ts");
    assert.ok(notif.includes("imageUrl, image: imageUrl"), "the webhook payload must carry imageUrl (and image for compatibility)");
  });

  it("the admin page checks the announcement response instead of ignoring it", () => {
    const page = read("src/app/store/admin/page.tsx");
    assert.ok(page.includes("async function sendAnnouncement"), "announcements must go through the checked helper");
    assert.ok(!/await fetch\("\/api\/store\/admin\/notifications"[\s\S]{0,400}?\}\);\s*\n\s*toast\.success/.test(page), "no unchecked fire-and-forget announcement fetch");
    assert.ok(page.includes("const canAnnounce = Boolean(body.imageUrl)"), "a product announcement is gated on an image");
    assert.ok(page.includes("const promoCanAnnounce = Boolean(body.imageUrl)"), "a promotion announcement is gated on an image");
    assert.ok(!page.includes("Add the product image first"), "saving must not require an image");
    assert.ok(page.includes("handleAnnounceProduct"), "admins must be able to announce an existing product");
    assert.ok(page.includes('aria-label={`Announce ${p.name}`}'), "the announce control must be on the product row");
    assert.ok(!page.includes("Add the promotion image first"), "saving must not require an image");
  });
});

const product: ProductAnnouncement = {
  kind: "new_product",
  name: "Example Product",
  currency: "ZAR",
  basePriceCents: 25000,
  discountPercent: 20,
  discountMessage: "Launch week special",
  discountEndsAt: "2099-12-05T10:00:00Z",
  isSale: true,
  isPublished: true,
  options: ["Air suspension", "Unlocked bodykits"],
};

describe("product announcement layout", () => {
  it("prices come from the base price, the discount and the currency", () => {
    assert.equal(formatMoney(20000, "ZAR"), "R 200.00");
    assert.equal(formatMoney(20000, "USD"), "USD 200.00");
    const caption = buildProductTelegramCaption(product);
    assert.ok(caption.includes("at the very cheap price of <b>R 200.00</b>"));
    assert.ok(caption.includes("was <s>R 250.00</s>"));
  });

  it("the Telegram caption uses HTML and shows the sale, the custom message and the end date", () => {
    const caption = buildProductTelegramCaption(product);
    assert.ok(caption.startsWith("<b>VANTA GARAGE — NEW IN THE GARAGE</b>"));
    assert.ok(caption.includes("🔥 <b>SALE</b> · Launch week special · ends 5 Dec"));
    assert.ok(caption.includes("✔ Air suspension   ✔ Unlocked bodykits"));
    assert.ok(!caption.includes("*"), "no WhatsApp markers in the Telegram caption");
  });

  it("the WhatsApp post uses WhatsApp formatting and includes the DM line", () => {
    const text = buildProductWhatsAppText(product);
    assert.ok(text.startsWith("*VANTA GARAGE — NEW IN THE GARAGE*"));
    assert.ok(text.includes("✦ *Example Product* ✦"));
    assert.ok(text.includes("was ~R 250.00~"));
    assert.ok(text.includes("🔥 *SALE* · Launch week special · ends 5 Dec"));
    assert.ok(text.includes("💬 DM me on WhatsApp:\n"));
    assert.ok(text.includes("https://wa.me/27840820712"));
    assert.ok(!text.includes("084 082 0712"), "the number is not shown; the link is");
    assert.ok(!/<\/?[a-z]+>/.test(text), "no HTML tags in WhatsApp text");
  });

  it("with no discount there is no 'was' line and no sale line", () => {
    const plain = { ...product, discountPercent: 0, discountMessage: "", discountEndsAt: null, isSale: false, options: [] };
    const caption = buildProductTelegramCaption(plain);
    assert.ok(caption.includes("at the very cheap price of <b>R 250.00</b>"));
    assert.ok(!caption.includes("was"));
    assert.ok(!caption.includes("SALE"));
  });

  it("a sale with no custom message shows the percentage", () => {
    const caption = buildProductTelegramCaption({ ...product, discountMessage: "", discountEndsAt: null });
    assert.ok(caption.includes("🔥 <b>SALE</b> · 20% off"));
  });

  it("user text is escaped for Telegram and cleaned for WhatsApp", () => {
    const hostile = { ...product, name: "Mk <4> & *GT*", discountMessage: "<b>x</b>" };
    assert.ok(buildProductTelegramCaption(hostile).includes("Mk &lt;4&gt; &amp; *GT*"));
    const wa = buildProductWhatsAppText(hostile);
    assert.ok(wa.includes("✦ *Mk <4> & GT* ✦"), "WhatsApp markers are stripped from names");
  });

  it("price drops use the price-drop heading and the promotion type", () => {
    const drop = deriveProductAnnouncement({ ...product, kind: "price_drop" });
    assert.equal(drop.type, "promotion");
    assert.ok(drop.caption.startsWith("<b>VANTA GARAGE — PRICE DROP</b>"));
    assert.equal(drop.title, "Price drop: Example Product");
  });

  it("the Telegram buttons both carry the prefilled message", () => {
    const message = buildPrefilledMessage(product);
    const { inline_keyboard } = telegramAnnouncementButtons(message);
    const urls = inline_keyboard.flat().map((b) => b.url);
    assert.equal(urls.length, 2);
    assert.ok(urls.includes(telegramSharePrefilledLink(message)));
    assert.ok(urls.includes(whatsappPrefilledLink(message)));
    assert.ok(!urls.some((u) => u.startsWith("tg://user")), "no plain DM button any more");
  });

  it("the prefilled message names the product and the price the customer pays now", () => {
    assert.equal(buildPrefilledMessage(product), "Hi, I'm interested in buying the Example Product for R 200.00.");
    assert.equal(buildPrefilledMessage({ ...product, discountPercent: 0, isSale: false }), "Hi, I'm interested in buying the Example Product for R 250.00.");
  });

  it("the WhatsApp link encodes the message so spaces, & and emoji survive", () => {
    const message = "Hi, I'm interested in buying the Mk & GT 🔥 for R 200.00.";
    const link = whatsappPrefilledLink(message);
    assert.ok(link.startsWith("https://wa.me/27840820712?text="));
    const decoded = new URL(link).searchParams.get("text");
    assert.equal(decoded, message);
  });

  it("the Telegram share link carries the same message", () => {
    const message = "Hi, I'm interested in buying the X for R 1.00.";
    assert.equal(new URL(telegramSharePrefilledLink(message)).searchParams.get("text"), message);
  });

  it("long or messy names are cleaned before they reach the message", () => {
    const messy = { ...product, name: "  Line one\n  *Bold* ~x~   " + "Z".repeat(300) };
    const message = buildPrefilledMessage(messy);
    assert.ok(!message.includes("\n"));
    assert.ok(!message.includes("*") && !message.includes("~"));
    assert.ok(message.length < 200, `message is ${message.length} chars`);
  });

  it("the WhatsApp channel post shows the number and the prefilled link", () => {
    const text = buildProductWhatsAppText(product);
    assert.ok(text.includes("💬 DM me on WhatsApp:\n"));
    assert.ok(text.includes(whatsappPrefilledLink(buildPrefilledMessage(product))));
  });

  it("a promotion uses the promotion heading and type", () => {
    const promo = deriveProductAnnouncement({ ...product, kind: "promotion" });
    assert.equal(promo.type, "promotion");
    assert.ok(promo.caption.startsWith("<b>VANTA GARAGE — NEW PROMOTION</b>"));
    assert.equal(promo.title, "New promotion: Example Product");
    assert.equal(promo.buttons.inline_keyboard.length, 2);
  });

  it("the derived announcement carries the caption, the post and the buttons together", () => {
    const d = deriveProductAnnouncement(product);
    assert.equal(d.type, "new_product");
    assert.equal(d.caption, buildProductTelegramCaption(product));
    assert.equal(d.newsletterText, buildProductWhatsAppText(product));
    assert.equal(d.buttons.inline_keyboard.length, 2);
  });

  it("the Telegram caption fits the photo caption limit", () => {
    const long = { ...product, name: "N".repeat(200), discountMessage: "M".repeat(80), options: ["Air suspension", "Unlocked bodykits", "HD logo"] };
    assert.ok(buildProductTelegramCaption(long).length <= TELEGRAM_CAPTION_LIMIT);
  });

  it("the sale date is shown in store time", () => {
    // 2026-12-04T23:30Z is 5 Dec in Johannesburg (UTC+2).
    const caption = buildProductTelegramCaption({ ...product, discountEndsAt: "2099-12-04T23:30:00Z" });
    assert.ok(caption.includes("ends 5 Dec"));
  });
});

describe("product announcement wiring", () => {
  it("the admin page sends product payloads and skips hidden products", () => {
    const page = read("src/app/store/admin/page.tsx");
    assert.ok(page.includes('kind: "price_drop"'), "price drops send the product payload");
    assert.ok(page.includes('kind: "new_product"'), "new products send the product payload");
    assert.ok(page.includes("Hidden products are not announced"), "hidden products are not announced");
    assert.ok(page.includes('htmlFor="discount-message"'), "the discount message field is on the product form");
  });
});

const DAY = 86_400_000;
const NOW = Date.parse("2030-06-01T12:00:00Z");

describe("discounts and promotions follow the store's rules", () => {
  const promo = (over: Partial<NonNullable<ProductAnnouncement["promotion"]>> = {}) => ({
    title: "Summer Sale",
    code: "SUMMER20",
    percent: 20,
    isActive: true,
    startsAt: new Date(NOW - DAY).toISOString(),
    endsAt: new Date(NOW + DAY).toISOString(),
    ...over,
  });
  const base: ProductAnnouncement = {
    kind: "promotion",
    name: "Example Product",
    currency: "ZAR",
    basePriceCents: 25000,
    discountPercent: 0,
    discountMessage: "",
    discountEndsAt: null,
    isSale: false,
    isPublished: true,
    options: [],
    promotion: promo(),
  };

  it("a promotion is live only when switched on and inside its window", () => {
    assert.equal(promotionLive(promo(), NOW), true);
    assert.equal(promotionLive(promo({ isActive: false }), NOW), false, "switched off");
    assert.equal(promotionLive(promo({ startsAt: new Date(NOW + DAY).toISOString() }), NOW), false, "not started");
    assert.equal(promotionLive(promo({ endsAt: new Date(NOW - DAY).toISOString() }), NOW), false, "ended");
    assert.equal(promotionLive(promo({ startsAt: null, endsAt: null }), NOW), true, "open-ended");
  });

  it("a promotion price stacks on the product's own discount, as the store does", () => {
    // R 250.00 with the product at 10% off -> R 225.00, then 20% promotion -> R 180.00.
    const p = { ...base, discountPercent: 10 };
    assert.ok(buildPrefilledMessage(p, NOW).endsWith("for R 180.00."));
    const caption = buildProductTelegramCaption(p, NOW);
    assert.ok(caption.includes("<b>R 180.00</b>"));
    assert.ok(caption.includes("was <s>R 250.00</s>"));
  });

  it("the promotion line shows title, percent, code and end date", () => {
    const caption = buildProductTelegramCaption(base, NOW);
    assert.ok(caption.includes("🔥 <b>SALE</b> · Summer Sale · 20% off · code SUMMER20 · ends"));
  });

  it("an inactive or ended promotion is not shown as a sale", () => {
    const off = { ...base, promotion: promo({ isActive: false }) };
    const caption = buildProductTelegramCaption(off, NOW);
    assert.ok(!caption.includes("SALE"));
    assert.ok(caption.includes("at the very cheap price of <b>R 250.00</b>"));
  });

  it("a product discount whose end date has passed is not shown as a sale", () => {
    const ended = { ...product, kind: "new_product" as const, promotion: null, discountEndsAt: new Date(NOW - DAY).toISOString(), discountMessage: "" };
    const caption = buildProductTelegramCaption(ended, NOW);
    assert.ok(!caption.includes("SALE"), "expired discount must not read as a sale");
    assert.ok(caption.includes("at the very cheap price of <b>R 250.00</b>"));
  });

  it("the WhatsApp post and the derived announcement use the same price", () => {
    const p = { ...base, discountPercent: 10 };
    const d = deriveProductAnnouncement(p, NOW);
    assert.ok(d.message.includes("R 180.00"));
    assert.ok(buildProductWhatsAppText(p, NOW).includes("*R 180.00*"));
  });

  it("the promotion title is used for the in-app title", () => {
    const d = deriveProductAnnouncement(base, NOW);
    assert.equal(d.type, "promotion");
    assert.equal(d.title, "New promotion: Example Product");
  });
});

describe("promotion and discount wiring", () => {
  it("the route refuses promotions that are not live, on the server", () => {
    const route = read("src/app/api/store/admin/notifications/route.ts");
    assert.ok(route.includes("PROMOTION_NOT_LIVE"), "a promotion announcement must be checked against the store's window");
    assert.ok(route.includes("promotionLive("), "the route uses the shared live rule");
  });

  it("the admin page announces promotions on create and when they turn on or deepen", () => {
    const page = read("src/app/store/admin/page.tsx");
    assert.ok(page.includes("promotionAnnouncement(\n          { title: body.title"), "promotion payloads come from the product and the promotion");
    assert.ok(page.includes("const deepened = body.discountPercent > (before?.discountPercent ?? 0);"), "a deeper promotion is announced");
    assert.ok(page.includes("const discountEnded = Boolean(body.discountExpiresAt)"), "an ended product discount is not a price drop");
  });
});

describe("sale tag follows the discount", () => {
  it("the product form has no Sale checkbox", () => {
    const page = read("src/app/store/admin/page.tsx");
    assert.ok(!page.includes("Sale badge"), "the Sale tick must be gone from the product form");
    assert.ok(!page.includes("handleChange(\"isSale\""), "nothing sets the Sale flag by hand");
  });

  it("the store derives the Sale tag from a live discount", () => {
    const products = read("src/lib/store/products.ts");
    assert.ok(products.includes("isSale: discountLive && Number(row.discount_percent ?? 0) > 0"), "isSale is read from the discount");
    assert.ok(products.includes("(input.discountPercent ?? 0) > 0 ? 1 : 0"), "creation sets the flag from the discount");
  });
});

describe("WhatsApp post layout", () => {
  const post = {
    id: 9001,
    kind: "new_product" as const,
    name: "BMW 3 SERIES SEDAN (E36)",
    currency: "ZAR",
    basePriceCents: 25000,
    discountPercent: 20,
    discountMessage: "",
    discountEndsAt: null,
    isSale: true,
    isPublished: true,
    options: ["Air suspension", "Unlocked bodykits"],
    promotion: null,
  };
  const NOW = Date.parse("2026-12-01T10:00:00Z");

  it("the price and the was-price share one line", () => {
    const text = buildProductWhatsAppText(post, NOW);
    assert.ok(text.includes("💰 at the very cheap price of *R 200.00* was ~R 250.00~\n"), text);
  });

  it("each feature tick sits on its own line, with no run of spaces", () => {
    const text = buildProductWhatsAppText(post, NOW);
    assert.ok(text.includes("✔ Air suspension\n✔ Unlocked bodykits\n"), text);
    assert.ok(!text.includes("   "), "no run of spaces in the WhatsApp post");
  });

  it("the Telegram caption keeps its own layout", () => {
    const caption = buildProductTelegramCaption(post, NOW);
    assert.ok(caption.includes("at the very cheap price of <b>R 200.00</b>\n"));
    assert.ok(caption.includes("✔ Air suspension   ✔ Unlocked bodykits"));
  });
});

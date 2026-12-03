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
  escapeHtml,
  isMarketingNotice,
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
    assert.ok(route.includes("broadcastToWhatsAppBot(buildNewsletterText"), "the newsletter must post the image");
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

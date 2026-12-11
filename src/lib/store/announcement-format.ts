/**
 * VANTA GARAGE — announcement text.
 * Pure formatting (no DB or network imports) so the tests can exercise it.
 */

/** Telegram caption limit for photos (characters). */
export const TELEGRAM_CAPTION_LIMIT = 1024;

/** Where customers reach the owner. Shown on the WhatsApp post and in the Telegram buttons. */
export const CONTACT = {
  whatsappDisplay: "084 082 0712",
  whatsappNumber: "27840820712",
} as const;

/** Longest product name used in an announcement; longer names are cut. */
const MAX_NAME_LENGTH = 120;

/** Telegram HTML parse mode treats <, > and & as markup, so user text is escaped. */
export function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Marketing notices are the ones that must carry an image. */
export function isMarketingNotice(type: string): boolean {
  return type === "promotion" || type === "new_product";
}

const HEADINGS: Record<string, string> = {
  promotion: "NEW PROMOTION",
  new_product: "NEW VEHICLE",
};

function renderCaption(type: string, title: string, message: string): string {
  const heading = HEADINGS[type] ?? "NOTIFICATION";
  return (
    `<b>VANTA GARAGE — ${heading}</b>\n\n` +
    `✦ ${escapeHtml(title)} ✦\n\n` +
    `▸ ${escapeHtml(message)}\n\n` +
    `▶ Check it out in the store!`
  );
}

/**
 * Telegram HTML caption for a marketing notice. The message is shortened
 * (never the title or the markup) until the caption fits Telegram's limit.
 */
export function buildAnnouncementCaption(input: { type: string; title: string; message: string }): string {
  let message = input.message;
  let text = renderCaption(input.type, input.title, message);
  while (text.length > TELEGRAM_CAPTION_LIMIT && Array.from(message).length > 1) {
    const kept = Array.from(message).slice(0, Math.max(1, Array.from(message).length - 40));
    message = `${kept.join("")}…`;
    text = renderCaption(input.type, input.title, message);
  }
  return text;
}

/** Plain-text newsletter post (WhatsApp does not render HTML). */
export function buildNewsletterText(input: { title: string; message: string }): string {
  return `✦ ${input.title} ✦\n\n▸ ${input.message}\n\n▶ Check it out in the store!`;
}

/** Telegram HTML DM for an ordinary (non-marketing) notification. */
export function buildGeneralText(input: { title: string; message: string }): string {
  const heading = "VANTA GARAGE — NOTIFICATION";
  const line = "═".repeat(Math.max(40, heading.length + 4));
  return (
    `${escapeHtml(line)}\n${escapeHtml(heading)}\n${escapeHtml(line)}\n\n` +
    `✦ ${escapeHtml(input.title)} ✦\n\n` +
    `▸ ${escapeHtml(input.message)}`
  );
}

// ---------------------------------------------------------------------------
// Product announcements (new product and price drop)
// ---------------------------------------------------------------------------

export type ProductAnnouncementKind = "new_product" | "price_drop" | "promotion";

/** A promotion attached to the product (the store applies it after the product's own discount). */
export type PromotionDetails = {
  title: string;
  code: string;
  percent: number;
  isActive: boolean;
  startsAt: string | null;
  endsAt: string | null;
};

/** What the admin form ticked, as sent with an announcement. */
export type ProductAnnouncement = {
  kind: ProductAnnouncementKind;
  /** The product's id. The newsletter's short DM link is built from it. */
  id?: number;
  name: string;
  currency: string;
  basePriceCents: number;
  /** The product's own discount. Ignored once its end date has passed. */
  discountPercent: number;
  /** Optional custom wording for the discount, e.g. "Launch week special". */
  discountMessage: string;
  discountEndsAt: string | null;
  isSale: boolean;
  isPublished: boolean;
  /** Ticked feature labels, e.g. "Air suspension". */
  options: string[];
  /** Set for promotion announcements. */
  promotion?: PromotionDetails | null;
};

/** True when a promotion is switched on and inside its window at `now`. Matches the store's own rule. */
export function promotionLive(promo: PromotionDetails, now: number = Date.now()): boolean {
  if (!promo.isActive) return false;
  const start = promo.startsAt ? Date.parse(promo.startsAt) : NaN;
  const end = promo.endsAt ? Date.parse(promo.endsAt) : NaN;
  if (promo.startsAt && !Number.isNaN(start) && start > now) return false;
  if (promo.endsAt && !Number.isNaN(end) && end <= now) return false;
  return true;
}

/** The product's own discount, or none once its end date has passed (the store shows full price then). */
function ownDiscount(p: ProductAnnouncement, now: number): { percent: number; isSale: boolean } {
  const ends = p.discountEndsAt ? Date.parse(p.discountEndsAt) : NaN;
  if (!Number.isNaN(ends) && ends <= now) return { percent: 0, isSale: false };
  return { percent: p.discountPercent, isSale: p.isSale };
}

export type TelegramButtons = {
  inline_keyboard: Array<Array<{ text: string; url: string }>>;
};

const PRODUCT_HEADINGS: Record<ProductAnnouncementKind, string> = {
  new_product: "NEW IN THE GARAGE",
  price_drop: "PRICE DROP",
  promotion: "NEW PROMOTION",
};

/** One line, no markup characters, capped. Used for names and the prefilled message. */
function displayName(name: string): string {
  return name.replace(/\s+/g, " ").trim().slice(0, MAX_NAME_LENGTH);
}

const STORE_TIMEZONE = "Africa/Johannesburg";

/** "R 200.00" for ZAR, otherwise "<CODE> 200.00". */
export function formatMoney(cents: number, currency: string): string {
  const amount = (cents / 100).toFixed(2);
  const code = currency.trim().toUpperCase();
  if (!code || code === "ZAR") return `R ${amount}`;
  return `${code} ${amount}`;
}

/** Live promotion for this announcement, or null. */
function activePromotion(p: ProductAnnouncement, now: number): PromotionDetails | null {
  return p.promotion && p.promotion.percent > 0 && promotionLive(p.promotion, now) ? p.promotion : null;
}

function isOnSale(p: ProductAnnouncement, now: number): boolean {
  const own = ownDiscount(p, now);
  return own.percent > 0 || own.isSale || activePromotion(p, now) !== null;
}

/**
 * The price a customer pays now, and the original price when anything
 * discounts it. The store applies the product's discount first, then the
 * promotion on top of that.
 */
function priceLines(p: ProductAnnouncement, now: number = Date.now()): { now: string; was: string | null } {
  const own = ownDiscount(p, now);
  const afterOwn = own.percent > 0 ? Math.round((p.basePriceCents * (100 - own.percent)) / 100) : p.basePriceCents;
  const promo = activePromotion(p, now);
  const nowCents = promo ? Math.round((afterOwn * (100 - promo.percent)) / 100) : afterOwn;
  if (nowCents === p.basePriceCents) return { now: formatMoney(nowCents, p.currency), was: null };
  return { now: formatMoney(nowCents, p.currency), was: formatMoney(p.basePriceCents, p.currency) };
}

/** "ends 5 Dec" in store time, or null when there is no end date. */
function endsLabel(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-ZA", { day: "numeric", month: "short", timeZone: STORE_TIMEZONE }).formatToParts(date);
  const day = Number(parts.find((x) => x.type === "day")?.value);
  const month = parts.find((x) => x.type === "month")?.value ?? "";
  return `ends ${day} ${month}`;
}

/**
 * The part after "SALE": the custom discount wording (or "20% off"), then the
 * end date. Empty when there is nothing to add to the word SALE.
 */
function saleDetail(p: ProductAnnouncement, now: number): string {
  const promo = activePromotion(p, now);
  if (promo) {
    // Promotion: title, percent, code, end date.
    const parts: string[] = [];
    if (promo.title.trim()) parts.push(promo.title.trim());
    parts.push(`${promo.percent}% off`);
    if (promo.code.trim()) parts.push(`code ${promo.code.trim()}`);
    const ends = endsLabel(promo.endsAt);
    if (ends) parts.push(ends);
    return parts.join(" · ");
  }
  const own = ownDiscount(p, now);
  const parts: string[] = [];
  const custom = p.discountMessage.trim();
  if (custom) parts.push(custom);
  else if (own.percent > 0) parts.push(`${own.percent}% off`);
  const ends = endsLabel(p.discountEndsAt);
  if (ends) parts.push(ends);
  return parts.join(" · ");
}

type Formatter = {
  bold: (s: string) => string;
  strike: (s: string) => string;
  text: (s: string) => string;
  /** Joins the price and the "was" price. */
  priceJoin: string;
  /** Joins the feature ticks. */
  optionJoin: string;
};

/** Telegram uses HTML tags. */
const TELEGRAM_FORMAT: Formatter = {
  bold: (s) => `<b>${escapeHtml(s)}</b>`,
  strike: (s) => `<s>${escapeHtml(s)}</s>`,
  text: (s) => escapeHtml(s),
  priceJoin: "\n",
  optionJoin: "   ",
};

/**
 * WhatsApp uses *bold*, ~strike~. Those marker characters (and backticks) are
 * removed from user text so a name cannot break the formatting.
 */
const clean = (s: string) => s.replace(/[*_~`]/g, "");
const WHATSAPP_FORMAT: Formatter = {
  bold: (s) => `*${clean(s)}*`,
  strike: (s) => `~${clean(s)}~`,
  text: (s) => clean(s),
  // The WhatsApp post keeps the price and its "was" on one line, and lists
  // each feature on its own line (spaces between ticks collapse on phones).
  priceJoin: " ",
  optionJoin: "\n",
};

function renderProduct(p: ProductAnnouncement, f: Formatter, footer: string | null, at: number): string {
  const { now, was } = priceLines(p, at);
  const blocks: string[] = [];
  blocks.push(f.bold(`VANTA GARAGE — ${PRODUCT_HEADINGS[p.kind]}`));
  blocks.push(`✦ ${f.bold(displayName(p.name))} ✦`);
  const priceBlock = [`💰 at the very cheap price of ${f.bold(now)}`];
  if (was) priceBlock.push(`was ${f.strike(was)}`);
  blocks.push(priceBlock.join(f.priceJoin));
  if (isOnSale(p, at)) {
    const detail = saleDetail(p, at);
    blocks.push(`🔥 ${f.bold(detail ? "SALE" : "ON SALE")}${detail ? ` · ${f.text(detail)}` : ""}`);
  }
  if (p.options.length > 0) {
    blocks.push(p.options.map((o) => `✔ ${f.text(o)}`).join(f.optionJoin));
  }
  blocks.push("▶ Grab it in the store now!");
  if (footer) blocks.push(footer);
  return blocks.join("\n\n");
}

/** Telegram photo caption for a product announcement. */
export function buildProductTelegramCaption(p: ProductAnnouncement, at: number = Date.now()): string {
  return renderProduct(p, TELEGRAM_FORMAT, null, at);
}

/**
 * The message a customer sends when they tap a button. It is written for them;
 * they can edit it before sending. Uses the price they pay now.
 */
export function buildPrefilledMessage(p: ProductAnnouncement, at: number = Date.now()): string {
  const { now } = priceLines(p, at);
  const name = clean(displayName(p.name));
  return `Hi, I'm interested in buying the ${name} for ${now}.`;
}

/** WhatsApp link that opens your chat with the message already written. */
export function whatsappPrefilledLink(message: string): string {
  return `https://wa.me/${CONTACT.whatsappNumber}?text=${encodeURIComponent(message)}`;
}

/** Telegram share screen with the message written in. The customer picks your chat and sends it. */
export function telegramSharePrefilledLink(message: string): string {
  return `https://t.me/share/url?text=${encodeURIComponent(message)}`;
}

/**
 * Short link on the store's own domain. Opening it redirects to the WhatsApp
 * chat with the current prefilled message (see app/dm/[id]/route.ts).
 */
export function dmShortLink(origin: string, productId: number): string {
  return `${origin.replace(/\/+$/, "")}/dm/${productId}`;
}

/**
 * WhatsApp newsletter post: the number and one link, with the DM line.
 * `dmLink` is the short link when the product is known; without it the post
 * falls back to the full wa.me link with the message written in.
 */
export function buildProductWhatsAppText(p: ProductAnnouncement, at: number = Date.now(), dmLink?: string): string {
  const link = dmLink ?? whatsappPrefilledLink(buildPrefilledMessage(p, at));
  const footer = `💬 DM me on WhatsApp: ${CONTACT.whatsappDisplay}\n${link}`;
  return renderProduct(p, WHATSAPP_FORMAT, footer, at);
}

/** Two buttons under the Telegram photo, both carrying the prefilled message. */
export function telegramAnnouncementButtons(message: string): TelegramButtons {
  return {
    inline_keyboard: [
      [{ text: "📤 Send me a message", url: telegramSharePrefilledLink(message) }],
      [{ text: "💬 DM on WhatsApp", url: whatsappPrefilledLink(message) }],
    ],
  };
}

/** Everything a product announcement needs, built from the one product payload. */
export function deriveProductAnnouncement(p: ProductAnnouncement, at: number = Date.now(), dmLink?: string) {
  const { now } = priceLines(p, at);
  const name = displayName(p.name);
  const sale = isOnSale(p, at) ? ` On sale: ${saleDetail(p, at) || "limited time"}.` : "";
  const titles: Record<ProductAnnouncementKind, string> = {
    new_product: `New in the garage: ${name}`,
    price_drop: `Price drop: ${name}`,
    promotion: `New promotion: ${name}`,
  };
  return {
    type: p.kind === "new_product" ? "new_product" : "promotion",
    title: titles[p.kind],
    message: `${name} at the very cheap price of ${now}.${sale}`,
    caption: buildProductTelegramCaption(p, at),
    newsletterText: buildProductWhatsAppText(p, at, dmLink),
    buttons: telegramAnnouncementButtons(buildPrefilledMessage(p, at)),
  };
}

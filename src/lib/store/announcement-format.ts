/**
 * VANTA GARAGE — announcement text.
 * Pure formatting (no DB or network imports) so the tests can exercise it.
 */

/** Telegram caption limit for photos (characters). */
export const TELEGRAM_CAPTION_LIMIT = 1024;

/** Where customers reach the owner. Shown on the WhatsApp post and as Telegram buttons. */
export const CONTACT = {
  telegramUserId: 7036681178,
  whatsappDisplay: "084 082 0712",
  whatsappLink: "https://wa.me/27840820712",
} as const;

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

export type ProductAnnouncementKind = "new_product" | "price_drop";

/** What the admin form ticked, as sent with an announcement. */
export type ProductAnnouncement = {
  kind: ProductAnnouncementKind;
  name: string;
  currency: string;
  basePriceCents: number;
  discountPercent: number;
  /** Optional custom wording for the discount, e.g. "Launch week special". */
  discountMessage: string;
  discountEndsAt: string | null;
  isSale: boolean;
  isPublished: boolean;
  /** Ticked feature labels, e.g. "Air suspension". */
  options: string[];
};

export type TelegramButtons = {
  inline_keyboard: Array<Array<{ text: string; url: string }>>;
};

const PRODUCT_HEADINGS: Record<ProductAnnouncementKind, string> = {
  new_product: "NEW IN THE GARAGE",
  price_drop: "PRICE DROP",
};

const STORE_TIMEZONE = "Africa/Johannesburg";

/** "R 200.00" for ZAR, otherwise "<CODE> 200.00". */
export function formatMoney(cents: number, currency: string): string {
  const amount = (cents / 100).toFixed(2);
  const code = currency.trim().toUpperCase();
  if (!code || code === "ZAR") return `R ${amount}`;
  return `${code} ${amount}`;
}

function isOnSale(p: ProductAnnouncement): boolean {
  return p.discountPercent > 0 || p.isSale;
}

/** The price a customer pays now, and the old price when a discount applies. */
function priceLines(p: ProductAnnouncement): { now: string; was: string | null } {
  if (p.discountPercent <= 0) return { now: formatMoney(p.basePriceCents, p.currency), was: null };
  const nowCents = Math.round((p.basePriceCents * (100 - p.discountPercent)) / 100);
  return {
    now: formatMoney(nowCents, p.currency),
    was: formatMoney(p.basePriceCents, p.currency),
  };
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
function saleDetail(p: ProductAnnouncement): string {
  const parts: string[] = [];
  const custom = p.discountMessage.trim();
  if (custom) parts.push(custom);
  else if (p.discountPercent > 0) parts.push(`${p.discountPercent}% off`);
  const ends = endsLabel(p.discountEndsAt);
  if (ends) parts.push(ends);
  return parts.join(" · ");
}

type Formatter = {
  bold: (s: string) => string;
  strike: (s: string) => string;
  text: (s: string) => string;
};

/** Telegram uses HTML tags. */
const TELEGRAM_FORMAT: Formatter = {
  bold: (s) => `<b>${escapeHtml(s)}</b>`,
  strike: (s) => `<s>${escapeHtml(s)}</s>`,
  text: (s) => escapeHtml(s),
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
};

function renderProduct(p: ProductAnnouncement, f: Formatter, footer: string | null): string {
  const { now, was } = priceLines(p);
  const blocks: string[] = [];
  blocks.push(f.bold(`VANTA GARAGE — ${PRODUCT_HEADINGS[p.kind]}`));
  blocks.push(`✦ ${f.bold(p.name.trim())} ✦`);
  const priceBlock = [`💰 at the very cheap price of ${f.bold(now)}`];
  if (was) priceBlock.push(`was ${f.strike(was)}`);
  blocks.push(priceBlock.join("\n"));
  if (isOnSale(p)) {
    const detail = saleDetail(p);
    blocks.push(`🔥 ${f.bold(detail ? "SALE" : "ON SALE")}${detail ? ` · ${f.text(detail)}` : ""}`);
  }
  if (p.options.length > 0) {
    blocks.push(p.options.map((o) => `✔ ${f.text(o)}`).join("   "));
  }
  blocks.push("▶ Grab it in the store now!");
  if (footer) blocks.push(footer);
  return blocks.join("\n\n");
}

/** Telegram photo caption for a product announcement. */
export function buildProductTelegramCaption(p: ProductAnnouncement): string {
  return renderProduct(p, TELEGRAM_FORMAT, null);
}

/** WhatsApp newsletter post for a product announcement, with the DM line. */
export function buildProductWhatsAppText(p: ProductAnnouncement): string {
  const footer = `💬 DM me on WhatsApp: ${CONTACT.whatsappDisplay}\n${CONTACT.whatsappLink}`;
  return renderProduct(p, WHATSAPP_FORMAT, footer);
}

/** Two buttons under the Telegram photo: a DM to the owner and a WhatsApp chat. */
export function telegramContactButtons(): TelegramButtons {
  return {
    inline_keyboard: [
      [{ text: "💬 DM me on Telegram", url: `tg://user?id=${CONTACT.telegramUserId}` }],
      [{ text: "📱 Chat on WhatsApp", url: CONTACT.whatsappLink }],
    ],
  };
}

/** Everything a product announcement needs, built from the one product payload. */
export function deriveProductAnnouncement(p: ProductAnnouncement) {
  const { now } = priceLines(p);
  const sale = isOnSale(p) ? ` On sale: ${saleDetail(p) || "limited time"}.` : "";
  return {
    type: p.kind === "price_drop" ? "promotion" : "new_product",
    title: p.kind === "price_drop" ? `Price drop: ${p.name.trim()}` : `New in the garage: ${p.name.trim()}`,
    message: `${p.name.trim()} at the very cheap price of ${now}.${sale}`,
    caption: buildProductTelegramCaption(p),
    newsletterText: buildProductWhatsAppText(p),
    buttons: telegramContactButtons(),
  };
}

/**
 * VANTA GARAGE — announcement text.
 * Pure formatting (no DB or network imports) so the tests can exercise it.
 */

/** Telegram caption limit for photos (characters). */
export const TELEGRAM_CAPTION_LIMIT = 1024;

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

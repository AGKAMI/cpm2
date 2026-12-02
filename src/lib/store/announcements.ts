/**
 * VANTA GARAGE — announcement images.
 * Telegram and the WhatsApp bot fetch images themselves, so every announcement
 * image must become a public absolute http(s) URL before it is sent.
 */

import { siteUrl } from "../site.ts";
import { persistDataUrlImage } from "./uploads.ts";

/**
 * Resolve whatever the admin form holds (a relative upload path, a data: URL,
 * or an absolute URL) to a public https URL. Returns null when no usable image
 * exists, so the caller can refuse to send a text-only announcement.
 */
export async function resolveAnnouncementImage(
  raw: string | null | undefined,
  origin: string = siteUrl(),
): Promise<string | null> {
  const value = (raw ?? "").trim();
  if (!value) return null;

  let path = value;
  if (value.startsWith("data:")) {
    try {
      path = await persistDataUrlImage(value);
    } catch {
      return null; // oversized or unreadable image
    }
    if (path.startsWith("data:")) return null; // not a supported image type
  }

  if (path.startsWith("//")) return null; // protocol-relative: refuse
  if (path.startsWith("/")) return `${origin.replace(/\/+$/, "")}${path}`;

  try {
    const url = new URL(path);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

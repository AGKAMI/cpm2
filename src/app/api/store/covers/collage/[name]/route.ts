/**
 * VANTA GARAGE — collage covers for the Telegram bot.
 * GET /api/store/covers/collage/<name>   (store | cpm1-home | cpm2-home | cpm1-accounts)
 *
 * Each collage is built from the app's own cover files (TELEGRAM_COLLAGES),
 * in the same grid as the app's tiles, so the app and the bot always show the
 * same pictures. Nothing is stored: the app's covers are the only source.
 */

import { TELEGRAM_COLLAGES, type CollageName } from "@/lib/store/covers";
import { composeCollage } from "@/lib/store/collage";

export const dynamic = "force-dynamic";

function isCollageName(name: string): name is CollageName {
  return Object.prototype.hasOwnProperty.call(TELEGRAM_COLLAGES, name);
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ name: string }> },
) {
  const { name } = await params;
  if (!isCollageName(name)) return new Response("Not found", { status: 404 });

  try {
    // The covers are the app's own static files, fetched from this deployment.
    const images = await Promise.all(
      TELEGRAM_COLLAGES[name].map(async (path) => {
        const res = await fetch(new URL(path, request.url));
        if (!res.ok) throw new Error(`cover ${path} answered HTTP ${res.status}`);
        return Buffer.from(await res.arrayBuffer());
      }),
    );
    const jpeg = await composeCollage(images);
    return new Response(new Uint8Array(jpeg), {
      headers: {
        "Content-Type": "image/jpeg",
        "Content-Length": String(jpeg.byteLength),
        "Cache-Control": "public, max-age=3600",
      },
    });
  } catch (err) {
    console.error("Telegram collage failed:", name, err);
    return new Response("Cover unavailable", { status: 502 });
  }
}

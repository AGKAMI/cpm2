/**
 * Builds one collage from the app's cover images, laid out the way the app's
 * tiles are laid out (CoverArt / GameHubShell). The app serves these at
 * /api/store/covers/collage/<name>, so the Telegram bot sends the same
 * pictures without storing its own copies.
 *
 * A collage is a tree. A string is one cover image. An array is a set of
 * tiles: they share the space in an even grid (CoverArt's column rule), and a
 * tile that is itself an array is a collage of its own, so an app tile that
 * holds several options (the CPM 1 Accounts tile) keeps its grid inside its
 * cell. Every collage is one 16:9 canvas.
 */
import sharp from "sharp";
import type { CollageNode } from "./covers";

/** The whole collage, in pixels: 16:9, the same shape as every bot and app image. */
export const CANVAS_W = 1280;
export const CANVAS_H = 720;
/** Space between tiles. */
export const GAP = 4;

export type Rect = { left: number; top: number; width: number; height: number };

/** One image drawn at one place on the canvas. */
export type Placement = Rect & { path: string };

/** Columns for n tiles, as CoverArt lays them out. */
export function columnsFor(n: number): number {
  if (n <= 3) return n;
  if (n === 4) return 2;
  return 3;
}

/** Where every image of a collage sits on the canvas. */
export function placements(node: CollageNode, rect: Rect = { left: 0, top: 0, width: CANVAS_W, height: CANVAS_H }): Placement[] {
  if (typeof node === "string") return [{ path: node, ...rect }];
  const n = node.length;
  if (n === 0) return [];
  const cols = columnsFor(n);
  const rows = Math.ceil(n / cols);
  const cellW = (rect.width - GAP * (cols - 1)) / cols;
  const cellH = (rect.height - GAP * (rows - 1)) / rows;
  return node.flatMap((child, i) =>
    placements(child, {
      left: rect.left + (i % cols) * (cellW + GAP),
      top: rect.top + Math.floor(i / cols) * (cellH + GAP),
      width: cellW,
      height: cellH,
    }),
  );
}

/** Every distinct image path a collage draws on. */
export function leafPaths(node: CollageNode): string[] {
  return [...new Set(placements(node).map((p) => p.path))];
}

/** Composes the collage into one JPEG. `fetchImage` returns a cover's bytes by its path. */
export async function composeCollage(
  node: CollageNode,
  fetchImage: (path: string) => Promise<Buffer>,
): Promise<Buffer> {
  const places = placements(node);
  if (places.length === 0) throw new Error("a collage needs at least one cover");
  const sources = new Map<string, Buffer>();
  await Promise.all(
    leafPaths(node).map(async (path) => {
      sources.set(path, await fetchImage(path));
    }),
  );
  const composites = await Promise.all(
    places.map(async (p) => ({
      input: await sharp(sources.get(p.path)!)
        .resize(Math.round(p.width), Math.round(p.height), { fit: "cover" })
        .png()
        .toBuffer(),
      left: Math.round(p.left),
      top: Math.round(p.top),
    })),
  );
  return sharp({
    create: { width: CANVAS_W, height: CANVAS_H, channels: 3, background: { r: 9, g: 9, b: 10 } },
  })
    .composite(composites)
    .jpeg({ quality: 82 })
    .toBuffer();
}

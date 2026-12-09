/**
 * Builds one collage from several cover images, in the same even grid the
 * app's tiles use (CoverArt). The app serves these at
 * /api/store/covers/collage/<name>, so the Telegram bot sends the same
 * pictures without storing its own copies.
 */
import sharp from "sharp";

/** One cell of the grid, in pixels. Every source cover is cropped to this 16:9 size. */
export const CELL_W = 480;
export const CELL_H = 270;
export const GAP = 4;

/** Columns for n tiles, as CoverArt lays them out. */
export function columnsFor(n: number): number {
  if (n <= 3) return n;
  if (n === 4) return 2;
  return 3;
}

export type GridLayout = {
  cols: number;
  rows: number;
  width: number;
  height: number;
  cells: { left: number; top: number }[];
};

/** Where each of n cells sits, and the size of the whole collage. */
export function gridLayout(n: number): GridLayout {
  const cols = columnsFor(n);
  const rows = Math.ceil(n / cols);
  return {
    cols,
    rows,
    width: cols * CELL_W + (cols - 1) * GAP,
    height: rows * CELL_H + (rows - 1) * GAP,
    cells: Array.from({ length: n }, (_, i) => ({
      left: (i % cols) * (CELL_W + GAP),
      top: Math.floor(i / cols) * (CELL_H + GAP),
    })),
  };
}

/** Composes the images into one JPEG, in the order given. */
export async function composeCollage(images: Buffer[]): Promise<Buffer> {
  if (images.length === 0) throw new Error("a collage needs at least one cover");
  const layout = gridLayout(images.length);
  const composites = await Promise.all(
    images.map(async (image, i) => ({
      input: await sharp(image).resize(CELL_W, CELL_H, { fit: "cover" }).png().toBuffer(),
      left: layout.cells[i].left,
      top: layout.cells[i].top,
    })),
  );
  return sharp({
    create: { width: layout.width, height: layout.height, channels: 3, background: { r: 9, g: 9, b: 10 } },
  })
    .composite(composites)
    .jpeg({ quality: 82 })
    .toBuffer();
}

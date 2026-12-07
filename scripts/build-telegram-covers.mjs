#!/usr/bin/env node
/**
 * Builds the collage covers the Telegram bot sends as photos.
 *
 * The app's game tiles are collages of their options' covers (CoverArt lays
 * them out in one even grid). Telegram needs one image per message, so this
 * script composes the same grids once, into public/covers/telegram/. Run it
 * again only when a cover under public/covers/ changes:
 *
 *   node scripts/build-telegram-covers.mjs
 *
 * The grid rules mirror src/components/CoverArt.tsx (columnsFor) and the panel
 * lists in src/lib/store/covers.ts (GAME_COVER_PANELS, CPM1_ACCOUNT_OPTIONS).
 * tests/telegram-commands.test.ts checks that every file it names exists.
 */
import sharp from "sharp";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const covers = join(root, "public", "covers");
const out = join(covers, "telegram");

const CELL_W = 480;
const CELL_H = 270; // 16:9, like every source cover
const GAP = 4;


const CPM1_ACCOUNTS = [
  "cpm1-accounts-hd-logo.jpg",
  "cpm1-accounts-anime.jpg",
  "cpm1-accounts-full-50m-30k.jpg",
  "cpm1-accounts-full-50m-500k.jpg",
];

/** Leaves per game home, in the same order as GAME_COVER_PANELS. */
const GAME_HOME = {
  cpm1: [...CPM1_ACCOUNTS, "cpm1-cars.jpg", "cpm1-services.jpg"],
  cpm2: ["cpm2-accounts-full-50m-20-24k.jpg", "cpm2-cars.jpg"],
};

function columnsFor(n) {
  if (n <= 3) return n;
  if (n === 4) return 2;
  return 3;
}

async function cell(file) {
  return sharp(join(covers, file)).resize(CELL_W, CELL_H, { fit: "cover" }).png().toBuffer();
}

/** Lays the files out in one even grid, like CoverArt. */
async function grid(files) {
  const cols = columnsFor(files.length);
  const rows = Math.ceil(files.length / cols);
  const width = cols * CELL_W + (cols - 1) * GAP;
  const height = rows * CELL_H + (rows - 1) * GAP;
  const composites = await Promise.all(
    files.map(async (file, i) => ({
      input: await cell(file),
      left: (i % cols) * (CELL_W + GAP),
      top: Math.floor(i / cols) * (CELL_H + GAP),
    })),
  );
  return sharp({
    create: { width, height, channels: 3, background: { r: 9, g: 9, b: 10 } },
  })
    .composite(composites)
    .jpeg({ quality: 82 })
    .toBuffer();
}

async function main() {
  await mkdir(out, { recursive: true });

  const cpm1Home = await grid(GAME_HOME.cpm1);
  const cpm2Home = await grid(GAME_HOME.cpm2);
  const cpm1Accounts = await grid(CPM1_ACCOUNTS);

  await sharp(cpm1Home).toFile(join(out, "cpm1-home.jpg"));
  await sharp(cpm2Home).toFile(join(out, "cpm2-home.jpg"));
  await sharp(cpm1Accounts).toFile(join(out, "cpm1-accounts.jpg"));

  // The shop screen: every option of both games in one grid, like the store tile.
  await sharp(await grid([...GAME_HOME.cpm1, ...GAME_HOME.cpm2])).toFile(join(out, "store.jpg"));

  console.log("wrote", ["store.jpg", "cpm1-home.jpg", "cpm2-home.jpg", "cpm1-accounts.jpg"].join(", "));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

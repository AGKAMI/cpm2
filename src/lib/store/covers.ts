/**
 * Cover art for the game / section / account-type tiles.
 *
 * One image per option, generated for its name (prompts kept below so the
 * set can be regenerated in the same style). A tile whose destination has
 * options of its own wears a COLLAGE of those options' images; a tile that
 * goes straight to products wears its single image. The collage is composed
 * in the UI (CoverArt), never baked into one file, so every panel stays the
 * cover of the option it pictures:
 *
 *   /store            CPM1 tile  = [Accounts collage | Cars | Services]
 *                     CPM2 tile  = [Accounts | Cars]
 *   /store/cpm1       Accounts tile = collage of its 4 account-type images;
 *                     Cars / Services tiles = their single images
 *   /store/cpm1/accounts   the 4 account-type tiles, one image each
 *   /store/cpm2       Accounts / Cars tiles = their single images
 *
 * Generation prompts (Car Parking Multiplayer key-art style, no text/UI).
 * All covers are generated WIDE 16:9 LANDSCAPE — the tiles are landscape
 * boxes and portrait art crops to a sliver; keep the landscape cue in any
 * regenerated prompt:
 * - cpm1-cars:    "Wide 16:9 landscape… three tuned street cars (Japanese coupe, muscle car,
 *                  hatchback) in a neon-lit underground parking garage at
 *                  night, wet concrete reflections, cinematic rim light,
 *                  photorealistic in-game render"
 * - cpm1-services:"sports car on a hydraulic lift in a tuning garage, red
 *                  brake calliper and glowing LED headlight being fitted,
 *                  tools and sparks, moody cinematic light, photorealistic
 *                  in-game render"
 * - cpm2-cars:    "one flagship modern sports car, three-quarter front hero
 *                  pose, bright modern dealership showroom, glossy floor
 *                  reflections, photorealistic mobile game render"
 * - cpm2-accounts:"bright modern showroom garage, row of unlocked high-end
 *                  cars, open roller door with warm sunset light, ready-to-
 *                  play premium account feeling, photorealistic render"
 * - cpm1-accounts-hd-logo:    "polished metallic-gold circular HD logo
 *                  emblem floating over dark carbon fibre, spotlight,
 *                  luxury esports badge, abstract emblem, no letters"
 * - cpm1-accounts-anime:      "anime girl mascot beside a pink/purple
 *                  itasha drift car, cherry blossoms, neon city parking lot
 *                  at dusk, anime illustration meets glossy game render"
 * - cpm1-accounts-full-50m-30k:  "dark premium showroom of exotic supercars,
 *                  neat stacks of gold coins and cash in the foreground,
 *                  earned in-game wealth, photorealistic render"
 * - cpm1-accounts-full-50m-500k: "vast luxury mega-garage of hypercars,
 *                  mountains of gold coins and overflowing treasure chests,
 *                  richest tier, grand golden light, photorealistic render"
 */

/** One collage panel: an image path, or a nested 2×2 collage of images. */
export type CoverPanel = string | string[];

export type GameKey = "cpm1" | "cpm2";

/** The four account types sold under CPM1 Accounts (user-defined set). */
export interface AccountTypeOption {
  slug: string;
  label: string;
  blurb: string;
  image: string;
  /** Any one token (word-boundary match) in a product/category name fits. */
  tokens: string[];
  /** A hit on any of these disqualifies (500K must not match the 30K tile). */
  exclude?: string[];
}

export const CPM1_ACCOUNT_OPTIONS: AccountTypeOption[] = [
  {
    slug: "hd-logo",
    label: "HD Logo Account",
    blurb: "Clean account with a crisp HD logo.",
    image: "/covers/cpm1-accounts-hd-logo.jpg",
    tokens: ["hd"],
  },
  {
    slug: "anime",
    label: "Anime Accounts",
    blurb: "Anime-themed accounts and liveries.",
    image: "/covers/cpm1-accounts-anime.jpg",
    tokens: ["anime"],
  },
  {
    slug: "full-50m-30k",
    label: "Full Account · 50M + 30K Coins",
    blurb: "Full account with 50M cash and 30K coins.",
    image: "/covers/cpm1-accounts-full-50m-30k.jpg",
    tokens: ["30k"],
    exclude: ["500k"],
  },
  {
    slug: "full-50m-500k",
    label: "Full Account · 50M + 500K Coins",
    blurb: "Full account with 50M cash and 500K coins.",
    image: "/covers/cpm1-accounts-full-50m-500k.jpg",
    tokens: ["500k"],
  },
];

/**
 * Cover panels per section, in section order. More than one panel = the
 * section itself has options, so its cover is the collage of theirs.
 */
export const SECTION_COVERS: Record<GameKey, Record<string, CoverPanel[]>> = {
  cpm1: {
    accounts: [CPM1_ACCOUNT_OPTIONS.map((o) => o.image)],
    cars: ["/covers/cpm1-cars.jpg"],
    services: ["/covers/cpm1-services.jpg"],
  },
  cpm2: {
    accounts: ["/covers/cpm2-accounts.jpg"],
    cars: ["/covers/cpm2-cars.jpg"],
  },
};

/** Home game tiles: one panel per option inside the game, in hub order. */
export const GAME_COVER_PANELS: Record<GameKey, CoverPanel[]> = {
  cpm1: [
    CPM1_ACCOUNT_OPTIONS.map((o) => o.image),
    "/covers/cpm1-cars.jpg",
    "/covers/cpm1-services.jpg",
  ],
  cpm2: ["/covers/cpm2-accounts.jpg", "/covers/cpm2-cars.jpg"],
};

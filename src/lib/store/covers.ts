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
 *   /store/cpm2       Accounts tile = its one account type's image (a
 *                     collage of one); Cars tile = its single image
 *   /store/cpm2/accounts   the single account-type tile (50M + 20-24K)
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
 * - cpm2-accounts-full-50m-20-24k: "Wide 16:9 landscape… CPM2 full account
 *                  showcase, bright showroom garage of premium cars, stacks
 *                  of gold coins and cash in the foreground, photorealistic
 *                  render"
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
 * - support:      "Wide 16:9 landscape… friendly pit-crew support specialist
 *                  wearing a headset with microphone at a sleek service desk
 *                  in a modern racing garage, thumbs up, tuned sports car
 *                  parked behind him, warm cinematic lighting, glossy floor
 *                  reflections, photorealistic in-game render"
 */

/** One collage panel: an image path, or the images of the options inside
 *  it. CoverArt flattens panels to leaf images in one even grid, so every
 *  cutout on the tile is the same size. */
export type CoverPanel = string | string[];

/** A collage tree: a string is one cover image; an array is tiles sharing a grid, and a tile that is an array is a collage of its own (see collage.ts). */
export type CollageNode = string | CollageNode[];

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

/** CPM2 accounts come in one spec: full account, 50M + 20-24K coins. */
export const CPM2_ACCOUNT_OPTIONS: AccountTypeOption[] = [
  {
    slug: "full-50m-20-24k",
    label: "Full Account · 50M + 20–24K Coins",
    blurb: "Every CPM2 account: 50M cash with 20–24K coins.",
    image: "/covers/cpm2-accounts-full-50m-20-24k.jpg",
    tokens: ["20k", "22k", "24k"],
  },
];

/** Account types per game — a game's Accounts section offers these tiles. */
export const ACCOUNT_OPTIONS_BY_GAME: Record<GameKey, AccountTypeOption[]> = {
  cpm1: CPM1_ACCOUNT_OPTIONS,
  cpm2: CPM2_ACCOUNT_OPTIONS,
};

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
    accounts: [CPM2_ACCOUNT_OPTIONS.map((o) => o.image)],
    cars: ["/covers/cpm2-cars.jpg"],
  },
};

/**
 * Category art the app and the bot both show. A listed category always uses
 * its purpose-made 16:9 asset instead of stale or generic database artwork.
 * Categories not listed here keep whatever artwork the database holds.
 */
export const CATEGORY_ART: Record<string, string> = {
  "cpm1:flags": "/covers/categories/cpm1-flags.jpg",
  "cpm1:flag-cars": "/covers/categories/cpm1-flags.jpg",
  "cpm1:police": "/covers/categories/cpm1-police-saps.jpg",
  "cpm1:saps": "/covers/categories/cpm1-police-saps.jpg",
  "cpm1:police-saps": "/covers/categories/cpm1-police-saps.jpg",
  "cpm1:saps-police": "/covers/categories/cpm1-police-saps.jpg",
  "cpm1:security": "/covers/categories/cpm1-security.jpg",
  "cpm1:durban-metro-police": "/covers/categories/cpm1-police-durban.jpg",
  "cpm1:durban-metro": "/covers/categories/cpm1-police-durban.jpg",
  "cpm1:metro-police": "/covers/categories/cpm1-police-durban.jpg",
  "cpm1:police-durban": "/covers/categories/cpm1-police-durban.jpg",
  "cpm2:coupes": "/covers/categories/cpm2-coupes.jpg",
  "cpm2:sedans": "/covers/categories/cpm2-sedans.jpg",
  "cpm2:suvs": "/covers/categories/cpm2-suvs.jpg",
  "cpm2:4x4s": "/covers/categories/cpm2-4x4s.jpg",
  "cpm2:hatchbacks": "/covers/categories/cpm2-hatchbacks.jpg",
  "cpm2:van": "/covers/categories/cpm2-van.jpg",
};

/**
 * Reduce a slug or name to the key the art table is written in. Slugs are free
 * text typed in the admin, so "Coupes", "coupes", "coupe" or "cpm2-coupes" must
 * all reach the same picture: lowercase, letters and digits only, no game
 * prefix, and no plural "s".
 */
function artKey(text: string): string {
  const key = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .replace(/^cpm[12]/, "")
    .replace(/s$/, "");
  return key;
}

const CATEGORY_ART_BY_KEY: Record<string, string> = Object.fromEntries(
  Object.entries(CATEGORY_ART).map(([k, path]) => [`${k.split(":")[0]}:${artKey(k.split(":")[1])}`, path]),
);

/**
 * The app's own art for a category, or null when the database artwork applies.
 * Matches the slug first, then the name, so a category saved under a slug that
 * is not exactly "coupes" still gets its picture.
 */
export function categoryArt(game: string, slug: string, name = ""): string | null {
  for (const text of [slug, name]) {
    if (!text.trim()) continue;
    const hit = CATEGORY_ART_BY_KEY[`${game}:${artKey(text)}`];
    if (hit) return hit;
  }
  return null;
}

/** Home Support tile: a leaf destination, so a single cover panel. */
export const SUPPORT_COVER_PANELS: CoverPanel[] = ["/covers/support.jpg"];

/** Home game tiles: one panel per option inside the game, in hub order. */
export const GAME_COVER_PANELS: Record<GameKey, CoverPanel[]> = {
  cpm1: [
    CPM1_ACCOUNT_OPTIONS.map((o) => o.image),
    "/covers/cpm1-cars.jpg",
    "/covers/cpm1-services.jpg",
  ],
  cpm2: [CPM2_ACCOUNT_OPTIONS[0].image, "/covers/cpm2-cars.jpg"],
};

/**
 * Collages the Telegram bot sends as photos. Each one is built by the app at
 * /api/store/covers/collage/<name> from the covers below, in the same grid as
 * the app's tiles, so the bot stores no images of its own. Each list is the
 * tiles in the order GAME_COVER_PANELS and CPM1_ACCOUNT_OPTIONS give them.
 */
export const TELEGRAM_COLLAGES: Record<string, CollageNode> = {
  /** Menu → Shop: the app's store home, one tile per game (CPM 2, then CPM 1), each a collage of its options. */
  shop: [GAME_COVER_PANELS.cpm2.flat(), GAME_COVER_PANELS.cpm1.flat()],
  /** A game's screen (CPM 1 / CPM 2): the app's game page, one tile per section, each tile its own collage. */
  "cpm1-home": Object.values(SECTION_COVERS.cpm1).map((panels) => panels.flat()),
  "cpm2-home": Object.values(SECTION_COVERS.cpm2).map((panels) => panels.flat()),
  /** CPM 1 Accounts: its four account types. */
  "cpm1-accounts": CPM1_ACCOUNT_OPTIONS.map((o) => o.image),
};

export type CollageName = string;

/** The app's URL for a collage. Relative, so the bot joins it to the site's origin. */
export function collageUrl(name: CollageName): string {
  return `/api/store/covers/collage/${name}`;
}

/**
 * Covers the Telegram bot sends as photos, each the same picture the app's
 * tile shows for that option. Collages come from the app's collage route; a
 * single option reuses the app's own file.
 */
export const TELEGRAM_COVERS = {
  /** Shop screen: every option of both games. */
  store: collageUrl("shop"),
  /** A game's categories screen: that game's home tile. */
  game: {
    cpm1: collageUrl("cpm1-home"),
    cpm2: collageUrl("cpm2-home"),
  } as Record<GameKey, string>,
  /** A category's products: the cover of the section the category sits in. */
  section: {
    cpm1: {
      accounts: collageUrl("cpm1-accounts"),
      cars: "/covers/cpm1-cars.jpg",
      services: "/covers/cpm1-services.jpg",
    },
    cpm2: {
      accounts: "/covers/cpm2-accounts-full-50m-20-24k.jpg",
      cars: "/covers/cpm2-cars.jpg",
    },
  } as Record<GameKey, Partial<Record<"accounts" | "cars" | "services", string>>>,
  /** Support screen. */
  support: "/covers/support.jpg",
  /** Home screen (/start, /menu): the welcome banner, with the welcome text as its caption. */
  welcome: "/covers/telegram/welcome-banner.jpg",
};

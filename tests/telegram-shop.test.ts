/**
 * The Telegram shop's tree and rules (src/lib/store/telegram-shop.ts). These
 * follow the app's game page: a product shows only when it has an image,
 * sections come from the product kind, and account types match by name.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  accountOption,
  accountTypeProducts,
  accountTypesKeyboard,
  carCategoriesKeyboard,
  gameLabel,
  gameSectionsKeyboard,
  paginate,
  parseAccountPress,
  parseSectionPress,
  productButtonText,
  productsInSection,
  SHOP_PER_PAGE,
  unitPriceOf,
  type ShopProduct,
} from "../src/lib/store/telegram-shop.ts";
import type { Keyboard } from "../src/lib/store/telegram-commands.ts";
import { CANVAS_H, CANVAS_W, GAP, placements, type Placement } from "../src/lib/store/collage.ts";
import { categoryArt, GAME_COVER_PANELS, TELEGRAM_COLLAGES, type CollageNode } from "../src/lib/store/covers.ts";

const img = "https://shop.example/covers/x.jpg";
const product = (over: Partial<ShopProduct> & { id: number; name: string }): ShopProduct => ({
  game: "cpm1",
  kind: "car",
  categoryId: 1,
  isPublished: true,
  coverUrl: img,
  basePriceCents: 100000,
  ...over,
});
const labels = (kb: Keyboard) => kb.flat().flatMap((b) => ("text" in b ? [b.text] : []));
const callbacks = (kb: Keyboard) =>
  kb.flat().flatMap((b) => ("callback_data" in b ? [b.callback_data] : []));

describe("game and section labels", () => {
  it("the options are labelled CPM 1 and CPM 2, with no Accounts suffix", () => {
    assert.equal(gameLabel("cpm1"), "CPM 1");
    assert.equal(gameLabel("cpm2"), "CPM 2");
  });

  it("CPM 1 offers Accounts, Cars and Services; CPM 2 offers Accounts and Cars", () => {
    assert.deepEqual(callbacks(gameSectionsKeyboard("cpm1")).slice(0, 3), [
      "k:cpm1:accounts:1",
      "k:cpm1:cars:1",
      "k:cpm1:services:1",
    ]);
    assert.deepEqual(callbacks(gameSectionsKeyboard("cpm2")).slice(0, 2), ["k:cpm2:accounts:1", "k:cpm2:cars:1"]);
    assert.ok(!callbacks(gameSectionsKeyboard("cpm2")).some((d) => d.includes(":services:")));
  });

  it("section buttons carry emoji, as the WhatsApp bot's menus do", () => {
    const text = labels(gameSectionsKeyboard("cpm1"));
    assert.ok(text.some((t) => t.startsWith("👤")));
    assert.ok(text.some((t) => t.startsWith("🚗")));
    assert.ok(text.some((t) => t.startsWith("🔧")));
  });
});

describe("which products a section shows", () => {
  const products: ShopProduct[] = [
    product({ id: 1, name: "Golf", kind: "car" }),
    product({ id: 2, name: "Anime Account", kind: "account" }),
    product({ id: 3, name: "Brake service", kind: "service" }),
    product({ id: 4, name: "Hidden car", kind: "car", isPublished: false }),
    product({ id: 5, name: "No image car", kind: "car", coverUrl: null }),
    product({ id: 6, name: "CPM2 car", kind: "car", game: "cpm2" }),
  ];

  it("keeps one game, published products with an image, and sorts them by kind", () => {
    assert.deepEqual(productsInSection(products, "cpm1", "cars").map((p) => p.id), [1]);
    assert.deepEqual(productsInSection(products, "cpm1", "accounts").map((p) => p.id), [2]);
    assert.deepEqual(productsInSection(products, "cpm1", "services").map((p) => p.id), [3]);
    assert.deepEqual(productsInSection(products, "cpm2", "cars").map((p) => p.id), [6]);
  });

  it("matches CPM 1 account types by name, and keeps 30K apart from 500K", () => {
    const accounts = [
      product({ id: 10, name: "Full 50M 30K", kind: "account", categoryId: 9 }),
      product({ id: 11, name: "Full 50M 500K", kind: "account", categoryId: 9 }),
      product({ id: 12, name: "HD logo pack", kind: "account", categoryId: 8 }),
    ];
    const categories = [
      { id: 8, name: "HD Logo", slug: "hd-logo" },
      { id: 9, name: "Full 50M", slug: "full" },
    ];
    const thirty = accountOption("cpm1", "full-50m-30k");
    const fiveHundred = accountOption("cpm1", "full-50m-500k");
    const hd = accountOption("cpm1", "hd-logo");
    assert.ok(thirty && fiveHundred && hd);
    assert.deepEqual(accountTypeProducts(accounts, thirty, categories).map((p) => p.id), [10]);
    assert.deepEqual(accountTypeProducts(accounts, fiveHundred, categories).map((p) => p.id), [11]);
    assert.deepEqual(accountTypeProducts(accounts, hd, categories).map((p) => p.id), [12]);
  });

  it("the CPM 1 account types are the app's four, with their own emoji buttons", () => {
    const kb = accountTypesKeyboard("cpm1");
    assert.equal(callbacks(kb).filter((d) => d.startsWith("a:cpm1:")).length, 4);
    assert.ok(labels(kb).every((t) => /^\S+ /.test(t)), "each button starts with an emoji");
  });
});

describe("prices, pages and buttons", () => {
  it("a product's unit price takes the sale and any promotion price", () => {
    assert.deepEqual(unitPriceOf({ basePriceCents: 10000 }), { priceCents: 10000, onSale: false });
    assert.deepEqual(unitPriceOf({ basePriceCents: 10000, discountPercent: 10 }), { priceCents: 9000, onSale: true });
    assert.deepEqual(unitPriceOf({ basePriceCents: 10000, promoPriceCents: 7000 }), { priceCents: 7000, onSale: true });
  });

  it("a product button shows the emoji, name and rand price", () => {
    const text = productButtonText(product({ id: 1, name: "Golf", basePriceCents: 1500000 }), "🚗");
    assert.equal(text, "🚗 Golf — R 15000.00");
  });

  it("pages hold nine products and clamp to the valid range", () => {
    assert.equal(SHOP_PER_PAGE, 9);
    const items = Array.from({ length: 20 }, (_, i) => i);
    const second = paginate(items, 2);
    assert.equal(second.pageCount, 3);
    assert.equal(second.current, 2);
    assert.equal(second.slice.length, 9);
    assert.equal(paginate(items, 99).current, 3);
    assert.equal(paginate(items, 0).current, 1);
    assert.equal(paginate([], 1).pageCount, 1);
  });

  it("car categories are two per row, then all cars, then back to the game", () => {
    const kb = carCategoriesKeyboard("cpm1", [
      { id: 1, name: "Flags" },
      { id: 2, name: "Police" },
      { id: 3, name: "Premium" },
    ]);
    assert.equal(kb[0].length, 2);
    assert.equal(kb[1].length, 1);
    assert.ok(callbacks(kb).includes("c:cpm1:0:1"));
    assert.ok(callbacks(kb).includes("g:cpm1"));
  });
});

describe("callback parsing", () => {
  it("accepts only the games' own sections and account types", () => {
    assert.deepEqual(parseSectionPress("k:cpm1:services:1"), { game: "cpm1", section: "services", page: 1 });
    assert.equal(parseSectionPress("k:cpm2:services:1"), null, "CPM 2 has no Services");
    assert.equal(parseSectionPress("k:cpm9:cars:1"), null);
    assert.deepEqual(parseAccountPress("a:cpm1:anime:2"), { game: "cpm1", slug: "anime", page: 2 });
    assert.equal(parseAccountPress("a:cpm2:anime:1"), null, "CPM 2 has no anime type");
    assert.equal(parseAccountPress("a:cpm1:not-a-type:1"), null);
  });
});

describe("collage layout", () => {
  // Every collage is one 16:9 canvas, and each tile sits where the app's tile grid puts it.
  it("draws every collage on a 16:9 canvas, one image per leaf", () => {
    assert.deepEqual([CANVAS_W, CANVAS_H], [1280, 720]);
    assert.equal(CANVAS_W / CANVAS_H, 16 / 9);
    for (const name of Object.keys(TELEGRAM_COLLAGES)) {
      const places = placements(TELEGRAM_COLLAGES[name]);
      const leaves = (node: CollageNode): number => (typeof node === "string" ? 1 : node.reduce((n, c) => n + leaves(c), 0));
      assert.equal(places.length, leaves(TELEGRAM_COLLAGES[name]), name);
    }
  });

  it("the shop is two game tiles side by side, CPM 2 then CPM 1, as the app's store home", () => {
    assert.deepEqual(TELEGRAM_COLLAGES.shop, [GAME_COVER_PANELS.cpm2.flat(), GAME_COVER_PANELS.cpm1.flat()]);
    const paths = placements(TELEGRAM_COLLAGES.shop).map((p) => p.path);
    assert.deepEqual(paths.slice(0, 2), GAME_COVER_PANELS.cpm2.flat(), "CPM 2's two tiles come first");
    assert.deepEqual(paths.slice(2), GAME_COVER_PANELS.cpm1.flat(), "then CPM 1's six");
  });

  it("CPM 1's screen is the app's game page: Accounts (a 2x2 of its types), Cars and Services", () => {
    const tiles = TELEGRAM_COLLAGES["cpm1-home"] as CollageNode[];
    assert.equal(tiles.length, 3);
    assert.equal((tiles[0] as CollageNode[]).length, 4);
    const places = placements(TELEGRAM_COLLAGES["cpm1-home"]);
    const accounts = places.filter((p) => p.path.includes("cpm1-accounts"));
    assert.equal(accounts.length, 4);
    assert.ok(places.some((p) => p.path === "/covers/cpm1-cars.jpg"));
    assert.ok(places.some((p) => p.path === "/covers/cpm1-services.jpg"));
  });

  it("CPM 2's screen is the app's game page: Accounts and Cars", () => {
    const tiles = TELEGRAM_COLLAGES["cpm2-home"] as CollageNode[];
    assert.deepEqual(tiles, [["/covers/cpm2-accounts-full-50m-20-24k.jpg"], ["/covers/cpm2-cars.jpg"]]);
  });

  it("places the first tile top-left and steps across by a cell and a gap", () => {
    const places = placements(["a.jpg", "b.jpg", "c.jpg", "d.jpg", "e.jpg", "f.jpg"]);
    const cell = (CANVAS_W - 2 * GAP) / 3;
    assert.deepEqual([places[0].left, places[0].top], [0, 0]);
    assert.equal(Math.round(places[1].left), Math.round(cell + GAP));
    assert.equal(Math.round(places[3].top), Math.round((CANVAS_H - GAP) / 2 + GAP));
  });
});

describe("category art", () => {
  // The admin types each slug by hand, so the art must follow the name too.
  it("matches a CPM 2 category by slug or name, whatever the spelling", () => {
    const coupes = "/covers/categories/cpm2-coupes.jpg";
    assert.equal(categoryArt("cpm2", "coupes", "Coupes"), coupes);
    assert.equal(categoryArt("cpm2", "coupe", "Coupe"), coupes);
    assert.equal(categoryArt("cpm2", "cpm2-coupes", ""), coupes);
    assert.equal(categoryArt("cpm2", "", "Coupés"), coupes);
    assert.equal(categoryArt("cpm2", "4x4", "4x4"), "/covers/categories/cpm2-4x4s.jpg");
    assert.equal(categoryArt("cpm2", "suv", "SUV"), "/covers/categories/cpm2-suvs.jpg");
  });

  it("uses the purpose-made CPM1 banners in both slug and category-name forms", () => {
    assert.equal(categoryArt("cpm1", "flags", "Flags"), "/covers/categories/cpm1-flags.jpg");
    assert.equal(categoryArt("cpm1", "cpm1-flags", ""), "/covers/categories/cpm1-flags.jpg");
    assert.equal(categoryArt("cpm1", "flag-cars", "Flag Cars"), "/covers/categories/cpm1-flags.jpg");
    assert.equal(categoryArt("cpm1", "police", "Police"), "/covers/categories/cpm1-police-saps.jpg");
    assert.equal(categoryArt("cpm1", "police-saps", "SAPS Police"), "/covers/categories/cpm1-police-saps.jpg");
    assert.equal(categoryArt("cpm1", "saps-police", "SAPS Police"), "/covers/categories/cpm1-police-saps.jpg");
    assert.equal(categoryArt("cpm1", "durban-metro-police", "Durban Metro Police"), "/covers/categories/cpm1-police-durban.jpg");
    assert.equal(categoryArt("cpm1", "security", "Security"), "/covers/categories/cpm1-security.jpg");
  });

  it("leaves other games and unknown categories to the database artwork", () => {
    assert.equal(categoryArt("cpm1", "coupes", "Coupes"), null);
    assert.equal(categoryArt("cpm2", "flag-cab", "Flag cab"), null);
  });
});

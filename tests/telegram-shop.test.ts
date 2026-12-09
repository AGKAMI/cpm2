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
import { gridLayout } from "../src/lib/store/collage.ts";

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

describe("collage grid", () => {
  // The sizes match the collages the bot used to store, so the app's collage
  // route renders the same picture the app's tile shows.
  it("lays the tiles out as the app does, and sizes the collage to match", () => {
    assert.deepEqual([gridLayout(8).cols, gridLayout(8).rows, gridLayout(8).width, gridLayout(8).height], [3, 3, 1448, 818]);
    assert.deepEqual([gridLayout(6).cols, gridLayout(6).rows, gridLayout(6).width, gridLayout(6).height], [3, 2, 1448, 544]);
    assert.deepEqual([gridLayout(4).cols, gridLayout(4).rows, gridLayout(4).width, gridLayout(4).height], [2, 2, 964, 544]);
    assert.deepEqual([gridLayout(2).cols, gridLayout(2).rows, gridLayout(2).width, gridLayout(2).height], [2, 1, 964, 270]);
  });

  it("places the first tile top-left and steps across by a cell and a gap", () => {
    const cells = gridLayout(6).cells;
    assert.deepEqual(cells[0], { left: 0, top: 0 });
    assert.deepEqual(cells[1], { left: 484, top: 0 });
    assert.deepEqual(cells[3], { left: 0, top: 274 });
  });
});

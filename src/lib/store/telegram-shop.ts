/**
 * The Telegram shop's tree, built on the same rules as the app's game page
 * (GameSectionList / GameHubShell):
 *
 *   Shop → CPM 1 | CPM 2
 *   game → Accounts | Cars | Services (Services is CPM 1 only)
 *   Accounts → account types (CPM 1: four, CPM 2: one) → products
 *   Cars → the game's categories → products
 *   Services → products
 *
 * Products show only when they have an image, as they do in the app.
 * Sections come from the product kind (account, service, otherwise car), and
 * account types match by name tokens. Buttons carry emoji, as in the WhatsApp
 * bot's menus.
 */
import { formatMoney } from "./announcement-format.ts";
import {
  ACCOUNT_OPTIONS_BY_GAME,
  type AccountTypeOption,
  type GameKey,
} from "./covers.ts";
import { truncate, type ButtonSpec, type Keyboard } from "./telegram-commands.ts";

export type ShopSection = "accounts" | "cars" | "services";

/** The product fields the shop reads. Covers come from enrichProductsWithCovers. */
export type ShopProduct = {
  id: number;
  name: string;
  game?: string | null;
  kind?: string | null;
  categoryId?: number | null;
  isPublished?: boolean;
  coverUrl?: string | null;
  basePriceCents?: number;
  discountPercent?: number;
  promoPriceCents?: number | null;
};

export type ShopCategory = { id: number; name: string; slug?: string };

/** Products per list page, as the WhatsApp bot shows them. */
export const SHOP_PER_PAGE = 9;

const SECTION_EMOJI: Record<ShopSection, string> = { accounts: "👤", cars: "🚗", services: "🔧" };
const SECTION_LABEL: Record<ShopSection, string> = { accounts: "Accounts", cars: "Cars", services: "Services" };
const TYPE_EMOJI: Record<string, string> = {
  "hd-logo": "🏷",
  anime: "🌸",
  "full-50m-30k": "💰",
  "full-50m-500k": "💎",
  "full-50m-20-24k": "💰",
};

export function sectionEmoji(section: ShopSection): string {
  return SECTION_EMOJI[section];
}

export function sectionTitle(section: ShopSection): string {
  return SECTION_LABEL[section];
}

export function gameLabel(game: GameKey): string {
  return game === "cpm1" ? "CPM 1" : "CPM 2";
}

export function sectionsFor(game: GameKey): ShopSection[] {
  return game === "cpm1" ? ["accounts", "cars", "services"] : ["accounts", "cars"];
}

export function isShopSection(value: string): value is ShopSection {
  return value === "accounts" || value === "cars" || value === "services";
}

/** Products a section shows for a game, after the app's image rule. */
export function productsInSection(products: ShopProduct[], game: GameKey, section: ShopSection): ShopProduct[] {
  const inGame = products.filter((p) => (p.game ?? "cpm2") === game && p.isPublished !== false);
  const visible = inGame.filter((p) => Boolean(p.coverUrl));
  if (section === "accounts") return visible.filter((p) => p.kind === "account");
  if (section === "services") return visible.filter((p) => p.kind === "service");
  return visible.filter((p) => p.kind !== "account" && p.kind !== "service");
}

function tokenHit(text: string, token: string): boolean {
  return new RegExp(`(^|[^a-z0-9])${token}([^a-z0-9]|$)`, "i").test(text);
}

/** An account product belongs to a type when the type's token is in the product or category name. */
export function accountTypeProducts(
  products: ShopProduct[],
  option: AccountTypeOption,
  categories: ShopCategory[],
): ShopProduct[] {
  return products.filter((p) => {
    const category = categories.find((c) => c.id === p.categoryId);
    const texts = [p.name, category?.name ?? "", category?.slug ?? ""];
    if (option.exclude?.some((t) => texts.some((x) => tokenHit(x, t)))) return false;
    return option.tokens.some((t) => texts.some((x) => tokenHit(x, t)));
  });
}

export function accountOption(game: GameKey, slug: string): AccountTypeOption | null {
  return ACCOUNT_OPTIONS_BY_GAME[game].find((o) => o.slug === slug) ?? null;
}

export function typeEmoji(slug: string): string {
  return TYPE_EMOJI[slug] ?? "💰";
}

/** The price a customer pays per unit, after the sale and any live promotion. */
export function unitPriceOf(p: { basePriceCents?: number; discountPercent?: number; promoPriceCents?: number | null }): {
  priceCents: number;
  onSale: boolean;
} {
  const base = p.basePriceCents ?? 0;
  const discount = p.discountPercent ?? 0;
  const afterDiscount = discount > 0 ? Math.round((base * (100 - discount)) / 100) : base;
  return { priceCents: p.promoPriceCents ?? afterDiscount, onSale: discount > 0 || p.promoPriceCents != null };
}

/** One page of a list: the page shown (clamped), how many pages there are, and its items. */
export function paginate<T>(items: T[], page: number): { current: number; pageCount: number; slice: T[] } {
  const pageCount = Math.max(1, Math.ceil(items.length / SHOP_PER_PAGE));
  const current = Math.min(Math.max(1, page), pageCount);
  return {
    current,
    pageCount,
    slice: items.slice((current - 1) * SHOP_PER_PAGE, current * SHOP_PER_PAGE),
  };
}

/** A product button: emoji, name, price, as the WhatsApp bot lists them. */
export function productButtonText(p: ShopProduct, emoji: string): string {
  const { priceCents } = unitPriceOf(p);
  return truncate(`${emoji} ${p.name} — ${formatMoney(priceCents, "ZAR")}`, 60);
}

// ── keyboards ────────────────────────────────────────────────

export const backToShop: ButtonSpec = { text: "⬅ Shop", callback_data: "m:shop" };
export const backToMenu: ButtonSpec = { text: "⬅ Menu", callback_data: "m:home" };

/** The game's sections: Accounts, Cars, and Services for CPM 1. */
export function gameSectionsKeyboard(game: GameKey): Keyboard {
  return [
    ...sectionsFor(game).map((section) => [
      { text: `${SECTION_EMOJI[section]} ${SECTION_LABEL[section]}`, callback_data: `k:${game}:${section}:1` },
    ]),
    [backToShop, backToMenu],
  ];
}

/** The account types in a game, one button each, with the type's emoji. */
export function accountTypesKeyboard(game: GameKey): Keyboard {
  return [
    ...ACCOUNT_OPTIONS_BY_GAME[game].map((option) => [
      {
        text: truncate(`${typeEmoji(option.slug)} ${option.label}`, 60),
        callback_data: `a:${game}:${option.slug}:1`,
      },
    ]),
    [{ text: `⬅ ${gameLabel(game)}`, callback_data: `g:${game}` }, backToMenu],
  ];
}

/** A game's car categories, two per row, then every car. */
export function carCategoriesKeyboard(game: GameKey, categories: ShopCategory[]): Keyboard {
  const rows: Keyboard = [];
  for (let i = 0; i < categories.length; i += 2) {
    rows.push(
      categories.slice(i, i + 2).map((c) => ({
        text: truncate(`🚗 ${c.name}`, 40),
        callback_data: `c:${game}:${c.id}:1`,
      })),
    );
  }
  rows.push([{ text: "🚗 All cars", callback_data: `c:${game}:0:1` }]);
  rows.push([{ text: `⬅ ${gameLabel(game)}`, callback_data: `g:${game}` }, backToMenu]);
  return rows;
}

/**
 * A product list page: one button per product, Previous and Next, then Back and Menu.
 * `navTo(page)` builds the callback for another page of this same list.
 */
export function productListKeyboard(
  items: ShopProduct[],
  emoji: string,
  current: number,
  pageCount: number,
  navTo: (page: number) => string,
  back: { text: string; callback_data: string },
): Keyboard {
  const rows: Keyboard = items.map((p) => [
    { text: productButtonText(p, emoji), callback_data: `p:${p.id}:1` },
  ]);
  const nav: ButtonSpec[] = [];
  if (current > 1) nav.push({ text: "◀ Previous", callback_data: navTo(current - 1) });
  if (current < pageCount) nav.push({ text: "Next ▶", callback_data: navTo(current + 1) });
  if (nav.length > 0) rows.push(nav);
  rows.push([back, backToMenu]);
  return rows;
}

// ── callbacks ────────────────────────────────────────────────

/** A section press: "k:<game>:<accounts|cars|services>:<page>". */
export function parseSectionPress(data: string): { game: GameKey; section: ShopSection; page: number } | null {
  const match = /^k:(cpm1|cpm2):(accounts|cars|services):(\d{1,3})$/.exec(data);
  if (!match) return null;
  const game = match[1] as GameKey;
  const section = match[2] as ShopSection;
  if (!sectionsFor(game).includes(section)) return null;
  return { game, section, page: Number(match[3]) };
}

/** An account-type press: "a:<game>:<type slug>:<page>". The slug must be one of the game's types. */
export function parseAccountPress(data: string): { game: GameKey; slug: string; page: number } | null {
  const match = /^a:(cpm1|cpm2):([a-z0-9-]{1,40}):(\d{1,3})$/.exec(data);
  if (!match) return null;
  const game = match[1] as GameKey;
  if (!accountOption(game, match[2])) return null;
  return { game, slug: match[2], page: Number(match[3]) };
}

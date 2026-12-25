/**
 * FLEET LEDGER — canonical vehicle catalog + structured analysis columns.
 *
 * Why this exists: the old ask path dumped 1,054 free-text analysis lines
 * into an LLM and asked it to eyeball "the white Chrysler with the demon
 * design". It answered with a Dodge that merely had a demon-ish decal.
 * Retrieval must be deterministic; the LLM only phrases the answer.
 *
 * Design (KAMI's categories, refined):
 * - fleet_catalog: ONE row per distinct car MODEL (brand + model + body).
 *   Model-level, not instance-level: the same model in five colours is one
 *   catalog entry, because the question is always "which account has model X".
 * - Instance attributes live on the image analysis row: colour, livery/
 *   design name, hd badge, wheels. An account holding three 300Cs in three
 *   liveries is three instances of one catalog entry.
 * - HD badge: CPM cars ship without licensed badges; an "hd badge" is a
 *   realistic custom badge render (KAMI separates these deliberately).
 *   SUBJECTIVE by design — it is a vision judgement, not a measured fact,
 *   so it stays overridable text ("yes"/"no"/"") and never gates a link.
 * - Stance (KAMI's 6th category): ride-height/build posture — LOWERED /
 *   WIDEBODY / LIFTED / OFFROAD / RACE / DRIFT / SHOW / STOCK / UNKNOWN.
 * - Edge cases handled in linkVehicle():
 *   1. model spelling drift ("CHRYSLER 300C" vs "CHRYSLER 300C SRT8") — the
 *      longer form attaches to the shorter unless the extra tokens are a
 *      protected distinct trim (DEMON, HELLCAT, GT500 ... are separate cars).
 *   2. module/unreadable images — never linked, status stays quarantined.
 *   3. brand-only ids ("FERRARI" with no model) — model = "" is allowed.
 *   4. multi-car garage shots — hero car only; the description flags extras.
 */

import { getFleetDb } from "./db-turso.ts";

const CATALOG_DDL = `
CREATE TABLE IF NOT EXISTS fleet_catalog (
  id             INTEGER PRIMARY KEY,
  brand          TEXT NOT NULL,
  model          TEXT NOT NULL DEFAULT '',
  body_type      TEXT NOT NULL DEFAULT '',
  canonical_name TEXT NOT NULL,
  aliases_json   TEXT NOT NULL DEFAULT '[]',
  instance_count INTEGER NOT NULL DEFAULT 0,
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (brand, model, body_type)
)`;

const ANALYSIS_COLUMNS: Array<{ name: string; ddl: string }> = [
  { name: "catalog_id", ddl: "ALTER TABLE fleet_image_analyses ADD COLUMN catalog_id INTEGER" },
  { name: "brand", ddl: "ALTER TABLE fleet_image_analyses ADD COLUMN brand TEXT NOT NULL DEFAULT ''" },
  { name: "body_type", ddl: "ALTER TABLE fleet_image_analyses ADD COLUMN body_type TEXT NOT NULL DEFAULT ''" },
  { name: "colour", ddl: "ALTER TABLE fleet_image_analyses ADD COLUMN colour TEXT NOT NULL DEFAULT ''" },
  { name: "livery", ddl: "ALTER TABLE fleet_image_analyses ADD COLUMN livery TEXT NOT NULL DEFAULT ''" },
  { name: "hd_badge", ddl: "ALTER TABLE fleet_image_analyses ADD COLUMN hd_badge TEXT NOT NULL DEFAULT ''" },
  { name: "stance", ddl: "ALTER TABLE fleet_image_analyses ADD COLUMN stance TEXT NOT NULL DEFAULT ''" },
  // Dual-model cross-check (nemotron primary, Gemini second opinion on risky rows)
  { name: "cross_check", ddl: "ALTER TABLE fleet_image_analyses ADD COLUMN cross_check TEXT NOT NULL DEFAULT ''" },
  { name: "second_opinion_json", ddl: "ALTER TABLE fleet_image_analyses ADD COLUMN second_opinion_json TEXT NOT NULL DEFAULT ''" },
  // Inline review: KAMI confirms or flips a Gemini judgement per image.
  { name: "reviewed", ddl: "ALTER TABLE fleet_image_analyses ADD COLUMN reviewed INTEGER NOT NULL DEFAULT 0" },
  { name: "reviewed_at", ddl: "ALTER TABLE fleet_image_analyses ADD COLUMN reviewed_at TEXT NOT NULL DEFAULT ''" },
];

/** Trim tokens that are DISTINCT cars in CPM, not spelling drift. */
const PROTECTED_TRIMS = ["DEMON", "HELLCAT", "GT500", "SCAT PACK", "WIDEBODY", "LIBERTY WALK", "REDEYE"];

/** Body-type vocabulary the vision prompt may emit. */
const BODY_TYPES = ["SEDAN", "COUPE", "CONVERTIBLE", "CABRIOLET", "PICKUP", "SUV", "HATCHBACK", "WAGON", "VAN", "TRUCK", "BUS", "UNKNOWN"];

let catalogReady = false;

export type FleetDb = Awaited<ReturnType<typeof getFleetDb>>;

export async function ensureCatalogSchema(db: FleetDb): Promise<void> {
  if (catalogReady) return;
  await db.execute({ sql: CATALOG_DDL, args: [] });
  const info = await db.execute({ sql: "PRAGMA table_info(fleet_image_analyses)", args: [] });
  const have = new Set(
    (info.rows as unknown[]).map((r) => String((r as Record<string, unknown>).name ?? "")),
  );
  for (const col of ANALYSIS_COLUMNS) {
    if (have.has(col.name)) continue;
    try {
      await db.execute({ sql: col.ddl, args: [] });
    } catch {
      // another request created it concurrently — UNIQUE constraint path
    }
  }
  catalogReady = true;
}

export function normalizeName(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeBody(raw: string): string {
  const b = normalizeName(raw);
  const found = BODY_TYPES.find((t) => b.includes(t));
  if (found) return found === "CABRIOLET" ? "CONVERTIBLE" : found;
  if (b.includes("PICK UP") || b.includes("PICK-UP")) return "PICKUP";
  return "UNKNOWN";
}

/**
 * COLOUR PALETTE (KAMI: normalize, not free text). Free colour words like
 * "pearl" / "gunmetal" / "midnight" collapse to the base colour so the
 * filter chips stay a short fixed set. Two-tone liveries report the DOMINANT
 * colour and keep the second in `livery`.
 */
export const COLOUR_PALETTE = [
  "WHITE", "BLACK", "BLUE", "RED", "GREY", "YELLOW", "GREEN", "ORANGE",
  "PURPLE", "PINK", "SILVER", "GOLD", "CHROME", "OTHER",
] as const;

/** Ordered variant → base map; first substring hit wins. */
const COLOUR_SYNONYMS: Array<[string, string[]]> = [
  ["WHITE", ["white", "pearl", "ivory", "snow", "cream"]],
  ["BLACK", ["black", "matte black", "obsidian", "midnight black"]],
  ["BLUE", ["blue", "navy", "teal", "cyan", "aqua", "baby blue", "cobalt"]],
  ["RED", ["red", "burgundy", "maroon", "crimson", "scarlet", "wine"]],
  ["GREY", ["grey", "gray", "gunmetal", "graphite", "slate", "charcoal", "silver grey", "anthracite"]],
  ["YELLOW", ["yellow", "gold yellow", "lemon", "amber"]],
  ["GREEN", ["green", "lime", "olive", "emerald", "mint", "teal green", "army"]],
  ["ORANGE", ["orange", "tangerine"]],
  ["PURPLE", ["purple", "violet", "lavender", "plum", "lilac"]],
  ["PINK", ["pink", "rose", "magenta", "hot pink", "salmon"]],
  ["SILVER", ["silver", "chrome silver", "metallic silver"]],
  ["GOLD", ["gold", "champagne", "bronze", "copper", "beige", "tan", "khaki", "desert"]],
  ["CHROME", ["chrome", "chromed", "mirror finish"]],
];

export function normalizeColour(raw: string): string {
  const b = normalizeName(raw).toLowerCase();
  if (!b) return "";
  for (const [base, variants] of COLOUR_SYNONYMS) {
    if (variants.some((v) => b.includes(v))) return base;
  }
  return "OTHER";
}

/** Stance vocabulary KAMI asked for (build posture, not wheels). */
export const STANCE_TYPES = [
  "LOWERED", "WIDEBODY", "LIFTED", "OFFROAD", "RACE", "DRIFT", "SHOW", "STOCK", "UNKNOWN",
] as const;

/**
 * SUBJECTIVE field. Values: "yes" / "no" / "" (unset or the model hedged).
 * Never gates a link; the inline review lets KAMI flip it.
 */
export function normalizeHdBadge(raw: string): string {
  const b = normalizeName(raw).toLowerCase();
  if (!b) return "";
  if (/\b(no|none|none visible|stock|plain|default|unbranded)\b/.test(b)) return "no";
  if (/\b(yes|hd badge|hd|custom badge|realistic badge)\b/.test(b)) return "yes";
  // Anything else ("subtle", "partially") counts as a yes-flag with detail kept in livery.
  if (b.includes("badge")) return "yes";
  return "";
}

export function normalizeStance(raw: string): string {
  const b = normalizeName(raw);
  if (!b) return "UNKNOWN";
  if (b.includes("WIDEBODY") || b.includes("WIDE BODY")) return "WIDEBODY";
  if (b.includes("OFFROAD") || b.includes("OFF ROAD")) return "OFFROAD";
  if (b.includes("LIFTED") || b.includes("LIFT KIT")) return "LIFTED";
  if (b.includes("RACE") || b.includes("TRACK")) return "RACE";
  if (b.includes("DRIFT") || b.includes("CAMBER")) return "DRIFT";
  if (b.includes("SHOW") || b.includes("STANCED")) return "SHOW";
  if (b.includes("LOWERED") || b.includes("SLAMMED") || b.includes("LOW")) return "LOWERED";
  if (b.includes("STOCK") || b.includes("FACTORY")) return "STOCK";
  return "UNKNOWN";
}

export function splitBrand(model: string): { brand: string; model: string } {
  const parts = normalizeName(model).split(" ").filter(Boolean);
  if (parts.length === 0) return { brand: "", model: "" };
  // Longest-brand-first: "MERCEDES BENZ" before "MERCEDES".
  const KNOWN_BRANDS = [
    "MERCEDES BENZ", "ALFA ROMEO", "ASTON MARTIN", "LAND ROVER", "ROLLS ROYCE",
    "CHRYSLER", "CHEVROLET", "VOLKSWAGEN", "MITSUBISHI", "SUZUKI", "HYUNDAI", "KIA",
    "MAZDA", "NISSAN", "TOYOTA", "SUBARU", "HONDA", "FORD", "DODGE", "JEEP",
    "BMW", "AUDI", "LEXUS", "FERRARI", "LAMBORGHINI", "MASERATI", "PORSCHE",
    "BUGATTI", "KOENIGSEGG", "MCLAREN", "BENTLEY", "CADILLAC", "BUICK",
    "PONTIAC", "FIAT", "PEUGEOT", "RENAULT", "SKODA", "SEAT", "CITROEN",
    "VOLVO", "SAAB", "OPEL", "RENAULT", "MINI", "INFINITI", "ACURA", "TESLA",
  ];
  for (let n = Math.min(3, parts.length); n >= 1; n--) {
    const candidate = parts.slice(0, n).join(" ");
    if (KNOWN_BRANDS.includes(candidate)) {
      return { brand: candidate, model: parts.slice(n).join(" ") };
    }
  }
  return { brand: parts[0], model: parts.slice(1).join(" ") };
}

function hasProtectedTrim(model: string): boolean {
  const tail = normalizeName(model).split(" ").slice(1).join(" ");
  return PROTECTED_TRIMS.some((t) => tail.includes(t));
}

export type LinkInput = {
  imageId: number;
  vehicleName: string;
  bodyType?: string;
};

export type LinkResult = {
  catalogId: number;
  canonicalName: string;
  brand: string;
  model: string;
  bodyType: string;
  created: boolean;
};

/**
 * Resolve a vehicle name to its catalog row, creating the row (or an alias)
 * when it has never been logged. Deterministic: same input, same catalog row.
 */
export async function linkVehicle(db: FleetDb, input: LinkInput): Promise<LinkResult | null> {
  const raw = normalizeName(input.vehicleName);
  if (!raw || raw === "UNKNOWN") return null;
  await ensureCatalogSchema(db);

  const { brand, model } = splitBrand(raw);
  if (!brand) return null;
  const body = normalizeBody(input.bodyType ?? "");

  // 1. same model row (brand + model; body must NOT split one model into two
  //    catalog rows — vision reads COUPE on one image and UNKNOWN on another)
  const exact = await db.execute({
    sql: `SELECT id, canonical_name, body_type FROM fleet_catalog WHERE brand = ?1 AND model = ?2 ORDER BY id LIMIT 1`,
    args: [brand, model],
  });
  if (exact.rows.length > 0) {
    const row = exact.rows[0] as Record<string, unknown>;
    const settledBody = String(row.body_type ?? "");
    if (body && body !== "UNKNOWN" && (settledBody === "" || settledBody === "UNKNOWN")) {
      await db.execute({
        sql: `UPDATE fleet_catalog SET body_type = ?1 WHERE id = ?2`,
        args: [body, Number(row.id)],
      }).catch(() => {});
    }
    return { catalogId: Number(row.id), canonicalName: String(row.canonical_name), brand, model, bodyType: settledBody || body, created: false };
  }

  // 2. alias index — same raw spelling already recorded for this brand
  const alias = await db.execute({
    sql: `SELECT id, canonical_name, brand, model, body_type FROM fleet_catalog
          WHERE (aliases_json LIKE ?1 OR canonical_name = ?2)
            AND brand = ?3 LIMIT 1`,
    args: [`%"${raw.toLowerCase()}"%`, raw, brand],
  });
  if (alias.rows.length > 0) {
    return {
      catalogId: Number(alias.rows[0].id),
      canonicalName: String(alias.rows[0].canonical_name),
      brand,
      model: String(alias.rows[0].model),
      bodyType: String(alias.rows[0].body_type),
      created: false,
    };
  }

  // 3. model-family attach: shorter observed name attaches to the longer one,
  //    unless the extra tokens are a protected distinct trim (Demon is a car,
  //    not a typo of Challenger).
  const family = await db.execute({
    sql: `SELECT id, canonical_name, brand, model, body_type FROM fleet_catalog WHERE brand = ?1 LIMIT 32`,
    args: [brand],
  });
  let attach: { id: number; canonical_name: string; model: string } | null = null;
  for (const row of family.rows) {
    const other = String(row.model);
    if (other === model) continue;
    const longerIsOurs = model.startsWith(other + " ");
    const longerIsTheirs = other.startsWith(model + " ");
    if (!longerIsOurs && !longerIsTheirs) continue;
    const extraTokens = longerIsOurs ? model.slice(other.length).trim() : other.slice(model.length).trim();
    if (PROTECTED_TRIMS.some((t) => extraTokens.includes(t))) continue;
    if (!attach || String(attach.model).length < other.length) {
      attach = { id: Number(row.id), canonical_name: String(row.canonical_name), model: other };
    }
  }
  if (attach) {
    // record this spelling as an alias on the family row (read-merge-write; SQLite has no JSON append)
    const cur = await db.execute({
      sql: `SELECT aliases_json FROM fleet_catalog WHERE id = ?1 LIMIT 1`,
      args: [attach.id],
    });
    let aliases: string[] = [];
    try {
      aliases = JSON.parse(String(cur.rows[0]?.aliases_json ?? "[]")) as string[];
    } catch {
      aliases = [];
    }
    if (!aliases.includes(raw.toLowerCase())) {
      aliases.push(raw.toLowerCase());
      await db.execute({
        sql: `UPDATE fleet_catalog SET aliases_json = ?1 WHERE id = ?2`,
        args: [JSON.stringify(aliases), attach.id],
      }).catch(() => {});
    }
    return {
      catalogId: attach.id,
      canonicalName: attach.canonical_name,
      brand,
      model: attach.model,
      bodyType: body,
      created: false,
    };
  }

  // 4. new catalog entry, seeded with this spelling as its first alias
  const canonical = [brand, model].filter(Boolean).join(" ");
  await db.execute({
    sql: `INSERT INTO fleet_catalog (brand, model, body_type, canonical_name, aliases_json)
          VALUES (?1, ?2, ?3, ?4, ?5)
          ON CONFLICT(brand, model, body_type) DO UPDATE SET canonical_name = excluded.canonical_name`,
    args: [brand, model, body, canonical, JSON.stringify([raw.toLowerCase()])],
  });
  const row = await db.execute({
    sql: `SELECT id FROM fleet_catalog WHERE brand = ?1 AND model = ?2 ORDER BY id LIMIT 1`,
    args: [brand, model],
  });
  const catalogId = Number(row.rows[0]?.id ?? 0);
  return { catalogId, canonicalName: canonical, brand, model, bodyType: body, created: true };
}

/** Persist the structured fields + catalog link for one analysis row. */
export async function writeStructuredAnalysis(
  db: FleetDb,
  imageId: number,
  fields: {
    brand: string;
    bodyType: string;
    colour: string;
    livery: string;
    hdBadge: string;
    stance: string;
    vehicleName: string;
  },
): Promise<LinkResult | null> {
  await ensureCatalogSchema(db);
  const link = await linkVehicle(db, {
    imageId,
    vehicleName: fields.vehicleName,
    bodyType: fields.bodyType,
  });
  const brand = normalizeName(fields.brand) || (link ? link.brand : "");
  await db.execute({
    sql: `UPDATE fleet_image_analyses
          SET brand = ?1, body_type = ?2, colour = ?3, livery = ?4, hd_badge = ?5, stance = ?6, catalog_id = ?7
          WHERE image_id = ?8`,
    args: [
      brand,
      normalizeBody(fields.bodyType),
      normalizeColour(fields.colour),
      fields.livery,
      normalizeHdBadge(fields.hdBadge),
      normalizeStance(fields.stance),
      link ? link.catalogId : null,
      imageId,
    ],
  });
  if (link) {
    await db.execute({
      sql: `UPDATE fleet_catalog SET instance_count = (
              SELECT COUNT(*) FROM fleet_image_analyses WHERE catalog_id = ?1
            ) WHERE id = ?1`,
      args: [link.catalogId],
    });
  }
  return link;
}

/**
 * INLINE REVIEW — KAMI confirms or corrects a Gemini judgement on one image.
 *
 * Only the fields present in `patch` change; an empty patch is a pure
 * "confirm" (the LLM read was right). A new vehicle_name re-links through
 * the deterministic linker, so a correction ("it's a HELLCAT, not a
 * Challenger") re-files both the instance and the catalog row consistently.
 * Ownership is enforced by the CALLER (the API route joins accounts).
 */
export async function reviewAnalysis(
  db: FleetDb,
  imageId: number,
  patch: Partial<{
    vehicleName: string;
    brand: string;
    bodyType: string;
    colour: string;
    livery: string;
    hdBadge: string;
    stance: string;
    catalogId: number | null;
  }>,
): Promise<{ link: LinkResult | null }> {
  await ensureCatalogSchema(db);

  const sets: string[] = [];
  const args: Array<{ type: string; value: string | number | null }> = [];
  const set = (col: string, value: string | number | null): void => {
    args.push({ type: typeof value === "number" ? "integer" : value === null ? "null" : "text", value });
    sets.push(`${col} = ?${args.length}`);
  };

  let link: LinkResult | null = null;
  if (patch.vehicleName !== undefined) {
    link = await linkVehicle(db, { imageId, vehicleName: patch.vehicleName, bodyType: patch.bodyType });
  }
  if (patch.brand !== undefined) set("brand", normalizeName(patch.brand) || (link?.brand ?? ""));
  if (patch.bodyType !== undefined) set("body_type", normalizeBody(patch.bodyType));
  if (patch.colour !== undefined) set("colour", normalizeColour(patch.colour));
  if (patch.livery !== undefined) set("livery", patch.livery);
  if (patch.hdBadge !== undefined) set("hd_badge", normalizeHdBadge(patch.hdBadge));
  if (patch.stance !== undefined) set("stance", normalizeStance(patch.stance));
  if (patch.catalogId !== undefined) set("catalog_id", patch.catalogId);
  if (link) set("catalog_id", link.catalogId);

  if (sets.length === 0) {
    // Pure confirm: no field changed.
    await db.execute({
      sql: `UPDATE fleet_image_analyses SET reviewed = 1, reviewed_at = datetime('now') WHERE image_id = ?1`,
      args: [imageId],
    });
    return { link: null };
  }

  args.push({ type: "integer", value: imageId });
  await db.execute({
    sql: `UPDATE fleet_image_analyses SET ${sets.join(", ")}, reviewed = 1, reviewed_at = datetime('now')
          WHERE image_id = ?${args.length}`,
    args,
  });

  const finalCatalog = patch.catalogId ?? link?.catalogId ?? null;
  if (finalCatalog != null) {
    await db.execute({
      sql: `UPDATE fleet_catalog SET instance_count = (
              SELECT COUNT(*) FROM fleet_image_analyses WHERE catalog_id = ?1
            ) WHERE id = ?1`,
      args: [finalCatalog],
    });
  }
  return { link };
}
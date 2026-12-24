/** Route-level repro for the fleet chat: calls askFleetQuestion directly
 * against the live Turso DB with a real question + filters, so any throw
 * (missing column, bad arg, timeout) surfaces here instead of in the UI.
 * Usage: npx tsx scripts/verify-fleet-ask.mjs "<question>" [filtersJson]
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envFile = fs.readFileSync(path.join(__dirname, "..", ".env.local"), "utf-8");
for (const rawLine of envFile.split(/\r?\n/)) {
  const line = rawLine.trim();
  if (!line || line.startsWith("#") || !line.includes("=")) continue;
  const eq = line.indexOf("=");
  const key = line.slice(0, eq).trim();
  let val = line.slice(eq + 1).trim();
  if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1);
  if (val.startsWith("'") && val.endsWith("'")) val = val.slice(1, -1);
  const urlMatch = val.match(/(?:libsql|https?):\/\/[^\s"'\\]+/);
  process.env[key] = urlMatch ? urlMatch[0] : val.replace(/\\r\\n|\\r|\\n/g, "").replace(/\r|\n/g, "");
}

const question = process.argv[2] ?? "Looking for the Chrysler with the demon mopar";
const filters = process.argv[3] ? JSON.parse(process.argv[3]) : {};

const { getFleetDb } = await import("../src/lib/db-turso.ts");
const { askFleetQuestion } = await import("../src/lib/fleet-image-analysis.ts");

const db = await getFleetDb();
const { ensureCatalogSchema } = await import("../src/lib/fleet-catalog.ts");
await ensureCatalogSchema(db);

const cols = await db.execute({ sql: "PRAGMA table_info(fleet_image_analyses)", args: [] });
console.log("analysis columns:", cols.rows.map((r) => r.name).join(", "));

console.log(`asking: "${question}" filters=${JSON.stringify(filters)}`);
const t0 = Date.now();
try {
  const result = await askFleetQuestion(1, question, filters);
  console.log(`OK in ${Date.now() - t0}ms`);
  console.log("answer:", result.answer);
  console.log("matchedCount:", result.matchedCount);
  for (const m of result.matches) {
    console.log(`  acct ${m.accountId} (${m.email}) ${m.vehicleName} | brand=${m.brand} colour=${m.colour} livery=${m.livery} badge=${m.hdBadge} stance=${m.stance} catalog=${m.catalogId} score-img=${m.evidenceImageId}`);
  }
} catch (err) {
  console.log(`THREW after ${Date.now() - t0}ms:`, err instanceof Error ? err.message : String(err));
}
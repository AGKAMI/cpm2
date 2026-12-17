/** ONE-IMAGE verification of the structured analysis + catalog linking.
 * Usage: npx tsx scripts/verify-structured-analysis.mjs <imageId>
 * Re-runs Gemini over a single already-analyzed image so the structured
 * fields (brand / colour / livery / hd badge / stance) and the deterministic
 * catalog link can be observed end-to-end without a backfill.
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

const imageId = Number(process.argv[2] ?? 870);
const { getFleetDb } = await import("../src/lib/db-turso.ts");
const { analyzeImageBatch } = await import("../src/lib/fleet-image-analysis.ts");

const db = await getFleetDb();

// Apply the catalog schema (idempotent: CREATE IF NOT EXISTS + additive
// ALTERs) before anything selects the structured columns.
const { ensureCatalogSchema } = await import("../src/lib/fleet-catalog.ts");
await ensureCatalogSchema(db);
console.log("catalog schema ensured");

const row = await db.execute({
  sql: `SELECT i.id, i.account_id, a.user_id, i.image_url
        FROM fleet_account_images i JOIN accounts a ON a.id = i.account_id
        WHERE i.id = ?1 LIMIT 1`,
  args: [imageId],
});
if (row.rows.length === 0) {
  console.error(`image ${imageId} not found`);
  process.exit(1);
}
const cells = row.rows[0];
const filename = String(cells.image_url).split("/").pop();
console.log(`re-analyzing image ${imageId} (account ${cells.account_id}, user ${cells.user_id}, file ${filename})`);

const result = await analyzeImageBatch([
  { imageId, accountId: Number(cells.account_id), userId: Number(cells.user_id), filename },
]);
console.log("analyze result:", JSON.stringify(result));

const after = await db.execute({
  sql: `SELECT vehicle_name, brand, body_type, colour, livery, hd_badge, stance,
               catalog_id, reviewed, reviewed_at
        FROM fleet_image_analyses WHERE image_id = ?1`,
  args: [imageId],
});
const cols = after.cols;
const rowObj = after.rows[0];
console.log("row after analysis:");
console.log(cols.map((c) => `  ${c}: ${rowObj[c]}`).join("\n"));
if (rowObj.catalog_id != null) {
  const cat = await db.execute({
    sql: `SELECT id, brand, model, body_type, canonical_name, instance_count FROM fleet_catalog WHERE id = ?1`,
    args: [Number(rowObj.catalog_id)],
  });
  const cc = cat.cols;
  console.log("catalog row:");
  console.log(cc.map((c, i) => `  ${c}: ${cat.rows[0][i]}`).join("\n"));
}
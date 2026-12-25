import * as fs from "fs";
import * as path from "path";
import { getFleetDb } from "@/lib/db-turso";

const envPath = path.join(process.cwd(), ".env.local");
const envText = fs.readFileSync(envPath, "utf-8");
for (const rawLine of envText.split(/\r?\n/)) {
  const line = rawLine.trim();
  const eq = line.indexOf("=");
  if (eq === -1) continue;
  const key = line.slice(0, eq).trim();
  let val = line.slice(eq + 1).trim();
  if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1);
  else if (val.startsWith("'") && val.endsWith("'")) val = val.slice(1, -1);
  const urlMatch = val.match(/(?:libsql|https?):\/\/[^\s"'\\]+/);
  process.env[key] = urlMatch ? urlMatch[0] : val.replace(/\\r\\n|\\r|\\n/g, "").replace(/\r|\n/g, "");
}

const db = await getFleetDb();

// Check what fleet_uploads filenames look like vs image_urls
const sampleUploads = await db.execute({
  sql: `SELECT filename FROM fleet_uploads LIMIT 20`,
  args: [],
});
console.log("Sample fleet_uploads filenames:");
for (const r of sampleUploads.rows) {
  console.log("  ", String(r.filename));
}

// Check image_urls for the UNKNOWN rows
const rows = await db.execute({
  sql: `SELECT an.image_id, i.image_url, an.vehicle_name
  FROM fleet_image_analyses an
  JOIN fleet_account_images i ON i.id = an.image_id
  WHERE an.vehicle_name = 'UNKNOWN' ORDER BY an.image_id LIMIT 10`,
  args: [],
});
console.log("\nSample image_urls from UNKNOWN rows:");
for (const r of rows.rows) {
  const row = r as Record<string, unknown>;
  console.log("  ID:", row.image_id, "| url:", row.image_url);
}

// Try to find if any image_url filename exists in fleet_uploads
const uploadFiles = await db.execute({ sql: `SELECT filename FROM fleet_uploads`, args: [] });
const uploadNames = new Set(uploadFiles.rows.map((r: Record<string, unknown>) => String(r.filename)));

let urlMatches = 0;
let totalUrls = 0;
const urlRows = await db.execute({
  sql: `SELECT i.image_url FROM fleet_account_images i JOIN fleet_image_analyses an ON an.image_id = i.id WHERE an.vehicle_name = 'UNKNOWN'`,
  args: [],
});
for (const r of urlRows.rows) {
  const row = r as Record<string, unknown>;
  const url = String(row.image_url ?? "");
  const fn = url.split("/").pop();
  totalUrls++;
  if (uploadNames.has(fn)) urlMatches++;
}
console.log(`\nURL filename matches in uploads: ${urlMatches}/${totalUrls}`);

// Check what tables exist
const tables = await db.execute({
  sql: `SELECT name FROM sqlite_master WHERE type='table' ORDER BY name`,
  args: [],
});
console.log("\nAll tables:");
for (const r of tables.rows) {
  console.log("  ", String(r.name));
}

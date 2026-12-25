// Diagnostic: find fleet image analyses that need Kermes' vision pass
import * as fs from "fs";
import * as path from "path";
import { getFleetDb } from "@/lib/db-turso";

// Load .env.local carefully (no blind character stripping — see skill pitfall)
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
console.log("TURSO URL loaded:", process.env.TURSO_DATABASE_URL ? "yes" : "no");

const db = await getFleetDb();

// Ensure tables exist (idempotent)
await db.execute({
  sql: `CREATE TABLE IF NOT EXISTS fleet_image_analyses (
  image_id INTEGER PRIMARY KEY, account_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
  vehicle_name TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'done', error TEXT NOT NULL DEFAULT '',
  analyzed_at TEXT NOT NULL DEFAULT (datetime('now')),
  brand TEXT NOT NULL DEFAULT '', body_type TEXT NOT NULL DEFAULT '',
  colour TEXT NOT NULL DEFAULT '', livery TEXT NOT NULL DEFAULT '',
  hd_badge TEXT NOT NULL DEFAULT '', stance TEXT NOT NULL DEFAULT '',
  catalog_id INTEGER, cross_check TEXT NOT NULL DEFAULT '',
  second_opinion_json TEXT NOT NULL DEFAULT '',
  reviewed INTEGER NOT NULL DEFAULT 0, reviewed_at TEXT NOT NULL DEFAULT ''
)`,
  args: [],
});

// 1) error rows
const err = await db.execute({
  sql: `SELECT an.image_id, an.account_id, an.vehicle_name, an.description, an.error, a.email
  FROM fleet_image_analyses an JOIN accounts a ON a.id = an.account_id
  WHERE an.status = 'error'`,
  args: [],
});
console.log("=== ERROR ROWS:", err.rows.length);
for (const r of err.rows) console.log(JSON.stringify(r));

// 2) UNKNOWN vehicle_name
const unk = await db.execute({
  sql: `SELECT an.image_id, an.account_id, an.vehicle_name, an.description, an.brand, an.colour, a.email
  FROM fleet_image_analyses an JOIN accounts a ON a.id = an.account_id
  WHERE an.vehicle_name = 'UNKNOWN' ORDER BY an.image_id LIMIT 40`,
  args: [],
});
console.log("\n=== UNKNOWN (first 40):", unk.rows.length);
for (const r of unk.rows) console.log(JSON.stringify(r));

// 3) MERCEDES branded rows (check for GMC mislabels)
const merc = await db.execute({
  sql: `SELECT an.image_id, an.account_id, an.vehicle_name, an.description, an.brand, an.colour, a.email
  FROM fleet_image_analyses an JOIN accounts a ON a.id = an.account_id
  WHERE an.brand LIKE '%MERCEDES%' OR an.vehicle_name LIKE '%MERCEDES%' OR an.vehicle_name LIKE '%BENZ%'
  ORDER BY an.image_id LIMIT 60`,
  args: [],
});
console.log("\n=== MERCEDES-BRANDED ROWS:", merc.rows.length);
for (const r of merc.rows) console.log(JSON.stringify(r));

// 4) conflict rows
const conf = await db.execute({
  sql: `SELECT an.image_id, an.account_id, an.vehicle_name, an.description, an.brand, an.colour, an.cross_check, a.email
  FROM fleet_image_analyses an JOIN accounts a ON a.id = an.account_id
  WHERE an.cross_check = 'conflict' ORDER BY an.image_id LIMIT 40`,
  args: [],
});
console.log("\n=== CROSS-CHECK CONFLICTS:", conf.rows.length);
for (const r of conf.rows) console.log(JSON.stringify(r));

// 5) total done rows
const total = await db.execute({
  sql: `SELECT COUNT(*) c FROM fleet_image_analyses WHERE status='done'`,
  args: [],
});
console.log("\n=== TOTAL DONE:", total.rows[0]?.c);

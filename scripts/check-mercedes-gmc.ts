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

// All Mercedes-branded rows
const merc = await db.execute({
  sql: `SELECT an.image_id, an.account_id, an.vehicle_name, an.description, an.brand, an.colour, an.cross_check, a.email
  FROM fleet_image_analyses an JOIN accounts a ON a.id = an.account_id
  WHERE an.brand LIKE '%MERCEDES%' OR an.vehicle_name LIKE '%MERCEDES%' OR an.vehicle_name LIKE '%BENZ%'
  ORDER BY an.image_id`,
  args: [],
});
console.log("=== MERCEDES ROWS:", merc.rows.length);
for (const r of merc.rows) {
  const row = r as Record<string, unknown>;
  console.log(row.image_id, "|", row.account_id, "|", row.vehicle_name, "|", row.brand, "|", row.colour, "|", (row.description as string)?.slice(0, 60), "|", row.email);
}

// All GMC-branded rows
const gmc = await db.execute({
  sql: `SELECT an.image_id, an.account_id, an.vehicle_name, an.description, an.brand, an.colour, an.cross_check, a.email
  FROM fleet_image_analyses an JOIN accounts a ON a.id = an.account_id
  WHERE an.brand LIKE '%GMC%' OR an.vehicle_name LIKE '%GMC%'
  ORDER BY an.image_id`,
  args: [],
});
console.log("\n=== GMC ROWS:", gmc.rows.length);
for (const r of gmc.rows) {
  const row = r as Record<string, unknown>;
  console.log(row.image_id, "|", row.account_id, "|", row.vehicle_name, "|", row.brand, "|", row.colour, "|", (row.description as string)?.slice(0, 60), "|", row.email);
}

// Description mentions GMC but brand != GMC (possible mislabel)
const gmcdesc = await db.execute({
  sql: `SELECT an.image_id, an.account_id, an.vehicle_name, an.description, an.brand, an.colour, an.cross_check, a.email
  FROM fleet_image_analyses an JOIN accounts a ON a.id = an.account_id
  WHERE an.description LIKE '%GMC%' AND (an.brand NOT LIKE '%GMC%' OR an.vehicle_name NOT LIKE '%GMC%')
  ORDER BY an.image_id`,
  args: [],
});
console.log("\n=== DESC MENTIONS GMC BUT BRAND != GMC:", gmcdesc.rows.length);
for (const r of gmcdesc.rows) {
  const row = r as Record<string, unknown>;
  console.log(row.image_id, "|", row.account_id, "|", row.vehicle_name, "|", row.brand, "|", row.colour, "|", (row.description as string)?.slice(0, 80), "|", row.email);
}

// Description mentions Mercedes but brand != Mercedes
const mercdesc = await db.execute({
  sql: `SELECT an.image_id, an.account_id, an.vehicle_name, an.description, an.brand, an.colour, an.cross_check, a.email
  FROM fleet_image_analyses an JOIN accounts a ON a.id = an.account_id
  WHERE (an.description LIKE '%MERCEDES%' OR an.description LIKE '%BENZ%') AND (an.brand NOT LIKE '%MERCEDES%' AND an.vehicle_name NOT LIKE '%MERCEDES%' AND an.vehicle_name NOT LIKE '%BENZ%')
  ORDER BY an.image_id`,
  args: [],
});
console.log("\n=== DESC MENTIONS MERCEDES BUT BRAND != MERCEDES:", mercdesc.rows.length);
for (const r of mercdesc.rows) {
  const row = r as Record<string, unknown>;
  console.log(row.image_id, "|", row.account_id, "|", row.vehicle_name, "|", row.brand, "|", row.colour, "|", (row.description as string)?.slice(0, 80), "|", row.email);
}

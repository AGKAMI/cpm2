// Diagnostic 2: scope to KAMI's user_id=1; hunt GMC vs Mercedes mislabels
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

// KAMI's user_id
const user = await db.execute({ sql: `SELECT id, email, telegram_user_id FROM users WHERE telegram_user_id = 7036681178`, args: [] });
console.log("=== KAMI USER:", JSON.stringify(user.rows));

const uid = user.rows[0]?.id ?? 1;

// UNKNOWN rows for KAMI's user
const unk = await db.execute({
  sql: `SELECT an.image_id, an.account_id, an.vehicle_name, an.description, an.brand, an.colour, a.email
  FROM fleet_image_analyses an JOIN accounts a ON a.id = an.account_id
  WHERE an.user_id = ?1 AND an.vehicle_name = 'UNKNOWN' ORDER BY an.image_id`,
  args: [{ type: "integer", value: uid }],
});
console.log("\n=== KAMI UNKNOWN ROWS:", unk.rows.length);
for (const r of unk.rows) console.log(JSON.stringify(r));

// GMC rows for KAMI's user
const gmc = await db.execute({
  sql: `SELECT an.image_id, an.account_id, an.vehicle_name, an.description, an.brand, an.colour, a.email
  FROM fleet_image_analyses an JOIN accounts a ON a.id = an.account_id
  WHERE an.user_id = ?1 AND (an.brand LIKE '%GMC%' OR an.vehicle_name LIKE '%GMC%')
  ORDER BY an.image_id`,
  args: [{ type: "integer", value: uid }],
});
console.log("\n=== KAMI GMC ROWS:", gmc.rows.length);
for (const r of gmc.rows) console.log(JSON.stringify(r));

// Mercedes rows for KAMI's user
const merc = await db.execute({
  sql: `SELECT an.image_id, an.account_id, an.vehicle_name, an.description, an.brand, an.colour, a.email
  FROM fleet_image_analyses an JOIN accounts a ON a.id = an.account_id
  WHERE an.user_id = ?1 AND (an.brand LIKE '%MERCEDES%' OR an.vehicle_name LIKE '%MERCEDES%' OR an.vehicle_name LIKE '%BENZ%' OR an.vehicle_name LIKE '%G WAGON%' OR an.vehicle_name LIKE '%G-WAGON%')
  ORDER BY an.image_id`,
  args: [{ type: "integer", value: uid }],
});
console.log("\n=== KAMI MERCEDES ROWS:", merc.rows.length);
for (const r of merc.rows) console.log(JSON.stringify(r));

// Any description mentioning GMC but brand not GMC (possible mislabel)
const gmcDesc = await db.execute({
  sql: `SELECT an.image_id, an.account_id, an.vehicle_name, an.description, an.brand, an.colour, a.email
  FROM fleet_image_analyses an JOIN accounts a ON a.id = an.account_id
  WHERE an.user_id = ?1 AND an.description LIKE '%GMC%' AND (an.brand NOT LIKE '%GMC%' OR an.vehicle_name NOT LIKE '%GMC%')
  ORDER BY an.image_id`,
  args: [{ type: "integer", value: uid }],
});
console.log("\n=== DESCRIPTION MENTIONS GMC BUT BRAND != GMC:", gmcDesc.rows.length);
for (const r of gmcDesc.rows) console.log(JSON.stringify(r));

// Total analyses for KAMI's user
const total = await db.execute({
  sql: `SELECT COUNT(*) c FROM fleet_image_analyses an JOIN accounts a ON a.id = an.account_id WHERE an.user_id = ?1`,
  args: [{ type: "integer", value: uid }],
});
console.log("\n=== KAMI TOTAL ANALYSES:", total.rows[0]?.c);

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
  process.env[key] = urlMatch ? urlMatch[0] : val.replace(/\\r\\n|\\r|\\n/g, "").replace(/\\r|\\n/g, "");
}

const db = await getFleetDb();
const cols = await db.execute({ sql: "PRAGMA table_info(fleet_uploads)", args: [] });
console.log("FLEET_UPLOADS COLS:", cols.rows.map((c: any) => c.name).join(", "));

const rows = await db.execute({
  sql: `SELECT an.image_id, an.account_id, i.image_url, an.vehicle_name, an.description
        FROM fleet_image_analyses an JOIN fleet_account_images i ON i.id = an.image_id
        WHERE an.vehicle_name = 'UNKNOWN'`,
  args: [],
});
console.log("UNKNOWN count:", rows.rows.length);
for (const r of rows.rows) {
  const row = r as any;
  console.log(JSON.stringify({ image_id: row.image_id, account_id: row.account_id, image_url: row.image_url, vehicle_name: row.vehicle_name }));
}
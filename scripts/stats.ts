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

const q = async (sql: string) => (await db.execute({ sql, args: [] })).rows;
console.log("total:", (await q("SELECT COUNT(*) c FROM fleet_image_analyses"))[0]);
console.log("UNKNOWN:", (await q("SELECT COUNT(*) c FROM fleet_image_analyses WHERE vehicle_name='UNKNOWN'"))[0]);
console.log("no description:", (await q("SELECT COUNT(*) c FROM fleet_image_analyses WHERE description IS NULL OR TRIM(description)=''"))[0]);
console.log("short desc (<40 chars):", (await q("SELECT COUNT(*) c FROM fleet_image_analyses WHERE LENGTH(description) < 40"))[0]);
console.log("no brand:", (await q("SELECT COUNT(*) c FROM fleet_image_analyses WHERE brand IS NULL OR TRIM(brand)='' OR brand='UNKNOWN'"))[0]);
console.log("no catalog link:", (await q("SELECT COUNT(*) c FROM fleet_image_analyses WHERE catalog_id IS NULL"))[0]);
console.log("status error:", (await q("SELECT COUNT(*) c FROM fleet_image_analyses WHERE status='error'"))[0]);
console.log("cross_check conflict:", (await q("SELECT COUNT(*) c FROM fleet_image_analyses WHERE cross_check='conflict'"))[0]);
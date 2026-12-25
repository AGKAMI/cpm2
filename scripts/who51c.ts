import * as fs from "fs";
import * as path from "path";
import { getFleetDb } from "@/lib/db-turso";

const envPath = path.join(process.cwd(), ".env.local");
for (const rawLine of fs.readFileSync(envPath, "utf-8").split(/\r?\n/)) {
  const line = rawLine.trim();
  const eq = line.indexOf("=");
  if (eq === -1) continue;
  const k = line.slice(0, eq).trim();
  let v = line.slice(eq + 1).trim();
  if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
  else if (v.startsWith("'") && v.endsWith("'")) v = v.slice(1, -1);
  const m = v.match(/(?:libsql|https?):\/\/[^\s"'\\]+/);
  process.env[k] = m ? m[0] : v.replace(/\r|\n/g, "");
}
const db = await getFleetDb();
const q = async (sql: string) => (await db.execute({ sql, args: [] })).rows;

console.log("now:", new Date().toISOString());
console.log("total:", (await q("SELECT COUNT(*) c FROM fleet_image_analyses"))[0].c);
console.log("UNKNOWN:", (await q("SELECT COUNT(*) c FROM fleet_image_analyses WHERE vehicle_name='UNKNOWN'"))[0].c);
console.log("UNKNOWN with brand:", (await q("SELECT COUNT(*) c FROM fleet_image_analyses WHERE vehicle_name='UNKNOWN' AND brand IS NOT NULL AND TRIM(brand)!='' AND brand!='UNKNOWN'"))[0].c);
console.log("UNKNOWN no brand:", (await q("SELECT COUNT(*) c FROM fleet_image_analyses WHERE vehicle_name='UNKNOWN' AND (brand IS NULL OR TRIM(brand)='' OR brand='UNKNOWN')"))[0].c);
console.log("sample UNKNOWN no-brand ids:", JSON.stringify((await q("SELECT image_id, account_id, substr(description,1,60) d FROM fleet_image_analyses WHERE vehicle_name='UNKNOWN' AND (brand IS NULL OR TRIM(brand)='' OR brand='UNKNOWN') ORDER BY image_id LIMIT 20"))));
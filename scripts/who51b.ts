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

console.log("total:", JSON.stringify(await q("SELECT COUNT(*) c FROM fleet_image_analyses")));
console.log("UNKNOWN:", JSON.stringify(await q("SELECT COUNT(*) c FROM fleet_image_analyses WHERE vehicle_name='UNKNOWN'")));
console.log("UNKNOWN with brand set:", JSON.stringify(await q("SELECT COUNT(*) c FROM fleet_image_analyses WHERE vehicle_name='UNKNOWN' AND brand IS NOT NULL AND TRIM(brand)!='' AND brand!='UNKNOWN'")));
console.log("UNKNOWN analyzed_at last 2h:", JSON.stringify(await q("SELECT COUNT(*) c FROM fleet_image_analyses WHERE vehicle_name='UNKNOWN' AND analyzed_at > datetime('now','-2 hours')")));
console.log("max analyzed_at:", JSON.stringify(await q("SELECT MAX(analyzed_at) m FROM fleet_image_analyses")));
console.log("recently analyzed (last 10):", JSON.stringify(await q("SELECT image_id, vehicle_name, analyzed_at FROM fleet_image_analyses ORDER BY analyzed_at DESC LIMIT 10")));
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

console.log("--- no brand ---");
console.log(JSON.stringify(await q("SELECT image_id, vehicle_name, brand, colour, description FROM fleet_image_analyses WHERE brand IS NULL OR TRIM(brand)='' OR brand='UNKNOWN'")));
console.log("--- short desc ---");
console.log(JSON.stringify(await q("SELECT image_id, vehicle_name, LENGTH(description) len, description FROM fleet_image_analyses WHERE LENGTH(description)<40")));
console.log("--- no catalog ---");
console.log(JSON.stringify(await q("SELECT image_id, vehicle_name, brand FROM fleet_image_analyses WHERE catalog_id IS NULL")));
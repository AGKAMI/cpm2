import * as fs from "fs";
import * as path from "path";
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
  const urlMatch = val.match(/(?:libsql|https?):\/\//);
  process.env[key] = urlMatch ? val.split(/\s+/)[0] : val.replace(/[\r\n]/g, "");
}
const { getFleetDb } = await import("@/lib/db-turso");
const db = await getFleetDb();
const cols = await db.execute({ sql: "PRAGMA table_info(fleet_image_analyses)" });
console.log("COLUMNS:", JSON.stringify(cols.rows));
const rows = await db.execute({
  sql: `SELECT * FROM fleet_image_analyses WHERE brand = 'UNKNOWN' OR brand IS NULL`,
});
console.log("UNKNOWN ROWS:", JSON.stringify(rows.rows, null, 2));
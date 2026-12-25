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

// Check specific updated rows
const checkIds = [216, 228, 230, 231, 238, 254, 258, 269, 271, 277];
for (const id of checkIds) {
  const r = await db.execute({ sql: "SELECT image_id, vehicle_name, brand, colour, description FROM fleet_image_analyses WHERE image_id = ?", args: [id] });
  const row = r.rows[0];
  console.log(id, "|", row.vehicle_name, "|", row.brand, "|", row.colour, "|", (row.description as string)?.slice(0, 60));
}

// Count remaining UNKNOWN
const unk = await db.execute({ sql: "SELECT COUNT(*) c FROM fleet_image_analyses WHERE vehicle_name = 'UNKNOWN'", args: [] });
console.log("\nSTILL UNKNOWN:", unk.rows[0]?.c);

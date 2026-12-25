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

const total = await db.execute({ sql: "SELECT COUNT(*) c FROM fleet_image_analyses", args: [] });
console.log("TOTAL ANALYSES:", total.rows[0]?.c);

const unk = await db.execute({ sql: "SELECT COUNT(*) c FROM fleet_image_analyses WHERE vehicle_name = 'UNKNOWN'", args: [] });
console.log("STILL UNKNOWN:", unk.rows[0]?.c);

const named = await db.execute({ sql: "SELECT COUNT(*) c FROM fleet_image_analyses WHERE vehicle_name <> 'UNKNOWN' AND vehicle_name <> ''", args: [] });
console.log("NAMED:", named.rows[0]?.c);

const empty = await db.execute({ sql: "SELECT COUNT(*) c FROM fleet_image_analyses WHERE vehicle_name = ''", args: [] });
console.log("EMPTY NAME:", empty.rows[0]?.c);

const error = await db.execute({ sql: "SELECT COUNT(*) c FROM fleet_image_analyses WHERE status = 'error'", args: [] });
console.log("ERROR STATUS:", error.rows[0]?.c);

import * as fs from "fs";
import * as path from "path";
import { getFleetDb } from "@/lib/db-turso";
import { linkVehicle, writeStructuredAnalysis } from "@/lib/fleet-catalog";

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

// 451 — CORRECTION: was mislabeled "white wagon"; actual image is a
// Nissan Skyline GT-R R34 with blue striped 2 Fast 2 Furious livery.
const id = 451;
await writeStructuredAnalysis(db, id, {
  brand: "Nissan",
  bodyType: "COUPE",
  colour: "BLUE",
  livery: "FAST&FURIOUS STRIPED",
  hdBadge: "",
  stance: "STOCK",
  vehicleName: "Nissan Skyline GT-R R34",
}).catch((e) => console.log("structured err", String(e).slice(0, 160)));

const link = await linkVehicle(db, {
  imageId: id,
  vehicleName: "Nissan Skyline GT-R R34",
  bodyType: "COUPE",
}).catch((e) => { console.log("link err", String(e).slice(0, 160)); return null; });
console.log("link:", JSON.stringify(link));

await db.execute({
  sql: `UPDATE fleet_image_analyses
        SET vehicle_name = ?1, description = ?2, status = 'done', error = '', analyzed_at = datetime('now')
        WHERE image_id = ?3`,
  args: [
    "Nissan Skyline GT-R R34",
    "Nissan Skyline GT-R R34, blue striped 2 Fast 2 Furious livery, black multi-spoke wheels, red brake calipers. (Corrected — was mislabeled white wagon.)",
    id,
  ],
});

const chk = await db.execute({ sql: "SELECT image_id, vehicle_name, brand, colour, body_type, livery, catalog_id FROM fleet_image_analyses WHERE image_id = ?1", args: [id] });
console.log("after:", JSON.stringify(chk.rows[0]));
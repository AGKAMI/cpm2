import * as fs from "fs";
import * as path from "path";
import { getFleetDb } from "@/lib/db-turso";
import { linkVehicle, writeStructuredAnalysis } from "@/lib/fleet-catalog";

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

// 1) Brand-only UNKNOWN rows -> vehicle_name = brand (badge close-up convention)
const brandOnly = (await db.execute({
  sql: `SELECT image_id, brand FROM fleet_image_analyses
        WHERE vehicle_name='UNKNOWN' AND brand IS NOT NULL AND TRIM(brand)!='' AND brand!='UNKNOWN'`,
  args: [],
})).rows as any[];
let renamed = 0;
for (const r of brandOnly) {
  const brand = String(r.brand);
  await db.execute({
    sql: `UPDATE fleet_image_analyses SET vehicle_name=?1, analyzed_at=datetime('now') WHERE image_id=?2`,
    args: [`${brand} (badge close-up)`, Number(r.image_id)],
  });
  renamed++;
}
console.log(`brand-only rows renamed to brand: ${renamed}`);

// 2) Re-apply 451 correction (solid direct evidence: Nissan Skyline GT-R R34, blue striped F&F livery)
const id = 451;
await writeStructuredAnalysis(db, id, {
  brand: "Nissan", bodyType: "COUPE", colour: "BLUE",
  livery: "FAST&FURIOUS STRIPED", hdBadge: "", stance: "STOCK",
  vehicleName: "Nissan Skyline GT-R R34",
}).catch(() => {});
await linkVehicle(db, { imageId: id, vehicleName: "Nissan Skyline GT-R R34", bodyType: "COUPE" }).catch(() => {});
await db.execute({
  sql: `UPDATE fleet_image_analyses
        SET vehicle_name='Nissan Skyline GT-R R34', description=?1, brand='NISSAN', colour='BLUE',
            body_type='COUPE', livery='FAST&FURIOUS STRIPED', status='done', error='', analyzed_at=datetime('now')
        WHERE image_id=?2`,
  args: ["Nissan Skyline GT-R R34, blue striped 2 Fast 2 Furious livery, black multi-spoke wheels, red brake calipers. (Corrected — was mislabeled white wagon.)", id],
});

// 3) Read back
const q = async (sql: string) => (await db.execute({ sql, args: [] })).rows;
console.log("UNKNOWN now:", (await q("SELECT COUNT(*) c FROM fleet_image_analyses WHERE vehicle_name='UNKNOWN'"))[0].c);
console.log("451:", JSON.stringify(await q("SELECT image_id, vehicle_name, brand, colour, body_type, livery, catalog_id FROM fleet_image_analyses WHERE image_id=451")));
console.log("remaining UNKNOWN ids:", JSON.stringify((await q("SELECT image_id, brand, description FROM fleet_image_analyses WHERE vehicle_name='UNKNOWN' ORDER BY image_id")).map((r: any) => ({ id: r.image_id, brand: r.brand, d: String(r.description).slice(0, 50) }))));
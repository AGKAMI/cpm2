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

const updates = [
  { id: 420, brand: "VOLKSWAGEN", colour: "BLACK", description: "Black front grille close-up: horizontal chrome slats, detailed reflective Volkswagen emblem centered right. Only upper fascia/grille visible." },
  { id: 424, brand: "BMW", colour: "BLUE", description: "Dark blue screen (likely CPM menu): BMW roundel emblem centered. No vehicle body, wheels, or model details visible." },
  { id: 437, brand: "BMW", colour: "GREY", description: "Metallic grey hood close-up: circular BMW logo badge lower right. No other panels, wheels, or distinguishing features visible." },
  { id: 442, brand: "NISSAN", colour: "BLUE", description: "No vehicle: circular badge with stylized \"Z\" (Nissan Nismo) on solid blue surface. Back-arrow UI top-left." },
  { id: 451, brand: "", colour: "WHITE", description: "Dark building exterior (corrugated siding, door). Only partial roof/side windows of white vehicle at bottom edge. No readable vehicle details." },
  { id: 464, brand: "", colour: "BLACK", description: "Black hood close-up: large white \"1926 MOPAR BRT\" decal with graphic below. Small chrome emblem left side. Model not identifiable." },
];

for (const u of updates) {
  await db.execute({
    sql: `UPDATE fleet_image_analyses SET brand = ?1, colour = ?2, description = ?3, analyzed_at = datetime('now') WHERE image_id = ?4`,
    args: [u.brand, u.colour, u.description, u.id],
  });
  console.log("Updated", u.id);
}
console.log("Batch 6 done");

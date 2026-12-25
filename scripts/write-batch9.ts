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
  { id: 601, brand: "", colour: "BLACK", description: "Front wheel/side skirt close-up: yellow brake calipers behind dark multi-spoke alloys. Large white \"JERICHO DARK KNIGHT\" decal on side panel above carbon fibre trim. Flared wheel arch suggests widebody." },
  { id: 602, brand: "", colour: "BLACK", description: "Dark vehicle surface close-up: white Batman bat-symbol decal and partial shield emblem below. No full car, wheels, or model text visible." },
  { id: 605, brand: "ALFA ROMEO", colour: "BLACK", description: "Dark carbon-fibre panel close-up: Alfa Romeo-style shield badge bottom-right. Blue back-arrow UI top-left. No full vehicle body or model name visible." },
  { id: 619, brand: "", colour: "GOLD", description: "Convertible sports car: custom beige/black Gucci-style interlocking G wrap with central green/red stripe down hood. Two characters seated inside. At event with blue SUBUWU banners." },
  { id: 628, brand: "HONDA", colour: "WHITE", description: "Glossy white panel close-up: red Honda emblem badge. No full body, wheels, or stance visible." },
];

for (const u of updates) {
  await db.execute({
    sql: `UPDATE fleet_image_analyses SET brand = ?1, colour = ?2, description = ?3, analyzed_at = datetime('now') WHERE image_id = ?4`,
    args: [u.brand, u.colour, u.description, u.id],
  });
  console.log("Updated", u.id);
}
console.log("Batch 9 done");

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
  { id: 552, brand: "TOYOTA", colour: "GREY", description: "Grey vehicle panel close-up: chrome Toyota emblem. No model or context visible." },
  { id: 559, brand: "BMW", colour: "BLACK", description: "Black hood close-up: BMW roundel emblem. No other identifying features visible." },
  { id: 571, brand: "HONDA", colour: "BLACK", description: "Black hood close-up: red Honda emblem on right, partial headlight assembly on left. No model visible." },
  { id: 582, brand: "", colour: "WHITE", description: "White hood close-up: black air vent, red engine cover with visible \"HEMI\" badge. No full vehicle exterior or model badging visible." },
  { id: 600, brand: "", colour: "GREY", description: "Rear quarter panel of dark grey sports coupe: driver visible through window, white indistinct decal on rear trunk. No manufacturer badges or model text readable." },
];

for (const u of updates) {
  await db.execute({
    sql: `UPDATE fleet_image_analyses SET brand = ?1, colour = ?2, description = ?3, analyzed_at = datetime('now') WHERE image_id = ?4`,
    args: [u.brand, u.colour, u.description, u.id],
  });
  console.log("Updated", u.id);
}
console.log("Batch 8 done");

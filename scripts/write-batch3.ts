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
  { id: 298, brand: "TOYOTA", colour: "BLACK", description: "Dark low-visibility rear detail: chrome Toyota emblem lower right, red taillight strip far left. No model or identifying features readable." },
  { id: 299, brand: "", colour: "RED", description: "Front fender/hood area of red sports coupe: custom shield decal with white animal head on fender, orange industrial fan near cowl, large drilled brake rotor, aftermarket wheel at bottom." },
  { id: 320, brand: "MITSUBISHI", colour: "GREY", description: "Dark grey hood close-up: custom 3D Mitsubishi badge (blue/red diamonds) centered, partial headlight left. No model text or body profile visible." },
  { id: 321, brand: "TOYOTA", colour: "BLACK", description: "Vehicle hood close-up: Toyota emblem only. Insufficient detail for model or body type." },
  { id: 327, brand: "", colour: "BLACK", description: "Rear quarter panel close-up: custom \"HERITAGE EDITION\" badge with orange circular logo lower right, polished silver trim strip horizontal. Make/model not identifiable." },
  { id: 329, brand: "", colour: "BLACK", description: "Front fascia close-up: custom gold emblem with Illuminati pyramid/eye on grille, split kidney grille partially visible bottom. Blue back-arrow UI top-left." },
];

for (const u of updates) {
  await db.execute({
    sql: `UPDATE fleet_image_analyses SET brand = ?1, colour = ?2, description = ?3, analyzed_at = datetime('now') WHERE image_id = ?4`,
    args: [u.brand, u.colour, u.description, u.id],
  });
  console.log("Updated", u.id);
}
console.log("Batch 3 done");

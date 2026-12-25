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
  { id: 216, brand: "OPEL", colour: "BLACK", description: "Close-up of rear trunk lid: chrome Opel lightning-bolt badge centered. No model badging, wheels, or body visible." },
  { id: 228, brand: "MERCEDES", colour: "SILVER", description: "Close-up of trunk lid: chrome Mercedes-Benz three-pointed star emblem. No model badging or body shape visible." },
  { id: 230, brand: "FERRARI", colour: "ORANGE", description: "Extreme close-up: rectangular Ferrari badge decal with \"LIMITED\" text and separate \"T\" letter. No car body visible." },
  { id: 231, brand: "FERRARI", colour: "ORANGE", description: "Close-up of fender/side panel: shield-shaped Ferrari prancing horse badge with \"LIMITED\" text. Glossy orange paint, body-colour mirror." },
  { id: 238, brand: "HONDA", colour: "WHITE", description: "Close-up of front bumper/lower fascia: chrome Honda H emblem with environmental reflections. Only partial headlight visible." },
  { id: 254, brand: "MERCEDES", colour: "BLACK", description: "Close-up of dark panel: badge reading \"MERCEDEZ BENZ\" (misspelled) with three-pointed star, vertical cyan light above. No body panels visible." },
  { id: 258, brand: "BMW", colour: "BLACK", description: "Close-up of dark surface: glowing blue BMW M emblem. No other vehicle details visible." },
];

for (const u of updates) {
  await db.execute({
    sql: `UPDATE fleet_image_analyses SET brand = ?1, colour = ?2, description = ?3, analyzed_at = datetime('now') WHERE image_id = ?4`,
    args: [u.brand, u.colour, u.description, u.id],
  });
  console.log("Updated", u.id);
}
console.log("Batch 1 done");

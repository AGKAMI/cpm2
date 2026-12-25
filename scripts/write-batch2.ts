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
  { id: 269, brand: "", colour: "GREY", description: "Close-up of hood: large black supercharger intake scoop with vertical \"MAGNUSON\" lettering. Metallic light grey/blue-grey paint. No badges or body lines visible." },
  { id: 271, brand: "HONDA", colour: "BLACK", description: "Close-up of black hood/cowl: chrome Honda H badge. Blue back-arrow UI element top-left. No model badging or full car visible." },
  { id: 277, brand: "CHEVROLET", colour: "GREY", description: "Front grille close-up: black mesh, glowing blue LED strip left, custom Chevrolet bowtie emblem with sunset photo on right. Only small grey bodywork visible." },
  { id: 281, brand: "TOYOTA", colour: "BLACK", description: "Close-up of black hood: large chrome Toyota emblem centered. Two horizontal vents near windshield base. No model or body type visible." },
  { id: 289, brand: "BMW", colour: "BLACK", description: "Rear trunk area close-up: custom circular badge with galaxy/nebula design and \"BMW\" text (realistic aftermarket render). Game currency UI top of screen." },
  { id: 296, brand: "", colour: "BLACK", description: "Extreme close-up: Porsche crest badge on dark grey background. Likely CPM UI element — no vehicle body visible." },
];

for (const u of updates) {
  await db.execute({
    sql: `UPDATE fleet_image_analyses SET brand = ?1, colour = ?2, description = ?3, analyzed_at = datetime('now') WHERE image_id = ?4`,
    args: [u.brand, u.colour, u.description, u.id],
  });
  console.log("Updated", u.id);
}
console.log("Batch 2 done");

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
  { id: 465, brand: "NISSAN", colour: "BROWN", description: "Dark brown hood close-up: circular chrome badge with stylized \"Z\" (Nissan). No full vehicle, nameplate, or model visible." },
  { id: 499, brand: "TOYOTA", colour: "RED", description: "Red hood close-up: Toyota emblem. Blue back-arrow UI top-left. No body style, wheels, or model badging visible." },
  { id: 502, brand: "MITSUBISHI", colour: "SILVER", description: "Silver trunk lid close-up: Mitsubishi logo. No full vehicle or model name visible." },
  { id: 545, brand: "", colour: "WHITE", description: "Rear of white vehicle (likely van) in indoor garage: large custom green alien face decal on rear windshield. No badges or model name readable." },
  { id: 547, brand: "", colour: "WHITE", description: "White hood close-up: black coffin-shaped emblem with bull head inside. No full vehicle, nameplate, or readable text visible." },
  { id: 549, brand: "FERRARI", colour: "BLACK", description: "Nearly black image: small Ferrari prancing horse logo right side on dark surface. No car body, wheels, or stance visible." },
];

for (const u of updates) {
  await db.execute({
    sql: `UPDATE fleet_image_analyses SET brand = ?1, colour = ?2, description = ?3, analyzed_at = datetime('now') WHERE image_id = ?4`,
    args: [u.brand, u.colour, u.description, u.id],
  });
  console.log("Updated", u.id);
}
console.log("Batch 7 done");

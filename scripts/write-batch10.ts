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
  { id: 635, brand: "ALFA ROMEO", colour: "BLACK", description: "Dark carbon-fibre panel close-up: Alfa Romeo-style shield badge bottom-right, blue back-arrow UI top-left. No full vehicle body or model name visible." },
  { id: 643, brand: "ALFA ROMEO", colour: "BLACK", description: "Dark carbon-fibre panel close-up: Alfa Romeo-style shield badge bottom-right, blue back-arrow UI top-left. No full vehicle body or model name visible." },
  { id: 646, brand: "", colour: "UNKNOWN", description: "Close-up/partial view — insufficient detail for make/model." },
  { id: 652, brand: "", colour: "UNKNOWN", description: "Close-up/partial view — insufficient detail for make/model." },
  { id: 656, brand: "", colour: "UNKNOWN", description: "Close-up/partial view — insufficient detail for make/model." },
  { id: 660, brand: "VOLKSWAGEN", colour: "BLACK", description: "Black front grille close-up: horizontal chrome slats, detailed reflective Volkswagen emblem centered right. Only upper fascia/grille visible." },
];

for (const u of updates) {
  await db.execute({
    sql: `UPDATE fleet_image_analyses SET brand = ?1, colour = ?2, description = ?3, analyzed_at = datetime('now') WHERE image_id = ?4`,
    args: [u.brand, u.colour, u.description, u.id],
  });
  console.log("Updated", u.id);
}
console.log("Batch 10 done");

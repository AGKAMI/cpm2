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
  { id: 666, brand: "", colour: "UNKNOWN", description: "Close-up/partial view — insufficient detail for make/model." },
  { id: 671, brand: "BMW", colour: "GREY", description: "Close-up: BMW roundel emblem on grey panel. No full vehicle or model visible." },
  { id: 676, brand: "", colour: "UNKNOWN", description: "Close-up/partial view — insufficient detail for make/model." },
  { id: 689, brand: "MITSUBISHI", colour: "GREY", description: "Close-up: Mitsubishi three-diamond badge on grey panel. No full vehicle or model visible." },
  { id: 692, brand: "", colour: "UNKNOWN", description: "Close-up/partial view — insufficient detail for make/model." },
  { id: 704, brand: "", colour: "UNKNOWN", description: "Close-up/partial view — insufficient detail for make/model." },
];

for (const u of updates) {
  await db.execute({
    sql: `UPDATE fleet_image_analyses SET brand = ?1, colour = ?2, description = ?3, analyzed_at = datetime('now') WHERE image_id = ?4`,
    args: [u.brand, u.colour, u.description, u.id],
  });
  console.log("Updated", u.id);
}
console.log("Batch 11 done");

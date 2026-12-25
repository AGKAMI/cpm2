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
  { id: 393, brand: "TOYOTA", colour: "RED", description: "Car hood close-up: red lower section, black carbon-fibre upper section. Circular Toyota emblem on right. No full profile visible." },
  { id: 399, brand: "MERCEDES", colour: "WHITE", description: "Rear trunk lid close-up: white paint, Mercedes-Benz star emblem with gold detailing on right. Glossy reflection. No model badging or body panels visible." },
  { id: 410, brand: "", colour: "GREY", description: "Dark grey panel (trunk/hood): circular chrome skull emblem right, mirrored \"WINCAMIG\" text bottom-left. Blue back-arrow UI top-left. No manufacturer badge visible." },
  { id: 411, brand: "MITSUBISHI", colour: "BLACK", description: "Dark trunk/hood surface: Mitsubishi three-diamond emblem. Blue nav-arrow UI top-left. No full vehicle or model visible." },
  { id: 412, brand: "TOYOTA", colour: "ORANGE", description: "Orange hood close-up: chrome Toyota emblem. No other badging, lights, or body panels visible." },
  { id: 416, brand: "NISSAN", colour: "WHITE", description: "Glossy white panel (trunk/hood): chrome Nissan emblem with blue-green gradient background. Horizontal body line. No wheels, model badges, or modifications visible." },
];

for (const u of updates) {
  await db.execute({
    sql: `UPDATE fleet_image_analyses SET brand = ?1, colour = ?2, description = ?3, analyzed_at = datetime('now') WHERE image_id = ?4`,
    args: [u.brand, u.colour, u.description, u.id],
  });
  console.log("Updated", u.id);
}
console.log("Batch 5 done");

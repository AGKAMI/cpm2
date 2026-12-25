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
  { id: 334, brand: "", colour: "BLACK", description: "Extreme close-up: blurred circular emblem on dark panel, partial headlight assembly. Blue back-arrow UI top-left. No readable text or model identifiable." },
  { id: 335, brand: "", colour: "BLACK", description: "Black screen: blue back-arrow UI top-left, small circular anime avatar icon bottom-right. No vehicle visible." },
  { id: 347, brand: "NISSAN", colour: "BLACK", description: "Extreme close-up: dark panel with chrome circular badge (stylized \"Z\" - likely Nissan Nismo). Blue back-arrow UI top-left." },
  { id: 361, brand: "FERRARI", colour: "BLACK", description: "Extreme close-up: dark glossy panel, blurry white emblem resembling prancing horse (likely Ferrari badge). No model or full car visible." },
  { id: 362, brand: "", colour: "BLACK", description: "Dark CPM menu screen: back-arrow top-left, faint Batman bat-symbol and shield icon lower-right. No vehicle shown." },
  { id: 375, brand: "HONDA", colour: "ORANGE", description: "Metallic orange hood close-up: square chrome Honda badge. Glossy reflections from strip lighting. No other panels, wheels, or stance visible." },
];

for (const u of updates) {
  await db.execute({
    sql: `UPDATE fleet_image_analyses SET brand = ?1, colour = ?2, description = ?3, analyzed_at = datetime('now') WHERE image_id = ?4`,
    args: [u.brand, u.colour, u.description, u.id],
  });
  console.log("Updated", u.id);
}
console.log("Batch 4 done");

import * as fs from "fs";
import * as path from "path";
import { getFleetDb } from "@/lib/db-turso";

const envPath = path.join(process.cwd(), ".env.local");
for (const rawLine of fs.readFileSync(envPath, "utf-8").split(/\r?\n/)) {
  const line = rawLine.trim();
  const eq = line.indexOf("=");
  if (eq === -1) continue;
  const k = line.slice(0, eq).trim();
  let v = line.slice(eq + 1).trim();
  if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
  else if (v.startsWith("'") && v.endsWith("'")) v = v.slice(1, -1);
  const m = v.match(/(?:libsql|https?):\/\/[^\s"'\\]+/);
  process.env[k] = m ? m[0] : v.replace(/\r|\n/g, "");
}
const db = await getFleetDb();

const ids = (process.argv[2] || "").split(",").filter(Boolean).map(Number);
const PROMPT = `Vehicle close-up / badge / emblem / detail shot. Read the emblem or visible body carefully.
- If the BRAND logo is readable, put the brand (e.g. Porsche, BMW, Ferrari, Mercedes-Benz, Mitsubishi, Skoda, Dacia, Cadillac, Audi, Aston Martin, Ford, Toyota, Honda, Fiat).
- If the full model is visible, put model.
Reply JSON only: {"brand":"...","model":"...","colour":"...","note":"one line"}
If nothing readable, brand:"UNKNOWN".`;

async function analyze(b64: string, mime: string) {
  const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${process.env.GEMINI_API_KEY}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contents: [{ parts: [{ text: PROMPT }, { inline_data: { mime_type: mime, data: b64 } }] }] }),
  });
  if (!resp.ok) return null;
  const d: any = await resp.json();
  const txt = (d.candidates?.[0]?.content?.parts?.[0]?.text ?? "").replace(/```json|```/g, "").trim();
  try { return JSON.parse(txt); } catch { return null; }
}

for (const id of ids) {
  const ir = await db.execute({ sql: "SELECT image_url FROM fleet_account_images WHERE id = ?1", args: [id] });
  const url = String((ir.rows[0] as any)?.image_url ?? "");
  const filename = url.split("/").pop() ?? "";
  let u: any = (await db.execute({ sql: "SELECT content_type, data_base64 FROM fleet_uploads WHERE filename = ?1 LIMIT 1", args: [filename] })).rows[0];
  if (!u?.data_base64) {
    const stem = filename.split(".")[0] ?? "";
    u = (await db.execute({ sql: "SELECT content_type, data_base64 FROM fleet_uploads WHERE filename LIKE ?1 LIMIT 1", args: [`${stem}%`] })).rows[0];
  }
  if (!u?.data_base64) { console.log(id, "NO IMAGE"); continue; }
  const p = await analyze(String(u.data_base64), String(u.content_type || "image/jpeg"));
  if (!p) { console.log(id, "GEMINI FAIL"); continue; }
  const brand = p.brand && p.brand !== "UNKNOWN" ? String(p.brand).toUpperCase() : "UNKNOWN";
  const model = p.model && p.model !== "UNKNOWN" ? String(p.model) : "";
  const colour = p.colour ? String(p.colour).toUpperCase() : "UNKNOWN";
  const note = String(p.note ?? "");
  const vehicleName = model || (brand !== "UNKNOWN" ? `${brand} (badge close-up)` : "UNKNOWN");
  await db.execute({
    sql: `UPDATE fleet_image_analyses SET brand=?1, colour=?2, vehicle_name=?3, description=?4, status='done', error='', analyzed_at=datetime('now') WHERE image_id=?5`,
    args: [brand, colour, vehicleName, note, id],
  });
  console.log(`${id}: brand=${brand} model=${model || "-"} -> ${vehicleName} | ${note.slice(0, 60)}`);
}

const rem = (await db.execute({ sql: "SELECT image_id, brand, description FROM fleet_image_analyses WHERE vehicle_name='UNKNOWN' ORDER BY image_id", args: [] })).rows as any[];
console.log(`\nREMAINING UNKNOWN: ${rem.length}`);
for (const r of rem) console.log(`  ${r.image_id} brand=${r.brand} | ${String(r.description).slice(0, 60)}`);
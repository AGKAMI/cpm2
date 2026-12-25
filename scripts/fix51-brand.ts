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

const rows = (await db.execute({
  sql: `SELECT an.image_id, i.image_url FROM fleet_image_analyses an
        JOIN fleet_account_images i ON i.id = an.image_id
        WHERE an.vehicle_name='UNKNOWN' ORDER BY an.image_id`,
  args: [],
})).rows as any[];

const PROMPT = `This is a vehicle close-up / badge / emblem / detail shot. Read the emblem or visible body carefully.
- If the BRAND logo is readable, put the brand (e.g. Porsche, BMW, Ferrari, Mercedes-Benz, Mitsubishi, Skoda, Dacia, Cadillac, Audi, Aston Martin).
- If the full model is visible, put model e.g. "Porsche 911", "BMW M3".
- Colour if obvious.
Reply JSON only: {"brand":"...","model":"...","colour":"...","note":"one line on what is shown"}
If literally nothing readable, use brand:"UNKNOWN".`;

async function analyze(b64: string, mime: string) {
  const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${process.env.GEMINI_API_KEY}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contents: [{ parts: [{ text: PROMPT }, { inline_data: { mime_type: mime, data: b64 } }] }] }),
  });
  if (!resp.ok) return null;
  const d: any = await resp.json();
  const txt = d.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
  const clean = txt.replace(/```json|```/g, "").trim();
  try { return JSON.parse(clean); } catch { return null; }
}

let fixed = 0, still = 0;
for (const r of rows) {
  const id = Number(r.image_id);
  const url = String(r.image_url);
  const filename = url.split("/").pop() ?? "";
  const ur = await db.execute({ sql: "SELECT content_type, data_base64 FROM fleet_uploads WHERE filename = ?1 LIMIT 1", args: [filename] });
  let u: any = ur.rows[0];
  if (!u?.data_base64) {
    const stem = filename.split(".")[0] ?? "";
    u = (await db.execute({ sql: "SELECT content_type, data_base64 FROM fleet_uploads WHERE filename LIKE ?1 LIMIT 1", args: [`${stem}%`] })).rows[0];
  }
  if (!u?.data_base64) { console.log(id, "NO IMAGE"); continue; }
  const parsed = await analyze(String(u.data_base64), String(u.content_type || "image/jpeg"));
  if (!parsed) { console.log(id, "GEMINI FAIL"); continue; }
  const brand = (parsed.brand && parsed.brand !== "UNKNOWN") ? String(parsed.brand).toUpperCase() : "UNKNOWN";
  const model = parsed.model && parsed.model !== "UNKNOWN" ? String(parsed.model) : "";
  const colour = parsed.colour ? String(parsed.colour).toUpperCase() : "UNKNOWN";
  const note = String(parsed.note ?? "");
  const vehicleName = model || "UNKNOWN";
  await db.execute({
    sql: `UPDATE fleet_image_analyses
          SET brand=?1, colour=?2, vehicle_name=?3, description=?4, status='done', error='', analyzed_at=datetime('now')
          WHERE image_id=?5`,
    args: [brand, colour, vehicleName, note, id],
  });
  if (model) fixed++; else still++;
  console.log(`${id}: brand=${brand} model=${model || "-"} | ${note.slice(0, 70)}`);
}
console.log(`\nDONE. named(model)=${fixed} still-unknown(brand-only or unreadable)=${still} of ${rows.length}`);
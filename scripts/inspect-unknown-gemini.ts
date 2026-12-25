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
  process.env[key] = urlMatch ? urlMatch[0] : val.replace(/\\r\\n|\\r|\\n/g, "").replace(/\\r|\\n/g, "");
}

const ids = (process.argv[2] || "").split(",").filter(Boolean).map(Number);
const db = await getFleetDb();
for (const id of ids) {
  const ir = await db.execute({ sql: "SELECT image_url FROM fleet_account_images WHERE id = ?1", args: [id] });
  const url = String((ir.rows[0] as any)?.image_url ?? "");
  const filename = url.split("/").pop() ?? "";
  const ur = await db.execute({ sql: "SELECT filename, content_type, data_base64 FROM fleet_uploads WHERE filename = ?1 LIMIT 1", args: [filename] });
  let row: any = ur.rows[0];
  if (!row?.data_base64) {
    const stem = filename.split(".")[0] ?? "";
    const ur2 = await db.execute({ sql: "SELECT filename, content_type, data_base64 FROM fleet_uploads WHERE filename LIKE ?1 LIMIT 1", args: [`${stem}%`] });
    row = ur2.rows[0] ? { ...ur2.rows[0], image_url: url } : null;
  } else {
    row = { ...row, image_url: url };
  }
  if (!row) { console.log(id, "NO UPLOAD", url); continue; }
  const b64 = String(row.data_base64);
  const mime = String(row.content_type || "image/jpeg");
  const prompt = process.argv[3] || "Describe this image precisely. If it is a vehicle badge/emblem/logo/UI close-up that is too dark or blurry to identify, say 'EMBLEM/LOGO UNREADABLE'. If it shows a full or partial vehicle, name make, model, colour and any livery. One short paragraph.";
  const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${process.env.GEMINI_API_KEY}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: mime, data: b64 } }] }] }),
  });
  if (!resp.ok) { console.log(id, "ERR", resp.status, (await resp.text()).slice(0, 200)); continue; }
  const d: any = await resp.json();
  console.log(`\n=== ${id} (${row.filename}) ===\n` + (d.candidates?.[0]?.content?.parts?.[0]?.text ?? "").trim());
}
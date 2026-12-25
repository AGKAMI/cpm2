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
const WORK = path.join(process.cwd(), "cr-mcp-work", "vision-pass");
fs.mkdirSync(WORK, { recursive: true });

const rows = await db.execute({
  sql: `SELECT an.image_id, i.image_url, an.vehicle_name, an.description, an.brand, an.colour, a.email
  FROM fleet_image_analyses an
  JOIN fleet_account_images i ON i.id = an.image_id
  JOIN accounts a ON a.id = an.account_id
  WHERE an.vehicle_name = 'UNKNOWN' ORDER BY an.image_id`,
  args: [],
});

const already = new Set(fs.readdirSync(WORK).map(f => {
  const m = f.match(/^(\d+)_/);
  return m ? Number(m[1]) : null;
}).filter(Boolean));

let extracted = 0;
for (const r of rows.rows) {
  const row = r as Record<string, unknown>;
  const id = Number(row.image_id);
  if (already.has(id)) continue;
  const imageUrl = String(row.image_url ?? "");
  const email = String(row.email ?? "");

  // Try to find matching upload by filename
  const candidates: string[] = [];
  // Try direct filename from URL
  const fn = imageUrl.split("/").pop();
  if (fn) candidates.push(fn);
  // Try UUID pattern in URL
  const uuidMatch = imageUrl.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  if (uuidMatch) candidates.push(uuidMatch[0] + ".jpg", uuidMatch[0] + ".png");

  let upload: { buffer: Buffer; contentType: string } | null = null;
  let realFilename = "";
  for (const c of candidates) {
    const hit = await db.execute({ sql: `SELECT filename FROM fleet_uploads WHERE filename = ?1 LIMIT 1`, args: [c] });
    if (hit.rows.length > 0) {
      realFilename = String(hit.rows[0][0]);
      upload = await getFleetUpload(realFilename);
      break;
    }
  }

  if (!upload) {
    console.log(`SKIP ${id}: no upload match for url=${imageUrl}`);
    continue;
  }

  const outPath = path.join(WORK, `${id}_${realFilename}`);
  fs.writeFileSync(outPath, upload.buffer);
  extracted++;
  console.log(`Extracted ${id}: ${realFilename}`);
}

console.log("\nTotal extracted this run:", extracted);

import * as fs from "fs";
import * as path from "path";
import { getFleetDb } from "@/lib/db-turso";
import { getFleetUpload } from "@/lib/fleet-uploads";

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
const WORK = path.join(process.cwd(), "cr-mcp-work", "vision-all");
fs.mkdirSync(WORK, { recursive: true });

// Get ALL analyses with image URLs
const rows = await db.execute({
  sql: `SELECT an.image_id, i.image_url, an.vehicle_name, an.description, an.brand, an.colour, a.email
  FROM fleet_image_analyses an
  JOIN fleet_account_images i ON i.id = an.image_id
  JOIN accounts a ON a.id = an.account_id
  ORDER BY an.image_id`,
  args: [],
});

console.log("Total rows:", rows.rows.length);

const already = new Set(fs.readdirSync(WORK).map(f => {
  const m = f.match(/^(\d+)_/);
  return m ? Number(m[1]) : null;
}).filter(Boolean));

let extracted = 0;
let skipped = 0;
for (const r of rows.rows) {
  const row = r as Record<string, unknown>;
  const id = Number(row.image_id);
  if (already.has(id)) { skipped++; continue; }
  const imageUrl = String(row.image_url ?? "");
  const fn = imageUrl.split("/").pop();
  if (!fn) { skipped++; continue; }

  let upload: { buffer: Buffer; contentType: string } | null = null;
  let realFilename = "";
  
  // Try direct filename
  const hit = await db.execute({ sql: `SELECT filename FROM fleet_uploads WHERE filename = ?1 LIMIT 1`, args: [fn] });
  if (hit.rows.length > 0) {
    realFilename = String(hit.rows[0][0]);
    upload = await getFleetUpload(realFilename);
  }

  if (!upload) {
    // Try UUID pattern
    const uuidMatch = imageUrl.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    if (uuidMatch) {
      for (const ext of [".jpg", ".png", ".jpeg", ".webp"]) {
        const cand = uuidMatch[0] + ext;
        const hit2 = await db.execute({ sql: `SELECT filename FROM fleet_uploads WHERE filename = ?1 LIMIT 1`, args: [cand] });
        if (hit2.rows.length > 0) {
          realFilename = String(hit2.rows[0][0]);
          upload = await getFleetUpload(realFilename);
          break;
        }
      }
    }
  }

  if (!upload) {
    console.log(`SKIP ${id}: no upload for url=${imageUrl}`);
    skipped++;
    continue;
  }

  const outPath = path.join(WORK, `${id}_${realFilename}`);
  fs.writeFileSync(outPath, upload.buffer);
  extracted++;
}

console.log(`\nExtracted: ${extracted}, Skipped: ${skipped}, Already on disk: ${already.size}`);

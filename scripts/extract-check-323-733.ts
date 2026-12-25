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
const WORK = path.join(process.cwd(), "cr-mcp-work", "vision-pass");
fs.mkdirSync(WORK, { recursive: true });

const ids = [323, 733];

for (const id of ids) {
  const rows = await db.execute({
    sql: `SELECT an.image_id, i.image_url, an.vehicle_name, an.description, an.brand, an.colour, a.email
    FROM fleet_image_analyses an
    JOIN fleet_account_images i ON i.id = an.image_id
    JOIN accounts a ON a.id = an.account_id
    WHERE an.image_id = ?`,
    args: [id],
  });

  const row = rows.rows[0] as Record<string, unknown>;
  const imageUrl = String(row.image_url ?? "");
  const uuidMatch = imageUrl.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);

  let upload = null;
  let realFilename = "";

  if (uuidMatch) {
    const hit = await db.execute({
      sql: `SELECT filename FROM fleet_uploads WHERE filename LIKE ?1 LIMIT 1`,
      args: [`${uuidMatch[0]}%`],
    });
    if (hit.rows.length > 0) {
      realFilename = String(hit.rows[0][0]);
      upload = await getFleetUpload(realFilename);
    }
  }

  if (!upload) {
    console.log(`SKIP ${id}: no upload found for url=${imageUrl}`);
    continue;
  }

  const outPath = path.join(WORK, `${id}_${realFilename}`);
  fs.writeFileSync(outPath, upload.buffer);
  console.log(`Extracted ${id}: ${realFilename} -> ${outPath}`);
  console.log(`  Current: vehicle_name=${row.vehicle_name} | brand=${row.brand} | colour=${row.colour}`);
  console.log(`  Description: ${(row.description as string)?.slice(0, 200)}`);
}

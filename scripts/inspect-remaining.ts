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

const rows = await db.execute({
  sql: `SELECT an.image_id, i.image_url, an.vehicle_name, an.description, an.brand, an.colour, a.email
  FROM fleet_image_analyses an
  JOIN fleet_account_images i ON i.id = an.image_id
  JOIN accounts a ON a.id = an.account_id
  WHERE an.vehicle_name = 'UNKNOWN' ORDER BY an.image_id`,
  args: [],
});

const already = new Set(fs.readdirSync(path.join(process.cwd(), "cr-mcp-work", "vision-pass")).map(f => {
  const m = f.match(/^(\d+)_/);
  return m ? Number(m[1]) : null;
}).filter(Boolean));

const remaining = rows.rows.filter((r: Record<string, unknown>) => !already.has(Number(r.image_id)));
console.log("Remaining count:", remaining.length);

for (const r of remaining.slice(0, 10)) {
  const row = r as Record<string, unknown>;
  console.log("ID:", row.image_id);
  console.log("  image_url:", row.image_url);
  console.log("  email:", row.email);
  console.log("  brand:", row.brand, "| colour:", row.colour);
}

// Check if any fleet_uploads filenames match patterns in remaining image_urls
const uploadFiles = await db.execute({ sql: `SELECT filename FROM fleet_uploads LIMIT 500`, args: [] });
const uploadNames = new Set(uploadFiles.rows.map((r: Record<string, unknown>) => String(r.filename)));

console.log("\nTotal uploads in DB:", uploadFiles.rows.length);

let matches = 0;
for (const r of remaining) {
  const row = r as Record<string, unknown>;
  const imageUrl = String(row.image_url ?? "");
  const uuidMatch = imageUrl.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  if (uuidMatch) {
    const jpg = uuidMatch[0] + ".jpg";
    const png = uuidMatch[0] + ".png";
    if (uploadNames.has(jpg) || uploadNames.has(png)) {
      matches++;
      console.log(`MATCH ${row.image_id}: ${jpg}`);
    }
  }
}
console.log(`\nUUID matches in uploads: ${matches}/${remaining.length}`);

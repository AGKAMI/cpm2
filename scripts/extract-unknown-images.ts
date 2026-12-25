// Extract UNKNOWN analysis images from fleet_uploads to cr-mcp-work for vision pass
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

// Get UNKNOWN rows with image filenames
const rows = await db.execute({
  sql: `SELECT an.image_id, an.account_id, i.image_url, an.vehicle_name, an.description, an.brand, an.colour, a.email
  FROM fleet_image_analyses an
  JOIN fleet_account_images i ON i.id = an.image_id
  JOIN accounts a ON a.id = an.account_id
  WHERE an.vehicle_name = 'UNKNOWN' ORDER BY an.image_id`,
  args: [],
});

console.log("UNKNOWN rows:", rows.rows.length);

const extracted: Array<{ imageId: number; accountId: number; filePath: string; filename: string; current: { vehicleName: string; description: string; brand: string; colour: string; email: string } }> = [];

for (const r of rows.rows) {
  const row = r as Record<string, unknown>;
  const imageId = Number(row.image_id);
  const accountId = Number(row.account_id);
  const imageUrl = String(row.image_url ?? "");
  const filename = imageUrl.split("/").pop() ?? `image_${imageId}`;
  const email = String(row.email ?? "");

  let upload = await getFleetUpload(filename);
  if (!upload) {
    const stem = filename.split(".")[0];
    if (stem) {
      const hit = await db.execute({
        sql: `SELECT filename FROM fleet_uploads WHERE filename LIKE ?1 LIMIT 1`,
        args: [`${stem}%`],
      });
      const real = hit.rows[0] ? String(hit.rows[0][0]) : "";
      if (real) {
        upload = await getFleetUpload(real);
      }
    }
  }

  if (!upload) {
    console.log(`SKIP ${imageId}: bytes missing for ${filename}`);
    continue;
  }

  const outPath = path.join(WORK, `${imageId}_${filename}`);
  fs.writeFileSync(outPath, upload.buffer);

  extracted.push({
    imageId,
    accountId,
    filePath: outPath,
    filename,
    current: {
      vehicleName: String(row.vehicle_name ?? ""),
      description: String(row.description ?? ""),
      brand: String(row.brand ?? ""),
      colour: String(row.colour ?? ""),
      email,
    },
  });
}

console.log("Extracted:", extracted.length, "images to", WORK);
for (const e of extracted) {
  console.log(`${e.imageId} | ${e.filename} | ${e.current.brand} | ${e.current.colour} | "${e.current.vehicleName}" | ${e.email}`);
}

// Write a manifest for the vision pass
fs.writeFileSync(
  path.join(WORK, "manifest.json"),
  JSON.stringify(extracted, null, 2)
);
console.log("\nManifest written.");

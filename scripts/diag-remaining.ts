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

const done = new Set([
  216,228,230,231,238,254,258,269,271,277,281,289,296,298,299,320,321,327,329,
  334,335,347,361,362,375,393,399,410,411,412,416,420,424,437,442,451,464,
  465,499,502,545,547,549,552,559,571,582,600,601,602,605,619,628,
  635,643,646,652,656,660,666,671,676,689,692,704
]);

const WORK = path.join(process.cwd(), "cr-mcp-work", "vision-pass");
const files = new Set(fs.readdirSync(WORK).filter(f => f.endsWith(".jpg") || f.endsWith(".png")));

// Find remaining UNKNOWN rows that have files on disk
const rows = await db.execute({
  sql: `SELECT an.image_id, i.image_url, an.vehicle_name, an.description, an.brand, an.colour, a.email
  FROM fleet_image_analyses an
  JOIN fleet_account_images i ON i.id = an.image_id
  JOIN accounts a ON a.id = an.account_id
  WHERE an.vehicle_name = 'UNKNOWN' ORDER BY an.image_id`,
  args: [],
});

const remaining: Array<{imageId: number; imageUrl: string; vehicleName: string; description: string; brand: string; colour: string; email: string; filePath: string | null}> = [];
for (const r of rows.rows) {
  const row = r as Record<string, unknown>;
  const id = Number(row.image_id);
  if (done.has(id)) continue;
  const imageUrl = String(row.image_url ?? "");
  const filename = imageUrl.split("/").pop() ?? "";
  const filePath = files.has(filename) ? path.join(WORK, filename) : null;
  remaining.push({
    imageId: id,
    imageUrl,
    vehicleName: String(row.vehicle_name ?? ""),
    description: String(row.description ?? ""),
    brand: String(row.brand ?? ""),
    colour: String(row.colour ?? ""),
    email: String(row.email ?? ""),
    filePath,
  });
}

console.log("REMAINING UNKNOWN:", remaining.length);
for (const r of remaining) {
  console.log(r.imageId, "|", r.filePath ? "DISK" : "NO-DISK", "|", r.brand, "|", r.colour, "|", r.email);
}
// Write a next-batch manifest (first 6 with files on disk)
const nextBatch = remaining.filter(r => r.filePath).slice(0, 6);
fs.writeFileSync(path.join(WORK, "next-batch.json"), JSON.stringify(nextBatch, null, 2));
console.log("\nNext batch:", nextBatch.map(r => r.imageId));

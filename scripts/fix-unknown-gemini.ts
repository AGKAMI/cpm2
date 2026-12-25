import * as fs from "fs";
import * as path from "path";
import { getFleetDb } from "@/lib/db-turso";
import { analyzeImageBatch } from "@/lib/fleet-image-analysis";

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

// Force the Gemini-only path: hide the broken NVIDIA key so analyzeImageBatch
// skips nemotron and uses the Gemini batched path (structured writes + catalog link).
delete process.env.NVIDIA_API_KEY;

const mode = process.argv[2] || "unknown";
const db = await getFleetDb();

let sql: string;
let args: any[] = [];
if (mode === "unknown") {
  sql = `SELECT i.id, i.account_id, a.user_id, i.image_url
         FROM fleet_account_images i
         JOIN accounts a ON a.id = i.account_id
         JOIN fleet_image_analyses an ON an.image_id = i.id
         WHERE an.vehicle_name = 'UNKNOWN'
         ORDER BY i.id ASC`;
} else {
  sql = `SELECT i.id, i.account_id, a.user_id, i.image_url
         FROM fleet_account_images i
         JOIN accounts a ON a.id = i.account_id
         ORDER BY i.id ASC`;
}
const res = await db.execute({ sql, args });
const rows = res.rows as any[];

// dedupe by image id, keep filename from image_url
const seen = new Set<number>();
const imgs: { imageId: number; accountId: number; userId: number; filename: string }[] = [];
for (const r of rows) {
  const imageId = Number(r.id);
  if (seen.has(imageId)) continue;
  seen.add(imageId);
  const filename = String(r.image_url).split("/").pop() ?? "";
  imgs.push({ imageId, accountId: Number(r.account_id), userId: Number(r.user_id), filename });
}
console.log(`Mode=${mode} target rows=${imgs.length}`);

const BATCH = 6;
let total = 0, failed = 0;
for (let i = 0; i < imgs.length; i += BATCH) {
  const batch = imgs.slice(i, i + BATCH);
  const t0 = Date.now();
  try {
    const r = await analyzeImageBatch(batch);
    total += r.analyzed;
    failed += r.failed;
    const errs = r.errors?.slice(0, 3) ?? [];
    console.log(`batch ${i / BATCH + 1}: +${r.analyzed} fail=${r.failed} (${Date.now() - t0}ms) ${errs.map((e: string) => e.slice(0, 80)).join(" | ")}`);
  } catch (e) {
    failed += batch.length;
    console.log(`batch ${i / BATCH + 1}: THREW ${String(e).slice(0, 120)}`);
  }
}
console.log(`DONE analyzed=${total} failed=${failed} of ${imgs.length}`);
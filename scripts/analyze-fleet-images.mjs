/**
 * Backfill: Gemini name + description for every existing account image.
 *
 * Resumable - images already analyzed (or marked error) are skipped, so
 * re-running after a failure continues where it stopped. Batches of 6 images
 * per Gemini call stays inside the free-tier daily cap.
 *
 * Usage (from project root):
 *   npx tsx scripts/analyze-fleet-images.mjs [--max-batches 200] [--user 1]
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// --- env loader (skill rules: protocol-regex for URL keys, no blind strip) ---
const envFile = fs.readFileSync(path.join(__dirname, "..", ".env.local"), "utf-8");
for (const rawLine of envFile.split(/\r?\n/)) {
  const line = rawLine.trim();
  if (!line || line.startsWith("#") || !line.includes("=")) continue;
  const eq = line.indexOf("=");
  const key = line.slice(0, eq).trim();
  let val = line.slice(eq + 1).trim();
  if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1);
  if (val.startsWith("'") && val.endsWith("'")) val = val.slice(1, -1);
  const urlMatch = val.match(/(?:libsql|https?):\/\/[^\s"'\\]+/);
  process.env[key] = urlMatch ? urlMatch[0] : val.replace(/\\r\\n|\\r|\\n/g, "").replace(/\r|\n/g, "");
}
if (!process.env.GEMINI_API_KEY) {
  console.error("GEMINI_API_KEY missing in .env.local - aborting.");
  process.exit(1);
}

const argv = process.argv.slice(2);
function arg(name, fallback) {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
}
const MAX_BATCHES = Number(arg("max-batches", 200));

const { getFleetDb } = await import("../src/lib/db-turso.ts");
const { analyzeUserImages } = await import("../src/lib/fleet-image-analysis.ts");

// resolve the owner user id: --user flag, else the owner telegram id
const db = await getFleetDb();
let userId = Number(arg("user", 0));
if (!userId) {
  const owner = await db.execute({
    sql: `SELECT id FROM users WHERE telegram_user_id = 7036681178 OR email = ?1 LIMIT 1`,
    args: [process.env.STORE_OWNER_EMAIL ?? process.env.CONSOLE_OWNER_EMAIL ?? ""],
  });
  if (owner.rows.length === 0) {
    console.error("owner user not found - pass --user <id> explicitly");
    process.exit(1);
  }
  userId = Number(owner.rows[0].id);
}
console.log(`analyzing images for user ${userId} (max ${MAX_BATCHES} batches)...`);

let analyzed = 0;
let failed = 0;
let zeroRuns = 0;
for (let i = 1; i <= MAX_BATCHES; i++) {
  // Turso connections flake transiently (known) - retry the batch once
  // before counting it as a failure.
  let r;
  try {
    r = await analyzeUserImages(userId, 1);
  } catch (err) {
    console.log(`batch ${i}: transient error (${String(err).slice(0, 80)}) - retrying in 5s`);
    await new Promise((res) => setTimeout(res, 5000));
    try {
      r = await analyzeUserImages(userId, 1);
    } catch (err2) {
      console.log(`batch ${i}: retry failed (${String(err2).slice(0, 80)}) - waiting 15s`);
      await new Promise((res) => setTimeout(res, 15000));
      continue;
    }
  }
  if (r.analyzed === 0 && r.failed === 0) {
    console.log(`batch ${i}: nothing left unanalyzed - done`);
    break;
  }
  analyzed += r.analyzed;
  failed += r.failed;
  console.log(`batch ${i}: +${r.analyzed} analyzed, ${r.failed} failed${r.errors.length ? ` | ${r.errors[0].slice(0, 120)}` : ""}`);
  if (r.analyzed === 0 && r.failed > 0) {
    zeroRuns++;
    if (zeroRuns >= 3) {
      console.error("3 consecutive zero-progress batches - stopping (re-run to retry)");
      break;
    }
  } else {
    zeroRuns = 0;
  }
  await new Promise((res) => setTimeout(res, 1200)); // gentle pacing under rate limits
}
console.log(`TOTAL: ${analyzed} analyzed, ${failed} failed`);
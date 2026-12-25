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
const db = await getFleetDb();

// 442 — Nissan Z wheel emblem is readable; set brand, keep vehicle UNKNOWN (model not readable)
await db.execute({
  sql: `UPDATE fleet_image_analyses SET brand = 'NISSAN', description = ?1, status='done'
        WHERE image_id = 442`,
  args: ["Nissan Z-style wheel emblem close-up, dark blue background; model not readable. (Emblem close-up — brand only.)"],
});

// 361 / 362 / 619 — legitimately not nameable from the frame; ensure reason is explicit in description
await db.execute({
  sql: `UPDATE fleet_image_analyses SET description = ?1 WHERE image_id = 361`,
  args: ["UNKNOWN (bird decal emblem close-up — vehicle not readable)"],
});
await db.execute({
  sql: `UPDATE fleet_image_analyses SET description = ?1 WHERE image_id = 362`,
  args: ["UNKNOWN (Batman logo decal close-up — vehicle not readable)"],
});
await db.execute({
  sql: `UPDATE fleet_image_analyses SET description = ?1 WHERE image_id = 619`,
  args: ["Beige convertible with Gucci-style monogram livery, two male occupants, Subuwu banners; model not readable (livery-only close-up)."],
});

const r = await db.execute({ sql: "SELECT image_id, vehicle_name, brand, colour, body_type, livery, description FROM fleet_image_analyses WHERE vehicle_name='UNKNOWN' ORDER BY image_id", args: [] });
console.log("Remaining UNKNOWN:", r.rows.length);
for (const x of r.rows) console.log(JSON.stringify(x));
const tot = await db.execute({ sql: "SELECT COUNT(*) c FROM fleet_image_analyses", args: [] });
console.log("total rows:", (tot.rows[0] as any).c);
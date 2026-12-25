import * as fs from "fs";
import * as path from "path";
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
  const urlMatch = val.match(/(?:libsql|https?):\/\//);
  process.env[key] = urlMatch ? val.split(/\s+/)[0] : val.replace(/[\r\n]/g, "");
}
const { getFleetDb } = await import("@/lib/db-turso");
const db = await getFleetDb();
const rows = await db.execute({
  sql: `SELECT image_id, brand, colour, description, filename FROM fleet_image_analyses WHERE brand = 'UNKNOWN' OR brand IS NULL`,
});
console.log(JSON.stringify(rows.rows, null, 2));
const root = "C:/Users/ojuni/Documents/GAMES/cpm2";
const walk = (dir: string, out: string[] = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
};
const all = walk(path.join(root, "cr-mcp-work"));
console.log("FILES in cr-mcp-work:", all.length);
const byId = new Map<string, string>();
for (const f of all) {
  const m = f.match(/(\d+)_([0-9a-f-]{36})\.jpe?g$/i);
  if (m) byId.set(m[1] + "_" + m[2].toLowerCase(), f);
}
for (const r of rows.rows as any[]) {
  const key = String(r.image_id) + "_" + String(r.filename || "").toLowerCase();
  console.log("ID", r.image_id, "filename:", r.filename, "disk:", byId.has(key) ? "YES" : "NO");
}
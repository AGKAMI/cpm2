// Boot BOTH schema paths (store + fleet) against the production DB.
import fs from "fs";
for (const raw of fs.readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const line = raw.trim(); const i = line.indexOf("=");
  if (i < 0 || line.startsWith("#")) continue;
  let v = line.slice(i + 1).trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  process.env[line.slice(0, i).trim()] = v;
}
try {
  const { getStoreDb } = await import("../src/lib/store-db.ts");
  const db = await getStoreDb();
  const r = await db.execute({ sql: "SELECT COUNT(*) c FROM vanta_products", args: [] });
  console.log("store boot OK, products:", r.rows[0].c);
} catch (e) { console.log("store boot THREW:", String(e).slice(0, 300)); }
try {
  const { createTursoClient } = await import("../src/lib/db-turso.ts");
  const f = await createTursoClient();
  const u = await f.execute({ sql: "SELECT COUNT(*) c FROM users", args: [] });
  console.log("fleet boot OK, users:", u.rows[0].c);
} catch (e) { console.log("fleet boot THREW:", String(e).slice(0, 300)); }
try {
  const { checkDurableRateLimit } = await import("../src/lib/rate-limit.ts");
  const limited = await checkDurableRateLimit("probe:boot", 5, 60_000);
  console.log("rate-limit boot OK (limited=" + limited + ")");
} catch (e) { console.log("rate-limit boot THREW:", String(e).slice(0, 300)); }

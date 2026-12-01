import fs from "fs";
function loadEnv(p) {
  const out = {};
  for (const raw of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const i = raw.indexOf("="); if (i < 0 || raw.startsWith("#")) continue;
    let v = raw.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[raw.slice(0, i).trim()] = v;
  }
  return out;
}
const vercel = loadEnv("cache/scratch/vercel-prod.env");
const local = loadEnv(".env.local");
for (const [name, env] of [["vercel", vercel], ["local", local]]) {
  const t = env.TELEGRAM_BOT_TOKEN;
  if (!t) { console.log(name, "MISSING"); continue; }
  const res = await fetch(`https://api.telegram.org/bot${t}/getMe`).then(r => r.json());
  console.log(name, "len=" + t.length, "shape=" + t.slice(0, 8) + "…" + t.slice(-4), "getMe:", res.ok ? "OK @" + res.result.username : "FAIL " + res.description);
}

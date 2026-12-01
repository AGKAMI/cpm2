import fs from "fs";
function loadEnv(p) {
  const out = {};
  for (const raw of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const i = raw.indexOf("="); if (i < 0 || raw.startsWith("#")) continue;
    let v = raw.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"'))) v = v.slice(1, -1);
    out[raw.slice(0, i).trim()] = v;
  }
  return out;
}
const v = loadEnv("cache/scratch/vercel-prod.env");
const bad = Object.entries(v).filter(([, val]) => typeof val === "string" && val.length > 2 && val.endsWith("\r\n")).map(([k]) => k);
console.log(bad.length ? "LITERAL \r\n IN VALUE: " + bad.join(", ") : "clean");

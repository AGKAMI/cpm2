// Build a REAL Telegram-signed initData (same HMAC scheme Telegram uses) and
// check the production profile route resolves it — exercises the cleaned bot
// token + the signed-initData-only profile change together.
import fs from "fs";
import crypto from "node:crypto";
for (const raw of fs.readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const line = raw.trim(); const i = line.indexOf("=");
  if (i < 0 || line.startsWith("#")) continue;
  process.env[line.slice(0, i).trim()] = line.slice(i + 1).trim();
}
const token = process.env.TELEGRAM_BOT_TOKEN;
const user = JSON.stringify({ id: 7036681178, first_name: "AG", username: "AG_KAMI" });
const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), query_id: "AAF", user });
const secret = crypto.createHmac("sha256", "WebAppData").update(token).digest();
const check = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
const hash = crypto.createHmac("sha256", secret).update(check).digest("hex");
params.set("hash", hash);
const initData = params.toString();
const res = await fetch("https://cpm2-bay.vercel.app/api/store/profile", { headers: { "X-Telegram-Init-Data": initData } });
const text = await res.text();
console.log("valid initData ->", res.status, "|", text.slice(0, 180).replace(/\s+/g, " "));
const tampered = initData.replace(hash.slice(0, 8), "deadbeef");
const bad = await fetch("https://cpm2-bay.vercel.app/api/store/profile", { headers: { "X-Telegram-Init-Data": tampered } });
console.log("tampered initData ->", bad.status, "(want 401)");

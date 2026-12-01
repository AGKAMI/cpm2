// Reproduce the profile route's GET end-to-end locally (quote-stripping env).
import fs from "fs";
import crypto from "node:crypto";
for (const raw of fs.readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const line = raw.trim(); const i = line.indexOf("=");
  if (i < 0 || line.startsWith("#")) continue;
  let v = line.slice(i + 1).trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  process.env[line.slice(0, i).trim()] = v;
}
const token = process.env.TELEGRAM_BOT_TOKEN;
const user = JSON.stringify({ id: 7036681178, first_name: "AG", username: "AG_KAMI" });
const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), query_id: "AAF", user });
const secret = crypto.createHmac("sha256", "WebAppData").update(token).digest();
const check = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
const hash = crypto.createHmac("sha256", secret).update(check).digest("hex");
params.set("hash", hash);
const initData = params.toString();

const mod = await import("../src/app/api/store/profile/route.ts");
const req = new Request("https://x/api/store/profile", { headers: { "X-Telegram-Init-Data": initData } });
try {
  const res = await mod.GET(req);
  const text = await res.text();
  console.log("GET ->", res.status, "|", text.slice(0, 220).replace(/\s+/g, " "));
} catch (e) {
  console.log("GET THREW:", String(e).slice(0, 400));
}

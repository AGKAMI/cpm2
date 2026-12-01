// Isolate: valid-signed initData for an UNLINKED telegram id (DB path with no customer)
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
function makeInitData(id) {
  const user = JSON.stringify({ id, first_name: "T", username: "t" });
  const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), query_id: "AAF", user });
  const secret = crypto.createHmac("sha256", "WebAppData").update(token).digest();
  const check = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const hash = crypto.createHmac("sha256", secret).update(check).digest("hex");
  params.set("hash", hash);
  return params.toString();
}
for (const id of [7036681178, 999000111]) {
  const r = await fetch("https://cpm2-bay.vercel.app/api/store/profile", { headers: { "X-Telegram-Init-Data": makeInitData(id) } });
  console.log("id", id, "->", r.status);
}

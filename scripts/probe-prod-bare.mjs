// What does prod's profile route do with NO identity at all?
const res = await fetch("https://cpm2-bay.vercel.app/api/store/profile");
console.log("bare GET ->", res.status, "|", (await res.text()).slice(0, 150).replace(/\s+/g, " "));
const bad = await fetch("https://cpm2-bay.vercel.app/api/store/profile", { headers: { "X-Telegram-Init-Data": "user=%7B%22id%22%3A1%7D&auth_date=1&hash=zzz" } });
console.log("junk initData ->", bad.status);

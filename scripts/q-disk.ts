import * as fs from "fs";
import * as path from "path";
const root = "C:/Users/ojuni/Documents/GAMES/cpm2";
const walk = (dir: string, out: string[] = []): string[] => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
};
const all = walk(path.join(root, "cr-mcp-work"));
console.log("FILES in cr-mcp-work:", all.length);
const ids = new Set<string>();
for (const f of all) {
  const m = f.match(/(\d+)_[0-9a-f-]{36}\.jpe?g$/i);
  if (m) ids.add(m[1]);
}
for (const want of ["908", "1143"]) {
  console.log("image_id", want, "on disk:", ids.has(want) ? "YES" : "NO");
}
const example = all.find(f => f.match(/_([0-9a-f-]{36})\.jpe?g$/i));
console.log("SAMPLE FILENAME:", example);
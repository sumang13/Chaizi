import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const cache = path.join(root, "build", "cache");
const out = path.join(root, "web", "data", "ids.js");
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.mkdirSync(cache, { recursive: true });

const sources = [
  ["https://fastly.jsdelivr.net/gh/cjkvi/cjkvi-ids@master/ids.txt", "ids.txt"],
  ["https://fastly.jsdelivr.net/gh/cjkvi/cjkvi-ids@master/ids-ext-cdef.txt", "ids-ext-cdef.txt"],
];

for (const [url, name] of sources) {
  const dest = path.join(cache, name);
  if (fs.existsSync(dest) && fs.statSync(dest).size > 1000) continue;
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + " -> " + r.status);
  fs.writeFileSync(dest, Buffer.from(await r.arrayBuffer()));
  console.log("downloaded", name);
}

const data = new Map();
let multiAlt = 0;
for (const [, name] of sources) {
  const txt = fs.readFileSync(path.join(cache, name), "utf8");
  for (const line of txt.split("\n")) {
    const parts = line.replace("\r", "").split("\t");
    if (parts.length < 3) continue;
    if (!parts[0].startsWith("U+")) continue;
    const ch = parts[1];
    if (!ch) continue;
    const alts = parts.slice(2).map(function (s) { return s.replace(/\[[^\]]*\]/g, "").trim(); }).filter(Boolean);
    if (!alts.length) continue;
    if (alts.length > 1) multiAlt++;
    const prev = data.get(ch);
    if (prev) { for (const a of alts) if (prev.indexOf(a) < 0) prev.push(a); }
    else data.set(ch, alts);
  }
}
const obj = {};
for (const [k, v] of data) obj[k] = v.join("\t");
if (multiAlt === 0) throw new Error("IDS 源没有任何多拆法，解析规则可能失效");
fs.writeFileSync(out, "window.IDS_DATA=" + JSON.stringify(obj) + ";\n", "utf8");
console.log("entries:", data.size, "multi-alt chars:", multiAlt, "bytes:", fs.statSync(out).size);

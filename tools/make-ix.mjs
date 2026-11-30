import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const vendor = path.join(root, "vendor", "ixdata.json");
const cache = path.join(root, "build", "cache");
const out = path.join(root, "web", "data", "ix.js");
const url = "https://www.flypy.cc/ix/ixdata.json";

let source = vendor;
if (!fs.existsSync(vendor)) {
  // 仓库里没有时才联网获取（一般不会走到这里）
  fs.mkdirSync(cache, { recursive: true });
  const dest = path.join(cache, "ixdata.json");
  if (!fs.existsSync(dest)) {
    const r = await fetch(url, { headers: { "user-agent": "Mozilla/5.0" } });
    if (!r.ok) throw new Error(url + " -> " + r.status);
    fs.writeFileSync(dest, Buffer.from(await r.arrayBuffer()));
    console.log("downloaded ixdata.json");
  }
  source = dest;
}

const data = JSON.parse(fs.readFileSync(source, "utf8"));
fs.writeFileSync(out, "window.IX_DATA=" + JSON.stringify(data) + ";\n", "utf8");
console.log("ix entries:", Object.keys(data).length, "source:", path.relative(root, source), "bytes:", fs.statSync(out).size);

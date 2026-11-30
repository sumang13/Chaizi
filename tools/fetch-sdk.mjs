import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const cache = path.join(root, "build", "cache");
const ver = "1.0.2651.64";
const dest = path.join(cache, "webview2.nupkg");
fs.mkdirSync(cache, { recursive: true });
if (fs.existsSync(dest) && fs.statSync(dest).size > 1000000) {
  console.log("sdk cached");
  process.exit(0);
}
const url = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/" + ver + "/microsoft.web.webview2." + ver + ".nupkg";
const r = await fetch(url);
if (!r.ok) throw new Error(url + " -> " + r.status);
fs.writeFileSync(dest, Buffer.from(await r.arrayBuffer()));
console.log("downloaded sdk " + ver);

import fs from "node:fs";
import path from "node:path";

// vendor/*.tsv -> web/data/{bs,py,norm}.js
//
// 数据以「TSV 字符串」形式内嵌：比对象字面量小 ~30%，解析方式见 core.js 的 parseTsv。
// 任何校验失败都直接退出，避免把坏数据打进包。

const root = path.resolve(import.meta.dirname, "..");
const vendor = path.join(root, "vendor");
const outDir = path.join(root, "web", "data");

function read(name) {
  const p = path.join(vendor, name);
  if (!fs.existsSync(p)) throw new Error("缺少 " + name + "（先运行 tools/extract-hanzi.py）");
  return fs.readFileSync(p, "utf8").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
}

function rows(txt) {
  return txt.split("\n").filter((l) => l && !l.startsWith("#"));
}

function check(cond, msg) {
  if (!cond) throw new Error("校验失败: " + msg);
}

// ---------- 笔顺 ----------
const bsRows = rows(read("bs.tsv"));
check(bsRows.length > 50000, "bs 行数 " + bsRows.length);
const bsMap = {};
for (const line of bsRows) {
  const i = line.indexOf("\t");
  check(i > 0, "bs 行格式: " + line.slice(0, 20));
  const ch = line.slice(0, i);
  const code = line.slice(i + 1);
  check(Array.from(ch).length === 1, "bs 键不是单字: " + JSON.stringify(ch));
  check(/^[1-5]+$/.test(code), "bs 编号非法: " + ch + " " + code);
  bsMap[ch] = code;
}
const totalChars = rows(read("bs_total.txt")).join("");
check(Array.from(totalChars).length === 538, "bs_total 应 538，实际 " + Array.from(totalChars).length);
check(Array.from(totalChars).every((c) => !bsMap[c]), "bs_total 应只含无直接笔顺的合成字");

// ---------- 拼音 ----------
const pyRows = rows(read("py.tsv"));
check(pyRows.length > 40000, "py 行数 " + pyRows.length);
const pyMap = {};
for (const line of pyRows) {
  const i = line.indexOf("\t");
  check(i > 0, "py 行格式: " + line.slice(0, 20));
  const ch = line.slice(0, i);
  const read2 = line.slice(i + 1);
  check(Array.from(ch).length === 1, "py 键不是单字");
  check(read2.length > 0, "py 读音为空: " + ch);
  pyMap[ch] = read2;
}

// ---------- 规范字表 ----------
const normTxt = read("norm.tsv");
const li = normTxt.indexOf("#levels\n");
const gi = normTxt.indexOf("#groups\n");
check(li >= 0 && gi > li, "norm 缺 section");
const levels = normTxt.slice(li + 8, gi).split("\n").filter(Boolean);
check(levels.length === 3, "norm levels 应为 3 行");
check(Array.from(levels[0]).length === 3500 && Array.from(levels[1]).length === 3000 && Array.from(levels[2]).length === 1605,
  "norm 分级字数 " + levels.map((s) => Array.from(s).length).join("/"));
const groups = normTxt.slice(gi + 8).split("\n").filter(Boolean);
check(groups.length >= 3100, "norm groups 过少: " + groups.length);
for (const g of groups) {
  const parts = g.split("\t");
  check(parts.length === 3, "norm 行应为 3 列: " + g);
  check(Array.from(parts[0]).length === 1, "norm 规范字不是单字: " + parts[0]);
}

// ---------- 输出 ----------
fs.mkdirSync(outDir, { recursive: true });

const bsTsv = Object.entries(bsMap).map(([k, v]) => k + "\t" + v).join("\n");
const pyTsv = Object.entries(pyMap).map(([k, v]) => k + "\t" + v).join("\n");
const groupsTsv = groups.join("\n");

fs.writeFileSync(path.join(outDir, "bs.js"),
  "window.BS_TSV=" + JSON.stringify(bsTsv) + ";\n" +
  "window.BS_TOTAL=" + JSON.stringify(totalChars) + ";\n", "utf8");
fs.writeFileSync(path.join(outDir, "py.js"),
  "window.PY_TSV=" + JSON.stringify(pyTsv) + ";\n", "utf8");
fs.writeFileSync(path.join(outDir, "norm.js"),
  "window.NORM_LEVELS=" + JSON.stringify(levels) + ";\n" +
  "window.NORM_GROUPS=" + JSON.stringify(groupsTsv) + ";\n", "utf8");

const size = (f) => fs.statSync(path.join(outDir, f)).size;
console.log("bs.js", (size("bs.js") / 1048576).toFixed(2) + "MB",
  "py.js", (size("py.js") / 1048576).toFixed(2) + "MB",
  "norm.js", (size("norm.js") / 1024).toFixed(0) + "KB");
console.log("笔顺", Object.keys(bsMap).length, "拼音", Object.keys(pyMap).length,
  "总笔画校验", Array.from(totalChars).length, "对照表", groups.length);






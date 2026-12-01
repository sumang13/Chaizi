"""生成 vendor/*.tsv（笔顺 / 拼音 / 规范字表 / 总笔画校验集）

数据来源与前置条件
------------------
1. 汉典 MDict（可选，但笔顺的主力来源）：
     汉典.mdx 放在 Chaizi/三方文件/汉典/ 下，运行
     `python tools/extract-hanzi.py --mdx 三方文件/汉典/汉典.mdx`
     需要 `pip install readmdict`（MIT，纯 Python；该词典的块未压缩，无需 python-lzo）
2. pinyin-data（可选，拼音主力，MIT）：
     https://github.com/mozillazg/pinyin-data，默认目录 Chaizi/三方文件/pinyin-data-0.16.0。
     新口径：kTGHZ2013 ∪ kXHC1983 优先；两表都没有的字用 kHanyuPinyin；
     再没有的字用同目录的 pinyin.txt（旧口径兜底，避免丢字）。
3. CNMan 笔顺（可选，8105 规范字校正）：
     npm 包 chinese-character-strokes（ISC），解到 --cache/ccs/package/笔顺数据.js
4. 规范字表：直接读已提交的 vendor/norm.tsv（来源：国务院《通用规范汉字表》附件1）

缺失的可选来源会优雅跳过：没有汉典就只用 CNMan，没有拼音就不写 py.tsv。
输出会覆盖 vendor/ 下的文件。
"""
import argparse
import json
import os
import re
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT = os.path.join(ROOT, "vendor")
DEFAULT_CACHE = os.path.join(os.environ.get("TEMP", ROOT), "chaizi-analysis")


# ---------------------------------------------------------------- 汉典 MDX
def extract_mdx(path):
    """从汉典.mdx 抽出单字条目：拼音 / 笔顺编号 / 总笔画 / 繁体字 / 简体字"""
    # readmdict 顶层强制 import lzo；本词典未使用 LZO 块，用空壳顶掉。
    # 必须在 import readmdict 之前注册，否则 readmdict/__init__.py 会直接退出。
    if "lzo" not in sys.modules:
        import types

        stub = types.ModuleType("lzo")
        stub.decompress = lambda *a, **k: (_ for _ in ()).throw(RuntimeError("block is LZO-compressed"))
        sys.modules["lzo"] = stub

    try:
        from readmdict import MDX
    except ImportError:
        sys.exit("需要先安装 readmdict：pip install readmdict")

    import html as htmlmod

    def clean(s):
        return re.sub(r"\s+", " ", htmlmod.unescape(s).replace("\u3000", " ").replace("&nbsp;", " ")).strip()

    def grab(html, label):
        m = re.search(label + r"[:：]\s*([^\n<]+)", html)
        return clean(m.group(1)) if m else None

    rows = {}
    mdx = MDX(path)
    for key, value in mdx.items():
        try:
            ch = key.decode("utf-8")
        except Exception:
            continue
        if len(ch) != 1:
            continue
        html = value.decode("utf-8", "ignore")
        py = grab(html, "拼音")
        if py:
            py = py.split("注音")[0].strip()
        bs = grab(html, "笔顺编号")
        if bs:
            m = re.match(r"[1-5]+", bs)
            bs = m.group(0) if m else None
        strokes = grab(html, "总笔画")
        if strokes:
            strokes = strokes.split(" ")[0]
        trad = re.search(r"繁体字:\s*<strong>([^<]+)</strong>", html)
        simp = re.search(r"简体字:\s*<strong>([^<]+)</strong>", html)
        rows[ch] = {
            "py": py,
            "bs": bs,
            "strokes": strokes,
            "trad": trad.group(1) if trad else None,
            "simp": simp.group(1) if simp else None,
        }
    return rows


# ---------------------------------------------------------------- 输入
def load_zd(cache, mdx_path):
    p = os.path.join(cache, "zd_chars.json")
    if os.path.exists(p):
        return json.load(open(p, encoding="utf-8"))
    if not mdx_path:
        print("警告：没有 zd_chars.json，也没有 --mdx，笔顺只能来自 CNMan")
        return {}
    if not os.path.exists(mdx_path):
        sys.exit("找不到 " + mdx_path)
    print("正在解析汉典 MDX …")
    rows = extract_mdx(mdx_path)
    os.makedirs(cache, exist_ok=True)
    json.dump(rows, open(p, "w", encoding="utf-8"), ensure_ascii=False)
    print("单字条目", len(rows))
    return rows


def read_unihan_table(path):
    """读 pinyin-data 的 Unihan 字段文件（U+XXXX: 读音1,读音2  # 字）"""
    out = {}
    if not os.path.exists(path):
        return out
    for line in open(path, encoding="utf-8"):
        m = re.match(r"U\+([0-9A-Fa-f]+):\s*([^#]+)", line)
        if not m:
            continue
        toks = [x.strip() for x in re.split(r"[,，\s]+", m[2]) if x.strip()]
        if toks:
            out[chr(int(m[1], 16))] = toks
    return out


def load_pinyin(pinyin_dir):
    """新口径：kTGHZ2013 ∪ kXHC1983 优先；只有两表都没有的字才取 kHanyuPinyin。

    只要字出现在 TGHZ/XHC 任一表里，就以两表的并集为准，不再补 kHanyuPinyin 的又音
    （例如 干：TGHZ/XHC 只有 gān,gàn，kHanyuPinyin 的 àn 不取）。
    """
    tghz = read_unihan_table(os.path.join(pinyin_dir, "kTGHZ2013.txt"))
    xhc = read_unihan_table(os.path.join(pinyin_dir, "kXHC1983.txt"))
    hanyu = read_unihan_table(os.path.join(pinyin_dir, "kHanyuPinyin.txt"))
    out = {}
    for ch in set(tghz) | set(xhc):
        toks = []
        for t in tghz.get(ch, []) + xhc.get(ch, []):
            if t not in toks:
                toks.append(t)
        out[ch] = toks
    for ch, toks in hanyu.items():
        if ch not in out:
            out[ch] = list(toks)
    if not out:
        print("警告：未找到 kTGHZ2013/kXHC1983/kHanyuPinyin，拼音只保留汉典读音")
    return out


def load_pinyin_legacy(cache, pinyin_dir):
    """旧口径 pinyin.txt：仅用于新三表都没覆盖的字，避免整行丢拼音（如 〇）。"""
    for p in (os.path.join(cache, "pinyin.txt"), os.path.join(pinyin_dir, "pinyin.txt")):
        if os.path.exists(p):
            return read_unihan_table(p)
    print("提示：未找到 pinyin.txt，新三表未覆盖的字只能靠汉典读音")
    return {}


def load_cnman(cache):
    p = os.path.join(cache, "ccs", "package", "笔顺数据.js")
    if not os.path.exists(p):
        print("提示：未找到 CNMan 笔顺数据，8105 规范字将全部采用汉典笔顺")
        return {}
    src = open(p, encoding="utf-8").read()
    return eval(src[src.index("{", src.index("Object.freeze(")): src.rindex("}") + 1])


def load_norm_tsv():
    p = os.path.join(OUT, "norm.tsv")
    if not os.path.exists(p):
        sys.exit("缺少 vendor/norm.tsv（规范字表），请先恢复该文件")
    text = open(p, encoding="utf-8").read().replace("\r\n", "\n").split("\n")
    levels, groups, section = [], [], None
    for line in text:
        if line == "#levels":
            section = "levels"
            continue
        if line == "#groups":
            section = "groups"
            continue
        if not line or line.startswith("#"):
            continue
        if section == "levels":
            levels.append(line)
        elif section == "groups":
            groups.append(line.split("\t"))
    if len(levels) != 3:
        sys.exit("vendor/norm.tsv 的分级数据异常")
    return levels, groups


# ---------------------------------------------------------------- 合并
OPS = set("\u2ff0\u2ff1\u2ff2\u2ff3\u2ff4\u2ff5\u2ff6\u2ff7\u2ff8\u2ff9\u2ffa\u2ffb\u2ffc\u2ffd\u2ffe\u2fff")
STRICT = {"\u2ff4", "\u2ff5", "\u2ff6", "\u2ff7", "\u2ff8", "\u2ff9", "\u2ffa",
          "\u2ffb", "\u2ffc", "\u2ffd", "\u2ffe", "\u2fff"}
VALID_PY = re.compile(r"^[a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüêńňǹḿm̀]+$")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--mdx", help="汉典.mdx 路径（首次运行时可生成缓存）")
    ap.add_argument("--cache", default=DEFAULT_CACHE, help="中间文件目录")
    ap.add_argument("--pinyin", default=os.path.join(ROOT, "三方文件", "pinyin-data-0.16.0"),
                    help="pinyin-data 目录（kTGHZ2013 / kXHC1983 / kHanyuPinyin）")
    args = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)

    levels, groups = load_norm_tsv()
    level_of = {}
    for i, s in enumerate(levels):
        for ch in s:
            level_of[ch] = i + 1

    ids = {}
    ids_path = os.path.join(ROOT, "web", "data", "ids.js")
    if os.path.exists(ids_path):
        s = open(ids_path, encoding="utf-8").read()
        ids = json.loads(s.split("=", 1)[1].strip().rstrip(";"))
    else:
        print("警告：缺少 web/data/ids.js，无法计算合成笔顺校验集（先运行 tools/make-data.mjs）")

    zd = load_zd(args.cache, args.mdx)
    py = load_pinyin(args.pinyin)
    py_legacy = load_pinyin_legacy(args.cache, args.pinyin)
    ccs = load_cnman(args.cache)

    def hz_bs(ch):
        r = zd.get(ch)
        if not r or not r.get("bs"):
            return None
        if r.get("strokes") and len(r["bs"]) != int(r["strokes"]):
            return None
        return r["bs"]

    def merged(ch):
        if ch in level_of:
            return ccs.get(ch) or hz_bs(ch)
        return hz_bs(ch) or ccs.get(ch)

    # 笔顺
    allchars = set(ids) | {c for c in zd if hz_bs(c)} | set(ccs)
    bs_rows = []
    for ch in sorted(allchars, key=ord):
        code = merged(ch)
        if code and re.fullmatch(r"[1-5]+", code):
            bs_rows.append(ch + "\t" + code)
    with open(os.path.join(OUT, "bs.tsv"), "w", encoding="utf-8", newline="\n") as f:
        f.write("# 笔顺编号：汉典（长度校验通过）+ CNMan 校正；格式 字<TAB>编号\n")
        f.write("\n".join(bs_rows) + "\n")

    # 拼音
    def hz_py(ch):
        r = zd.get(ch)
        if not r or not r.get("py"):
            return None
        parts = [p for p in r["py"].split() if VALID_PY.match(p)]
        return parts or None

    def merge_py(primary, extra):
        """合并两个来源的读音：pinyin-data 在前，补入汉典独有的读音（如 朅 → qiè hé）。

        汉典偶尔把带 ü / 特殊元音的读音截断成单个字母（略 l、虐 n），这类补音丢弃；
        汉典是唯一来源时保持原样，避免丢字。
        """
        if not primary:
            return list(extra or [])
        out = list(primary)
        for r in extra or []:
            if r not in out and not (len(r) == 1 and r.isascii()):
                out.append(r)
        return out

    py_rows = []
    for ch in sorted(set(ids) | set(py) | set(py_legacy) | {c for c in zd if hz_py(c)}, key=ord):
        read = merge_py(py.get(ch) or py_legacy.get(ch), hz_py(ch))
        if read:
            py_rows.append(ch + "\t" + " ".join(read))
    with open(os.path.join(OUT, "py.tsv"), "w", encoding="utf-8", newline="\n") as f:
        f.write("# 读音：kTGHZ2013∪kXHC1983 优先，缺字取 kHanyuPinyin、再缺取 pinyin.txt；与汉典并集；"
                "格式 字<TAB>读音（空格分隔）\n")
        f.write("\n".join(py_rows) + "\n")

    # 总笔画校验集（合成笔顺时，汉典总笔画与合成位数一致的字才显示画数）
    def parse_ids(alt):
        chars = list(alt)
        pos = [0]

        def node():
            c = chars[pos[0]]
            pos[0] += 1
            if c in OPS:
                ar = {"\u2ff2": 3, "\u2ff3": 3, "\u2ffe": 1, "\u2fff": 1}.get(c, 2)
                return {"op": c, "kids": [node() for _ in range(ar)]}
            return {"ch": c}
        return node()

    bsmap = {r.split("\t")[0]: r.split("\t")[1] for r in bs_rows}

    def breakdown(ch):
        if ch in bsmap:
            return None  # 已有直接笔顺，不需要合成
        raw = ids.get(ch)
        if not raw:
            return None
        out, ok, seen = [], True, set()

        def walk(n):
            nonlocal ok
            if not ok:
                return
            if "ch" in n:
                if n["ch"] in bsmap:
                    out.append(n["ch"] + bsmap[n["ch"]])
                    return
                sub = ids.get(n["ch"])
                if not sub or n["ch"] in seen:
                    ok = False
                    return
                seen.add(n["ch"])
                walk(parse_ids(sub.split("\t")[0]))
            else:
                if n["op"] in STRICT:
                    ok = False
                    return
                for k in n["kids"]:
                    walk(k)

        walk(parse_ids(raw.split("\t")[0]))
        return out if ok and out else None

    match_chars = []
    for ch in sorted(ids, key=ord):
        parts = breakdown(ch)
        if not parts:
            continue
        total = sum(len(p) - 1 for p in parts)
        r = zd.get(ch)
        if r and r.get("strokes") and int(r["strokes"]) == total:
            match_chars.append(ch)
    with open(os.path.join(OUT, "bs_total.txt"), "w", encoding="utf-8", newline="\n") as f:
        f.write("# 合成笔顺中，汉典「总笔画」与合成位数一致的字（可安全显示画数）\n")
        f.write("".join(match_chars) + "\n")

    print("bs.tsv", len(bs_rows), "py.tsv", len(py_rows),
          "norm groups", len(groups), "bs_total", len(match_chars))


if __name__ == "__main__":
    main()

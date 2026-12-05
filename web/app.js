(function () {
  "use strict";
  var C = window.ChaiziCore;
  var DATA = window.IDS_DATA || {};
  var IX = window.IX_DATA || {};
  var PY = C.parseTsv(window.PY_TSV || "");
  var BS = C.parseTsv(window.BS_TSV || "");
  var ST = {};
  Array.from(window.BS_TOTAL || "").forEach(function (c) { ST[c] = 1; });
  var NORM = C.buildNorm(window.NORM_LEVELS || [], window.NORM_GROUPS || "");
  var MAX_DEPTH = 40;
  var HISTORY_MAX = 500;   // 存储上限
  var HISTORY_SHOW = 120;  // 单行渲染上限，超出直接隐藏
  var state = { ch: null, tree: null, alt: 0, nav: { list: [], pos: -1 }, lastBatch: null };

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function toast(msg) {
    var t = $("toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(t._t);
    t._t = setTimeout(function () { t.classList.remove("show"); }, 1400);
  }
  function isSingleChar(s) { return Array.from(s).length === 1; }

  /* ---------- history ---------- */
  function loadHistory() {
    try { return JSON.parse(localStorage.getItem("chaizi.history") || "[]"); } catch (e) { return []; }
  }
  function saveHistory(h) {
    try { localStorage.setItem("chaizi.history", JSON.stringify(h.slice(0, HISTORY_MAX))); } catch (e) {}
  }
  function pushHistory(ch) {
    var h = loadHistory();
    var i = h.indexOf(ch);
    if (i >= 0) h.splice(i, 1);
    h.unshift(ch);
    saveHistory(h);
    renderHistory();
  }
  function renderHistory() {
    var box = $("history");
    box.innerHTML = "";
    var h = loadHistory();
    if (!h.length) { box.appendChild(el("span", "chip muted", "暂无")); return; }
    h.slice(0, HISTORY_SHOW).forEach(function (ch) {
      var b = el("button", "chip", ch);
      b.title = "查询 " + ch;
      b.onclick = function () { query(ch); };
      box.appendChild(b);
    });
  }

  /* ---------- 标题区：拼音 / 笔顺 / 字表 ---------- */
  var LEVEL_NAME = { 1: "一级字", 2: "二级字", 3: "三级字" };

  function relBtn(ch) {
    var b = el("button", "rel", ch);
    b.title = "查询 " + ch;
    b.onclick = function (e) { e.stopPropagation(); query(ch); };
    return b;
  }

  function sep() { return el("span", "zero", "·"); }

  // 本字身份：一级字 / 二级字 / 三级字 / 表外字
  function statusName(ch) {
    var lv = NORM.levelOf[ch];
    return lv && LEVEL_NAME[lv] ? LEVEL_NAME[lv] : "表外字";
  }

  function statusChip(ch) {
    var name = statusName(ch);
    var c = el("span", "st", name);
    c.title = name === "表外字"
      ? "不在《通用规范汉字表》（8105 字）内"
      : "《通用规范汉字表》" + name;
    return c;
  }

  function relItem(ch) {
    var w = el("span", "relitem");
    w.appendChild(relBtn(ch));
    w.appendChild(statusChip(ch));
    return w;
  }

  // 同一关系词下连续的字合成一组，渲染成「关系词 字[身份] 字[身份]」
  function relGroups(list) {
    var out = [];
    list.forEach(function (e) {
      var g = out[out.length - 1];
      if (!g || g.label !== e.label) { g = { label: e.label, chars: [] }; out.push(g); }
      if (g.chars.indexOf(e.ch) < 0) g.chars.push(e.ch);
    });
    return out;
  }

  function renderNorm(ch) {
    var box = $("titleNorm");
    box.innerHTML = "";
    box.appendChild(el("span", "k", "字表"));
    box.appendChild(statusChip(ch));

    // 相关字：繁简关系排第一行，异体关系排第二行
    var n = C.normOf(ch, NORM);
    var entries = [];
    n.trad.forEach(function (c) { entries.push({ label: "繁体", ch: c }); });
    n.vars.forEach(function (c) { entries.push({ label: "异体", ch: c }); });
    n.up.forEach(function (r) { entries.push({ label: r.k === "t" ? "简体" : "异体", ch: r.ch }); });

    var first = [], second = [];
    entries.forEach(function (e) { (e.label === "异体" ? second : first).push(e); });

    var relBox = $("titleRel");
    relBox.innerHTML = "";
    var lines = el("div", "rellines");
    [first, second].forEach(function (list) {
      var groups = relGroups(list);
      if (!groups.length) return;
      var line = el("div", "relline");
      groups.forEach(function (g) {
        line.appendChild(el("span", "relword", g.label));
        g.chars.forEach(function (c) { line.appendChild(relItem(c)); });
      });
      lines.appendChild(line);
    });

    var hasRel = lines.childNodes.length > 0;
    relBox.style.display = hasRel ? "" : "none";
    if (hasRel) {
      relBox.appendChild(el("span", "k", "相关字"));
      relBox.appendChild(lines);
    }
  }

  function headRow(id, label, groups) {
    var box = $(id);
    box.innerHTML = "";
    box.appendChild(el("span", "k", label));
    var used = 0;
    (groups || []).forEach(function (g) {
      if (!g || !g.length) return;
      if (used++) box.appendChild(sep());
      g.forEach(function (n) { box.appendChild(n); });
    });
    if (!used) box.appendChild(el("span", "v zero", "—"));
  }

  function renderHead(ch) {
    $("titleChar").textContent = ch;

    // 拼音
    var py = PY[ch];
    var pyV = el("span", "v", py || "—");
    if (!py) pyV.classList.add("zero");
    if (py) pyV.title = py;
    headRow("titlePy", "拼音", [[pyV]]);

    // 笔顺
    var st = C.strokeOf(ch, { bs: BS, ids: DATA, st: ST });
    var groups = [];
    if (st) {
      var mono = el("span", "v mono", st.text);
      mono.title = st.text + (st.direct ? "" : "（按部件推定）");
      var g = [mono];
      if (st.count) g.push(el("span", "lv", "（" + st.count + " 画）"));
      if (!st.direct) g.push(el("span", "lv", "推定"));
      groups.push(g);
    }
    headRow("titleBs", "笔顺", groups);

    // 字表：本字身份 + 相关字
    renderNorm(ch);

    // 汉典在线（zdic）拼音/笔顺对照
    renderZdic(ch, py || "", st ? st.text : "");

    // 汉语国学（拼音/笔顺名称/笔顺编码）
    renderHygx(ch, py || "", st ? st.text : "");
  }

  /* ---------- render tree ---------- */
  function tagOf(n) {
    if (n.t !== "ch") return null;
    var map = { missing: "无记录", self: "止", depth: "限深", placeholder: "占位", cycle: "循环", bad: "畸形" };
    if (!map[n.state]) return null;
    return { cls: n.state, text: map[n.state] };
  }

  function nodeEl(n, depth, isRoot) {
    var wrap = el("div", "node");
    var hasKids = n.kids && n.kids.length > 0;
    if (hasKids) wrap.classList.add("tog");
    if (hasKids && depth >= 2) wrap.classList.add("collapsed");

    var line = el("div", "node-line");
    var tg = el("span", "toggle", hasKids ? (wrap.classList.contains("collapsed") ? "▸" : "▾") : "");
    line.appendChild(tg);

    if (n.t === "op") {
      var op = el("span", "op-tag", n.name);
      op.title = n.op;
      line.appendChild(op);
    } else {
      var g = el("button", "glyph", n.ch);
      g.title = "以 " + n.ch + " 为根重新查询";
      g.onclick = function (e) { e.stopPropagation(); query(n.ch); };
      line.appendChild(g);
      line.appendChild(el("span", "cp", n.cp));
      var tg2 = tagOf(n);
      if (tg2) line.appendChild(el("span", "tag " + tg2.cls, tg2.text));
    }

    line.onclick = function () {
      if (!hasKids) return;
      wrap.classList.toggle("collapsed");
      tg.textContent = wrap.classList.contains("collapsed") ? "▸" : "▾";
    };
    wrap.appendChild(line);

    if (hasKids) {
      var kids = el("div", "kids");
      n.kids.forEach(function (k) { kids.appendChild(nodeEl(k, depth + 1, false)); });
      wrap.appendChild(kids);
    }
    return wrap;
  }

  function idsPretty(raw) {
    var out = "";
    Array.from(raw).forEach(function (c) {
      out += C.OPS[c] ? "〔" + C.OPS[c][0] + "〕" : c;
    });
    return out;
  }

  function renderTree(tree) {
    var box = $("tree");
    box.innerHTML = "";
    box.appendChild(nodeEl(tree, 0, true));
  }

  /* ---------- info ---------- */
  function renderInfo(ch, tree) {
    var root = tree.kids && tree.kids[0];
    $("fStruct").textContent = root && root.t === "op" ? root.name : "—";
    $("fDepth").textContent = String(C.depthOf(tree));
    var ls = C.leaves(tree);
    $("fLeaves").textContent = String(ls.length);
    var bad = ls.filter(function (n) { return n.state === "missing" || n.state === "bad" || n.state === "cycle"; }).length;
    $("fStatus").textContent = bad ? ("不完整（" + bad + " 处无记录）") : "完整";
    var alts = String(DATA[ch] || "").split("\t").filter(Boolean);
    $("fRaw").textContent = alts.length ? idsPretty(alts[0]) : "（无 IDS 记录）";

    var chips = $("leafChips");
    chips.innerHTML = "";
    ls.forEach(function (n) {
      var b = el("button", "chip", n.ch);
      b.title = n.cp;
      b.onclick = function () { query(n.ch); };
      chips.appendChild(b);
    });

    var altBox = $("altChips");
    altBox.innerHTML = "";
    if (alts.length <= 1) {
      altBox.appendChild(el("span", "chip muted", alts.length ? "仅一种" : "无"));
    } else {
      alts.forEach(function (a, i) {
        var b = el("button", "chip", a);
        b.style.fontSize = "14px";
        b.style.fontFamily = "var(--glyph)";
        if (i === state.alt) b.style.borderColor = "var(--accent)";
        b.onclick = function () { state.alt = i; rerender(); };
        altBox.appendChild(b);
      });
    }

    renderIx(ch);
    renderCustom(ch);
    renderBf(ch);
    renderContains(ch);
  }

  function renderIx(ch) {
    var box = $("ixBox");
    box.innerHTML = "";
    var link = $("ixLink");
    if (link) link.href = "https://www.flypy.cc/ix/?q=" + encodeURIComponent(encodeURIComponent(ch));
    var d = IX[ch];
    if (!d) {
      box.appendChild(el("span", "chip muted", "未收录（小鹤表 8,407 字）"));
      return;
    }
    var rows = [["全码", d["1"], true], ["二分", d["2"], false], ["三分", d["3"], false]];
    rows.forEach(function (r) {
      if (!r[1]) return;
      var row = el("div", "ix-row");
      row.appendChild(el("span", "ix-k", r[0]));
      var v = el("span", "ix-v" + (r[2] ? " mono" : ""));
      if (r[2]) {
        String(r[1]).split(/\s+/).filter(Boolean).forEach(function (code) {
          var b = el("button", "code", code);
          b.title = "复制 " + code;
          b.onclick = function () { copy(code, "已复制 " + code); };
          v.appendChild(b);
        });
      } else {
        v.textContent = r[1];
      }
      row.appendChild(v);
      box.appendChild(row);
    });
  }

  /* ---------- 自定义词库（音形 + 二分，逐次热读取） ---------- */
  var CUSTOM_READY = !!(window.chrome && window.chrome.webview && window.chrome.webview.postMessage);
  var customState = { known: false, configured: false, name: "", path: "", seq: 0 };
  var bfState = { known: false, configured: false, name: "", path: "", seq: 0, timer: null };
  var exportDir = "";

  function hostPost(obj) {
    try { window.chrome.webview.postMessage(obj); } catch (e) {}
  }

  function customLabel() {
    var src = $("customSrc");
    var names = [];
    if (customState.name) names.push(customState.name);
    if (bfState.name) names.push(bfState.name);
    src.textContent = names.join(" · ");
    var paths = [];
    if (customState.path) paths.push(customState.path);
    if (bfState.path) paths.push(bfState.path);
    src.title = paths.join("\n");
  }

  function customMsg(text) {
    var box = $("customBox");
    box.innerHTML = "";
    if (!text) return;
    var row = el("div", "ix-row");
    row.appendChild(el("span", "ix-k", "全码"));
    var v = el("span", "ix-v");
    v.appendChild(el("span", "chip muted", text));
    row.appendChild(v);
    box.appendChild(row);
  }

  function renderCustomCodes(ch, codes) {
    var box = $("customBox");
    box.innerHTML = "";
    var row = el("div", "ix-row");
    row.appendChild(el("span", "ix-k", "全码"));
    var v = el("span", "ix-v");
    if (!codes || !codes.length) {
      v.appendChild(el("span", "chip muted", "未收录（" + (customState.name || "自定义词库") + "）"));
    } else {
      codes.forEach(function (code) {
        var b = el("button", "code", code);
        b.title = "复制 " + code;
        b.onclick = function () { copy(code, "已复制 " + code); };
        v.appendChild(b);
      });
    }
    row.appendChild(v);
    box.appendChild(row);
  }

  function renderCustom(ch) {
    if (!CUSTOM_READY) { customMsg("仅桌面程序支持（请在 Chaizi.exe 中使用）"); return; }
    if (!customState.known) { customMsg("读取中…"); return; }
    if (!customState.configured) { customMsg("未选择词库文件（在「设置」里选择）"); return; }
    var seq = ++customState.seq;
    customMsg("读取中…");
    hostPost("lookup|" + ch);
    clearTimeout(customState.timer);
    customState.timer = setTimeout(function () {
      if (seq === customState.seq) customMsg("读取失败：桌面程序无响应");
    }, 3000);
  }

  function bfMsg(text) {
    var box = $("bfBox");
    box.innerHTML = "";
    if (!text) return;
    var row = el("div", "ix-row");
    row.appendChild(el("span", "ix-k", "二分"));
    var v = el("span", "ix-v");
    v.appendChild(el("span", "chip muted", text));
    row.appendChild(v);
    box.appendChild(row);
  }

  function renderBf(ch) {
    if (!CUSTOM_READY) { bfMsg(""); return; }
    if (!bfState.known) { bfMsg("读取中…"); return; }
    if (!bfState.configured) { bfMsg(""); return; }
    var seq = ++bfState.seq;
    bfMsg("读取中…");
    hostPost("bf|" + ch);
    clearTimeout(bfState.timer);
    bfState.timer = setTimeout(function () {
      if (seq === bfState.seq) bfMsg("读取失败：桌面程序无响应");
    }, 3000);
  }

  function renderBfParts(ch, parts) {
    var box = $("bfBox");
    box.innerHTML = "";
    var row = el("div", "ix-row");
    row.appendChild(el("span", "ix-k", "二分"));
    var v = el("span", "ix-v");
    if (!parts || !parts.length) {
      v.appendChild(el("span", "chip muted", "未收录（" + (bfState.name || "二分表") + "）"));
    } else {
      var text = parts.join(" ");
      v.textContent = text;
      row.title = "复制 " + text;
      row.style.cursor = "pointer";
      row.onclick = function () { copy(text, "已复制 " + text); };
    }
    row.appendChild(v);
    box.appendChild(row);
  }

  function settingsRowInfo() {
    var ixName = $("setIxName"), bfName = $("setBfName"), ed = $("setExportDir");
    ixName.textContent = customState.configured ? customState.name : "未选择";
    ixName.title = customState.path || "";
    bfName.textContent = bfState.configured ? bfState.name : "未选择";
    bfName.title = bfState.path || "";
    ed.textContent = exportDir || "未设置（首次导出时选目录）";
    ed.title = exportDir || "";
    ["setIxPick", "setBfPick", "setExportPick"].forEach(function (id) {
      var b = $(id);
      if (b) b.disabled = !CUSTOM_READY;
    });
  }

  function openSettings() {
    $("modalTitle").textContent = "设置";
    $("batchPane").classList.add("hidden");
    $("aboutPane").classList.add("hidden");
    $("settingsPane").classList.remove("hidden");
    $("modal").classList.remove("hidden");
    settingsRowInfo();
    if (CUSTOM_READY) hostPost({ cmd: "settings.info" });
  }

  function pickSetting(which) {
    if (!CUSTOM_READY) return;
    var btn = which === "bf" ? "setBfPick" : which === "ix" ? "setIxPick" : "setExportPick";
    if ($(btn)) $(btn).disabled = true;
    hostPost({ cmd: "settings.pick." + which });
  }

  function onHostMessage(e) {
    var d = e && e.data;
    if (!d || !d.cmd) return;
    if (d.cmd === "settings.info") {
      customState.known = true;
      customState.configured = !!(d.ix && d.ix.configured);
      customState.name = (d.ix && d.ix.name) || "";
      customState.path = (d.ix && d.ix.path) || "";
      bfState.known = true;
      bfState.configured = !!(d.bf && d.bf.configured);
      bfState.name = (d.bf && d.bf.name) || "";
      bfState.path = (d.bf && d.bf.path) || "";
      exportDir = d.exportDir || "";
      customLabel();
      settingsRowInfo();
      if (state.ch) { renderCustom(state.ch); renderBf(state.ch); }
      else { customMsg(""); bfMsg(""); }
      return;
    }
    if (d.cmd === "settings.pick") {
      var which = d.which;
      var btnId = which === "bf" ? "setBfPick" : which === "ix" ? "setIxPick" : "setExportPick";
      if ($(btnId)) $(btnId).disabled = !CUSTOM_READY;
      if (!d.ok) {
        if (!d.cancelled) toast(d.error || "设置失败");
        return;
      }
      if (which === "ix") {
        customState.known = true;
        customState.configured = true;
        customState.name = d.name || "";
        customState.path = d.path || "";
        toast("音形词库：" + customState.name);
      } else if (which === "bf") {
        bfState.known = true;
        bfState.configured = true;
        bfState.name = d.name || "";
        bfState.path = d.path || "";
        toast("二分表：" + bfState.name);
      } else {
        exportDir = d.path || "";
        toast("导出目录：" + exportDir);
      }
      customLabel();
      settingsRowInfo();
      if (state.ch) { renderCustom(state.ch); renderBf(state.ch); }
      else { customMsg(""); bfMsg(""); }
      return;
    }
    if (d.cmd === "zdic.result") {
      if (d.ok) zdicCache[d.ch] = d; else delete zdicCache[d.ch];
      delete zdicPending[d.ch];
      if (zdicCur.ch === d.ch) { clearTimeout(zdicCur.timer); showZdic(d); }
      return;
    }
    if (d.cmd === "hygx.result") {
      if (d.ok) hygxCache[d.ch] = d; else delete hygxCache[d.ch];
      delete hygxPending[d.ch];
      if (hygxCur.ch === d.ch) { clearTimeout(hygxCur.timer); showHygx(d); }
      return;
    }
    if (d.cmd === "custom.lookup") {
      if (d.ch !== state.ch) return;
      clearTimeout(customState.timer);
      if (!d.ok) { customMsg(d.error || "读取失败"); return; }
      if (d.name) { customState.name = d.name; customLabel(); }
      renderCustomCodes(d.ch, d.codes || []);
      return;
    }
    if (d.cmd === "bf.lookup") {
      if (d.ch !== state.ch) return;
      clearTimeout(bfState.timer);
      if (!d.ok) { bfMsg(d.error || "读取失败"); return; }
      if (d.name) { bfState.name = d.name; }
      renderBfParts(d.ch, d.parts || []);
      return;
    }
    if (d.cmd === "export.result") {
      $("exportBatch").disabled = false;
      if (d.cancelled) return;
      if (!d.ok) { toast(d.error || "导出失败"); return; }
      toast("已导出：" + d.path);
      return;
    }
  }

  /* ---------- 汉典在线（zdic.net，只取拼音与笔顺编号） ---------- */
  var zdicCache = {};
  var zdicPending = {};
  var zdicCur = { ch: null, py: "", bs: "", timer: 0 };
  var zdicAuto = true;
  try { zdicAuto = localStorage.getItem("chaizi.zdicAuto") !== "0"; } catch (e) {}

  function zdicAutoLabel() {
    var b = $("zdicAuto");
    if (!b) return;
    b.textContent = zdicAuto ? "开启" : "关闭";
    b.title = zdicAuto
      ? "自动获取已开启：每次查询都会拉取；点击切换为关闭"
      : "自动获取已关闭：只有点「刷新」才拉取；点击切换为开启";
  }

  function hostPostStr(s) {
    try { if (window.chrome && window.chrome.webview) window.chrome.webview.postMessage(s); } catch (e) {}
  }

  function onlineLine(label, remote, local, isPinyin) {
    var row = el("div", "ix-row");
    row.appendChild(el("span", "ix-k", label));
    var v = el("span", "ix-v");
    if (!remote) {
      v.appendChild(el("span", "chip muted", "—"));
    } else {
      v.appendChild(el("span", "zdic-v", remote));
      var same;
      if (isPinyin) {
        // 拼音按“集合”比较：数量或内容任一不同都算异常
        var rt = String(remote).split(/\s+/).filter(Boolean);
        var lt = String(local || "").split(/\s+/).filter(Boolean);
        var rs = rt.slice().sort().join(" ");
        var ls = lt.slice().sort().join(" ");
        same = rs === ls;
      } else {
        same = String(local || "").replace(/\s+/g, "") === String(remote).replace(/\s+/g, "");
      }
      // 只有和本地不一致（异常）时才显示“本地 …”
      if (!same) {
        var cmp = el("span", "zdic-cmp diff", "本地 " + (local || "—"));
        cmp.title = "与本地数据不一致";
        v.appendChild(cmp);
      }
    }
    row.appendChild(v);
    return row;
  }

  function showZdic(d) {
    var box = $("zdicBox");
    if (!box) return;
    box.innerHTML = "";
    if (!d.ok) {
      box.appendChild(el("span", "chip muted", d.error || "在线数据不可用"));
      return;
    }
    box.appendChild(onlineLine("拼音", d.pinyin, zdicCur.py, true));
    box.appendChild(onlineLine("笔顺", d.bs, zdicCur.bs, false));
  }

  function renderZdic(ch, py, bs, force) {
    var box = $("zdicBox");
    if (!box) return;
    zdicCur.ch = ch; zdicCur.py = py || ""; zdicCur.bs = bs || "";
    clearTimeout(zdicCur.timer);
    box.innerHTML = "";
    var open = $("zdicOpen");
    if (open) open.href = "https://www.zdic.net/hans/" + encodeURIComponent(ch);
    zdicAutoLabel();
    if (!CUSTOM_READY) {
      box.appendChild(el("span", "chip muted", "仅桌面程序支持"));
      return;
    }
    if (zdicCache[ch]) { showZdic(zdicCache[ch]); return; }
    if (zdicPending[ch]) { box.appendChild(el("span", "chip muted", "查询中…")); return; }
    if (!force && !zdicAuto) {
      box.appendChild(el("span", "chip muted", "自动获取已关闭，点「刷新」获取"));
      return;
    }
    zdicPending[ch] = 1;
    box.appendChild(el("span", "chip muted", "查询中…"));
    hostPostStr((force ? "zdic!" : "zdic|") + ch);
    zdicCur.timer = setTimeout(function () {
      delete zdicPending[ch];
      if (zdicCur.ch !== ch) return;
      box.innerHTML = "";
      box.appendChild(el("span", "chip muted", "在线查询超时"));
    }, 12000);
  }

  /* ---------- 汉语国学（hanyuguoxue.com，拼音/笔顺名称/笔顺编码） ---------- */
  var hygxCache = {};
  var hygxPending = {};
  var hygxCur = { ch: null, py: "", bs: "", timer: 0 };
  var hygxAuto = true;
  try { hygxAuto = localStorage.getItem("chaizi.hygxAuto") !== "0"; } catch (e) {}

  function hygxAutoLabel() {
    var b = $("hygxAuto");
    if (!b) return;
    b.textContent = hygxAuto ? "开启" : "关闭";
    b.title = hygxAuto
      ? "自动获取已开启：每次查询都会拉取；点击切换为关闭"
      : "自动获取已关闭：只有点「刷新」才拉取；点击切换为开启";
  }

  function plainLine(label, value, cls) {
    var row = el("div", "ix-row");
    row.appendChild(el("span", "ix-k", label));
    var v = el("span", "ix-v");
    if (!value) v.appendChild(el("span", "chip muted", "—"));
    else v.appendChild(el("span", cls || "zdic-v", value));
    row.appendChild(v);
    return row;
  }

  function showHygx(d) {
    var box = $("hygxBox");
    if (!box) return;
    box.innerHTML = "";
    if (!d.ok) {
      box.appendChild(el("span", "chip muted", d.error || "在线数据不可用"));
      return;
    }
    box.appendChild(onlineLine("拼音", d.pinyin, hygxCur.py, true));
    box.appendChild(plainLine("笔顺名", d.names, "hygx-names"));
    box.appendChild(onlineLine("笔顺码", d.code, hygxCur.bs, false));
  }

  function renderHygx(ch, py, bs, force) {
    var box = $("hygxBox");
    if (!box) return;
    hygxCur.ch = ch; hygxCur.py = py || ""; hygxCur.bs = bs || "";
    clearTimeout(hygxCur.timer);
    box.innerHTML = "";
    var open = $("hygxOpen");
    if (open) open.href = "https://www.hanyuguoxue.com/zidian/zi-" + ch.codePointAt(0);
    hygxAutoLabel();
    if (!CUSTOM_READY) {
      box.appendChild(el("span", "chip muted", "仅桌面程序支持"));
      return;
    }
    if (hygxCache[ch]) { showHygx(hygxCache[ch]); return; }
    if (hygxPending[ch]) { box.appendChild(el("span", "chip muted", "查询中…")); return; }
    if (!force && !hygxAuto) {
      box.appendChild(el("span", "chip muted", "自动获取已关闭，点「刷新」获取"));
      return;
    }
    hygxPending[ch] = 1;
    box.appendChild(el("span", "chip muted", "查询中…"));
    hostPostStr((force ? "hygx!" : "hygx|") + ch);
    hygxCur.timer = setTimeout(function () {
      delete hygxPending[ch];
      if (hygxCur.ch !== ch) return;
      box.innerHTML = "";
      box.appendChild(el("span", "chip muted", "在线查询超时"));
    }, 12000);
  }

  var containsSeq = 0;
  function renderContains(ch) {
    var box = $("containsList");
    var my = ++containsSeq;
    box.innerHTML = "";
    box.appendChild(el("span", "chip muted", "计算中…"));
    setTimeout(function () {
      if (my !== containsSeq) return;
      var keys = Object.keys(DATA);
      var out = [];
      for (var i = 0; i < keys.length && out.length < 60; i++) {
        var k = keys[i];
        if (k === ch) continue;
        var alt = String(DATA[k]).split("\t")[0];
        if (!alt || alt.indexOf(ch) < 0) continue;
        var t;
        try { t = C.parseIds(alt); } catch (e) { continue; }
        if (hasDirect(t, ch)) out.push(k);
      }
      box.innerHTML = "";
      if (!out.length) { box.appendChild(el("span", "chip muted", "无")); return; }
      out.forEach(function (k) {
        var b = el("button", "chip", k);
        b.onclick = function () { query(k); };
        box.appendChild(b);
      });
      if (out.length >= 60) box.appendChild(el("span", "chip muted", "仅显示前 60"));
    }, 10);
  }

  function hasDirect(node, ch) {
    if (!node || !node.kids) return false;
    for (var i = 0; i < node.kids.length; i++) {
      var k = node.kids[i];
      if (k.t === "ch" && k.ch === ch) return true;
      if (k.t === "op" && hasDirect(k, ch)) return true;
    }
    return false;
  }

  /* ---------- query / 前进后退 ---------- */
  function syncNav() {
    var nav = state.nav;
    $("backBtn").disabled = nav.pos <= 0;
    $("fwdBtn").disabled = nav.pos >= nav.list.length - 1;
  }

  function query(ch, opts) {
    opts = opts || {};
    if (!ch || !isSingleChar(ch)) { toast("请输入单个汉字"); return; }
    var nav = state.nav;
    if (!opts.history) {
      // 新查询：截断前进历史
      nav.list.length = nav.pos + 1;
      if (nav.list[nav.list.length - 1] !== ch) {
        nav.list.push(ch);
        nav.pos = nav.list.length - 1;
      }
    }
    state.ch = ch;
    state.alt = 0;
    rerender();
    if (!opts.history) pushHistory(ch);
    var u = "?c=" + encodeURIComponent(ch);
    try { history.replaceState(null, "", u); } catch (e) {}
    document.title = "拆字查询 — " + ch;
    $("empty").style.display = "none";
    syncNav();
  }

  function goNav(delta) {
    var nav = state.nav;
    var next = nav.pos + delta;
    if (next < 0 || next >= nav.list.length) return;
    nav.pos = next;
    query(nav.list[next], { history: true });
  }

  function rerender() {
    if (!state.ch) return;
    var tree = C.expand(state.ch, { data: DATA, maxDepth: MAX_DEPTH, alt: state.alt });
    state.tree = tree;
    renderTree(tree);
    renderHead(state.ch);
    renderInfo(state.ch, tree);
  }

  /* ---------- copy ---------- */
  function copy(text, msg) {
    function done() { toast(msg || "已复制"); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallback(); });
    } else fallback();
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); done(); } catch (e) { toast("复制失败"); }
      document.body.removeChild(ta);
    }
  }

  /* ---------- batch ---------- */
  function openBatch() {
    $("modalTitle").textContent = "批量查询";
    $("batchPane").classList.remove("hidden");
    $("aboutPane").classList.add("hidden");
    $("settingsPane").classList.add("hidden");
    $("modal").classList.remove("hidden");
    $("batchInput").focus();
  }
  function runBatch() {
    var text = $("batchInput").value || "";
    var chars = Array.from(text).filter(function (c) { return !/\s/.test(c); });
    var uniq = [];
    var seen = {};
    chars.forEach(function (c) { if (!seen[c]) { seen[c] = 1; uniq.push(c); } });
    uniq = uniq.slice(0, 800);
    var rows = uniq.map(function (ch) {
      var t = C.expand(ch, { data: DATA, maxDepth: MAX_DEPTH, alt: 0 });
      return { ch: ch, flat: C.flat(t), depth: C.depthOf(t), st: C.statusOf(t) };
    });
    state.lastBatch = rows;
    var box = $("batchResult");
    box.innerHTML = "";
    var table = el("table");
    var thead = el("thead");
    var tr = el("tr");
    ["字", "叶子序列", "层级", "状态"].forEach(function (h) { tr.appendChild(el("th", null, h)); });
    thead.appendChild(tr); table.appendChild(thead);
    var tb = el("tbody");
    rows.forEach(function (r) {
      var tr2 = el("tr");
      var td0 = el("td"); td0.appendChild(el("span", "g", r.ch)); tr2.appendChild(td0);
      tr2.appendChild(el("td", null, r.flat));
      tr2.appendChild(el("td", null, String(r.depth)));
      tr2.appendChild(el("td", null, r.st === "complete" ? "完整" : "不完整"));
      tb.appendChild(tr2);
    });
    table.appendChild(tb);
    box.appendChild(table);
    $("exportBatch").disabled = rows.length === 0;
  }
  function exportBatch() {
    if (!state.lastBatch) return;
    var lines = ["字\t叶子序列\t层级\t状态"];
    state.lastBatch.forEach(function (r) {
      lines.push([r.ch, r.flat, r.depth, r.st].join("\t"));
    });
    var text = lines.join("\r\n");
    if (CUSTOM_READY) {
      $("exportBatch").disabled = true;
      hostPost("export|" + text);
      return;
    }
    var blob = new Blob(["\ufeff" + text], { type: "text/tab-separated-values;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "chaizi-batch.tsv";
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }

  /* ---------- events ---------- */
  function bind() {
    $("q").addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        var v = this.value.trim();
        if (v) { query(Array.from(v)[0]); this.value = ""; }
      } else if (e.key === "Escape") { this.value = ""; this.blur(); }
    });
    $("batchBtn").onclick = openBatch;
    $("aboutBtn").onclick = function () {
      $("modalTitle").textContent = "关于";
      $("batchPane").classList.add("hidden");
      $("settingsPane").classList.add("hidden");
      $("aboutPane").classList.remove("hidden");
      $("modal").classList.remove("hidden");
    };
    $("modalClose").onclick = function () { $("modal").classList.add("hidden"); };
    $("modal").onclick = function (e) { if (e.target === this) this.classList.add("hidden"); };
    $("runBatch").onclick = runBatch;
    $("exportBatch").onclick = exportBatch;
    $("backBtn").onclick = function () { goNav(-1); };
    $("fwdBtn").onclick = function () { goNav(1); };
    $("settingsBtn").onclick = openSettings;
    $("setIxPick").onclick = function () { pickSetting("ix"); };
    $("setBfPick").onclick = function () { pickSetting("bf"); };
    $("setExportPick").onclick = function () { pickSetting("export"); };
    $("zdicAuto").onclick = function () {
      zdicAuto = !zdicAuto;
      try { localStorage.setItem("chaizi.zdicAuto", zdicAuto ? "1" : "0"); } catch (e) {}
      zdicAutoLabel();
      if (state.ch) renderZdic(state.ch, zdicCur.py, zdicCur.bs, zdicAuto);
    };
    $("hygxAuto").onclick = function () {
      hygxAuto = !hygxAuto;
      try { localStorage.setItem("chaizi.hygxAuto", hygxAuto ? "1" : "0"); } catch (e) {}
      hygxAutoLabel();
      if (state.ch) renderHygx(state.ch, hygxCur.py, hygxCur.bs, hygxAuto);
    };
    $("hygxRefresh").onclick = function () {
      if (!state.ch) return;
      delete hygxCache[state.ch];
      renderHygx(state.ch, hygxCur.py, hygxCur.bs, true);
    };
    $("zdicRefresh").onclick = function () {
      if (!state.ch) return;
      delete zdicCache[state.ch];
      renderZdic(state.ch, zdicCur.py, zdicCur.bs, true);
    };
    if (CUSTOM_READY) {
      window.chrome.webview.addEventListener("message", onHostMessage);
      hostPost({ cmd: "settings.info" });
    }
    $("expandAll").onclick = function () {
      Array.prototype.forEach.call(document.querySelectorAll("#tree .node.collapsed"), function (n) {
        n.classList.remove("collapsed");
        var t = n.querySelector(":scope > .node-line > .toggle"); if (t) t.textContent = "▾";
      });
    };
    $("collapseAll").onclick = function () {
      Array.prototype.forEach.call(document.querySelectorAll("#tree .node.tog"), function (n) {
        if (n.parentElement && n.parentElement.classList.contains("kids")) {
          n.classList.add("collapsed");
          var t = n.querySelector(":scope > .node-line > .toggle"); if (t) t.textContent = "▸";
        }
      });
    };
    $("copyTree").onclick = function () { if (state.tree) copy(C.treeText(state.tree), "树已复制"); };
    $("copyFlat").onclick = function () { if (state.tree) copy(C.flat(state.tree), "叶子已复制"); };
    $("copyJson").onclick = function () { if (state.tree) copy(JSON.stringify(state.tree, null, 1), "JSON 已复制"); };
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && view.open) { closeMap(); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); $("q").focus(); $("q").select(); }
      if (e.altKey && e.key === "ArrowLeft") { e.preventDefault(); goNav(-1); }
      if (e.altKey && e.key === "ArrowRight") { e.preventDefault(); goNav(1); }
    });
  }

  /* ---------- keymap viewer ---------- */
  var view = { open: false };
  var MAP_RATIO = 1254 / 1108;

  function mapBottom() {
    var chips = $("history").querySelectorAll(".chip");
    if (chips.length) return chips[chips.length - 1].getBoundingClientRect().bottom;
    var bar = document.querySelector(".bar.bottom");
    var pad = parseFloat(getComputedStyle(bar).paddingBottom) || 0;
    return bar.getBoundingClientRect().bottom - pad;
  }

  /* 上沿对齐查询框上沿，下沿齐最近查询行底；宽度按图片比例，窄窗口退化为贴边 */
  function fitMap() {
    var card = document.querySelector(".viewer-card");
    var img = $("viewerImg");
    var top = $("q").getBoundingClientRect().top;
    var ratio = (img.naturalWidth && img.naturalHeight)
      ? img.naturalWidth / img.naturalHeight : MAP_RATIO;
    var h = mapBottom() - top;
    var w = h * ratio;
    if (w > window.innerWidth) { w = window.innerWidth; h = w / ratio; }
    card.style.top = top + "px";
    card.style.height = h + "px";
    card.style.width = w + "px";
    card.style.left = ((window.innerWidth - w) / 2) + "px";
  }

  function openMap() {
    view.open = true;
    fitMap();
    $("viewer").classList.remove("hidden");
  }
  function closeMap() {
    view.open = false;
    $("viewer").classList.add("hidden");
  }
  function bindViewer() {
    $("mapBtn").onclick = openMap;
    $("viewerClose").onclick = closeMap;
    $("viewer").addEventListener("click", function (e) {
      if (e.target === this) closeMap();
    });
    $("viewerImg").addEventListener("click", function (e) { e.stopPropagation(); });
    window.addEventListener("resize", function () { if (view.open) fitMap(); });
    $("viewerImg").addEventListener("load", function () { if (view.open) fitMap(); });
  }

  window.chaiziQuery = function (ch) { query(ch); };

  function init() {
    bind();
    bindViewer();
    renderHistory();
    customLabel();
    zdicAutoLabel();
    hygxAutoLabel();
    if (/[?&]map=1/.test(location.search)) { openMap(); }
    var m = location.search.match(/[?&]c=([^&]+)/);
    if (m) {
      var ch = decodeURIComponent(m[1]);
      if (isSingleChar(ch)) { query(ch); return; }
    }
    $("empty").style.display = "block";
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();

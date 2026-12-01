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

  /* ---------- 标题区：拼音 / 笔顺 / 规范字 ---------- */
  var LEVEL_NAME = { 1: "一级字", 2: "二级字", 3: "三级字" };

  function relBtn(ch) {
    var b = el("button", "rel", ch);
    b.title = "查询 " + ch;
    b.onclick = function (e) { e.stopPropagation(); query(ch); };
    return b;
  }

  function sep() { return el("span", "zero", "·"); }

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

    // 规范字 / 繁体 / 异体
    var n = C.normOf(ch, NORM);
    var normGroups = [];
    if (n.level && LEVEL_NAME[n.level]) normGroups.push([el("span", "lv", LEVEL_NAME[n.level])]);
    if (n.canon.length) {
      var gc = [el("span", "k", "规范字")];
      n.canon.forEach(function (c) {
        gc.push(relBtn(c));
        var lv = NORM.levelOf[c];
        if (lv && LEVEL_NAME[lv]) gc.push(el("span", "lv", "（" + LEVEL_NAME[lv] + "）"));
      });
      normGroups.push(gc);
    }
    if (n.trad.length) {
      var gt = [el("span", "k", "繁体")];
      n.trad.forEach(function (c) { gt.push(relBtn(c)); });
      normGroups.push(gt);
    }
    if (n.vars.length) {
      var gv = [el("span", "k", "异体")];
      n.vars.forEach(function (c) { gv.push(relBtn(c)); });
      normGroups.push(gv);
    }
    if (!normGroups.length) normGroups.push([el("span", "lv", "表外")]);
    headRow("titleNorm", "字表", normGroups);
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
    renderContains(ch);
  }

  function renderIx(ch) {
    var box = $("ixBox");
    box.innerHTML = "";
    var d = IX[ch];
    if (!d) {
      box.appendChild(el("span", "chip muted", "未收录（小鹤表 8,407 字）"));
      return;
    }
    var rows = [["全码", d["1"], true], ["二分", d["2"], false], ["三分", d["3"], false], ["拼音", d["4"], false]];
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
    var a = el("a", "ix-link", "在 flypy.cc 打开 ↗");
    a.href = "https://www.flypy.cc/ix/?q=" + encodeURIComponent(encodeURIComponent(ch));
    a.target = "_blank";
    a.rel = "noreferrer";
    box.appendChild(a);
  }

  /* ---------- 自定义音形（用户词库，逐次热读取） ---------- */
  var CUSTOM_READY = !!(window.chrome && window.chrome.webview && window.chrome.webview.postMessage);
  var customState = { known: false, configured: false, name: "", seq: 0 };

  function hostPost(obj) {
    try { window.chrome.webview.postMessage(obj); } catch (e) {}
  }

  function customLabel() {
    var btn = $("customPick");
    btn.textContent = customState.configured ? "更换" : "选择…";
    btn.disabled = !CUSTOM_READY;
    btn.title = CUSTOM_READY ? "选择自定义音形词库（只读）" : "仅桌面程序支持（请在 Chaizi.exe 中使用）";
    var src = $("customSrc");
    src.textContent = customState.name || "";
    src.title = customState.name || "";
  }

  function customMsg(text) {
    var box = $("customBox");
    box.innerHTML = "";
    box.appendChild(el("span", "chip muted", text));
  }

  function renderCustomCodes(ch, codes) {
    var box = $("customBox");
    box.innerHTML = "";
    if (!codes || !codes.length) {
      box.appendChild(el("span", "chip muted", "未收录（" + (customState.name || "自定义词库") + "）"));
      return;
    }
    codes.forEach(function (code) {
      var b = el("button", "code", code);
      b.title = "复制 " + code;
      b.onclick = function () { copy(code, "已复制 " + code); };
      box.appendChild(b);
    });
  }

  function renderCustom(ch) {
    if (!CUSTOM_READY) { customMsg("仅桌面程序支持（请在 Chaizi.exe 中使用）"); return; }
    if (!customState.known) { customMsg("读取中…"); return; }
    if (!customState.configured) { customMsg("未选择词库文件"); return; }
    var seq = ++customState.seq;
    customMsg("读取中…");
    hostPost("lookup|" + ch);
    clearTimeout(customState.timer);
    customState.timer = setTimeout(function () {
      if (seq === customState.seq) customMsg("读取失败：桌面程序无响应");
    }, 3000);
  }

  function pickCustom() {
    if (!CUSTOM_READY) return;
    $("customPick").disabled = true;
    hostPost({ cmd: "custom.pick" });
  }

  function onHostMessage(e) {
    var d = e && e.data;
    if (!d || !d.cmd) return;
    if (d.cmd === "custom.info") {
      customState.known = true;
      customState.configured = !!d.configured;
      customState.name = d.name || "";
      customLabel();
      if (state.ch) renderCustom(state.ch);
      else customMsg(customState.configured ? "输入汉字查看编码" : "未选择词库文件");
      return;
    }
    if (d.cmd === "custom.pick") {
      $("customPick").disabled = !CUSTOM_READY;
      if (!d.ok) {
        if (!d.cancelled) toast(d.error || "选择失败");
        return;
      }
      customState.known = true;
      customState.configured = true;
      customState.name = d.name || "";
      customLabel();
      toast("已切换到 " + customState.name);
      if (state.ch) renderCustom(state.ch);
      else customMsg("输入汉字查看编码");
      return;
    }
    if (d.cmd === "custom.lookup") {
      if (d.ch !== state.ch) return;
      clearTimeout(customState.timer);
      if (!d.ok) { customMsg(d.error || "读取失败"); return; }
      if (d.name) { customState.name = d.name; customLabel(); }
      renderCustomCodes(d.ch, d.codes || []);
    }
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
    var blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/tab-separated-values;charset=utf-8" });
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
      $("aboutPane").classList.remove("hidden");
      $("modal").classList.remove("hidden");
    };
    $("modalClose").onclick = function () { $("modal").classList.add("hidden"); };
    $("modal").onclick = function (e) { if (e.target === this) this.classList.add("hidden"); };
    $("runBatch").onclick = runBatch;
    $("exportBatch").onclick = exportBatch;
    $("backBtn").onclick = function () { goNav(-1); };
    $("fwdBtn").onclick = function () { goNav(1); };
    $("customPick").onclick = pickCustom;
    if (CUSTOM_READY) {
      window.chrome.webview.addEventListener("message", onHostMessage);
      hostPost({ cmd: "custom.info" });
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

  function openMap() {
    view.open = true;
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
  }

  window.chaiziQuery = function (ch) { query(ch); };

  function init() {
    bind();
    bindViewer();
    renderHistory();
    customLabel();
    customMsg(CUSTOM_READY ? "读取中…" : "仅桌面程序支持（请在 Chaizi.exe 中使用）");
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

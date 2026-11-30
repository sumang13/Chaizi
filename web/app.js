(function () {
  "use strict";
  var C = window.ChaiziCore;
  var DATA = window.IDS_DATA || {};
  var IX = window.IX_DATA || {};
  var MAX_DEPTH = 40;
  var state = { ch: null, tree: null, alt: 0, stack: [], lastBatch: null };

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
    try { localStorage.setItem("chaizi.history", JSON.stringify(h.slice(0, 30))); } catch (e) {}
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
    h.forEach(function (ch) {
      var b = el("button", "chip", ch);
      b.title = "查询 " + ch;
      b.onclick = function () { query(ch); };
      box.appendChild(b);
    });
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
    $("titleChar").textContent = ch;
    $("titleCp").textContent = C.cp(ch);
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

  /* ---------- query ---------- */
  function query(ch, opts) {
    opts = opts || {};
    if (!ch || !isSingleChar(ch)) { toast("请输入单个汉字"); return; }
    state.ch = ch;
    state.alt = 0;
    if (!opts.noPush) state.stack.push(ch);
    rerender();
    pushHistory(ch);
    var u = "?c=" + encodeURIComponent(ch);
    try { history.replaceState(null, "", u); } catch (e) {}
    document.title = "拆字查询 — " + ch;
    $("empty").style.display = "none";
    $("backBtn").disabled = state.stack.length < 2;
  }

  function rerender() {
    if (!state.ch) return;
    var tree = C.expand(state.ch, { data: DATA, maxDepth: MAX_DEPTH, alt: state.alt });
    state.tree = tree;
    renderTree(tree);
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
    $("backBtn").onclick = function () {
      if (state.stack.length < 2) return;
      state.stack.pop();
      var prev = state.stack[state.stack.length - 1];
      query(prev, { noPush: true });
    };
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
      if (e.altKey && e.key === "ArrowLeft") { $("backBtn").click(); }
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

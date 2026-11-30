(function (root) {
  "use strict";

  var OPS = {
    "\u2FF0": ["\u5DE6\u53F3", 2], "\u2FF1": ["\u4E0A\u4E0B", 2],
    "\u2FF2": ["\u5DE6\u4E2D\u53F3", 3], "\u2FF3": ["\u4E0A\u4E2D\u4E0B", 3],
    "\u2FF4": ["\u5168\u5305\u56F4", 2], "\u2FF5": ["\u4E0A\u5305\u56F4", 2],
    "\u2FF6": ["\u4E0B\u5305\u56F4", 2], "\u2FF7": ["\u5DE6\u5305\u56F4", 2],
    "\u2FF8": ["\u5DE6\u4E0A\u5305\u56F4", 2], "\u2FF9": ["\u53F3\u4E0A\u5305\u56F4", 2],
    "\u2FFA": ["\u5DE6\u4E0B\u5305\u56F4", 2], "\u2FFB": ["\u91CD\u53E0", 2],
    "\u2FFC": ["\u53F3\u5305\u56F4", 2], "\u2FFD": ["\u53F3\u4E0B\u5305\u56F4", 2],
    "\u2FFE": ["\u6C34\u5E73\u7FFB\u8F6C", 1], "\u2FFF": ["\u65CB\u8F6C", 1]
  };
  var PLACEHOLDERS = "\u2460\u2461\u2462\u2463\u2464\u2465\u2466\u2467\u2468";

  function cp(ch) { return "U+" + ch.codePointAt(0).toString(16).toUpperCase(); }
  function isPlaceholder(ch) { return PLACEHOLDERS.indexOf(ch) >= 0; }

  function parseIds(str) {
    var chars = Array.from(str);
    var i = 0;
    function node() {
      if (i >= chars.length) return { t: "bad", raw: "" };
      var c = chars[i++];
      if (OPS[c]) {
        var ar = OPS[c][1], kids = [];
        for (var k = 0; k < ar; k++) kids.push(node());
        return { t: "op", op: c, name: OPS[c][0], kids: kids };
      }
      return { t: "ch", ch: c, cp: cp(c) };
    }
    var n = node();
    if (i < chars.length) return { t: "bad", raw: str };
    return n;
  }

  function expand(ch, opts) {
    opts = opts || {};
    var data = opts.data || root.IDS_DATA || {};
    var maxDepth = opts.maxDepth || 40;
    var altIndex = opts.alt || 0;

    function charNode(ch2, depth, seen) {
      var res = { t: "ch", ch: ch2, cp: cp(ch2), state: "ok", kids: null };
      if (isPlaceholder(ch2)) { res.state = "placeholder"; return res; }
      if (depth > maxDepth) { res.state = "depth"; return res; }
      var raw = data[ch2];
      if (!raw) { res.state = "missing"; return res; }
      var alts = String(raw).split("\t").filter(Boolean);
      var alt = alts[Math.min(altIndex, alts.length - 1)];
      if (!alt || alt === ch2) { res.state = "self"; return res; }
      if (seen.indexOf(ch2) >= 0) { res.state = "cycle"; return res; }
      var tree = parseIds(alt);
      if (tree.t === "ch" && tree.ch === ch2) { res.state = "self"; return res; }
      if (tree.t === "bad") { res.state = "bad"; res.raw = alt; return res; }
      seen.push(ch2);
      res.kids = [fill(tree, depth + 1, seen)];
      seen.pop();
      return res;
    }

    function fill(n, depth, seen) {
      if (n.t === "bad") return n;
      if (n.t === "op") {
        return { t: "op", op: n.op, name: n.name, kids: n.kids.map(function (k) { return fill(k, depth, seen); }) };
      }
      return charNode(n.ch, depth, seen);
    }

    return charNode(ch, 0, []);
  }

  function leaves(node, out) {
    out = out || [];
    if (node.t === "ch") {
      if (!node.kids) out.push(node);
      else node.kids.forEach(function (k) { leaves(k, out); });
    } else if (node.t === "op") {
      node.kids.forEach(function (k) { leaves(k, out); });
    }
    return out;
  }

  function flat(node) { return leaves(node).map(function (n) { return n.ch; }).join(" "); }

  function depthOf(node) {
    if (!node.kids || !node.kids.length) return node.t === "ch" ? 1 : 0;
    var d = 0;
    node.kids.forEach(function (k) { d = Math.max(d, depthOf(k)); });
    return d + (node.t === "ch" ? 1 : 0);
  }

  function statusOf(node) {
    var s = { missing: 0, self: 0, placeholder: 0, depth: 0, cycle: 0, bad: 0 };
    leaves(node).forEach(function (n) { if (s.hasOwnProperty(n.state)) s[n.state]++; });
    if (s.missing || s.depth || s.cycle || s.bad) return "incomplete";
    return "complete";
  }

  function labelOf(n) {
    if (n.t === "op") return "〔" + n.name + "〕";
    var s = n.ch + "  " + n.cp;
    var tag = { missing: "\u65e0\u8bb0\u5f55", self: "\u6b62", depth: "\u9650\u6df1", placeholder: "\u5360\u4f4d", cycle: "\u5faa\u73af", bad: "\u7578\u5f62" }[n.state];
    if (tag) s += "  [" + tag + "]";
    return s;
  }

  function treeText(node) {
    var lines = [];
    function walk(n, prefix, isLast, isRoot) {
      var label = labelOf(n);
      lines.push(isRoot ? label : prefix + (isLast ? "\u2514\u2500 " : "\u251c\u2500 ") + label);
      var kids = n.kids || [];
      var childPrefix = isRoot ? "" : prefix + (isLast ? "   " : "\u2502  ");
      for (var i = 0; i < kids.length; i++) walk(kids[i], childPrefix, i === kids.length - 1, false);
    }
    walk(node, "", true, true);
    return lines.join("\n");
  }

  var api = { OPS: OPS, cp: cp, parseIds: parseIds, expand: expand, leaves: leaves, flat: flat,
    depthOf: depthOf, statusOf: statusOf, isPlaceholder: isPlaceholder, labelOf: labelOf, treeText: treeText };
  root.ChaiziCore = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);

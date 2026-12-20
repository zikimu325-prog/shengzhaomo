/* ============================================================
   Toc — 多级目录（章 / 节 / 块）与独立侧键
   侧键常驻页面右缘；点开是三级目录：章 → 节 → 内容块。
   默认「跟随阅读位置」：只有你正在读的那一章、那一节是展开的。
   你手动折叠/展开过的节点会被记住，不再被自动接管。
   ============================================================ */
window.Toc = (function () {
  "use strict";

  var h = Render.h;
  var KEY = "xunmeng.toc.v1";

  var state = { depth: 3, q: "", collapsed: {}, userSet: {} };
  try {
    var saved = JSON.parse(localStorage.getItem(KEY) || "null");
    if (saved && typeof saved === "object") {
      if (saved.depth >= 1 && saved.depth <= 3) state.depth = saved.depth;
      state.collapsed = saved.collapsed || {};
      state.userSet = saved.userSet || {};
    }
  } catch (e) { /* 无痕模式等：忽略 */ }

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({
        depth: state.depth, collapsed: state.collapsed, userSet: state.userSet
      }));
    } catch (e) { /* ignore */ }
  }

  var open = false;
  var cache = null;          // 滚动位置缓存
  var cacheH = 0;
  var active = { ch: null, sec: null, blk: null };
  var raf = 0;

  var el = {};
  function grab() {
    el.root = document.getElementById("toc");
    el.key = document.getElementById("tocKey");
    el.keyNo = document.getElementById("tocKeyNo");
    el.keyBar = document.getElementById("tocKeyBar");
    el.body = document.getElementById("tocBody");
    el.search = document.getElementById("tocSearch");
    el.count = document.getElementById("tocCount");
    el.prog = document.getElementById("tocProg");
    el.pos = document.getElementById("tocPos");
    el.depth = document.getElementById("tocDepth");
    el.seal = document.getElementById("tocSeal");
    return !!el.root;
  }

  /* ---------------- 文案提取 ---------------- */
  function plain(s) { return Render.plain(s == null ? "" : s); }

  function label(b) {
    var t = b.title || b.kicker || "";
    if (!t) {
      if (b.text) t = plain(b.text);
      else if (b.body && b.body[0]) t = plain(b.body[0]);
      else if (b.items && b.items[0]) {
        var it = b.items[0];
        t = plain((it.t || "") + " " + (it.d || it.name || it.q || it.city || ""));
      } else if (b.head) t = b.head.join(" / ");
      else if (b.name) t = b.name;
      else t = "（空）";
    }
    t = String(t).replace(/\s+/g, " ").trim();
    return t.length > 40 ? t.slice(0, 40) + "…" : t;
  }

  function model() {
    var s = Store.get();
    return (s.chapters || []).map(function (ch) {
      return {
        id: ch.id, no: ch.no || "", title: ch.title || "", kind: "ch",
        kids: (ch.sections || []).map(function (sec) {
          return {
            id: sec.id, no: sec.no || "", title: plain(sec.title || ""), kind: "sec",
            kids: (sec.blocks || []).map(function (b) {
              return {
                id: b.id, kind: "blk", type: b.type,
                title: label(b), dream: !!b.dreamOnly
              };
            })
          };
        })
      };
    });
  }

  /* ---------------- 位置缓存 ---------------- */
  function topOf(node) {
    var r = node.getBoundingClientRect();
    return Math.round(r.top + window.scrollY);
  }

  function measure() {
    var out = [];
    var s = Store.get();
    (s.chapters || []).forEach(function (ch) {
      var ce = document.getElementById(ch.id);
      if (ce && ce.offsetParent !== null) out.push({ id: ch.id, kind: "ch", top: topOf(ce) });
      (ch.sections || []).forEach(function (sec) {
        var se = document.getElementById(sec.id);
        if (se && se.offsetParent !== null) out.push({ id: sec.id, kind: "sec", top: topOf(se), ch: ch.id });
        (sec.blocks || []).forEach(function (b) {
          var be = document.getElementById(b.id);
          if (be && be.offsetParent !== null) {
            out.push({ id: b.id, kind: "blk", top: topOf(be), ch: ch.id, sec: sec.id });
          }
        });
      });
    });
    out.sort(function (a, b) { return a.top - b.top; });
    cache = out;
    cacheH = document.documentElement.scrollHeight;
  }

  function invalidate() { cache = null; }

  /* ---------------- 折叠状态 ---------------- */
  function collapsedOf(id) {
    if (state.q.trim()) return false;              // 筛选时全部展开
    if (state.userSet[id]) return !!state.collapsed[id];
    return !(id === active.ch || id === active.sec);   // 默认只展开当前所在章/节
  }

  /* ---------------- 渲染 ---------------- */
  function mark(text, q) {
    var t = Render.esc(text || "");
    if (!q) return t;
    var i = t.toLowerCase().indexOf(q);
    if (i < 0) return t;
    return t.slice(0, i) + "<mark>" + t.slice(i, i + q.length) + "</mark>" + t.slice(i + q.length);
  }

  function row(node, level, q) {
    var tw = h("button", {
      type: "button", class: "toc__tw", "aria-label": "展开或收起",
      "data-tw": node.id
    }, "−");
    var main = h("button", {
      type: "button", class: "toc__btn", "data-go": node.id
    });
    if (level === "blk") {
      main.appendChild(h("span", { class: "toc__ty", text: Schema.label(node.type) || node.type }));
      main.appendChild(h("span", { class: "toc__t", html: mark(node.title, q) }));
      if (node.dream) main.appendChild(h("span", { class: "toc__dr", title: "仅梦质化可见", text: "梦" }));
    } else {
      main.appendChild(h("span", { class: "toc__no", text: node.no }));
      main.appendChild(h("span", { class: "toc__t", html: mark(node.title, q) }));
      if (level === "ch") {
        var nb = 0;
        node.kids.forEach(function (s) { nb += s.kids.length; });
        main.appendChild(h("span", { class: "toc__n", text: String(nb) }));
      }
    }
    var item = h("div", { class: "toc__item toc__item--" + level, "data-id": node.id }, tw, main);
    return item;
  }

  function render() {
    if (!el.body) return;
    var q = state.q.trim().toLowerCase();
    var data = model();
    var stats = { ch: 0, sec: 0, blk: 0 };
    el.body.innerHTML = "";

    data.forEach(function (ch) {
      var chHit = !!q && (ch.title + " " + ch.no).toLowerCase().indexOf(q) >= 0;
      var secNodes = [];
      ch.kids.forEach(function (sec) {
        var secHit = !!q && (sec.title + " " + sec.no).toLowerCase().indexOf(q) >= 0;
        var blkNodes = [];
        if (state.depth >= 3) {
          sec.kids.forEach(function (b) {
            var hay = (b.title + " " + (Schema.label(b.type) || "")).toLowerCase();
            if (q && !chHit && !secHit && hay.indexOf(q) < 0) return;
            blkNodes.push(b);
          });
        }
        if (q && !chHit && !secHit && !blkNodes.length) return;
        secNodes.push({ sec: sec, blocks: blkNodes });
      });
      if (q && !chHit && !secNodes.length) return;

      stats.ch++;
      var chItem = row(ch, "ch", q);
      var kids = h("div", { class: "toc__kids" });
      secNodes.forEach(function (sn) {
        stats.sec++;
        var secItem = row(sn.sec, "sec", q);
        var skids = h("div", { class: "toc__kids" });
        sn.blocks.forEach(function (b) {
          stats.blk++;
          skids.appendChild(row(b, "blk", q));
        });
        if (sn.blocks.length) secItem.appendChild(skids);
        kids.appendChild(secItem);
      });
      chItem.appendChild(kids);
      el.body.appendChild(chItem);
    });

    if (!el.body.children.length) {
      el.body.appendChild(h("div", { class: "toc__empty", text: "没有匹配的条目。" }));
    }
    if (el.count) {
      el.count.textContent = stats.ch + " 章 · " + stats.sec + " 节" +
        (state.depth >= 3 ? " · " + stats.blk + " 块" : "");
    }
    applyCollapse();
    highlight();
  }

  function applyCollapse() {
    if (!el.body) return;
    var q = state.q.trim();
    el.body.querySelectorAll(".toc__item").forEach(function (it) {
      var kids = it.querySelector(":scope > .toc__kids");
      if (!kids) return;
      var id = it.getAttribute("data-id");
      var c = collapsedOf(id);
      kids.hidden = c;
      it.classList.toggle("is-collapsed", c);
      var tw = it.querySelector(":scope > .toc__tw");
      if (tw) {
        tw.setAttribute("aria-expanded", c ? "false" : "true");
        tw.textContent = c ? "+" : "−";
      }
    });
    void q;
  }

  function highlight() {
    if (!el.body) return;
    el.body.querySelectorAll(".is-active, .is-current").forEach(function (n) {
      n.classList.remove("is-active", "is-current");
    });
    var cur = active.blk || active.sec || active.ch;
    if (!cur) return;
    var node = el.body.querySelector('.toc__item[data-id="' + cssEsc(cur) + '"]');
    if (!node) return;
    var btn = node.querySelector(":scope > .toc__btn");
    if (btn) btn.classList.add("is-active");
    var p = node.parentElement;
    while (p && p !== el.body) {
      if (p.classList && p.classList.contains("toc__item")) {
        var pb = p.querySelector(":scope > .toc__btn");
        if (pb) pb.classList.add("is-current");
      }
      p = p.parentElement;
    }
    keepVisible(node);
  }

  function cssEsc(s) { return String(s).replace(/["\\]/g, "\\$&"); }

  // 只在目录容器内部滚动 —— 绝不用 scrollIntoView，否则会把整页拉走
  function keepVisible(node) {
    var box = el.body;
    if (!box) return;
    var r = node.getBoundingClientRect();
    var b = box.getBoundingClientRect();
    if (r.top < b.top + 24) box.scrollTop -= (b.top + 24 - r.top);
    else if (r.bottom > b.bottom - 24) box.scrollTop += (r.bottom - (b.bottom - 24));
  }

  /* ---------------- 滚动同步 ---------------- */
  function topbarH() {
    var t = document.getElementById("topbar");
    return t ? t.offsetHeight : 56;
  }

  function sync() {
    raf = 0;
    if (!cache || Math.abs(document.documentElement.scrollHeight - cacheH) > 4) measure();
    var y = window.scrollY;
    var docH = document.documentElement.scrollHeight - window.innerHeight;
    var p = docH > 0 ? Math.min(1, Math.max(0, y / docH)) : 0;

    if (el.keyBar) el.keyBar.style.height = (p * 100).toFixed(1) + "%";
    if (el.prog) el.prog.style.width = (p * 100).toFixed(1) + "%";
    if (el.pos) el.pos.textContent = Math.round(p * 100) + "%";

    var line = y + topbarH() + 48;
    var a = { ch: null, sec: null, blk: null };
    for (var i = 0; i < cache.length; i++) {
      var n = cache[i];
      if (n.top > line) break;
      if (n.kind === "ch") { a.ch = n.id; a.sec = null; a.blk = null; }
      else if (n.kind === "sec") { a.sec = n.id; a.ch = n.ch; a.blk = null; }
      else { a.blk = n.id; a.sec = n.sec; a.ch = n.ch; }
    }
    if (!a.ch && cache.length) a.ch = cache[0].id;

    var changed = a.ch !== active.ch || a.sec !== active.sec || a.blk !== active.blk;
    active = a;

    var cur = Store.get().chapters.filter(function (c) { return c.id === a.ch; })[0];
    if (el.keyNo) el.keyNo.textContent = cur ? (cur.no || "") : "";
    paintSeal(cur);
    if (changed && open) { applyCollapse(); highlight(); }
    else if (changed && el.keyNo) { /* 侧键已更新 */ }
  }

  /* ---------------- 进度印章 ----------------
     环形刻度数 = 全书章节数，实心刻度 = 当前所在章，中心 = 当前章编号。
     侧键上本来就有「01」这个编号；印章把「读到第几章」变成一眼能扫过的环，
     刻度是进度，不是装饰。 */
  var sealKey = "";
  function paintSeal(ch) {
    if (!el.seal || !window.Draw) return;
    var all = Store.get().chapters || [];
    var idx = ch ? all.indexOf(ch) : -1;
    var key = (ch ? ch.id : "-") + "/" + all.length;
    if (key === sealKey) return;      // 位置没变就不重画
    sealKey = key;
    el.seal.innerHTML = "";
    el.seal.appendChild(Draw.seal({
      size: 88,
      no: ch ? (ch.no || "") : "",
      label: ch ? "当前章节" : "",
      ticks: Math.max(1, all.length),
      done: idx < 0 ? 0 : idx + 1
    }));
  }

  function onScroll() {
    if (raf) return;
    raf = requestAnimationFrame(sync);
  }

  /* ---------------- 跳转 ---------------- */
  function go(id) {
    // 目标可能在折叠的节里，先拉开抽屉，否则滚过去是一片空白
    var node = Render.reveal ? Render.reveal(id) : document.getElementById(id);
    if (!node) return;
    if (window.innerWidth <= 720) close();
    Render.travelTo(node, "start");
    node.classList.remove("is-hit");
    void node.offsetWidth;
    node.classList.add("is-hit");
    setTimeout(function () { node.classList.remove("is-hit"); }, 2400);
  }

  /* ---------------- 开合 ---------------- */
  function setOpen(v) {
    open = !!v;
    if (!el.root) return;
    el.root.classList.toggle("is-open", open);
    document.documentElement.classList.toggle("is-toc", open);
    if (el.key) el.key.setAttribute("aria-expanded", open ? "true" : "false");
    if (open) {
      invalidate();
      sync();
      render();
    }
  }
  function openToc() { setOpen(true); }
  function close() { setOpen(false); }
  function toggle() { setOpen(!open); }

  function focusQuiet(node) {
    try { node.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }

  /* ---------------- 事件 ---------------- */
  function onClick(e) {
    var t = e.target;
    if (!t || !t.closest) return;

    if (t.closest("[data-toc-close]")) { close(); return; }

    var tw = t.closest("[data-tw]");
    if (tw) {
      var id = tw.getAttribute("data-tw");
      var now = collapsedOf(id);
      state.userSet[id] = true;
      state.collapsed[id] = !now;
      save();
      applyCollapse();
      return;
    }

    var btn = t.closest("[data-go]");
    if (btn) { go(btn.getAttribute("data-go")); return; }

    var d = t.closest("[data-depth]");
    if (d) {
      state.depth = Number(d.getAttribute("data-depth")) || 3;
      save();
      syncDepth();
      render();
      return;
    }

    var all = t.closest("[data-toc-all]");
    if (all) {
      var expand = all.getAttribute("data-toc-all") === "expand";
      model().forEach(function (ch) {
        state.userSet[ch.id] = true;
        state.collapsed[ch.id] = !expand;
        ch.kids.forEach(function (sec) {
          state.userSet[sec.id] = true;
          state.collapsed[sec.id] = !expand;
        });
      });
      save();
      applyCollapse();
      return;
    }
  }

  function syncDepth() {
    if (!el.depth) return;
    el.depth.querySelectorAll("[data-depth]").forEach(function (b) {
      var on = Number(b.getAttribute("data-depth")) === state.depth;
      b.classList.toggle("is-on", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function onKey(e) {
    var tag = (e.target.tagName || "").toLowerCase();
    var typing = tag === "input" || tag === "textarea" || tag === "select" || e.target.isContentEditable;
    if (e.key === "Escape" && open) { close(); return; }
    if (typing) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key.toLowerCase() === "t") { e.preventDefault(); toggle(); }
  }

  function init() {
    if (!grab()) return;
    el.key.addEventListener("click", toggle);
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", function () { invalidate(); onScroll(); });
    if (el.search) {
      el.search.addEventListener("input", function () {
        state.q = el.search.value;
        render();
      });
    }
    syncDepth();
    invalidate();
    sync();
    render();

    // 内容变更（编辑、导入、恢复原稿）后重建
    Store.subscribe(function () {
      invalidate();
      active = { ch: null, sec: null, blk: null };
      sealKey = "";              // 章节数可能变了，印章要重画
      sync();
      if (open) render();
    });
  }

  return { init: init, open: openToc, close: close, toggle: toggle, refresh: render, sync: sync, invalidate: invalidate };
})();

/* ============================================================
   App — 启动、导航、梦质化、搜索、灯箱
   ============================================================ */
window.App = (function () {
  "use strict";

  var h = Render.h;
  var dream = 0;
  var index = [];
  var palIdx = 0;
  var palResults = [];
  var scrollLock = null;
  var origText = new WeakMap();

  /* ---------------- 渲染 ---------------- */
  function rerender() {
    FX.dispose();
    (FX._timers || []).forEach(function (t) { clearInterval(t); });
    FX._timers = [];
    Render.hero();
    Render.nav(document.getElementById("nav"));
    Render.chapters(document.getElementById("chapters"));
    Render.footer(document.getElementById("footer"));
    Render.initEffects(document.getElementById("chapters"));
    buildIndex();
    applyDream();
    var panel = document.getElementById("archivePanel");
    if (panel && panel.__redraw) panel.__redraw();
  }

  /* ---------------- 梦质化 ---------------- */
  var DREAM_TEXT = {
    0: "",
    1: "异感态 · 相术共鸣增强，你开始看见隐藏墙壁与记忆回响。",
    2: "坠梦临界 · 界面信息不再可靠：标识与文字可能出现微妙矛盾。",
    3: "彻底梦质化 · 失控事件已触发。"
  };

  function levelOf(v) { return v <= 30 ? 0 : v <= 70 ? 1 : v <= 99 ? 2 : 3; }

  function setDream(v, fromMeter) {
    v = Math.max(0, Math.min(100, Math.round(Number(v) || 0)));
    dream = v;
    var slider = document.getElementById("dream");
    var out = document.getElementById("dreamOut");
    if (slider && Number(slider.value) !== v) slider.value = String(v);
    if (out) out.textContent = v + "%";
    applyDream();
    if (!fromMeter) {
      document.querySelectorAll(".meter__slider input").forEach(function (inp) {
        if (Number(inp.value) !== v) {
          inp.value = String(v);
          inp.dispatchEvent(new Event("input"));
        }
      });
    }
  }

  function applyDream() {
    var lv = levelOf(dream);
    var root = document.documentElement;
    root.style.setProperty("--dream", (dream / 100).toFixed(3));
    root.setAttribute("data-dream-level", String(lv));
    var bar = document.getElementById("dreamBar");
    if (bar) {
      bar.textContent = DREAM_TEXT[lv];
      bar.classList.toggle("is-on", lv > 0);
    }
    var tk = document.getElementById("takeover");
    if (tk) tk.hidden = lv < 3;

    // 界面文字开始“不可靠”
    mutate(".brand__sub", lv >= 1 ? "生朝漠 · 记忆回响" : null);
    mutate("#btnSearch span", lv >= 2 ? "搜索并不存在的东西" : null);
    var navLast = document.querySelector("#nav a:last-child span:last-child");
    if (navLast) mutateEl(navLast, lv >= 2 ? "遗忘室" : null);
    var pin = document.getElementById("paletteInput");
    if (pin) pin.placeholder = lv >= 1 ? "搜索你记得的东西……" : "搜索全部条目、人物、设定……";
  }

  function mutate(sel, text) {
    var el = document.querySelector(sel);
    if (el) mutateEl(el, text);
  }
  function mutateEl(el, text) {
    if (!origText.has(el)) origText.set(el, el.textContent);
    var orig = origText.get(el);
    el.textContent = text == null ? orig : text;
  }

  /* ---------------- 导航 ---------------- */
  function initNav() {
    var topbar = document.getElementById("topbar");
    var hero = document.getElementById("top");
    var ticking = false;
    function onScroll() {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(function () {
        ticking = false;
        var hh = hero ? hero.offsetHeight : 0;
        topbar.classList.toggle("is-hero", window.scrollY < hh - 80);
        var mid = window.scrollY + window.innerHeight * 0.32;
        var cur = null;
        document.querySelectorAll(".chapter").forEach(function (ch) {
          if (ch.offsetTop <= mid) cur = ch.id;
        });
        document.querySelectorAll("#nav a").forEach(function (a) {
          a.classList.toggle("is-active", a.getAttribute("data-cid") === cur);
        });
      });
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }

  /* ---------------- 抽屉 ---------------- */
  // 打开浮层时浏览器会为了「把焦点元素滚进视口」而拉动整页（抽屉面板此刻还在滑入动画里，
  // 位于视口之外），于是页面被弹回顶部。这里统一锁住滚动位置。
  function lockScroll() {
    if (scrollLock) return scrollLock;
    var y = window.scrollY || document.documentElement.scrollTop || 0;
    var x = window.scrollX || 0;
    scrollLock = { y: y, x: x, moved: false };
    // 只有「在浮层之外滚动」才算用户主动移动；浮层内部滚动不算
    var SCROLL_KEYS = { " ": 1, PageUp: 1, PageDown: 1, ArrowUp: 1, ArrowDown: 1, Home: 1, End: 1 };
    var mark = function (e) {
      var t = e.target;
      if (t && t.closest && t.closest(".drawer__panel, .palette__box, .lightbox__box")) return;
      if (e.type === "keydown" && !SCROLL_KEYS[e.key]) return;   // Esc 之类不算滚动
      if (scrollLock) scrollLock.moved = true;
    };
    var names = ["wheel", "touchmove", "keydown"];
    scrollLock.off = function () {
      names.forEach(function (n) { window.removeEventListener(n, mark, true); });
    };
    names.forEach(function (n) { window.addEventListener(n, mark, { capture: true, passive: true }); });
    return scrollLock;
  }
  function unlockScroll() {
    if (!scrollLock) return;
    var l = scrollLock;
    scrollLock = null;
    if (l.off) l.off();
    // 用户在浮层期间自己滚过，就尊重他的位置；只有被浏览器悄悄拉动时才对齐回去
    if (l.moved) return;
    if (Math.abs(window.scrollY - l.y) > 1 || Math.abs(window.scrollX - l.x) > 1) {
      window.scrollTo(l.x, l.y);
    }
  }
  function focusQuiet(el) {
    if (!el || !el.focus) return;
    try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (e2) {} }
  }

  function drawer(title, node) {
    var d = document.getElementById("drawer");
    var wasOpen = !d.hidden;
    if (!wasOpen) lockScroll();
    document.getElementById("palette").hidden = true;
    document.getElementById("drawerTitle").textContent = title;
    var body = document.getElementById("drawerBody");
    body.innerHTML = "";
    body.appendChild(node);
    body.scrollTop = 0;
    d.hidden = false;
    // 只在编辑表单里才聚焦第一个字段；人物档案这类只读内容不抢焦点
    var first = body.querySelector(".form input, .form textarea, .form select, .form button");
    if (first) setTimeout(function () { focusQuiet(first); }, 60);
  }
  function closeDrawer() {
    var d = document.getElementById("drawer");
    if (d.hidden) return;
    d.hidden = true;
    unlockScroll();
  }

  function openProfile(id) {
    var hit = Store.findRoster(id);
    if (!hit) return;
    drawer("人物档案 · " + hit.entry.name, Render.profile(hit.entry));
  }

  /* ---------------- 灯箱 ---------------- */
  function openLightbox(slot, src, mode) {
    if (!src) return;
    var lb = document.getElementById("lightbox");
    var cv = document.getElementById("lightboxCanvas");
    var cap = document.getElementById("lightboxCap");
    var iw = src.naturalWidth || src.width, ih = src.naturalHeight || src.height;
    var maxW = Math.min(window.innerWidth * 0.9, 1200), maxH = window.innerHeight * 0.72;
    var s = Math.min(maxW / iw, maxH / ih, 1.6);
    var w = Math.round(iw * s), hh = Math.round(ih * s);
    cv.style.width = w + "px";
    cv.style.height = hh + "px";
    FX.sizeCanvas(cv, w, hh);
    var f = new FX.Frame(cv, { mode: mode || "oil", seed: 3, density: 0.8 });
    f.setSource(src);
    cap.innerHTML = Render.md((slot.title || "") + (slot.caption ? " — " + slot.caption : ""));
    lb.hidden = false;
  }

  /* ---------------- 搜索 ---------------- */
  function buildIndex() {
    index = [];
    var s = Store.get();
    s.chapters.forEach(function (ch) {
      index.push({ t: ch.title, d: ch.lead || ch.subtitle || "", k: "章节 " + (ch.no || ""), href: "#" + ch.id });
      (ch.sections || []).forEach(function (sec) {
        index.push({ t: sec.title, d: "", k: ch.title + " · 节", href: "#" + sec.id });
        (sec.blocks || []).forEach(function (b) {
          var txt = [b.title, b.kicker, b.note].concat(b.body || []).concat(b.items ? b.items.map(function (i) {
            return [i.t, i.d, i.name, i.q, i.a, i.city].filter(Boolean).join(" ");
          }) : []).filter(Boolean).join(" ");
          if (b.text) txt += " " + b.text;
          if (b.head) txt += " " + b.head.join(" ") + " " + (b.rows || []).map(function (r) { return r.join(" "); }).join(" ");
          index.push({ t: b.title || Render.plain((b.body && b.body[0]) || b.text || (b.items && b.items[0] && (b.items[0].t || b.items[0].d)) || "（条目）"), d: Render.plain(txt).slice(0, 140), k: ch.title, href: "#" + b.id, bid: b.id });
        });
      });
    });
    (s.roster || []).forEach(function (r) {
      index.push({
        t: r.name, d: (r.role || "") + " " + (r.facts || []).join(" ").slice(0, 120),
        k: "人物", rid: r.id
      });
    });
  }

  function openPalette() {
    var p = document.getElementById("palette");
    var inp = document.getElementById("paletteInput");
    closeDrawer();
    lockScroll();
    p.hidden = false;
    inp.value = "";
    palIdx = 0;
    renderPalette("");
    setTimeout(function () { focusQuiet(inp); }, 40);
  }
  function closePalette() {
    var p = document.getElementById("palette");
    if (p.hidden) return;
    p.hidden = true;
    unlockScroll();
  }

  function renderPalette(q) {
    var list = document.getElementById("paletteList");
    var count = document.getElementById("paletteCount");
    q = q.trim().toLowerCase();
    palResults = index.filter(function (it) {
      if (!q) return true;
      return (it.t + " " + it.d + " " + it.k).toLowerCase().indexOf(q) >= 0;
    }).slice(0, 60);
    list.innerHTML = "";
    if (!palResults.length) {
      list.appendChild(h("div", { class: "palette__item" }, h("span", { class: "k", text: "—" }), h("span", { class: "d", text: "没有匹配的条目" })));
    }
    palResults.forEach(function (it, i) {
      var btn = h("button", { type: "button", class: "palette__item" + (i === palIdx ? " is-active" : "") },
        h("span", { class: "k", text: it.k || "" }),
        h("span", { class: "t", html: mark(it.t, q) }),
        h("span", { class: "d", html: mark(it.d, q) })
      );
      btn.addEventListener("click", function () { go(it); });
      list.appendChild(btn);
    });
    count.textContent = palResults.length + " / " + index.length;
  }

  function mark(text, q) {
    var t = Render.esc(text || "");
    if (!q) return t;
    var i = t.toLowerCase().indexOf(q);
    if (i < 0) return t;
    return t.slice(0, i) + "<mark>" + t.slice(i, i + q.length) + "</mark>" + t.slice(i + q.length);
  }

  function go(it) {
    closePalette();
    if (it.rid) { openProfile(it.rid); return; }
    if (it.bid) { jump(it.bid); return; }
    var el = document.querySelector(it.href);
    if (el) { Render.reveal(el); Render.travelTo(el, "start"); }
  }

  function jump(bid) {
    // 目标可能在折叠的节里，先拉开抽屉
    var el = Render.reveal(bid);
    if (!el) { FX.toast("找不到这个条目"); return; }
    Render.travelTo(el, "center");
    el.classList.remove("is-hit");
    void el.offsetWidth;
    el.classList.add("is-hit");
  }

  /* ---------------- 编辑模式 ---------------- */
  function setEdit(on) {
    document.body.classList.toggle("is-editing", on);
    var btn = document.getElementById("btnEdit");
    btn.setAttribute("aria-pressed", on ? "true" : "false");
    if (on) FX.toast("编辑模式已开启：每个内容块都可以改、删、移动；节与章末尾可以新增。");
  }

  /* ---------------- 事件绑定 ---------------- */
  function bind() {
    document.addEventListener("click", function (e) {
      if (e.target.closest("[data-close]")) {
        closeDrawer();
        closePalette();
        document.getElementById("lightbox").hidden = true;
        return;
      }
      Editor.onClick(e);
    });

    document.getElementById("btnEdit").addEventListener("click", function () {
      setEdit(!document.body.classList.contains("is-editing"));
    });
    document.getElementById("btnSearch").addEventListener("click", openPalette);

    var slider = document.getElementById("dream");
    slider.addEventListener("input", function () { setDream(slider.value, false); });
    document.getElementById("btnPurify").addEventListener("click", function () { setDream(0, false); });

    var pin = document.getElementById("paletteInput");
    pin.addEventListener("input", function () { palIdx = 0; renderPalette(pin.value); });
    pin.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown") { e.preventDefault(); palIdx = Math.min(palResults.length - 1, palIdx + 1); renderPalette(pin.value); }
      else if (e.key === "ArrowUp") { e.preventDefault(); palIdx = Math.max(0, palIdx - 1); renderPalette(pin.value); }
      else if (e.key === "Enter") { e.preventDefault(); if (palResults[palIdx]) go(palResults[palIdx]); }
    });

    document.addEventListener("keydown", function (e) {
      var tag = (e.target.tagName || "").toLowerCase();
      var typing = tag === "input" || tag === "textarea" || tag === "select" || e.target.isContentEditable;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openPalette(); return; }
      if (e.key === "Escape") {
        // 接管屏盖住了顶栏，滑块够不着，Esc 必须能救命
        if (dream >= 100) { setDream(0, false); return; }
        closeDrawer(); closePalette();
        document.getElementById("lightbox").hidden = true;
        return;
      }
      if (typing) return;
      if (e.key.toLowerCase() === "e") { setEdit(!document.body.classList.contains("is-editing")); }
      if (e.key.toLowerCase() === "d") { setDream(dream >= 31 ? 0 : 45, false); }
    });

    var rt = 0;
    window.addEventListener("resize", function () {
      clearTimeout(rt);
      rt = setTimeout(function () { Render.resizeEffects(); }, 220);
    });

    Store.subscribe(function () { rerender(); });
  }

  /* ---------------- 启动 ---------------- */
  function boot() {
    Store.init();
    bind();
    rerender();
    initNav();
    if (window.Toc) Toc.init();

    // 首屏点彩画布
    var cv = document.getElementById("heroCanvas");
    var meta = Store.get().meta || {};
    var src = (meta.hero && meta.hero.image) || "";
    if (cv && src) {
      FX.loadImage(src).then(function (img) {
        var wrap = cv.parentElement;
        var r = wrap.getBoundingClientRect();
        FX.sizeCanvas(cv, r.width || window.innerWidth, r.height || window.innerHeight);
        var f = new FX.Frame(cv, { mode: "oil", seed: 21, density: 1.15 });
        f.setSource(img);
        var last = null;
        wrap.addEventListener("pointermove", function (e) {
          last = e;
          f.pointerMove(e);
        });
        wrap.addEventListener("pointerleave", function () { f.pointerLeave(); });
        window.addEventListener("resize", function () {
          var rr = wrap.getBoundingClientRect();
          FX.sizeCanvas(cv, rr.width, rr.height);
          f.setSource(img);
        });
      }).catch(function () {
        var ph = FX.placeholder(cv.width || 1200, cv.height || 800, ["#B4472B", "#C08A2E", "#2A1B14"], 3);
        var ctx = cv.getContext("2d");
        cv.width = ph.width; cv.height = ph.height;
        ctx.drawImage(ph, 0, 0);
      });
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();

  return {
    rerender: rerender,
    setDream: setDream,
    drawer: drawer,
    closeDrawer: closeDrawer,
    openProfile: openProfile,
    openLightbox: openLightbox,
    openPalette: openPalette,
    closePalette: closePalette,
    jump: jump,
    setEdit: setEdit
  };
})();

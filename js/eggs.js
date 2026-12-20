/* ============================================================
   Eggs — 彩蛋系统
   七个藏在这个归档站里的小秘密。全部发现后，页脚「拾遗」会亮起来。
   设计原则：不打断阅读、不劫持滚动、任何时候都能用 Esc / 刷新退出。
   ============================================================ */
window.Eggs = (function () {
  "use strict";

  var KEY = "xunmeng.eggs.v1";
  var found = {};
  try { found = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; }
  catch (e) { found = {}; }

  var DEFS = [
    { id: "sand",   name: "落沙",     hint: "在空白的沙地上连点两下。",               desc: "双击空白处，沙粒会从指尖倾泻而下。" },
    { id: "idle",   name: "走神",     hint: "什么都不做，等一等。",                   desc: "静置一分钟，梦质化会自己渗进来。" },
    { id: "code",   name: "暗号",     hint: "在搜索框里说出这片土地的名字。",         desc: "搜索「寻梦」，隐藏设定会短暂显形。" },
    { id: "mirror", name: "镜相",     hint: "老游戏玩家的肌肉记忆。",                 desc: "↑ ↑ ↓ ↓ ← → ← →，世界会翻到背面。" },
    { id: "poke",   name: "别点了",   hint: "有人不喜欢被反复戳。",                   desc: "连点同一张人物卡片五次。" },
    { id: "crash",  name: "崩盘",     hint: "阿罗城的沙盘经不起太多次危机。",         desc: "连点五次「制造危机」。" },
    { id: "fate",   name: "命数溢出", hint: "在同一格境界刻度上反复试探。",           desc: "连点同一格刻度五次。" }
  ];

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(found)); } catch (e) { /* 无痕模式等：忽略 */ }
  }
  function count() {
    return DEFS.filter(function (d) { return !!found[d.id]; }).length;
  }
  function toast(msg) { if (window.FX && FX.toast) FX.toast(msg); }

  function unlock(id, extra) {
    var d = DEFS.filter(function (x) { return x.id === id; })[0];
    if (!d || found[id]) return false;
    found[id] = Date.now();
    save();
    renderBadge();
    toast("✦ 拾遗「" + d.name + "」" + (extra ? " · " + extra : "") + "（" + count() + " / " + DEFS.length + "）");
    return true;
  }

  /* ---------------- 页脚徽章 ---------------- */
  function renderBadge() {
    var host = document.querySelector(".footer__bottom");
    if (!host) return;
    var b = host.querySelector(".egg-badge");
    if (!b) {
      b = document.createElement("button");
      b.type = "button";
      b.className = "egg-badge";
      b.setAttribute("aria-label", "打开彩蛋图鉴");
      b.addEventListener("click", openPanel);
      host.appendChild(b);
    }
    var n = count();
    b.textContent = "拾遗 " + n + " / " + DEFS.length;
    b.classList.toggle("is-full", n === DEFS.length);
  }

  function openPanel() {
    var wrap = document.createElement("div");
    wrap.className = "egg-panel";
    var head = document.createElement("p");
    head.className = "egg-panel__head";
    head.textContent = count() === DEFS.length
      ? "全部找到了。这片土地没有更多秘密了——至少现在没有。"
      : "这个归档站里藏着 " + DEFS.length + " 个小秘密。已发现 " + count() + " 个。";
    wrap.appendChild(head);
    DEFS.forEach(function (d, i) {
      var row = document.createElement("div");
      row.className = "egg-row " + (found[d.id] ? "is-found" : "is-locked");
      var no = document.createElement("span");
      no.className = "no";
      no.textContent = String(i + 1).padStart(2, "0");
      var body = document.createElement("div");
      var nm = document.createElement("div");
      nm.className = "nm";
      nm.textContent = found[d.id] ? d.name : "？？？";
      var ds = document.createElement("p");
      ds.className = "ds";
      ds.textContent = found[d.id] ? d.desc : "线索：" + d.hint;
      body.appendChild(nm); body.appendChild(ds);
      row.appendChild(no); row.appendChild(body);
      wrap.appendChild(row);
    });
    if (window.App && App.drawer) App.drawer("拾遗 · 彩蛋图鉴", wrap);
  }

  /* ---------------- 1. 落沙：双击空白处 ---------------- */
  var SAND_COLORS = ["#d8a544", "#c08a2e", "#b4472b", "#e9dfcc", "#8e8375", "#d9793f"];
  var sandCv = null, sandCtx = null, parts = [], sandRaf = 0;

  function resizeSand() {
    if (!sandCv) return;
    var d = Math.min(window.devicePixelRatio || 1, 2);
    sandCv.width = Math.round(innerWidth * d);
    sandCv.height = Math.round(innerHeight * d);
    sandCtx.setTransform(d, 0, 0, d, 0, 0);
  }
  function ensureSand() {
    if (sandCv) return;
    sandCv = document.createElement("canvas");
    sandCv.className = "egg-sand";
    sandCv.setAttribute("aria-hidden", "true");
    document.body.appendChild(sandCv);
    sandCtx = sandCv.getContext("2d");
    resizeSand();
    window.addEventListener("resize", resizeSand);
  }
  function spawnSand(x, y) {
    ensureSand();
    for (var i = 0; i < 260; i++) {
      var a = -Math.PI / 2 + (Math.random() - 0.5) * 1.9;
      var sp = 2.5 + Math.random() * 9;
      parts.push({
        x: x, y: y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 2,
        g: 0.16 + Math.random() * 0.13,
        life: 1, d: 0.005 + Math.random() * 0.009,
        size: 1.4 + Math.random() * 3.2,
        col: SAND_COLORS[(Math.random() * SAND_COLORS.length) | 0]
      });
    }
    if (!sandRaf) sandRaf = requestAnimationFrame(tickSand);
  }
  function tickSand() {
    sandCtx.clearRect(0, 0, innerWidth, innerHeight);
    for (var i = parts.length - 1; i >= 0; i--) {
      var p = parts[i];
      p.vy += p.g;
      p.vx *= 0.992;
      p.x += p.vx;
      p.y += p.vy;
      p.life -= p.d;
      if (p.life <= 0 || p.y > innerHeight + 24) { parts.splice(i, 1); continue; }
      sandCtx.globalAlpha = Math.max(0, Math.min(1, p.life));
      sandCtx.fillStyle = p.col;
      sandCtx.fillRect(p.x, p.y, p.size, p.size);
    }
    sandCtx.globalAlpha = 1;
    if (parts.length) { sandRaf = requestAnimationFrame(tickSand); }
    else { sandRaf = 0; sandCtx.clearRect(0, 0, innerWidth, innerHeight); }
  }

  function onDblClick(e) {
    var t = e.target;
    if (!t || !t.closest) return;
    if (t.closest("a,button,input,textarea,select,label,[contenteditable],.drawer,.palette,.lightbox,.takeover,.frame__box,.globe__stage,.ladder__ruler")) return;
    spawnSand(e.clientX, e.clientY);
    unlock("sand");
  }

  /* ---------------- 2. 走神：静置一分钟 ---------------- */
  var idleT = 0, idleAnim = 0, idleOn = false;
  // 允许测试脚本用 window.__EGG_IDLE_MS__ 缩短等待时间
  function idleMs() { return Number(window.__EGG_IDLE_MS__) || 60000; }

  function dreamNow() {
    var el = document.getElementById("dream");
    return el ? Number(el.value) || 0 : 0;
  }
  function stopIdle() {
    if (!idleOn) return;
    idleOn = false;
    clearInterval(idleAnim); idleAnim = 0;
    if (dreamNow() <= 31 && window.App) App.setDream(0, false);
  }
  function startIdle() {
    if (document.hidden) { resetIdle(); return; }
    if (dreamNow() > 5 || !window.App) { resetIdle(); return; }
    idleOn = true;
    var v = dreamNow();
    idleAnim = setInterval(function () {
      v += 1;
      App.setDream(v, false);
      if (v >= 30) {
        clearInterval(idleAnim); idleAnim = 0;
        unlock("idle", "你走神了，梦质开始渗入");
      }
    }, 220);
  }
  function resetIdle() {
    clearTimeout(idleT);
    if (idleOn) stopIdle();
    idleT = setTimeout(startIdle, idleMs());
  }

  /* ---------------- 3. 暗号：搜索「寻梦」 ---------------- */
  function reveal() {
    stopIdle();
    clearTimeout(idleT);
    var prev = dreamNow();
    App.setDream(85, false);
    toast("暗号正确——隐藏设定显形 6 秒");
    setTimeout(function () { if (window.App) App.setDream(prev, false); }, 6000);
  }
  function onInput(e) {
    var t = e.target;
    if (!t || t.id !== "paletteInput") return;
    var v = (t.value || "").trim();
    if (v === "寻梦" || v === "寻梦大地" || v.toLowerCase() === "xunmeng") {
      if (window.App) App.closePalette();
      var first = unlock("code");
      reveal();
      if (!first) toast("暗号正确——隐藏设定显形 6 秒");
    }
  }

  /* ---------------- 4. 镜相：方向键 ---------------- */
  var SEQ = ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight"];
  var ki = 0, kTimer = 0;
  function onKey(e) {
    if (e.key === SEQ[ki]) ki++;
    else ki = (e.key === SEQ[0]) ? 1 : 0;
    clearTimeout(kTimer);
    kTimer = setTimeout(function () { ki = 0; }, 2600);
    if (ki === SEQ.length) {
      ki = 0;
      var root = document.documentElement;
      root.classList.add("is-mirror");
      var first = unlock("mirror");
      if (!first) toast("镜相——你看到的是世界的背面");
      setTimeout(function () { root.classList.remove("is-mirror"); }, 5000);
    }
  }

  /* ---------------- 5 / 6 / 7：连点计数 ---------------- */
  function counter(key) {
    return { key: null, n: 0, t: 0 };
  }
  var poke = counter(), crisis = counter(), fate = counter();
  function bump(state, key, windowMs) {
    var now = Date.now();
    if (state.key !== key || now - state.t > windowMs) { state.key = key; state.n = 0; }
    state.n++;
    state.t = now;
    return state.n;
  }

  function onClick(e) {
    var t = e.target;
    if (!t || !t.closest) return;

    var card = t.closest(".roster__card");
    if (card) {
      var rid = card.getAttribute("data-rid") || "";
      var n = bump(poke, rid, 2600);
      var nm = (card.querySelector(".nm") || {}).textContent || "他";
      if (n === 5) { unlock("poke"); toast(nm + "：别点了。"); }
      else if (n === 10) toast(nm + "：……你还在点。");
      else if (n === 15) toast(nm + "：我记住你了。");
      return;
    }

    var btn = t.closest(".ticker__btn");
    if (btn) {
      var c = bump(crisis, "crisis", 4500);
      if (c === 5) {
        unlock("crash");
        document.querySelectorAll(".ticker__row").forEach(function (r) {
          r.classList.add("is-crash");
          setTimeout(function () { r.classList.remove("is-crash"); }, 2600);
        });
        toast("阿罗城交易所：今天第五次了，清算所已经在门口排队。");
      }
      return;
    }

    var tick = t.closest(".ladder__tick");
    if (tick) {
      var f = bump(fate, tick.getAttribute("data-i") || tick.textContent.slice(0, 4), 3000);
      if (f === 5) {
        unlock("fate");
        tick.classList.add("is-jitter");
        setTimeout(function () { tick.classList.remove("is-jitter"); }, 900);
        toast("命数溢出：这一格已经被你翻烂了。");
      }
    }
  }

  /* ---------------- 启动 ---------------- */
  function init() {
    document.addEventListener("dblclick", onDblClick);
    document.addEventListener("click", onClick);
    document.addEventListener("input", onInput);
    document.addEventListener("keydown", onKey);

    // 打字、点击、拖动都算「还在场」，只有真的没人理才叫走神
    ["pointerdown", "keydown", "wheel", "touchstart", "touchmove", "input", "click", "dblclick"].forEach(function (ev) {
      window.addEventListener(ev, resetIdle, { passive: true });
    });
    resetIdle();

    renderBadge();
    if (window.Store && Store.subscribe) {
      Store.subscribe(function () { setTimeout(renderBadge, 0); });
    }
    // 页脚可能稍后才渲染出来
    setTimeout(renderBadge, 400);
    setTimeout(renderBadge, 1500);
  }

  return {
    init: init,
    defs: DEFS,
    found: function () { return JSON.parse(JSON.stringify(found)); },
    count: count,
    unlock: unlock,
    openPanel: openPanel,
    reset: function () { found = {}; save(); renderBadge(); }
  };
})();

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { window.Eggs.init(); });
else window.Eggs.init();

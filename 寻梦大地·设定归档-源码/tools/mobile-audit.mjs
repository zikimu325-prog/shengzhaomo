// 手机端适配审计：无依赖 CDP，模拟真实手机（触摸 + DPR3），找出横向溢出、
// 过小的点击目标、字体未加载、脚本错误等问题。
// 用法： node tools/mobile-audit.mjs [输出目录] [url]
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.resolve(ROOT, process.argv[2] || "_shots");
const RAW_URL = process.argv[3];
const URL_ = !RAW_URL
  ? pathToFileURL(path.join(ROOT, "index.html")).href
  : (/^(https?|file):/i.test(RAW_URL) ? RAW_URL : pathToFileURL(path.resolve(RAW_URL)).href);
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9800 + Math.floor(Math.random() * 300);
const PROFILE = path.join(tmpdir(), "wb-mob-" + PORT);
const DPR = Number(process.env.DPR || 3);   // 截图太大时用 DPR=1 跑一遍方便看

mkdirSync(OUT, { recursive: true });

const chrome = spawn(CHROME, [
  "--headless=new",
  "--remote-debugging-port=" + PORT,
  "--disable-gpu",
  "--hide-scrollbars",
  "--allow-file-access-from-files",
  "--window-size=390,844",
  "--user-data-dir=" + PROFILE,
  "about:blank",
], { stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function target() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await r.json();
      const page = list.find((t) => t.type === "page");
      if (page) return page;
    } catch {}
    await sleep(250);
  }
  throw new Error("Chrome 没有起来");
}

const errors = [];

async function main() {
  const t = await target();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id);
      pending.delete(m.id);
      m.error ? rej(new Error(m.error.message)) : res(m.result);
      return;
    }
    if (m.method === "Runtime.exceptionThrown") {
      const d = m.params.exceptionDetails;
      errors.push((d.exception && d.exception.description) || d.text);
    }
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") {
      errors.push("console.error: " + m.params.args.map((a) => a.value ?? a.description ?? "").join(" "));
    }
    if (m.method === "Log.entryAdded" && m.params.entry.level === "error") {
      errors.push("log: " + m.params.entry.text + " " + (m.params.entry.url || ""));
    }
  };
  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const i = ++id;
      pending.set(i, { res, rej });
      ws.send(JSON.stringify({ id: i, method, params }));
    });

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Log.enable");
  // iPhone 14 Pro 尺寸 + 触摸
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: DPR, mobile: true });
  await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await send("Emulation.setUserAgentOverride", {
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
  });
  await send("Page.navigate", { url: URL_ });
  await sleep(4500);

  const ev = async (expr) => {
    const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + " :: " + expr);
    return r.result.value;
  };
  const shot = async (name) => {
    const r = await send("Page.captureScreenshot", { format: "png" });
    writeFileSync(path.join(OUT, name + ".png"), Buffer.from(r.data, "base64"));
  };
  const scrollTo = async (sel, off = -110) => {
    const r = await ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return 'no '+${JSON.stringify(sel)};const y=e.getBoundingClientRect().top+window.scrollY+(${off});window.scrollTo({top:y,behavior:'instant'});return 'ok'})()`);
    await sleep(1000);
    return r;
  };

  // ---------- 审计：横向溢出 ----------
  const overflow = await ev(`(()=>{
    const vw = document.documentElement.clientWidth;
    const out = [];
    const seen = new Set();
    document.querySelectorAll('body *').forEach(el=>{
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return;
      const over = Math.round(Math.max(r.right - vw, -r.left));
      if (over > 1) {
        // 只报告"自己溢出"且父级没有可横向滚动的元素
        let p = el.parentElement, scrollable = false;
        while (p && p !== document.body) {
          const cs = getComputedStyle(p);
          if (/(auto|scroll)/.test(cs.overflowX)) { scrollable = true; break; }
          p = p.parentElement;
        }
        if (scrollable) return;
        const key = el.className + '|' + el.tagName;
        if (seen.has(key)) return; seen.add(key);
        out.push({ sel: el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\\s+/).join('.') : ''), over, w: Math.round(r.width) });
      }
    });
    return { vw, scrollW: document.documentElement.scrollWidth, bodyScrollW: document.body.scrollWidth, items: out.slice(0, 40) };
  })()`);

  // ---------- 审计：过小的点击目标 ----------
  const small = await ev(`(()=>{
    const out = []; const seen = new Set();
    document.querySelectorAll('button, a, input, select, textarea, [role=button], [tabindex="0"]').forEach(el=>{
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      if (el.closest('[hidden]')) return;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none') return;
      if (r.height < 32 || r.width < 32) {
        const key = el.tagName + '.' + el.className;
        if (seen.has(key)) return; seen.add(key);
        var chain = []; var pp = el;
        for (var q = 0; q < 4 && pp; q++) { chain.push(pp.tagName.toLowerCase() + (typeof pp.className === 'string' && pp.className ? '.' + pp.className.trim().split(/\\s+/)[0] : '')); pp = pp.parentElement; }
        out.push({ sel: el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\\s+/)[0] : ''), w: Math.round(r.width), h: Math.round(r.height), text: (el.textContent||'').trim().slice(0,12), path: chain.join(' < ') });
      }
    });
    return out.slice(0, 40);
  })()`);

  // ---------- 审计：小字号（<11px 实际渲染） ----------
  const tiny = await ev(`(()=>{
    const out = []; const seen = new Set();
    document.querySelectorAll('body *').forEach(el=>{
      if (!el.childNodes.length) return;
      let hasText = false;
      el.childNodes.forEach(n=>{ if (n.nodeType === 3 && n.textContent.trim()) hasText = true; });
      if (!hasText) return;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (fs < 11) {
        const key = el.tagName + '.' + el.className + fs;
        if (seen.has(key)) return; seen.add(key);
        out.push({ sel: el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\\s+/)[0] : ''), fs: +fs.toFixed(1), text: el.textContent.trim().slice(0,14) });
      }
    });
    return out.slice(0, 30);
  })()`);

  // ---------- 审计：固定定位遮挡 / topbar 高度 ----------
  const meta = await ev(`(()=>{
    const tb = document.getElementById('topbar');
    const hero = document.querySelector('.hero');
    return {
      vw: innerWidth, vh: innerHeight,
      topbarH: tb ? Math.round(tb.getBoundingClientRect().height) : 0,
      topbarVar: getComputedStyle(document.documentElement).getPropertyValue('--topbar-h').trim(),
      heroH: hero ? Math.round(hero.getBoundingClientRect().height) : 0,
      heroMinH: hero ? getComputedStyle(hero).minHeight : '',
      docH: document.documentElement.scrollHeight,
      fontsLoaded: [...document.fonts].filter(f=>f.status==='loaded').length,
      fontsTotal: document.fonts.size,
      noto: document.fonts.check('400 16px "Noto Sans SC Variable"','寻梦大地'),
      archivo: document.fonts.check('700 16px Archivo'),
      canvasCount: document.querySelectorAll('canvas').length,
      dpr: devicePixelRatio,
      touch: 'ontouchstart' in window || navigator.maxTouchPoints > 0,
    };
  })()`);

  console.log("META", JSON.stringify(meta, null, 1));
  console.log("OVERFLOW", JSON.stringify(overflow, null, 1));
  console.log("SMALL_TARGETS", JSON.stringify(small, null, 1));
  console.log("TINY_TEXT", JSON.stringify(tiny, null, 1));

  // ---------- 截图 ----------
  await ev(`window.scrollTo({top:0,behavior:'instant'})`);
  await sleep(1200);
  await shot("m01-hero");

  const targets = [
    ["m02-fold", "#cur-fold"],
    ["m03-ladder", "#cur-ladder"],
    ["m04-globe", "#cur-globe"],
    ["m05-route", "#cur-route"],
    ["m06-ticker", "#cur-ticker"],
    ["m07-roster", "#cur-roster"],
    ["m08-loop", "#cur-loop"],
    ["m09-dualtree", "#cur-dualtree"],
    ["m10-meter", "#cur-meter"],
    ["m11-matrix", "#cur-matrix"],
    ["m12-gallery", "#cur-gallery"],
    ["m13-archive", "#archivePanel"],
    ["m14-footer", "#footer"],
  ];
  for (const [name, sel] of targets) {
    const r = await scrollTo(sel);
    if (r !== "ok") console.log("MISS", name, sel);
    await shot(name);
  }

  // 抽屉 / 面板 / 编辑模式
  await ev(`window.App.openProfile('r-01')`);
  await sleep(800);
  await shot("m15-profile");
  await ev(`window.App.closeDrawer()`);
  await sleep(300);

  await ev(`window.App.openPalette()`);
  await sleep(400);
  await ev(`(()=>{const i=document.getElementById('paletteInput');i.value='恒相';i.dispatchEvent(new Event('input'));})()`);
  await sleep(500);
  await shot("m16-palette");
  await ev(`window.App.closePalette()`);
  await sleep(300);

  await ev(`window.App.setEdit(true)`);
  await sleep(500);
  await scrollTo("#cur-loop", -140);
  await shot("m17-edit");
  await ev(`window.Editor.openBlock('cur-loop')`);
  await sleep(800);
  await shot("m18-editor-drawer");
  await ev(`window.App.closeDrawer(); window.App.setEdit(false)`);
  await sleep(300);

  await ev(`window.App.setDream(100,false)`);
  await sleep(1200);
  await shot("m19-takeover");
  await ev(`document.getElementById('btnPurify').click()`);
  await sleep(600);

  console.log("ERRORS", errors.length);
  errors.slice(0, 20).forEach((e) => console.log("  !", e));

  ws.close();
  chrome.kill();
  try { rmSync(PROFILE, { recursive: true, force: true }); } catch {}
}

main().catch((e) => {
  console.error("FATAL", e);
  chrome.kill();
  process.exit(1);
});

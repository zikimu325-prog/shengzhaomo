// 验收「节级抽屉式折叠」
// 用法： node tools/probe-fold.mjs
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "_shots11");
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9500 + Math.floor(Math.random() * 190);
const PROFILE = path.join(tmpdir(), "wb-fold-" + PORT);
const URL = pathToFileURL(path.join(ROOT, "index.html")).href;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(OUT, { recursive: true });

const chrome = spawn(CHROME, [
  "--headless=new", "--remote-debugging-port=" + PORT, "--disable-gpu",
  "--hide-scrollbars", "--allow-file-access-from-files",
  "--window-size=1440,940", "--user-data-dir=" + PROFILE, "about:blank",
], { stdio: "ignore" });

async function target() {
  for (let i = 0; i < 60; i++) {
    try {
      const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const p = l.find((t) => t.type === "page");
      if (p) return p;
    } catch {}
    await sleep(250);
  }
  throw new Error("no chrome");
}

try {
  const t = await target();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  let id = 0;
  const pend = new Map();
  const errors = [];
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.text + " " + (m.params.exceptionDetails.exception?.description || ""));
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push("console.error: " + m.params.args.map((a) => a.value || a.description).join(" "));
    if (m.id && pend.has(m.id)) {
      const { res, rej } = pend.get(m.id);
      pend.delete(m.id);
      m.error ? rej(new Error(m.error.message)) : res(m.result);
    }
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const i = ++id; pend.set(i, { res, rej });
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  const ev = async (x) => {
    const r = await send("Runtime.evaluate", { expression: x, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
    return r.result.value;
  };
  const shot = async (name) => {
    const r = await send("Page.captureScreenshot", { format: "png" });
    writeFileSync(path.join(OUT, name), Buffer.from(r.data, "base64"));
  };

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 940, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: URL });
  for (let i = 0; i < 40; i++) {
    await sleep(400);
    if (await ev(`!!document.querySelector('.sec__toggle')`).catch(() => false)) break;
  }
  await sleep(1500);

  const state = `(() => {
    const secs = [...document.querySelectorAll('.sec')];
    const open = secs.filter(s => s.classList.contains('is-open'));
    const vis = (s) => {
      const b = s.querySelector('.sec__body');
      return b ? getComputedStyle(b).display !== 'none' : false;
    };
    const row = (s) => {
      const h = s.querySelector('.sec__head').getBoundingClientRect();
      return Math.round(h.height);
    };
    return {
      total: secs.length,
      open: open.length,
      bodyVisible: secs.filter(vis).length,
      docH: document.documentElement.scrollHeight,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      avgRowH: Math.round(secs.reduce((a, s) => a + row(s), 0) / Math.max(1, secs.length)),
      uninitBlocks: [...document.querySelectorAll('.blk')].filter(b => b.__init).length,
      ctrl: document.querySelectorAll('.sec__ctrl').length
    };
  })()`;

  console.log("① 默认全收起  " + JSON.stringify(await ev(state)));
  await ev(`window.scrollTo({ top: 1200, behavior: 'instant' })`);
  await sleep(500);
  await shot("01-all-collapsed.png");

  // ② 点开第一节
  await ev(`document.querySelector('.sec__toggle').click()`);
  await sleep(900);
  console.log("② 点开第一节  " + JSON.stringify(await ev(state)));
  await ev(`(() => { const s = document.querySelector('.sec.is-open'); s.scrollIntoView({behavior:'instant', block:'start'}); })()`);
  await sleep(500);
  await shot("02-one-open.png");

  // ③ 点开一个「还没开、且带画布」的节，确认画布真的初始化了
  const canvasSec = await ev(`(() => {
    const s = [...document.querySelectorAll('.sec')].find(x => !x.classList.contains('is-open') && x.querySelector('canvas[data-fx]'));
    if (!s) return null;
    s.scrollIntoView({ behavior: 'instant', block: 'start' });
    s.querySelector('.sec__toggle').click();
    return { id: s.id, title: s.querySelector('.sec__title-t').textContent.slice(0, 20) };
  })()`);
  await sleep(1400);
  const canvasInfo = await ev(`(() => {
    const s = document.getElementById(${JSON.stringify(canvasSec ? canvasSec.id : "")});
    if (!s) return null;
    const c = s.querySelector('canvas[data-fx]');
    return c ? {
      open: s.classList.contains('is-open'),
      canvasPx: c.width + 'x' + c.height,
      cssPx: Math.round(c.clientWidth) + 'x' + Math.round(c.clientHeight),
      stillUninit: [...s.querySelectorAll('.blk')].some(b => b.__init)
    } : { open: s.classList.contains('is-open'), canvas: null };
  })()`);
  console.log("③ 画布节 " + JSON.stringify(canvasSec) + " → " + JSON.stringify(canvasInfo));
  await shot("03-canvas-open.png");

  // ④ 第一章全部展开
  await ev(`document.querySelector('[data-act="sec-open-all"]').click()`);
  await sleep(1400);
  console.log("④ 第一章全展开 " + JSON.stringify(await ev(state)));

  // ⑤ 第一章全部收起
  await ev(`document.querySelector('[data-act="sec-close-all"]').click()`);
  await sleep(900);
  console.log("⑤ 第一章全收起 " + JSON.stringify(await ev(state)));

  // ⑥ 目录跳进收起的节（走真实的目录点击路径）
  const jump = await ev(`(() => {
    const target = [...document.querySelectorAll('.sec')].find(s => !s.classList.contains('is-open'));
    const id = target.id;
    const before = target.classList.contains('is-open');
    document.getElementById('tocKey').click();
    const row = document.querySelector('[data-go="' + id + '"]');
    if (row) row.click();
    return { id, before, hasRow: !!row, after: target.classList.contains('is-open') };
  })()`);
  await sleep(1200);
  console.log("⑥ 目录跳转    " + JSON.stringify(jump));
  await ev(`document.querySelector('[data-toc-close]').click()`);
  await sleep(400);

  // ⑦ 搜索定位到收起节里的块
  const jump2 = await ev(`(() => {
    const sec = [...document.querySelectorAll('.sec')].find(s => !s.classList.contains('is-open') && s.querySelector('.blk'));
    const blk = sec.querySelector('.blk');
    const before = sec.classList.contains('is-open');
    App.jump(blk.id);
    return { sec: sec.id, blk: blk.id, before, after: sec.classList.contains('is-open') };
  })()`);
  await sleep(1200);
  console.log("⑦ 搜索定位    " + JSON.stringify(jump2));

  // ⑧ 页面高度都花在哪儿
  const tall = await ev(`(() => {
    const out = [];
    document.querySelectorAll('main > *, .chapter').forEach(el => {
      const r = el.getBoundingClientRect();
      if (r.height > 400) out.push({ sel: el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : ''), h: Math.round(r.height) });
    });
    const arch = document.getElementById('archivePanel');
    return { tall: out, archH: arch ? Math.round(arch.getBoundingClientRect().height) : null };
  })()`);
  console.log("⑧ 高度分布    " + JSON.stringify(tall));

  // ⑧ 刷新后状态保持
  await send("Page.reload");
  for (let i = 0; i < 40; i++) {
    await sleep(400);
    if (await ev(`!!document.querySelector('.sec__toggle')`).catch(() => false)) break;
  }
  await sleep(1200);
  console.log("⑨ 刷新后      " + JSON.stringify(await ev(state)));

  // ⑨ 窄屏
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send("Emulation.setTouchEmulationEnabled", { enabled: true });
  await sleep(900);
  console.log("⑨ 窄屏        " + JSON.stringify(await ev(state)));
  await ev(`window.scrollTo({ top: 1400, behavior: 'instant' })`);
  await sleep(600);
  await shot("04-mobile-collapsed.png");

  console.log("ERRORS " + errors.length + (errors.length ? " " + JSON.stringify(errors.slice(0, 5)) : ""));
  ws.close();
} finally {
  chrome.kill();
  try { rmSync(PROFILE, { recursive: true, force: true }); } catch {}
}

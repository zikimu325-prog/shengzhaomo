// 验收扁球体舆图升级后的实际行为：图层开关、年代轴、测距估算、缩放、标签避让、窄屏。
// 用法： node tools/probe-globe.mjs
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "_shots13");
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9700 + Math.floor(Math.random() * 190);
const PROFILE = path.join(tmpdir(), "wb-globe-" + PORT);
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

const errors = [];
try {
  const t = await target();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  let id = 0;
  const pend = new Map();
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.text);
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") {
      errors.push(m.params.args.map((a) => a.value || a.description).join(" "));
    }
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
    if (await ev(`!!document.querySelector('.globe__stage canvas')`).catch(() => false)) break;
  }
  await sleep(1200);

  // 舆图在 s-02-02，默认折叠 → 先拉开
  await ev(`(() => {
    const sec = document.querySelector('.globe').closest('.sec');
    if (sec && !sec.classList.contains('is-open')) sec.querySelector('.sec__toggle').click();
  })()`);
  await sleep(1600);

  // ① 结构
  const struct = await ev(`(() => {
    const g = document.querySelector('.globe');
    const cv = g.querySelector('canvas');
    return {
      canvas: [cv.width, cv.height],
      eraSlider: !!g.querySelector('.globe__era-slider'),
      eraOut: (g.querySelector('.globe__era-out') || {}).textContent || '',
      eraNote: (g.querySelector('.globe__era-note') || {}).textContent.slice(0, 40),
      layers: [...g.querySelectorAll('.globe__lg')].map(b => ({
        id: b.dataset.layer, nm: b.querySelector('.nm').textContent,
        pressed: b.getAttribute('aria-pressed'),
        swatchPaths: b.querySelectorAll('svg path, svg rect, svg circle').length
      })),
      tools: [...g.querySelectorAll('.globe__tool')].map(b => b.textContent),
      pins: g.querySelectorAll('.globe__pin').length,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth
    };
  })()`);
  console.log("① 结构 " + JSON.stringify(struct, null, 1));

  // ② 滚到舆图并截图（默认：商路 + 游沙城）
  await ev(`document.querySelector('.globe').scrollIntoView({ behavior: 'instant', block: 'start' })`);
  await sleep(700);
  await shot("01-default.png");
  const stageBox = await ev(`(() => {
    const r = document.querySelector('.globe__stage').getBoundingClientRect();
    return { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) };
  })()`);
  writeFileSync(path.join(OUT, "stage-box.json"), JSON.stringify(stageBox));
  console.log("② 画布位置 " + JSON.stringify(stageBox));

  // ③ 打开全部图层
  await ev(`(() => {
    document.querySelectorAll('.globe__lg[aria-pressed="false"]').forEach(b => b.click());
  })()`);
  await sleep(900);
  await shot("02-all-layers.png");

  // ④ 年代轴拖到最早
  const era = await ev(`(() => {
    const s = document.querySelector('.globe__era-slider');
    const before = document.querySelectorAll('.globe__pin.is-unknown').length;
    s.value = '0';
    s.dispatchEvent(new Event('input', { bubbles: true }));
    return { before, after: document.querySelectorAll('.globe__pin.is-unknown').length,
             out: document.querySelector('.globe__era-out').textContent,
             disabled: document.querySelectorAll('.globe__pin[disabled]').length };
  })()`);
  await sleep(900);
  console.log("④ 年代轴 " + JSON.stringify(era));
  await shot("03-era-1068.png");

  // ⑤ 测距：中央王国 → 学院城
  const trip = await ev(`(() => {
    document.querySelector('.globe__era-slider').value = '5';
    document.querySelector('.globe__era-slider').dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('.globe__tool').click();
    const byId = (id) => document.querySelector('.globe__pin[data-id="' + id + '"]');
    byId('zhongyang').click();
    byId('xueyuan').click();
    const t = document.querySelector('.globe__trip');
    return {
      mode: document.querySelector('.globe__tool').getAttribute('aria-pressed'),
      hidden: t.hidden,
      rows: [...t.querySelectorAll('.globe__trip-row')].map(r =>
        [...r.children].map(c => c.textContent).join(' | '))
    };
  })()`);
  await sleep(900);
  console.log("⑤ 测距 " + JSON.stringify(trip, null, 1));
  await shot("04-measure.png");

  // ⑥ Esc 退出测距
  const esc = await ev(`(() => {
    const cv = document.querySelector('.globe__stage canvas');
    cv.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    return { pressed: document.querySelector('.globe__tool').getAttribute('aria-pressed'),
             tripHidden: document.querySelector('.globe__trip').hidden };
  })()`);
  console.log("⑥ Esc " + JSON.stringify(esc));

  // ⑦ 缩放
  const zoom = await ev(`(() => {
    const cv = document.querySelector('.globe__stage canvas');
    const px = (s) => { const c = document.createElement('canvas'); return s; };
    document.querySelector('[data-zoom="in"]').click();
    return { ok: true };
  })()`);
  await sleep(900);
  await shot("05-zoomed.png");

  // ⑧ 窄屏
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await sleep(900);
  await ev(`document.querySelector('.globe').scrollIntoView({ behavior: 'instant', block: 'start' })`);
  await sleep(700);
  const mob = await ev(`(() => {
    const g = document.querySelector('.globe');
    const bad = [];
    g.querySelectorAll('.globe__lg, .globe__tool, .globe__ctrl button, .globe__trip-row, .globe__pin')
      .forEach(el => { const r = el.getBoundingClientRect();
        if (r.right > window.innerWidth + 1 || r.left < -1) bad.push(el.className + ' ' + Math.round(r.left) + '~' + Math.round(r.right)); });
    return { overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth, bad };
  })()`);
  console.log("⑧ 窄屏 " + JSON.stringify(mob));
  await shot("06-mobile.png");

  console.log("ERRORS " + errors.length + (errors.length ? " " + JSON.stringify(errors.slice(0, 5)) : ""));
} finally {
  chrome.kill();
  await sleep(300);
  try { rmSync(PROFILE, { recursive: true, force: true }); } catch {}
}

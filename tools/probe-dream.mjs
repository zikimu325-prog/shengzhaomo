// 复现「梦质化拉到 100% 后界面全黑、无法调回」
// 用法： node tools/probe-dream.mjs
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "_shots9");
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9600 + Math.floor(Math.random() * 190);
const PROFILE = path.join(tmpdir(), "wb-dream-" + PORT);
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
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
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
    if (await ev(`!!document.querySelector('.blk')`).catch(() => false)) break;
  }
  await sleep(1200);

  const probe = `(() => {
    const vh = window.innerHeight, vw = window.innerWidth;
    const box = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        top: Math.round(r.top), left: Math.round(r.left),
        w: Math.round(r.width), h: Math.round(r.height),
        inView: r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw
      };
    };
    const bodyFilter = getComputedStyle(document.body).filter;
    return {
      scrollY: Math.round(window.scrollY),
      bodyFilter,
      topbar: box('.topbar'),
      tocKey: box('.toc-key'),
      takeover: box('.takeover'),
      takeoverHidden: document.getElementById('takeover').hidden,
      purifyBtn: box('#btnPurify'),
      dreamOut: (document.getElementById('dreamOut') || {}).textContent,
      level: document.documentElement.getAttribute('data-dream-level')
    };
  })()`;

  // ① 页面顶部，0%
  console.log("A 顶部 0%   " + JSON.stringify(await ev(probe)));

  // ② 滚到中段，0%
  await ev(`window.scrollTo({ top: 20000, behavior: 'instant' })`);
  await sleep(600);
  console.log("B 中段 0%   " + JSON.stringify(await ev(probe)));

  // ③ 拉到 45%（level 1）
  await ev(`(() => { const s = document.getElementById('dream'); s.value = '45'; s.dispatchEvent(new Event('input', {bubbles:true})); })()`);
  await sleep(900);
  console.log("C 中段 45%  " + JSON.stringify(await ev(probe)));
  await shot("dream-45-scrolled.png");

  // ④ 拉到 100%（level 3）
  await ev(`(() => { const s = document.getElementById('dream'); s.value = '100'; s.dispatchEvent(new Event('input', {bubbles:true})); })()`);
  await sleep(1200);
  console.log("D 中段 100% " + JSON.stringify(await ev(probe)));
  await shot("dream-100-scrolled.png");

  // ⑤ 净化按钮在视口里吗？试着点
  const clickable = await ev(`(() => {
    const b = document.getElementById('btnPurify');
    const r = b.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const top = document.elementFromPoint(cx, cy);
    return {
      center: [Math.round(cx), Math.round(cy)],
      inView: r.bottom > 0 && r.top < window.innerHeight,
      hit: top ? (top.id || top.className || top.tagName) : null,
      hitIsBtn: top === b || b.contains(top)
    };
  })()`);
  console.log("E 净化按钮  " + JSON.stringify(clickable));

  ws.close();
} finally {
  chrome.kill();
  try { rmSync(PROFILE, { recursive: true, force: true }); } catch {}
}

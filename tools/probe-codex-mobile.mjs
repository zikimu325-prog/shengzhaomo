// 窄屏下图版组件的渲染验收：390 宽，检查横向溢出与标本可读性。
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "_shots19");
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9700 + Math.floor(Math.random() * 190);
const PROFILE = path.join(tmpdir(), "wb-platem-" + PORT);
const URL = pathToFileURL(path.join(ROOT, "index.html")).href;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(OUT, { recursive: true });

const chrome = spawn(CHROME, [
  "--headless=new", "--remote-debugging-port=" + PORT, "--disable-gpu",
  "--hide-scrollbars", "--allow-file-access-from-files",
  "--window-size=390,1400", "--user-data-dir=" + PROFILE, "about:blank",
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
  const errs = [];
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.method === "Runtime.exceptionThrown") errs.push(m.params.exceptionDetails.text);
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

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 1400, deviceScaleFactor: 2, mobile: true });
  await send("Page.navigate", { url: URL });
  await sleep(2500);
  await ev(`(() => { document.querySelectorAll('.sec').forEach(s => s.classList.add('is-open'));
    document.querySelectorAll('.rv, .rv-line').forEach(e => e.classList.add('is-in')); return 1; })()`);
  await sleep(1200);

  for (const sel of ["#cur-scroll-academy", "#cur-rota-fate"]) {
    for (let i = 0; i < 40; i++) {
      const top = await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)});
        const y = e.getBoundingClientRect().top + (window.scrollY || document.documentElement.scrollTop);
        window.scrollTo(0, y - 60);
        return e.getBoundingClientRect().top; })()`);
      await sleep(220);
      if (top > 20 && top < 160) break;
    }
    await sleep(800);
    const info = await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)});
      return JSON.stringify({ w: Math.round(e.getBoundingClientRect().width),
        sw: document.documentElement.scrollWidth, vw: innerWidth,
        eras: e.querySelectorAll('.scroll__era').length,
        rows: e.querySelectorAll('.rota__row').length,
        dialW: Math.round((e.querySelector('.rota__dial svg')||{getBoundingClientRect:()=>({width:0})}).getBoundingClientRect().width),
        sheetW: Math.round((e.querySelector('.scroll__sheet')||{getBoundingClientRect:()=>({width:0})}).getBoundingClientRect().width) }); })()`);
    console.log("INFO", sel, info);
    const r = await send("Page.captureScreenshot", { format: "png" });
    writeFileSync(path.join(OUT, "mobile-" + sel.replace("#cur-", "") + ".png"), Buffer.from(r.data, "base64"));
  }
  console.log("ERRORS", errs.length, errs.slice(0, 3).join(" | "));
} finally {
  chrome.kill();
}

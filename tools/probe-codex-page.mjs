// 验收：编年卷轴与命数轮接进页面后的实际渲染。截图 + 控制台错误 + 交互。
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "_shots19");
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9700 + Math.floor(Math.random() * 190);
const PROFILE = path.join(tmpdir(), "wb-codexpage-" + PORT);
const URL = pathToFileURL(path.join(ROOT, "index.html")).href;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(OUT, { recursive: true });

const chrome = spawn(CHROME, [
  "--headless=new", "--remote-debugging-port=" + PORT, "--disable-gpu",
  "--hide-scrollbars", "--allow-file-access-from-files",
  "--window-size=1440,1000", "--user-data-dir=" + PROFILE, "about:blank",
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
    if (m.method === "Runtime.exceptionThrown") errs.push(m.params.exceptionDetails.text + " " + (m.params.exceptionDetails.exception?.description || ""));
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errs.push("console.error: " + m.params.args.map(a => a.value || a.description).join(" "));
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
  const shotEl = async (sel, name) => {
    const ok = await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; return 1; })()`);
    if (!ok) { console.log("MISS", sel); return; }
    // 站点用 Lenis 接管滚动，scrollIntoView 不一定生效：先试 scrollTo，不够再发真实滚轮事件。
    for (let i = 0; i < 40; i++) {
      const y = await ev(`(() => {
        const e = document.querySelector(${JSON.stringify(sel)});
        const top = e.getBoundingClientRect().top + (window.scrollY || document.documentElement.scrollTop);
        const cur = window.scrollY || document.documentElement.scrollTop || 0;
        if (Math.abs(cur - (top - 90)) < 40) return cur;
        window.scrollTo(0, top - 90);
        const now = window.scrollY || document.documentElement.scrollTop || 0;
        if (Math.abs(now - (top - 90)) > 40) {
          const ev = new WheelEvent('wheel', { deltaY: (top - 90) - now, bubbles: true, cancelable: true });
          (document.scrollingElement || document.documentElement).dispatchEvent(ev);
          window.dispatchEvent(ev);
        }
        return now;
      })()`);
      await sleep(250);
      const cur = await ev(`window.scrollY || document.documentElement.scrollTop || 0`);
      const top = await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return e.getBoundingClientRect().top; })()`);
      if (top > 40 && top < 200) break;
    }
    await sleep(900);
    const r = await send("Page.captureScreenshot", { format: "png" });
    writeFileSync(path.join(OUT, name), Buffer.from(r.data, "base64"));
    console.log("SHOT", name);
  };

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1560, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: URL });
  await sleep(2500);

  // 展开第一章第一节与第八节，图版在抽屉里
  await ev(`(() => {
    document.querySelectorAll('.sec').forEach(s => s.classList.add('is-open'));
    document.querySelectorAll('.rv, .rv-line').forEach(e => e.classList.add('is-in'));
    return 1;
  })()`);
  await sleep(1200);

  const info = await ev(`JSON.stringify({
    scrolls: document.querySelectorAll('.scroll').length,
    eras: document.querySelectorAll('.scroll__era').length,
    events: document.querySelectorAll('.scroll__ev').length,
    vines: Array.from(document.querySelectorAll('.scroll__vine svg')).map(s => s.__meta),
    rotas: document.querySelectorAll('.rota').length,
    rows: document.querySelectorAll('.rota__row').length,
    dial: !!document.querySelector('.rota__dial svg')
  })`);
  console.log("INFO", info);

  await shotEl("#cur-scroll-academy", "scroll.png");
  await shotEl("#cur-rota-fate", "rota.png");

  // 交互一：点图例第 3 行（清相），指针应转到 150 命数，读数跟着换
  const b1 = await ev(`document.querySelector('#cur-rota-fate .rota__read').innerText.replace(/\\s+/g,' ')`);
  await ev(`document.querySelectorAll('#cur-rota-fate .rota__row')[3].click()`);
  await sleep(400);
  const a1 = await ev(`document.querySelector('#cur-rota-fate .rota__read').innerText.replace(/\\s+/g,' ')`);
  console.log("LEGEND", b1, "->", a1);
  await shotEl("#cur-rota-fate", "rota-click.png");

  // 交互二：卷轴横向滚到第三栏，读数应换成纪元 III
  const b2 = await ev(`document.querySelector('#cur-scroll-academy .scroll__read').innerText.replace(/\\s+/g,' ')`);
  await ev(`(() => { const v = document.querySelector('#cur-scroll-academy .scroll__viewport'); v.scrollLeft = v.scrollWidth; v.dispatchEvent(new Event('scroll')); return 1; })()`);
  await sleep(400);
  const a2 = await ev(`document.querySelector('#cur-scroll-academy .scroll__read').innerText.replace(/\\s+/g,' ')`);
  console.log("SCROLL", b2, "->", a2);
  await shotEl("#cur-scroll-academy", "scroll-end.png");

  // 溢出检查
  const ov = await ev(`JSON.stringify({
    sw: document.documentElement.scrollWidth, vw: window.innerWidth,
    sheetW: Math.round(document.querySelector('#cur-scroll-academy .scroll__sheet').getBoundingClientRect().width),
    vpW: Math.round(document.querySelector('#cur-scroll-academy .scroll__viewport').getBoundingClientRect().width)
  })`);
  console.log("OVERFLOW", ov);

  console.log("ERRORS", errs.length, errs.slice(0, 5).join(" | "));
} finally {
  chrome.kill();
}

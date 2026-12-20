// 验收 js/draw.js 接进页面后的实际效果：章节头（等高线 + 标尺）截图与量测。
// 用法： node tools/probe-draw.mjs
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "_shots7");
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9700 + Math.floor(Math.random() * 190);
const PROFILE = path.join(tmpdir(), "wb-draw-" + PORT);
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
    if (await ev(`!!document.querySelector('.chapter__ruler svg')`).catch(() => false)) break;
  }
  await sleep(1500);

  // 量测：每章的等高线线数 / 标尺刻度数 / 有没有横向溢出
  const report = await ev(`(() => {
    const out = [];
    document.querySelectorAll('.chapter').forEach(ch => {
      const head = ch.querySelector('.chapter__head');
      const topo = ch.querySelector('.chapter__topo');
      const ruler = ch.querySelector('.chapter__ruler');
      const hb = head.getBoundingClientRect();
      const tb = topo ? topo.getBoundingClientRect() : null;
      const rb = ruler ? ruler.getBoundingClientRect() : null;
      out.push({
        id: ch.id,
        no: (ch.querySelector('.chapter__no') || {}).textContent || '',
        topoPaths: topo ? topo.querySelectorAll('path').length : 0,
        topoBox: tb ? [Math.round(tb.left), Math.round(tb.top), Math.round(tb.width), Math.round(tb.height)] : null,
        rulerTicks: ruler ? ruler.querySelectorAll('path').length : 0,
        rulerBox: rb ? [Math.round(rb.left), Math.round(rb.top), Math.round(rb.width), Math.round(rb.height)] : null,
        headBox: [Math.round(hb.left), Math.round(hb.top), Math.round(hb.width), Math.round(hb.height)],
        // 标尺是否落在章节头下边框之外（不该压住头部内容）
        rulerBelowHead: rb ? rb.top >= hb.bottom - 1 : null,
        // 等高线是否被限制在头部范围内
        topoInsideHead: tb ? (tb.right <= hb.right + 1 && tb.bottom <= hb.bottom + 1) : null
      });
    });
    return {
      chapters: out,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      archGrid: !!document.querySelector('.arch__grid svg'),
      seal: !!document.querySelector('.toc__seal svg'),
      sigils: document.querySelectorAll('.fold__sigil svg').length,
      foldStates: document.querySelectorAll('.fold__state').length
    };
  })()`);
  console.log("REPORT " + JSON.stringify(report, null, 1));

  // 桌面：逐章头部截图
  for (const cid of ["power", "geo", "roster", "game"]) {
    await ev(`(() => {
      const el = document.getElementById('${cid}');
      if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY;
      window.scrollTo({ top: Math.max(0, top - 20), behavior: 'instant' });
    })()`);
    await sleep(700);
    await shot("head-" + cid + ".png");
  }

  // 目录面板（看印章）
  await ev(`document.getElementById('tocKey').click()`);
  await sleep(900);
  await shot("toc-panel.png");
  // 印章放大 4 倍单独截一张：刻度是进度，必须肉眼能数清
  {
    const box = await ev(`(() => {
      const r = document.querySelector('.toc__seal svg').getBoundingClientRect();
      // clip 用的是页面坐标，不是视口坐标，必须把滚动量加回去
      return {
        x: r.left + window.scrollX - 8, y: r.top + window.scrollY - 8,
        width: r.width + 16, height: r.height + 16
      };
    })()`);
    const r = await send("Page.captureScreenshot", {
      format: "png", clip: { ...box, scale: 4 }
    });
    writeFileSync(path.join(OUT, "seal-zoom.png"), Buffer.from(r.data, "base64"));
    console.log("SEAL " + JSON.stringify(await ev(`(() => {
      const svg = document.querySelector('.toc__seal svg');
      return {
        ticks: svg.querySelectorAll('line').length,
        solid: [...svg.querySelectorAll('line')].filter(l => Number(l.getAttribute('stroke-width')) > 1.5).length,
        no: svg.querySelector('text').textContent,
        label: svg.getAttribute('aria-label')
      };
    })()`)));
  }
  await ev(`document.querySelector('[data-toc-close]').click()`);
  await sleep(400);

  // 窄屏
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send("Emulation.setTouchEmulationEnabled", { enabled: true });
  await sleep(900);
  const m = await ev(`(() => {
    const el = document.getElementById('power');
    const top = el.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: Math.max(0, top - 10), behavior: 'instant' });
    return { overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  })()`);
  console.log("MOBILE " + JSON.stringify(m));
  await sleep(700);
  await shot("head-mobile-power.png");

  ws.close();
} finally {
  chrome.kill();
  try { rmSync(PROFILE, { recursive: true, force: true }); } catch {}
}

// 验收：编年卷轴与命数轮接进页面后的实际渲染。截图 + 控制台错误 + 交互。
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "_shots21");
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9700 + Math.floor(Math.random() * 190);
const PROFILE = path.join(tmpdir(), "wb-codexcolor-" + PORT);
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
  // 按元素包围盒裁剪截图。整视口截图会把页面底色算进去——
  // 拿它做色彩统计，量到的是页面而不是组件（实测 36–53% 像素是页面底色）。
  //
  // clip 用的是**文档坐标**（CDP 约定），而 getBoundingClientRect 给的是视口坐标，
  // 页面一滚动两者就差一个 scrollY。直接传视口坐标会截到一片空白底色——
  // 第一次就是这么错的，量出来「亮部 100% / 暖色 0%」，看着像结论，其实是截错了地方。
  const shotEl = async (sel, name) => {
    const ok = await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return e ? 1 : null; })()`);
    if (!ok) { console.log("MISS", sel); return; }
    for (let i = 0; i < 40; i++) {
      await ev(`(() => {
        const e = document.querySelector(${JSON.stringify(sel)});
        const top = e.getBoundingClientRect().top + (window.scrollY || document.documentElement.scrollTop);
        window.scrollTo(0, Math.max(0, top - 120));
      })()`);
      await sleep(250);
      const top = await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return e.getBoundingClientRect().top; })()`);
      if (top > 20 && top < 400) break;
    }
    await sleep(700);
    const box = await ev(`(() => {
      const e = document.querySelector(${JSON.stringify(sel)});
      const r = e.getBoundingClientRect();
      const sx = window.scrollX || document.documentElement.scrollLeft || 0;
      const sy = window.scrollY || document.documentElement.scrollTop || 0;
      return JSON.stringify({ x: r.left + sx, y: r.top + sy, w: r.width, h: r.height,
                              vx: r.left, vy: r.top });
    })()`);
    const b = JSON.parse(box);
    if (b.w < 4 || b.h < 4) { console.log("TOO SMALL", sel, b); return; }
    const r = await send("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: true,
      clip: { x: b.x, y: b.y, width: b.w, height: b.h, scale: 1 }
    });
    writeFileSync(path.join(OUT, name), Buffer.from(r.data, "base64"));
    console.log("SHOT", name, Math.round(b.w) + "x" + Math.round(b.h),
                "视口内 y=" + Math.round(b.vy));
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

  // 只截纸面本体：卷轴取纸卷（.scroll__sheet），命数轮取展窗（.rota__win）
  await shotEl("#cur-scroll-academy .scroll__sheet", "paper-scroll.png");
  await shotEl("#cur-rota-fate .rota__win", "paper-rota.png");
  // 反例：整视口截图，用来证明两者差多少
  const r = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(path.join(OUT, "viewport.png"), Buffer.from(r.data, "base64"));
  console.log("SHOT viewport.png");

  console.log("ERRORS", errs.length, errs.slice(0, 5).join(" | "));
} finally {
  chrome.kill();
}

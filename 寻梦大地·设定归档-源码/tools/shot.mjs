// 无依赖的 Chrome DevTools 协议截图/自检脚本
// 用法： node tools/shot.mjs [输出目录]
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.resolve(ROOT, process.argv[2] || "_shots");
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9333 + Math.floor(Math.random() * 400);
const PROFILE = path.join(tmpdir(), "wb-shot-" + PORT);
const URL = pathToFileURL(path.join(ROOT, "index.html")).href;

mkdirSync(OUT, { recursive: true });

const chrome = spawn(CHROME, [
  "--headless=new",
  "--remote-debugging-port=" + PORT,
  "--disable-gpu",
  "--hide-scrollbars",
  "--allow-file-access-from-files",
  "--window-size=1440,940",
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
const logs = [];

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
    if (m.method === "Runtime.consoleAPICalled") {
      const txt = m.params.args.map((a) => a.value ?? a.description ?? "").join(" ");
      if (m.params.type === "error") errors.push("console.error: " + txt);
      else logs.push(m.params.type + ": " + txt);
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
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 940, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: URL });
  await sleep(3500);

  const ev = async (expr) => {
    const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + " :: " + expr);
    return r.result.value;
  };
  const shot = async (name) => {
    const r = await send("Page.captureScreenshot", { format: "png" });
    writeFileSync(path.join(OUT, name + ".png"), Buffer.from(r.data, "base64"));
  };
  const scrollTo = async (sel, off = -90) => {
    const r = await ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return 'no '+${JSON.stringify(sel)};const y=e.getBoundingClientRect().top+window.scrollY+(${off});window.scrollTo({top:y,behavior:'instant'});return 'ok'})()`);
    await sleep(1200);
    return r;
  };

  // ---- 自检
  const report = {};
  report.blocks = await ev(`document.querySelectorAll('.blk').length`);
  report.chapters = await ev(`document.querySelectorAll('.chapter').length`);
  report.sections = await ev(`document.querySelectorAll('.sec').length`);
  report.navLinks = await ev(`document.querySelectorAll('#nav a').length`);
  report.heroTitle = await ev(`document.getElementById('heroTitle').textContent`);
  report.fontsArchivo = await ev(`document.fonts.check('700 20px Archivo')`);
  report.fontsNoto = await ev(`document.fonts.check('400 20px "Noto Sans SC Variable"', '寻梦大地')`);
  report.fontsLoaded = await ev(`[...document.fonts].filter(f=>f.status==='loaded').length`);
  report.heroCanvas = await ev(`(()=>{const c=document.getElementById('heroCanvas');return c? c.width+'x'+c.height : 'none'})()`);
  report.docHeight = await ev(`document.documentElement.scrollHeight`);
  report.dream = await ev(`document.documentElement.getAttribute('data-dream-level')`);
  console.log("REPORT", JSON.stringify(report, null, 1));

  await shot("01-hero");

  const targets = [
    ["02-power-fold", "#cur-fold"],
    ["03-power-ladder", "#cur-ladder"],
    ["04-geo-globe", "#cur-globe"],
    ["05-academy", "#academy"],
    ["06-desert-route", "#cur-route"],
    ["07-desert-ticker", "#cur-ticker"],
    ["08-roster", "#cur-roster"],
    ["09-game-loop", "#cur-loop"],
    ["10-game-dualtree", "#cur-dualtree"],
    ["11-game-meter", "#cur-meter"],
    ["12-art-gallery", "#cur-gallery"],
    ["13-archive", "#archivePanel"],
  ];
  for (const [name, sel] of targets) {
    const r = await scrollTo(sel);
    if (r !== "ok") console.log("MISS", name, sel);
    await shot(name);
  }

  // ---- 交互：梦质化
  await ev(`window.App.setDream(45,false)`);
  await sleep(900);
  await scrollTo("#cur-echo-01", -200);
  await shot("14-dream-45");
  await ev(`window.App.setDream(85,false)`);
  await sleep(900);
  await scrollTo("#cur-echo-02", -200);
  await shot("15-dream-85");
  await ev(`window.App.setDream(0,false)`);
  await sleep(500);

  // ---- 交互：编辑模式 + 抽屉
  await ev(`window.App.setEdit(true)`);
  await sleep(500);
  await scrollTo("#cur-loop", -160);
  await shot("16-edit-mode");
  await ev(`window.Editor.openBlock('cur-loop')`);
  await sleep(800);
  await shot("17-editor-drawer");
  await ev(`window.App.closeDrawer(); window.App.setEdit(false)`);

  // ---- 交互：命令面板
  await ev(`window.App.openPalette()`);
  await sleep(300);
  await ev(`(()=>{const i=document.getElementById('paletteInput');i.value='恒相';i.dispatchEvent(new Event('input'));})()`);
  await sleep(500);
  await shot("18-palette");

  // ---- 侧键（收起态）与目录面板
  await ev(`window.App.closePalette()`);
  await sleep(300);
  await ev(`window.scrollTo({top: 2400, behavior:'instant'})`);
  await sleep(500);
  await shot("26-toc-key");
  await ev(`Toc.open()`);
  await sleep(700);
  await shot("27-toc-panel");
  await ev(`Toc.close()`);
  await sleep(400);

  // ---- 交互：人物档案
  await ev(`window.App.closePalette()`);
  await sleep(200);
  await ev(`window.App.openProfile('r-01')`);
  await sleep(700);
  await shot("19-profile");
  await ev(`window.App.closeDrawer()`);

  // ---- 交互：人物立绘（用一张程序生成的图模拟上传）
  await ev(`(()=>{const c=document.createElement('canvas');c.width=300;c.height=400;const x=c.getContext('2d');
    const g=x.createLinearGradient(0,0,300,400);g.addColorStop(0,'#B4472B');g.addColorStop(1,'#2A1B14');
    x.fillStyle=g;x.fillRect(0,0,300,400);x.fillStyle='#EDE6D8';x.font='900 150px sans-serif';x.fillText('林',75,250);
    Store.setArt('rid:r-01', c.toDataURL('image/jpeg',0.85));})()`);
  await sleep(700);
  await scrollTo("#cur-roster", -120);
  await shot("23-roster-with-art");
  await ev(`window.App.openProfile('r-01')`);
  await sleep(700);
  await shot("24-profile-with-art");
  await ev(`window.App.closeDrawer()`);
  await ev(`Store.clearArt('rid:r-01')`);
  await sleep(400);

  // ---- 交互：折叠 / 展开
  await scrollTo(".blk--prose .foldable", -180);
  await shot("25-folded");
  await ev(`document.querySelector('.blk--prose .foldable .foldable__btn').click()`);
  await sleep(1200);
  await shot("26-expanded");
  await ev(`document.querySelector('.blk--prose .foldable .foldable__btn').click()`);
  await sleep(900);

  // ---- 移动端
  await send("Emulation.setDeviceMetricsOverride", { width: 420, height: 900, deviceScaleFactor: 2, mobile: true });
  await sleep(600);
  await ev(`window.scrollTo({top:0,behavior:'instant'})`);
  await sleep(1200);
  await shot("20-mobile-hero");
  await scrollTo("#cur-ladder", -80);
  await shot("21-mobile-ladder");
  await scrollTo("#cur-roster", -80);
  await shot("22-mobile-roster");

  console.log("ERRORS", errors.length);
  errors.slice(0, 20).forEach((e) => console.log("  !", e));
  if (logs.length) console.log("LOGS", logs.slice(0, 10));

  ws.close();
  chrome.kill();
  try { rmSync(PROFILE, { recursive: true, force: true }); } catch {}
}

main().catch((e) => {
  console.error("FATAL", e);
  chrome.kill();
  process.exit(1);
});

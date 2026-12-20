// 彩蛋端到端自检：逐个触发，确认计数、徽章、图鉴面板都正常。
// 用法： node tools/eggs-test.mjs
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "_shots");
const URL_ = pathToFileURL(path.join(ROOT, "index.html")).href;
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 10600 + Math.floor(Math.random() * 200);
const PROFILE = path.join(tmpdir(), "wb-egg-" + PORT);

mkdirSync(OUT, { recursive: true });
const chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-port=" + PORT, "--disable-gpu",
  "--hide-scrollbars", "--allow-file-access-from-files", "--window-size=1440,940",
  "--user-data-dir=" + PROFILE, "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function target() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const p = (await r.json()).find((t) => t.type === "page");
      if (p) return p;
    } catch {}
    await sleep(250);
  }
  throw new Error("Chrome 没有起来");
}

const errors = [];
const t = await target();
const ws = new WebSocket(t.webSocketDebuggerUrl);
let id = 0; const pending = new Map();
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); return; }
  if (m.method === "Runtime.exceptionThrown") errors.push((m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description) || m.params.exceptionDetails.text);
  if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push("console.error: " + m.params.args.map((a) => a.value ?? a.description ?? "").join(" "));
};
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });

await send("Page.enable"); await send("Runtime.enable"); await send("Log.enable");
// 把「走神」的等待时间缩短到 2 秒，方便测试
await send("Page.addScriptToEvaluateOnNewDocument", { source: "window.__EGG_IDLE_MS__ = 600000;" });
await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 940, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: URL_ });
await sleep(4000);

const ev = async (expr) => {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + " :: " + expr);
  return r.result.value;
};
const shot = async (name) => {
  const r = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(path.join(OUT, name + ".png"), Buffer.from(r.data, "base64"));
};

let pass = 0, fail = 0;
function check(name, ok, extra = "") {
  if (ok) { pass++; console.log("  ✓ " + name + (extra ? "  — " + extra : "")); }
  else { fail++; console.log("  ✗ " + name + (extra ? "  — " + extra : "")); }
}

await ev(`Eggs.reset()`);
await sleep(200);
check("初始 0 个", (await ev(`Eggs.count()`)) === 0);

// 1 落沙
await ev(`document.body.dispatchEvent(new MouseEvent('dblclick',{clientX:700,clientY:520,bubbles:true}))`);
await sleep(300);
check("落沙：双击空白处", (await ev(`Eggs.count()`)) === 1);
check("沙粒画布存在", (await ev(`!!document.querySelector('.egg-sand')`)) === true);
await shot("e01-sand");

// 2 别点了
await ev(`(()=>{const c=document.querySelector('.roster__card');for(let i=0;i<5;i++)c.dispatchEvent(new MouseEvent('click',{bubbles:true}));})()`);
await sleep(400);
check("别点了：连点人物卡片 5 次", (await ev(`Eggs.count()`)) === 2);
await ev(`App.closeDrawer()`);
await sleep(200);

// 3 崩盘
await ev(`(()=>{const b=document.querySelector('.ticker__btn');for(let i=0;i<5;i++)b.dispatchEvent(new MouseEvent('click',{bubbles:true}));})()`);
await sleep(400);
check("崩盘：连点制造危机 5 次", (await ev(`Eggs.count()`)) === 3);
check("沙盘行进入崩盘态", (await ev(`document.querySelectorAll('.ticker__row.is-crash').length > 0`)) === true);

// 4 命数溢出
await ev(`(()=>{const t=document.querySelector('.ladder__tick');for(let i=0;i<5;i++)t.dispatchEvent(new MouseEvent('click',{bubbles:true}));})()`);
await sleep(400);
check("命数溢出：连点同一格 5 次", (await ev(`Eggs.count()`)) === 4);

// 5 暗号
await ev(`App.openPalette()`);
await sleep(300);
await ev(`(()=>{const i=document.getElementById('paletteInput');i.value='寻梦';i.dispatchEvent(new Event('input',{bubbles:true}));})()`);
await sleep(600);
check("暗号：搜索「寻梦」", (await ev(`Eggs.count()`)) === 5);
const dbg = await ev(`({v:document.getElementById('dream').value, out:document.getElementById('dreamOut').textContent, lvl:document.documentElement.getAttribute('data-dream-level'), pal:document.getElementById('palette').hidden})`);
check("梦质化被推到 85", Number(dbg.v) >= 80, JSON.stringify(dbg));
await sleep(400);
await shot("e02-code-reveal");
await ev(`App.setDream(0,false)`);
await sleep(300);

// 6 镜相
await ev(`['ArrowUp','ArrowUp','ArrowDown','ArrowDown','ArrowLeft','ArrowRight','ArrowLeft','ArrowRight'].forEach(k=>document.dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true})))`);
await sleep(500);
check("镜相：方向键序列", (await ev(`Eggs.count()`)) === 6);
check("页面进入镜像态", (await ev(`document.documentElement.classList.contains('is-mirror')`)) === true);
await sleep(900);
const mir = await ev(`({rm: matchMedia('(prefers-reduced-motion: reduce)').matches, tf: getComputedStyle(document.querySelector('main')).transform, cls: document.documentElement.className})`);
check("main 真的被翻转", mir.tf.indexOf("-1") > 0, JSON.stringify(mir));
await shot("e03-mirror");
await sleep(5600);
check("镜像自动恢复", (await ev(`!document.documentElement.classList.contains('is-mirror')`)) === true);

// 7 走神
await ev(`window.__EGG_IDLE_MS__ = 1500; document.dispatchEvent(new KeyboardEvent('keydown',{key:'Shift',bubbles:true})); App.setDream(0,false);`);
await sleep(3000);   // 1.5s 静置 + 爬升到 30 需要 ~6.6s
await sleep(7500);
check("走神：静置后梦质化自动爬升", (await ev(`Eggs.count()`)) === 7, "当前梦质化 " + (await ev(`Number(document.getElementById('dream').value)`)) + "%");
await ev(`App.setDream(0,false)`);

// 徽章与图鉴
await sleep(400);
const badge = await ev(`(()=>{const b=document.querySelector('.egg-badge');return b?b.textContent.trim():''})()`);
check("页脚徽章显示 7 / 7", badge === "拾遗 7 / 7", badge);
check("集齐后徽章高亮", (await ev(`document.querySelector('.egg-badge').classList.contains('is-full')`)) === true);

await ev(`document.querySelector('.egg-badge').click()`);
await sleep(700);
const rows = await ev(`document.querySelectorAll('.egg-row.is-found').length`);
check("图鉴面板列出 7 条已发现", rows === 7, rows + " 条");
await shot("e04-egg-panel");
await ev(`App.closeDrawer()`);
await sleep(300);

// 重复触发不应重复计数
await ev(`document.body.dispatchEvent(new MouseEvent('dblclick',{clientX:600,clientY:500,bubbles:true}))`);
await sleep(300);
check("重复触发不重复计数", (await ev(`Eggs.count()`)) === 7);

// 刷新后仍在
await send("Page.reload");
await sleep(4000);
check("刷新后记录仍在", (await ev(`Eggs.count()`)) === 7);

await ev(`Eggs.reset()`);
await sleep(200);

console.log("\nERRORS", errors.length);
errors.slice(0, 10).forEach((e) => console.log("  !", e));
console.log(`\n${fail === 0 && errors.length === 0 ? "ALL PASS" : "HAS FAIL"} ${pass}/${pass + fail}`);

ws.close(); chrome.kill();
try { rmSync(PROFILE, { recursive: true, force: true }); } catch {}
process.exit(fail === 0 && errors.length === 0 ? 0 : 1);

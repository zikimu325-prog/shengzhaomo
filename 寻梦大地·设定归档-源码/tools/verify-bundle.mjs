// 验证单文件版：复制到一个「空目录」里再打开，确认它不依赖项目里的任何文件。
// 用法： node tools/verify-bundle.mjs
import { spawn } from "node:child_process";
import { copyFileSync, mkdirSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "dist", "寻梦大地·设定归档（单文件版）.html");
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9400 + Math.floor(Math.random() * 400);
const PROFILE = path.join(tmpdir(), "wb-bundle-" + PORT);
const SANDBOX = path.join(tmpdir(), "wb-sandbox-" + PORT);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

mkdirSync(SANDBOX, { recursive: true });
copyFileSync(SRC, path.join(SANDBOX, "index.html"));
console.log("隔离目录内容：", readdirSync(SANDBOX));

const chrome = spawn(CHROME, [
  "--headless=new", "--remote-debugging-port=" + PORT, "--disable-gpu",
  "--hide-scrollbars", "--window-size=1440,940",
  "--user-data-dir=" + PROFILE, "about:blank",
], { stdio: "ignore" });

async function target() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === "page");
      if (page) return page;
    } catch {}
    await sleep(250);
  }
  throw new Error("Chrome 没有起来");
}

const results = [];
const check = (name, ok, extra = "") => {
  results.push(ok);
  console.log((ok ? "  ✓ " : "  ✗ ") + name + (extra ? "  — " + extra : ""));
};

async function main() {
  const t = await target();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  const errors = [];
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
      errors.push(m.params.args.map((a) => a.value ?? a.description ?? "").join(" "));
    }
    if (m.method === "Log.entryAdded" && m.params.entry.level === "error") {
      errors.push("log: " + m.params.entry.text + " " + (m.params.entry.url || ""));
    }
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const i = ++id;
    pending.set(i, { res, rej });
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  const ev = async (expr) => {
    const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + " :: " + expr);
    return r.result.value;
  };

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Log.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 940, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: pathToFileURL(path.join(SANDBOX, "index.html")).href });
  await sleep(4500);

  const rep = await ev(`({
    blocks: document.querySelectorAll('.blk').length,
    chapters: document.querySelectorAll('.chapter').length,
    nav: document.querySelectorAll('#nav a').length,
    hero: !!document.getElementById('heroCanvas') && document.getElementById('heroCanvas').width > 0,
    archivo: document.fonts.check('700 20px Archivo'),
    noto: document.fonts.check('400 20px "Noto Sans SC Variable"', '寻梦大地'),
    loaded: [...document.fonts].filter(f=>f.status==='loaded').length,
    single: window.__SINGLE_FILE__ === true,
    imgOk: [...document.images].every(i=>i.complete && i.naturalWidth>0),
    relief: getComputedStyle(document.querySelector('.dream-veil')||document.body).backgroundImage.length > 20
  })`);
  console.log("REPORT", JSON.stringify(rep));

  check("内容块全部渲染", rep.blocks > 200, rep.blocks + " 块 / " + rep.chapters + " 章");
  check("首屏画布出图", rep.hero);
  check("Archivo 字体可用", rep.archivo);
  check("Noto Sans SC 字体可用", rep.noto, rep.loaded + " 个字体已加载");
  check("内联图片正常", rep.imgOk);
  check("单文件版标记", rep.single);
  check("无运行期错误", errors.length === 0, errors.slice(0, 3).join(" | "));

  const r = await send("Page.captureScreenshot", { format: "png" });
  const out = path.join(ROOT, "_shots", "30-bundle-standalone.png");
  const { writeFileSync } = await import("node:fs");
  writeFileSync(out, Buffer.from(r.data, "base64"));
  console.log("截图：" + out);

  const bad = results.filter((x) => !x).length;
  console.log("\n" + (bad ? "FAILED " + bad : "ALL PASS " + results.length));
  ws.close();
  chrome.kill();
  try { rmSync(PROFILE, { recursive: true, force: true }); } catch {}
  try { rmSync(SANDBOX, { recursive: true, force: true }); } catch {}
  process.exit(bad ? 1 : 0);
}

main().catch((e) => { console.error("FATAL", e); chrome.kill(); process.exit(1); });

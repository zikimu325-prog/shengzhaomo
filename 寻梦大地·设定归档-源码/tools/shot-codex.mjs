// 渲染 tools/probe-codex.html 并截图，用于人眼验收绘制原语。
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "_shots18");
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9700 + Math.floor(Math.random() * 190);
const PROFILE = path.join(tmpdir(), "wb-codex-" + PORT);
const URL = pathToFileURL(path.join(ROOT, "tools", "probe-codex.html")).href;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(OUT, { recursive: true });

const chrome = spawn(CHROME, [
  "--headless=new", "--remote-debugging-port=" + PORT, "--disable-gpu",
  "--hide-scrollbars", "--allow-file-access-from-files",
  "--window-size=1440,1100", "--user-data-dir=" + PROFILE, "about:blank",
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

  await send("Page.enable");
  await send("Runtime.enable");
  const errs = [];
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.method === "Runtime.exceptionThrown") errs.push(m.params.exceptionDetails.text);
  });
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: URL });
  await sleep(1500);

  const meta = await ev(`JSON.stringify({vines: Array.from(document.querySelectorAll('#vines svg')).map(s=>s.__meta), rotas: Array.from(document.querySelectorAll('#rotas svg')).map(s=>({t:s.__meta.tiers,r:s.__meta.radii.map(x=>Math.round(x))}))})`);
  console.log("META", meta);
  console.log("ERRORS", errs.length, errs.slice(0, 3).join(" | "));

  const full = await ev(`Math.max(document.documentElement.scrollHeight, document.body.scrollHeight)`);
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: Math.min(full, 2200), deviceScaleFactor: 1, mobile: false });
  await sleep(400);
  const r = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(path.join(OUT, "codex.png"), Buffer.from(r.data, "base64"));
  console.log("SHOT", path.join(OUT, "codex.png"), "h=" + full);
} finally {
  chrome.kill();
}

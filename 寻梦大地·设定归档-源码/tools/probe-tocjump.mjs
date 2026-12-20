// 排查「目录跳转到收起的节」后位置不对
// 用法： node tools/probe-tocjump.mjs
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9400 + Math.floor(Math.random() * 190);
const PROFILE = path.join(tmpdir(), "wb-tj-" + PORT);
const URL = pathToFileURL(path.join(ROOT, "index.html")).href;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 940, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: URL });
  for (let i = 0; i < 40; i++) {
    await sleep(400);
    if (await ev(`!!document.querySelector('.roster__card')`).catch(() => false)) break;
  }
  await sleep(1200);

  // 复现 toc-test 的前置：拉开人物节，滚到 6331 附近
  await ev(`(()=>{const c=document.querySelector('.roster__card');const sec=c.closest('.sec');if(sec)Render.setSecOpen(sec,true);})()`);
  await sleep(700);
  await ev(`(()=>{const c=document.querySelector('.roster__card');const r=c.getBoundingClientRect();window.scrollTo({top:window.scrollY+r.top-300,behavior:'instant'});})()`);
  await sleep(600);

  const probe = (sid) => `(()=>{const el=document.getElementById(${JSON.stringify(sid)});
    const r=el.getBoundingClientRect();
    return {top:Math.round(r.top), scrollY:Math.round(window.scrollY), docY:Math.round(r.top+window.scrollY),
      docH:document.documentElement.scrollHeight, open:el.classList.contains('is-open')};})()`;

  const secId = await ev(`document.querySelectorAll('#tocBody .toc__item--sec')[5].getAttribute('data-id')`);
  console.log("目标节 " + secId);
  console.log("跳转前   " + JSON.stringify(await ev(probe(secId))));

  await ev(`document.getElementById('tocKey').click()`);
  await sleep(600);
  await ev(`document.querySelectorAll('#tocBody .toc__item--sec')[5].querySelector('.toc__btn').click()`);

  const t0 = Date.now();
  for (const ms of [80, 300, 600, 1000, 1600, 2600, 4000]) {
    const wait = ms - (Date.now() - t0);
    if (wait > 0) await sleep(wait);
    console.log("+" + (Date.now() - t0) + "ms  " + JSON.stringify(await ev(probe(secId))));
  }

  ws.close();
} finally {
  chrome.kill();
  try { rmSync(PROFILE, { recursive: true, force: true }); } catch {}
}

// 一次性探针：量一下移动端各 canvas 的 CSS 尺寸 vs 后备存储尺寸
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const URL_ = pathToFileURL(path.join(ROOT, "index.html")).href;
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 10100 + Math.floor(Math.random() * 200);
const PROFILE = path.join(tmpdir(), "wb-probe-" + PORT);
const chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-port=" + PORT, "--disable-gpu",
  "--hide-scrollbars", "--allow-file-access-from-files", "--window-size=390,844",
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
  throw new Error("no chrome");
}

const t = await target();
const ws = new WebSocket(t.webSocketDebuggerUrl);
let id = 0; const pending = new Map();
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); }
};
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });

await send("Page.enable"); await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
await send("Page.navigate", { url: URL_ });
await sleep(5000);

const r = await send("Runtime.evaluate", {
  returnByValue: true,
  expression: `(()=>{
    const out = [];
    out.push({ heroMeta: JSON.stringify((Store.get().meta||{}).hero||null).slice(0,300) });
    out.push({ heroIsFirst: document.getElementById('heroCanvas') === document.querySelectorAll('canvas')[0] });
    out.push({ readyState: document.readyState, heroW: document.getElementById('heroCanvas').width });
    document.querySelectorAll('canvas').forEach((c,i)=>{
      const b = c.getBoundingClientRect();
      const cs = getComputedStyle(c);
      const p = c.parentElement;
      const pb = p ? p.getBoundingClientRect() : null;
      out.push({ i, cls: c.className||'(none)', parent: p? (p.className||p.tagName):'',
        css: Math.round(b.width)+'x'+Math.round(b.height),
        store: c.width+'x'+c.height,
        cssW: cs.width, cssH: cs.height, objectFit: cs.objectFit,
        parentBox: pb ? Math.round(pb.width)+'x'+Math.round(pb.height) : '',
        parentOverflow: p ? getComputedStyle(p).overflow : '' });
    });
    return out;
  })()`,
});
console.log(JSON.stringify(r.result.value, null, 1));
ws.close(); chrome.kill();
try { rmSync(PROFILE, { recursive: true, force: true }); } catch {}

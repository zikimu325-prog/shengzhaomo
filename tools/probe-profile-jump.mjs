// 复现：点击人物卡片后页面是否跳到顶部
// 用法： node tools/probe-profile-jump.mjs
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9800 + Math.floor(Math.random() * 190);
const PROFILE = path.join(tmpdir(), "wb-jump-" + PORT);
const URL = pathToFileURL(path.join(ROOT, "index.html")).href;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MOBILE = process.env.MOBILE === "1";
const chrome = spawn(CHROME, [
  "--headless=new", "--remote-debugging-port=" + PORT, "--disable-gpu",
  "--allow-file-access-from-files", "--window-size=" + (MOBILE ? "390,844" : "1440,940"),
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

try {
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
  if (MOBILE) {
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await send("Emulation.setTouchEmulationEnabled", { enabled: true });
  }
  await send("Page.navigate", { url: URL });
  await sleep(3200);

  // 滚到人物章节中部
  await ev(`(()=>{const c=document.querySelector('.roster__card');
    const r=c.getBoundingClientRect();
    window.scrollTo({top: window.scrollY + r.top - 300, behavior:'instant'});
  })()`);
  await sleep(700);
  const y1 = await ev(`Math.round(window.scrollY)`);
  console.log("点击前 scrollY =", y1);

  // 真实鼠标事件（用户实际路径）
  const pt = await ev(`(()=>{const c=document.querySelector('.roster__card');const r=c.getBoundingClientRect();
    return {x: Math.round(r.left+r.width/2), y: Math.round(r.top+r.height/2)};})()`);
  console.log("卡片中心:", JSON.stringify(pt));
  if (MOBILE) {
    await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: pt.x, y: pt.y }] });
    await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else {
    for (const type of ["mousePressed", "mouseReleased"]) {
      await send("Input.dispatchMouseEvent", { type, x: pt.x, y: pt.y, button: "left", clickCount: 1 });
    }
  }
  await sleep(1200);
  const y2 = await ev(`Math.round(window.scrollY)`);
  console.log("点击后 scrollY =", y2, y2 < 100 ? ">>> 跳到顶部了（BUG）" : "OK 未跳转");

  // 逐段定位是谁在滚
  const info = await ev(`(()=>{
    const b=document.getElementById('drawerBody');
    const first=b.querySelector('input,textarea,select,button');
    return {first: first? first.tagName+'.'+first.className : null, active: document.activeElement.tagName+'.'+document.activeElement.className,
            drawerHidden: document.getElementById('drawer').hidden,
            bodyOverflow: getComputedStyle(document.body).overflow,
            htmlOverflow: getComputedStyle(document.documentElement).overflow};
  })()`);
  console.log("抽屉状态:", JSON.stringify(info));

  // 关闭抽屉后
  await ev(`App.closeDrawer()`);
  await sleep(400);
  console.log("关闭后 scrollY =", await ev(`Math.round(window.scrollY)`));

  ws.close();
} finally {
  chrome.kill();
  try { rmSync(PROFILE, { recursive: true, force: true }); } catch {}
}

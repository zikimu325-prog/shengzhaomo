// 插桩定位「点击人物卡片 → 页面跳到顶部」的真实来源
// 用法： node tools/probe-scroll-cause.mjs
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9800 + Math.floor(Math.random() * 190);
const PROFILE = path.join(tmpdir(), "wb-cause-" + PORT);
const RAW = process.argv[2];
const URL = !RAW ? pathToFileURL(path.join(ROOT, "index.html")).href
  : (/^(https?|file):/i.test(RAW) ? RAW : pathToFileURL(path.resolve(RAW)).href);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn(CHROME, [
  "--headless=new", "--remote-debugging-port=" + PORT, "--disable-gpu",
  "--allow-file-access-from-files", "--window-size=1440,940",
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

const HOOK = `
(function(){
  window.__log = [];
  var L = window.__log;
  function push(kind, extra){
    var st = (new Error()).stack || "";
    st = st.split("\\n").slice(2, 8).join(" | ").replace(/\\s+/g," ");
    L.push(Object.assign({kind: kind, y: Math.round(window.scrollY), st: st}, extra||{}));
  }
  // 1) focus()
  [Element.prototype, HTMLElement.prototype, SVGElement.prototype].forEach(function(P){
    var of = P.focus;
    if (!of || of.__hooked) return;
    var wrapped = function(o){
      push("focus", {tag: this.tagName + "." + (this.className||""), prevent: !!(o && o.preventScroll)});
      return of.apply(this, arguments);
    };
    wrapped.__hooked = true;
    try { P.focus = wrapped; } catch(e) {}
  });
  // 2) scrollIntoView
  var osi = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function(){
    push("scrollIntoView", {tag: this.tagName + "." + (this.className||"")});
    return osi.apply(this, arguments);
  };
  // 3) window.scrollTo / scroll
  var ost = window.scrollTo;
  window.scrollTo = function(){
    push("window.scrollTo", {args: JSON.stringify(Array.prototype.slice.call(arguments))});
    return ost.apply(window, arguments);
  };
  // 4) 元素 scrollTop 赋值（只看顶层滚动容器）
  var desc = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop");
  Object.defineProperty(Element.prototype, "scrollTop", {
    configurable: true,
    get: function(){ return desc.get.call(this); },
    set: function(v){
      var el = this;
      if (el === document.body || el === document.documentElement || el === document.scrollingElement) {
        push("scrollTop=", {v: Math.round(v), tag: el.tagName});
      }
      return desc.set.call(this, v);
    }
  });
  // 5) 实际滚动事件
  window.addEventListener("scroll", function(){ push("scroll-event"); }, {passive:true});
  // 6) location.hash
  var oh = history.pushState;
  history.pushState = function(){ push("pushState", {args: JSON.stringify(Array.prototype.slice.call(arguments,2))}); return oh.apply(history, arguments); };
})();
`;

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
  await send("Page.navigate", { url: URL });
  for (let i = 0; i < 40; i++) {
    await sleep(500);
    const ok = await ev(`!!document.querySelector('.roster__card')`).catch(() => false);
    if (ok) break;
  }
  await sleep(800);
  await ev(HOOK);
  await sleep(200);
  console.log("hook 自检:", await ev(`(()=>{ var b=document.querySelector('.roster__card'); b.focus(); return {len: window.__log.length, kinds: window.__log.map(function(x){return x.kind})}; })()`));
  await ev(`window.__log.length = 0`);

  await ev(`(()=>{const c=document.querySelector('.roster__card');
    const r=c.getBoundingClientRect();
    window.scrollTo({top: window.scrollY + r.top - 300, behavior:'instant'});
  })()`);
  await sleep(600);
  await ev(`window.__log.length = 0`);

  const y1 = await ev(`Math.round(window.scrollY)`);
  const pt = await ev(`(()=>{const c=document.querySelector('.roster__card');const r=c.getBoundingClientRect();
    return {x: Math.round(r.left+r.width/2), y: Math.round(r.top+r.height/2)};})()`);
  for (const type of ["mousePressed", "mouseReleased"]) {
    await send("Input.dispatchMouseEvent", { type, x: pt.x, y: pt.y, button: "left", clickCount: 1 });
  }
  const samples = [];
  for (const ms of [0, 30, 80, 200, 500, 1000]) {
    await sleep(ms === 0 ? 0 : 60);
    samples.push(await ev(`Math.round(window.scrollY)`));
  }
  await sleep(600);
  console.log("采样 scrollY:", samples.join(" → "));
  const y2 = await ev(`Math.round(window.scrollY)`);
  console.log("scrollY:", y1, "→", y2, y2 < 100 ? ">>> BUG 复现" : "未跳转");
  console.log("hookInstalled:", await ev(`typeof window.__log`), "| drawerOpen:", await ev(`!document.getElementById('drawer').hidden`),
              "| active:", await ev(`document.activeElement.tagName + '.' + document.activeElement.className`),
              "| logLen:", await ev(`window.__log.length`));
  const log = await ev(`window.__log`);
  console.log("事件 " + log.length + " 条：");
  log.forEach((e, i) => {
    const { kind, y, st, ...rest } = e;
    console.log("  " + String(i + 1).padStart(2) + " " + kind.padEnd(16) + " y=" + String(y).padEnd(7) + JSON.stringify(rest));
    if (st) console.log("       " + st.slice(0, 260));
  });

  ws.close();
} finally {
  chrome.kill();
  try { rmSync(PROFILE, { recursive: true, force: true }); } catch {}
}

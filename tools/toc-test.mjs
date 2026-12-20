// 自检：① 点击人物卡片不跳顶 ② 多级目录与侧键
// 用法： node tools/toc-test.mjs [url]
import { spawn } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9800 + Math.floor(Math.random() * 190);
const PROFILE = path.join(tmpdir(), "wb-toc-" + PORT);
const RAW = process.argv[2];
const URL = !RAW ? pathToFileURL(path.join(ROOT, "index.html")).href
  : (/^(https?|file):/i.test(RAW) ? RAW : pathToFileURL(path.resolve(RAW)).href);
const SHOTS = path.join(ROOT, "_shots");
mkdirSync(SHOTS, { recursive: true });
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

const results = [];
const check = (name, ok, extra = "") => {
  results.push({ name, ok: !!ok });
  console.log((ok ? "  ✓ " : "  ✗ ") + name + (extra ? "  — " + extra : ""));
};

try {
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
    if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.text);
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") {
      errors.push(m.params.args.map((a) => a.value ?? a.description ?? "").join(" "));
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
  const shot = async (name) => {
    const r = await send("Page.captureScreenshot", { format: "png" });
    const fs = await import("node:fs");
    fs.writeFileSync(path.join(SHOTS, name + ".png"), Buffer.from(r.data, "base64"));
  };

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Page.navigate", { url: URL });
  for (let i = 0; i < 40; i++) {
    await sleep(400);
    if (await ev(`!!document.querySelector('.roster__card') && !!document.getElementById('tocKey')`).catch(() => false)) break;
  }
  await sleep(900);

  console.log("— ① 点击人物卡片不跳顶");
  // 人物卡在收起的节里，先拉开抽屉才能点到
  await ev(`(()=>{const c=document.querySelector('.roster__card');
    const sec=c.closest('.sec'); if(sec) Render.setSecOpen(sec,true);})()`);
  await sleep(700);
  await ev(`(()=>{const c=document.querySelector('.roster__card');
    const r=c.getBoundingClientRect();
    window.scrollTo({top: window.scrollY + r.top - 300, behavior:'instant'});})()`);
  await sleep(500);
  const y1 = await ev(`Math.round(window.scrollY)`);
  const pt = await ev(`(()=>{const c=document.querySelector('.roster__card');const r=c.getBoundingClientRect();
    return {x: Math.round(r.left+r.width/2), y: Math.round(r.top+r.height/2)};})()`);
  for (const type of ["mousePressed", "mouseReleased"]) {
    await send("Input.dispatchMouseEvent", { type, x: pt.x, y: pt.y, button: "left", clickCount: 1 });
  }
  await sleep(900);
  const y2 = await ev(`Math.round(window.scrollY)`);
  check("抽屉已打开", await ev(`!document.getElementById('drawer').hidden`));
  check("点击后 scrollY 不变", Math.abs(y2 - y1) <= 2, y1 + " → " + y2);
  const focusInDrawer = await ev(`!!(document.activeElement && document.activeElement.closest && document.activeElement.closest('#drawerBody'))`);
  check("焦点没被抢进抽屉内容", focusInDrawer === false,
    await ev(`document.activeElement.tagName + '.' + document.activeElement.className`));

  await ev(`App.closeDrawer()`);
  await sleep(300);
  const y3 = await ev(`Math.round(window.scrollY)`);
  check("关闭抽屉后位置不变", Math.abs(y3 - y1) <= 2, y1 + " → " + y3);

  console.log("— ② 编辑抽屉仍会聚焦表单");
  await ev(`App.setEdit(true)`);
  await sleep(300);
  const bid = await ev(`document.querySelector('.blk').getAttribute('data-bid')`);
  await ev(`Editor.openBlock(${JSON.stringify(bid)})`);
  await sleep(500);
  const act = await ev(`document.activeElement.tagName + '.' + document.activeElement.className`);
  check("编辑表单获得焦点", /INPUT|TEXTAREA|SELECT/.test(act), act);
  await ev(`App.closeDrawer(); App.setEdit(false)`);
  await sleep(300);

  console.log("— ③ 多级目录与侧键");
  const keyInfo = await ev(`(()=>{const k=document.getElementById('tocKey');const r=k.getBoundingClientRect();
    return {exists:!!k, w:Math.round(r.width), h:Math.round(r.height), right:Math.round(document.documentElement.clientWidth - r.right), label:k.textContent.replace(/\s+/g," ").trim()};})()`);
  check("侧键存在且贴右缘", keyInfo.exists && keyInfo.right <= 1 && keyInfo.h >= 44, JSON.stringify(keyInfo));
  // 点击区：可见部分之外向左扩展，用 elementFromPoint 实测命中范围
  const hitDesk = await ev(`(()=>{const k=document.getElementById('tocKey');const r=k.getBoundingClientRect();
    const y=Math.round(r.top+r.height/2); const out=[];
    for (const dx of [0, 8, 16, 24, 32]) {
      const el=document.elementFromPoint(Math.round(r.left-dx), y);
      out.push(el && (el===k || k.contains(el)) ? 1 : 0);
    }
    return out;})()`);
  check("桌面端侧键本身可点", hitDesk[0] === 1 && keyInfo.w >= 30, "宽 " + keyInfo.w + "px，命中：" + hitDesk.join(""));

  const kpt = await ev(`(()=>{const r=document.getElementById('tocKey').getBoundingClientRect();
    return {x: Math.round(r.left+r.width/2), y: Math.round(r.top+r.height/2)};})()`);
  for (const type of ["mousePressed", "mouseReleased"]) {
    await send("Input.dispatchMouseEvent", { type, x: kpt.x, y: kpt.y, button: "left", clickCount: 1 });
  }
  await sleep(800);
  check("点击侧键打开目录", await ev(`document.getElementById('toc').classList.contains('is-open')`));
  const yOpen = await ev(`Math.round(window.scrollY)`);
  check("打开目录不移动页面", Math.abs(yOpen - y1) <= 2, y1 + " → " + yOpen);

  const tree = await ev(`(()=>{
    const ch=document.querySelectorAll('#tocBody .toc__item--ch').length;
    const sec=document.querySelectorAll('#tocBody .toc__item--sec').length;
    const blk=document.querySelectorAll('#tocBody .toc__item--blk').length;
    const openKids=[...document.querySelectorAll('#tocBody .toc__item--ch')].filter(n=>!n.classList.contains('is-collapsed')).length;
    return {ch,sec,blk,openKids,cnt:document.getElementById('tocCount').textContent};
  })()`);
  check("三级结构齐全", tree.ch === 8 && tree.sec > 40 && tree.blk > 200, JSON.stringify(tree));
  check("默认只展开当前章", tree.openKids === 1, "展开 " + tree.openKids + " 章");
  await shot("t01-toc-open");

  // 跳转到某一节
  const secId = await ev(`document.querySelectorAll('#tocBody .toc__item--sec')[5].getAttribute('data-id')`);
  await ev(`document.querySelectorAll('#tocBody .toc__item--sec')[5].querySelector('.toc__btn').click()`);
  await sleep(1600);
  const jmp = await ev(`(()=>{const el=document.getElementById(${JSON.stringify(secId)});
    const r=el.getBoundingClientRect();const th=document.getElementById('topbar').offsetHeight;
    return {top: Math.round(r.top), th};})()`);
  check("点击目录项跳到该节且不被顶栏遮挡", jmp.top >= jmp.th - 4 && jmp.top < window_height_guess(jmp), JSON.stringify(jmp));

  await sleep(600);
  const active = await ev(`(()=>{const a=document.querySelector('#tocBody .toc__btn.is-active');
    const c=document.querySelector('#tocBody .toc__item--ch > .toc__btn.is-current');
    return {active: a? a.textContent.trim().slice(0,20):null, cur: c? c.textContent.trim().slice(0,14):null,
            keyNo: document.getElementById('tocKeyNo').textContent, pos: document.getElementById('tocPos').textContent};})()`);
  check("目录高亮当前阅读位置", !!active.cur, JSON.stringify(active));
  await shot("t02-toc-jumped");

  // 折叠 / 展开
  await ev(`document.querySelector('#tocBody .toc__item--ch .toc__tw').click()`);
  await sleep(300);
  const collapsed = await ev(`document.querySelector('#tocBody .toc__item--ch').classList.contains('is-collapsed')`);
  check("手动折叠生效", collapsed === true);
  const persisted = await ev(`JSON.parse(localStorage.getItem('xunmeng.toc.v1')||'{}')`);
  check("折叠状态已记住", persisted && persisted.userSet && Object.keys(persisted.userSet).length > 0, JSON.stringify(persisted).slice(0, 120));

  // 层级切换
  await ev(`document.querySelector('#tocDepth [data-depth="2"]').click()`);
  await sleep(300);
  const d2 = await ev(`document.querySelectorAll('#tocBody .toc__item--blk').length`);
  check("切到「节」层级后不显示块", d2 === 0, "块 " + d2);
  await ev(`document.querySelector('#tocDepth [data-depth="3"]').click()`);
  await sleep(300);

  // 全展开
  await ev(`document.querySelector('[data-toc-all="expand"]').click()`);
  await sleep(300);
  const allOpen = await ev(`[...document.querySelectorAll('#tocBody .toc__item--ch')].every(n=>!n.classList.contains('is-collapsed'))`);
  check("全展开生效", allOpen === true);
  await shot("t03-toc-expanded");

  // 筛选
  await ev(`(()=>{const i=document.getElementById('tocSearch'); i.value='恒相'; i.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await sleep(400);
  const filtered = await ev(`(()=>{const n=document.querySelectorAll('#tocBody .toc__item--blk').length;
    const marks=document.querySelectorAll('#tocBody mark').length;
    return {n, marks, cnt: document.getElementById('tocCount').textContent};})()`);
  check("筛选生效并高亮", filtered.n > 0 && filtered.marks > 0, JSON.stringify(filtered));
  await shot("t04-toc-filter");
  await ev(`(()=>{const i=document.getElementById('tocSearch'); i.value=''; i.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await sleep(300);

  // T 键
  await ev(`(()=>{ if(document.activeElement && document.activeElement.blur) document.activeElement.blur(); })()`);
  await sleep(100);
  const beforeT = await ev(`({open: document.getElementById('toc').classList.contains('is-open'), act: document.activeElement.tagName})`);
  await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "t", code: "KeyT", windowsVirtualKeyCode: 84 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "t", code: "KeyT", windowsVirtualKeyCode: 84 });
  await sleep(600);
  const afterT = await ev(`document.getElementById('toc').classList.contains('is-open')`);
  check("按 T 收起目录", beforeT.open === true && afterT === false, JSON.stringify(beforeT) + " → open=" + afterT);
  await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "t", code: "KeyT", windowsVirtualKeyCode: 84 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "t", code: "KeyT", windowsVirtualKeyCode: 84 });
  await sleep(600);
  check("再按 T 重新打开", await ev(`document.getElementById('toc').classList.contains('is-open')`));

  // 滚动同步
  await ev(`window.scrollTo({top: document.documentElement.scrollHeight * 0.6, behavior:'instant'})`);
  await sleep(500);
  const prog = await ev(`({pos: document.getElementById('tocPos').textContent, bar: document.getElementById('tocKeyBar').style.height})`);
  check("滚动后进度更新", parseInt(prog.pos) > 40, JSON.stringify(prog));

  console.log("— ④ 移动端");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send("Emulation.setTouchEmulationEnabled", { enabled: true });
  await sleep(600);
  const mk = await ev(`(()=>{const k=document.getElementById('tocKey');const r=k.getBoundingClientRect();
    return {w:Math.round(r.width), h:Math.round(r.height), right:Math.round(document.documentElement.clientWidth-r.right)};})()`);
  check("移动端侧键可见部分不遮正文", mk.right <= 1 && mk.w <= 19, JSON.stringify(mk));
  await ev(`Toc.close()`);
  await sleep(500);
  const hitMob = await ev(`(()=>{const k=document.getElementById('tocKey');const r=k.getBoundingClientRect();
    const y=Math.round(r.top+r.height/2); const out=[];
    for (const dx of [0, 8, 16, 24, 26, 32]) {
      const el=document.elementFromPoint(Math.round(r.left-dx), y);
      out.push(el && (el===k || k.contains(el)) ? 1 : 0);
    }
    return out;})()`);
  check("移动端点击区扩展到 44px", hitMob[0] === 1 && hitMob[4] === 1, "向左 0/8/16/24/26/32px 命中：" + hitMob.join(""));
  await ev(`Toc.open()`);
  await sleep(700);
  const mp = await ev(`(()=>{const p=document.querySelector('.toc__panel').getBoundingClientRect();
    return {w: Math.round(p.width), vw: window.innerWidth, sw: document.documentElement.scrollWidth};})()`);
  check("移动端面板占满且无横向溢出", mp.w >= mp.vw - 1 && mp.sw <= mp.vw + 1, JSON.stringify(mp));
  await shot("t05-toc-mobile");

  console.log("");
  const bad = results.filter((r) => !r.ok);
  console.log(`RESULT ${results.length - bad.length}/${results.length} 通过` + (bad.length ? "；失败：" + bad.map((b) => b.name).join(" / ") : ""));
  console.log("ERRORS " + errors.length + (errors.length ? "：" + errors.slice(0, 5).join(" | ") : ""));
  ws.close();
  if (bad.length || errors.length) process.exitCode = 1;
} finally {
  chrome.kill();
  try { rmSync(PROFILE, { recursive: true, force: true }); } catch {}
}

function window_height_guess(j) { return j.th + 400; }

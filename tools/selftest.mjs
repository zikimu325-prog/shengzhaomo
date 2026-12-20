// 归档链路端到端自检：编辑 → 持久化 → 导出 → 导入 → 恢复原稿
// 用法： node tools/selftest.mjs
import { spawn } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9800 + Math.floor(Math.random() * 190);
const PROFILE = path.join(tmpdir(), "wb-selftest-" + PORT);
const URL = pathToFileURL(path.join(ROOT, "index.html")).href;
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
  results.push({ name, ok: !!ok, extra });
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

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Page.navigate", { url: URL });
  await sleep(3000);

  console.log("— 初始状态");
  const base = await ev(`({blocks:document.querySelectorAll('.blk').length, chapters:Store.get().chapters.length, local:Store.hasLocal()})`);
  check("原稿加载", base.blocks > 200 && base.chapters === 8, JSON.stringify(base));
  check("初始无本地改动", base.local === false);

  console.log("— 新增内容块");
  await ev(`(()=>{const s=Store.get();const sec=s.chapters[0].sections[0];
    const b=Schema.blank('prose');b.title='自检新增块';b.body=['这是自检写入的一段正文。'];
    sec.blocks.push(b);Store.commit(function(x){},'selftest');})()`);
  await ev(`App.rerender()`);
  await sleep(400);
  // 节默认是收起的，innerText 不含 display:none 的内容。
  // 这里顺手验证「跳转前先拉开抽屉」这条路径：找到新块 → 展开它所在的节 → 再看正文。
  const HAS = `(()=>{
    const blk=[...document.querySelectorAll('.blk')].find(b=>b.textContent.indexOf('自检新增块')>=0);
    if(!blk) return false;
    const sec=blk.closest('.sec');
    if(sec&&!sec.classList.contains('is-open')) Render.setSecOpen(sec,true);
    return document.body.innerText.indexOf('自检新增块')>=0;
  })()`;
  const after = await ev(`({blocks:document.querySelectorAll('.blk').length, local:Store.hasLocal(), has:${HAS}})`);
  check("块数 +1", after.blocks === base.blocks + 1, base.blocks + " → " + after.blocks);
  check("页面渲染出新块", after.has);
  check("已写入本地存储", after.local === true);

  console.log("— 刷新后仍在");
  await send("Page.navigate", { url: URL });
  await sleep(2500);
  const persist = await ev(`({blocks:document.querySelectorAll('.blk').length, has:${HAS}})`);
  check("刷新后块数保持", persist.blocks === base.blocks + 1, String(persist.blocks));
  check("刷新后内容仍在", persist.has);

  console.log("— 导出");
  const js = await ev(`Store.exportJS()`);
  check("导出 JS 快照", typeof js === "string" && js.indexOf("ARCHIVE_SNAPSHOT") >= 0 && js.indexOf("自检新增块") >= 0, (js || "").length + " 字符");
  const jsArt = await ev(`(()=>{Store.setArt('rid:r-01','data:image/gif;base64,R0lGODlhAQABAAAAACw=');return Store.exportJS(true);})()`);
  check("导出含图片的快照", jsArt.indexOf("rid:r-01") >= 0 && jsArt.indexOf("data:image/gif") >= 0, (jsArt || "").length + " 字符");
  const json = await ev(`Store.exportJSON()`);
  let parsed = null;
  try { parsed = JSON.parse(json); } catch {}
  check("导出 JSON 备份可解析", parsed && parsed.chapters && parsed.chapters.length === 8);

  console.log("— 导入");
  await ev(`Store.reset()`);
  await ev(`App.rerender()`);
  await sleep(300);
  const afterReset = await ev(`({blocks:document.querySelectorAll('.blk').length, local:Store.hasLocal()})`);
  check("恢复原稿后块数回到初始", afterReset.blocks === base.blocks && afterReset.local === false, String(afterReset.blocks));
  await ev(`Store.importText(${JSON.stringify(json)})`);
  await ev(`App.rerender()`);
  await sleep(300);
  const afterImport = await ev(`({blocks:document.querySelectorAll('.blk').length, has:${HAS}})`);
  check("导入备份后内容回来", afterImport.blocks === base.blocks + 1 && afterImport.has);
  const artBack = await ev(`!!Store.artOf('rid:r-01')`);
  check("导入后立绘也在", artBack === true);
  await ev(`Store.clearArt('rid:r-01')`);

  console.log("— 收尾");
  await ev(`Store.reset()`);
  await ev(`App.rerender()`);
  await sleep(300);
  const fin = await ev(`document.querySelectorAll('.blk').length`);
  check("清理自检痕迹", fin === base.blocks);

  check("运行期无异常", errors.length === 0, errors.slice(0, 3).join(" | "));

  const bad = results.filter((r) => !r.ok);
  console.log("\n" + (bad.length ? "FAILED " + bad.length + " / " + results.length : "ALL PASS " + results.length));
  ws.close();
  chrome.kill();
  try { rmSync(PROFILE, { recursive: true, force: true }); } catch {}
  process.exit(bad.length ? 1 : 0);
}

main().catch((e) => { console.error("FATAL", e); chrome.kill(); process.exit(1); });

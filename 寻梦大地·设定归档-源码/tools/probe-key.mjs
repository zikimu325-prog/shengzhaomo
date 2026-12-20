import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
const ROOT = "C:/Users/Donkiuli/WorkBuddy/spaces/2026_12_07_13-58-29";
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9800 + Math.floor(Math.random()*190);
const PROFILE = path.join(tmpdir(), "wb-key-"+PORT);
const URL = pathToFileURL(path.join(ROOT,"index.html")).href;
const sleep = ms => new Promise(r=>setTimeout(r,ms));
const chrome = spawn(CHROME,["--headless=new","--remote-debugging-port="+PORT,"--disable-gpu","--allow-file-access-from-files","--window-size=1440,940","--user-data-dir="+PROFILE,"about:blank"],{stdio:"ignore"});
async function target(){for(let i=0;i<60;i++){try{const l=await(await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();const p=l.find(t=>t.type==="page");if(p)return p;}catch{}await sleep(250);}throw new Error("no chrome");}
try{
const t=await target();const ws=new WebSocket(t.webSocketDebuggerUrl);let id=0;const pend=new Map();
await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=rej;});
ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pend.has(m.id)){const{res,rej}=pend.get(m.id);pend.delete(m.id);m.error?rej(new Error(m.error.message)):res(m.result);}};
const send=(method,params={})=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method,params}));});
const ev=async x=>{const r=await send("Runtime.evaluate",{expression:x,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.text);return r.result.value;};
await send("Page.enable");await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:2,mobile:true});
await send("Emulation.setTouchEmulationEnabled",{enabled:true});await send("Page.navigate",{url:URL});
for(let i=0;i<40;i++){await sleep(400);if(await ev(`!!document.querySelector('.blk')`).catch(()=>false))break;}
await sleep(1200);
await ev(`window.scrollTo({top:3000,behavior:"instant"})`);
await sleep(600);
const r = await ev(`(()=>{
  const k=document.getElementById('tocKey').getBoundingClientRect();
  const cw=document.documentElement.clientWidth;
  // 找出所有与侧键水平重叠、且在视口内的元素
  const hits=[];
  document.querySelectorAll('main *').forEach(el=>{
    const b=el.getBoundingClientRect();
    if(b.width<2||b.height<2) return;
    if(b.bottom<0||b.top>window.innerHeight) return;
    if(b.right > k.left+1 && b.left < k.right-1){
      const cs=getComputedStyle(el);
      if(cs.position==='fixed') return;
    if(el.children.length>0) return;   // 只看叶子节点（真正有文字的）
      hits.push({tag:el.tagName+'.'+(typeof el.className==='string'?el.className.split(' ')[0]:''), right:Math.round(b.right), left:Math.round(b.left), text:(el.textContent||'').trim().slice(0,18)});
    }
  });
  return {keyLeft:Math.round(k.left), keyRight:Math.round(k.right), cw, pad:getComputedStyle(document.documentElement).getPropertyValue('--pad'), hits: hits.slice(0,14), n: hits.length};
})()`);
console.log(JSON.stringify(r,null,1));
ws.close();
} finally { chrome.kill(); try{rmSync(PROFILE,{recursive:true,force:true});}catch{} }

// 把整个站点打包成「一个 HTML 文件」，方便直接发给别人（微信 / QQ / 邮件都行）。
// 用法： node tools/bundle.mjs            （默认：自动做字体子集化，体积更小，手机更容易打开）
//        node tools/bundle.mjs --full-fonts （保留完整中文字体，体积大 5 MB 左右）
//        node tools/bundle.mjs --no-subset  （跳过子集化这一步，直接用已有的 assets/fonts-lite）
// 产物： dist/寻梦大地·设定归档（单文件版）.html
import { readFileSync, writeFileSync, mkdirSync, statSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = path.join(ROOT, "dist");
const OUT = path.join(OUT_DIR, "寻梦大地·设定归档（单文件版）.html");
const FULL_FONTS = process.argv.includes("--full-fonts");
const NO_SUBSET = process.argv.includes("--no-subset");
const LITE_CSS = "assets/fonts-lite/noto-sans-sc.css";
const FULL_CSS = "assets/fonts/noto-sans-sc.css";

// ---- 字体子集化：只保留网页里实际用到的字（4.3 MB → 0.8 MB）
let fontCss = FULL_CSS;
if (!FULL_FONTS) {
  if (!NO_SUBSET || !existsSync(path.join(ROOT, LITE_CSS))) {
    const r = spawnSync("python", ["tools/subset_fonts.py"], { cwd: ROOT, encoding: "utf8" });
    if (r.status === 0) {
      process.stdout.write(r.stdout);
      fontCss = LITE_CSS;
    } else {
      console.warn("⚠ 字体子集化失败，改用完整字体（体积会大很多）：\n" + (r.stderr || r.stdout || ""));
    }
  } else {
    fontCss = LITE_CSS;
  }
}

const MIME = {
  ".woff2": "font/woff2", ".webp": "image/webp", ".png": "image/png",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".svg": "image/svg+xml", ".gif": "image/gif",
};

const cache = new Map();
function dataUri(file) {
  if (cache.has(file)) return cache.get(file);
  const ext = path.extname(file).toLowerCase();
  const mime = MIME[ext];
  if (!mime) throw new Error("不认识的文件类型：" + file);
  const uri = `data:${mime};base64,${readFileSync(file).toString("base64")}`;
  cache.set(file, uri);
  return uri;
}

// CSS：把 url(...) 指向的本地文件换成 data URI（跳过 #fragment / data: / http）
// 注意：data URI 内部可能含有 url(%23n) 这类嵌套片段，所以要用「带引号优先」的匹配
// 美术图（assets/art/）不在这里内联——它们被引用了 4 次，统一走 CSS 变量去重。
const ART_RE = /^(?:\.\.\/)?assets\/art\/([\w.-]+)$/;
function inlineCss(href) {
  const file = path.join(ROOT, href);
  const dir = path.dirname(file);
  return readFileSync(file, "utf8").replace(
    /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*?))\s*\)/g,
    (m, dq, sq, uq) => {
      const u = (dq || sq || uq || "").trim();
      if (!u || u.startsWith("#") || u.startsWith("data:") || /^https?:/i.test(u)) return m;
      if (ART_RE.test(u.split("?")[0])) return m;
      const p = path.resolve(dir, u.split("?")[0]);
      return `url(${dataUri(p)})`;
    }
  );
}

function inlineJs(src) {
  const file = path.join(ROOT, src);
  return readFileSync(file, "utf8").replace(/<\/script/gi, "<\\/script");
}

let html = readFileSync(path.join(ROOT, "index.html"), "utf8");
const before = html.length;

// 0) 换成轻量字体表（完整字体只留给本地开发版）
if (fontCss !== FULL_CSS) {
  html = html.replace(`href="${FULL_CSS}"`, `href="${fontCss}"`);
  if (!html.includes(fontCss)) throw new Error("index.html 里没找到中文字体表：assets/fonts/noto-sans-sc.css");
}

// 1) 去掉字体 preload（字体已内联在 CSS 里）
html = html.replace(/<link rel="preload"[^>]*>\s*/g, "");

// 2) 样式表内联
html = html.replace(/<link rel="stylesheet" href="([^"]+)">/g, (m, href) =>
  `<style data-src="${href}">\n${inlineCss(href)}\n</style>`);

// 3) 脚本内联（数据在前，逻辑在后，顺序保持不变）
html = html.replace(/<script src="([^"]+)"><\/script>/g, (m, src) =>
  `<script data-src="${src}">\n${inlineJs(src)}\n</script>`);

// 4) 标记单文件版，供页脚显示
html = html.replace("<!-- ============ 数据 ============ -->",
  "<!-- ============ 数据 ============ -->\n<script>window.__SINGLE_FILE__ = true;</script>");

// 5) 美术图去重：同一张图只内联一次
//    CSS 里 → var(--art-xxx)；JS 字符串里 → window.__ART__["xxx.webp"]
const artNames = new Set();
for (const m of html.matchAll(/assets\/art\/([\w.-]+)/g)) {
  if (existsSync(path.join(ROOT, "assets/art", m[1]))) artNames.add(m[1]);
}
const artVar = (n) => "--art-" + n.replace(/\.[^.]+$/, "").replace(/[^\w-]/g, "-");
if (artNames.size) {
  const decls = [...artNames].map((n) => `${artVar(n)}:url(${dataUri(path.join(ROOT, "assets/art", n))})`).join(";");
  const jsMap = [...artNames].map((n) => `${JSON.stringify(n)}:${JSON.stringify(dataUri(path.join(ROOT, "assets/art", n)))}`).join(",");
  // CSS 里的 url(...) 换成变量
  html = html.replace(/url\(\s*(['"]?)(?:\.\.\/)?assets\/art\/([\w.-]+)\1\s*\)/g, (m, q, n) =>
    artNames.has(n) ? `var(${artVar(n)})` : m);
  // JS 里的字符串字面量换成全局对象
  html = html.replace(/(["'])assets\/art\/([\w.-]+)\1/g, (m, q, n) =>
    artNames.has(n) ? `window.__ART__[${JSON.stringify(n)}]` : m);
  html = html.replace("</head>", `<style id="art-vars">:root{${decls}}</style>\n</head>`);
  html = html.replace("<!-- ============ 数据 ============ -->",
    `<!-- ============ 美术资源（只存一份） ============ -->\n<script>window.__ART__ = {${jsMap}};</script>\n<!-- ============ 数据 ============ -->`);
}

// 6) 保险：仍然残留的本地引用一律报错，避免发出一个打不开的文件
const leftovers = [...html.matchAll(/(?<![\w-])(?:src|href)="(?!#|data:|https?:|mailto:)([^"]+)"/g)].map((m) => m[1]);
if (leftovers.length) throw new Error("还有未内联的本地引用：\n  " + leftovers.join("\n  "));

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(OUT, html, "utf8");

// 同步一份到 publish/index.html —— 这是给「发布成在线链接」用的目录：
// 只含一个入口文件，不带 _shots / tools / .workbuddy 之类的本地文件。
const PUB_DIR = path.join(ROOT, "publish");
mkdirSync(PUB_DIR, { recursive: true });
writeFileSync(path.join(PUB_DIR, "index.html"), html, "utf8");

const mb = (n) => (n / 1048576).toFixed(2) + " MB";
console.log("单文件版已生成：");
console.log("  " + OUT);
console.log("  体积 " + mb(statSync(OUT).size) + "（内联资源 " + cache.size + " 个）");
console.log("  字体表 " + fontCss);
console.log("  HTML " + (before / 1024).toFixed(1) + " KB → " + (html.length / 1048576).toFixed(2) + " MB");
console.log("  发布目录 " + PUB_DIR + "（index.html，用于发布成在线链接）");
if (fontCss === FULL_CSS) console.log("  提示：现在是完整中文字体，文件会超过 8 MB，手机上基本打不开。");

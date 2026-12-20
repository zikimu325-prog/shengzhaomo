/* ============================================================
   DRAW — 纯代码绘制的图形资产
   不依赖任何图片文件：全部由 SVG / Canvas 现场计算生成。

   为什么需要这个模块:
     1. 图形随数据变化。章节刻度数 = 该章节数，等高线密度 = 数据密度，
        符号由参数决定——图片做不到这一点。
     2. 零体积。站点要打包成单文件发给手机，每一张 webp 都是几十到几百 KB。
     3. 可复现。同样的种子永远画出同样的图。

   设计约束（来自风格卡实测规律）:
     · 线条用 1px 发丝线 + 墨色透明度，不用独立灰（rule-border-weight）
     · 圆角策略统一：只在「印章/刻度」这类有语义的地方用圆（rule-radius-consistency）
     · 装饰必须承载信息：刻度数、密度、坐标都对应真实数据（rule-decor-must-carry-info）
     · 编号用等宽字体，数字等宽才能纵向对齐（赛博平面规律）
   ============================================================ */
window.Draw = (function () {
  "use strict";

  var NS = "http://www.w3.org/2000/svg";

  /* ---------------- 工具 ---------------- */
  function el(name, attrs) {
    var n = document.createElementNS(NS, name);
    for (var k in attrs) {
      if (attrs[k] != null) n.setAttribute(k, attrs[k]);
    }
    return n;
  }

  /** 确定性伪随机：同种子永远同结果 */
  function rng(seed) {
    var s = (seed | 0) || 1;
    return function () {
      s = (s * 1664525 + 1013904223) | 0;
      return ((s >>> 0) % 100000) / 100000;
    };
  }

  /** 字符串 → 稳定种子 */
  function hash(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return Math.abs(h) || 1;
  }

  /* ---------------- 值噪声 ----------------
     地形起伏用值噪声：先在粗网格上放随机值，再双线性插值，
     叠三层不同频率得到自然的起伏（fBm）。 */
  function noiseField(cols, rows, seed, octaves) {
    var f = new Float32Array(cols * rows);
    var amp = 1, total = 0;
    for (var o = 0; o < (octaves || 3); o++) {
      var step = Math.pow(2, o);
      var gc = Math.ceil(cols / step) + 2, gr = Math.ceil(rows / step) + 2;
      var r = rng(seed + o * 7919);
      var g = new Float32Array(gc * gr);
      for (var i = 0; i < g.length; i++) g[i] = r();
      for (var y = 0; y < rows; y++) {
        for (var x = 0; x < cols; x++) {
          var gx = x / step, gy = y / step;
          var x0 = Math.floor(gx), y0 = Math.floor(gy);
          var tx = gx - x0, ty = gy - y0;
          // smoothstep，避免网格感
          tx = tx * tx * (3 - 2 * tx);
          ty = ty * ty * (3 - 2 * ty);
          var a = g[y0 * gc + x0], b = g[y0 * gc + x0 + 1];
          var c = g[(y0 + 1) * gc + x0], d = g[(y0 + 1) * gc + x0 + 1];
          f[y * cols + x] += amp * (a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty);
        }
      }
      total += amp;
      amp *= 0.5;
    }
    for (var k = 0; k < f.length; k++) f[k] /= total;
    return f;
  }

  /* ---------------- 等高线（marching squares） ----------------
     把标量场按阈值切成线段，再连成折线。这是地形图的标准算法，
     用它可以从噪声里「长出」等高线，而不是画假线。 */
  function contourPaths(field, cols, rows, level, w, h) {
    var sx = w / (cols - 1), sy = h / (rows - 1);
    var segs = [];
    function interp(v1, v2) {
      var d = v2 - v1;
      return Math.abs(d) < 1e-6 ? 0.5 : (level - v1) / d;
    }
    for (var y = 0; y < rows - 1; y++) {
      for (var x = 0; x < cols - 1; x++) {
        var i = y * cols + x;
        var tl = field[i], tr = field[i + 1];
        var bl = field[i + cols], br = field[i + cols + 1];
        var code = (tl > level ? 8 : 0) | (tr > level ? 4 : 0) |
                   (br > level ? 2 : 0) | (bl > level ? 1 : 0);
        if (code === 0 || code === 15) continue;
        var px = x * sx, py = y * sy;
        var top = [px + interp(tl, tr) * sx, py];
        var right = [px + sx, py + interp(tr, br) * sy];
        var bottom = [px + interp(bl, br) * sx, py + sy];
        var left = [px, py + interp(tl, bl) * sy];
        switch (code) {
          case 1: case 14: segs.push([left, bottom]); break;
          case 2: case 13: segs.push([bottom, right]); break;
          case 3: case 12: segs.push([left, right]); break;
          case 4: case 11: segs.push([top, right]); break;
          case 5: segs.push([left, top], [bottom, right]); break;
          case 6: case 9: segs.push([top, bottom]); break;
          case 7: case 8: segs.push([left, top]); break;
          case 10: segs.push([top, right], [left, bottom]); break;
        }
      }
    }
    // 线段 → path。相邻格子共边，直接按端点连接成一段段折线，
    // 不做全局缝合——线段足够短时视觉上就是连续曲线，且省掉哈希开销。
    var d = "";
    for (var s = 0; s < segs.length; s++) {
      var a = segs[s][0], b = segs[s][1];
      d += "M" + a[0].toFixed(1) + " " + a[1].toFixed(1) +
           "L" + b[0].toFixed(1) + " " + b[1].toFixed(1);
    }
    return d;
  }

  /* ---------------- 1 · 地形等高线 ----------------
     opts: { w, h, seed, lines, cols, rows, stroke, strokeWidth, fill }
     lines 越多代表地形越碎；每条线用不同透明度形成层次。 */
  function contour(opts) {
    opts = opts || {};
    var w = opts.w || 320, h = opts.h || 200;
    var cols = opts.cols || 48, rows = opts.rows || 30;
    var lines = opts.lines || 7;
    var seed = opts.seed || 1;
    var f = noiseField(cols, rows, seed, opts.octaves || 3);

    // 按实际取值范围归一化。多层噪声叠加后的分布并不铺满 0–1，
    // 直接用固定阈值会让高处的线只剩几个孤岛——看着像脏点，不像地形。
    var lo = Infinity, hi = -Infinity;
    for (var k = 0; k < f.length; k++) {
      if (f[k] < lo) lo = f[k];
      if (f[k] > hi) hi = f[k];
    }
    var span = (hi - lo) || 1;

    var svg = el("svg", {
      viewBox: "0 0 " + w + " " + h,
      width: w, height: h,
      // 铺满容器时用 slice 裁切而不是 meet 留白：地形图宁可少看一圈，
      // 也不能在容器里露出上下两条空白带。
      preserveAspectRatio: opts.par || "xMidYMid slice",
      "aria-hidden": "true",
      class: "draw-contour" + (opts.class ? " " + opts.class : "")
    });
    for (var i = 0; i < lines; i++) {
      // 阈值避开两端极值，保证每条线都有内容
      var level = lo + span * (0.14 + (0.72 * i) / Math.max(1, lines - 1));
      var d = contourPaths(f, cols, rows, level, w, h);
      if (!d) continue;
      // 越高的地方线越实：读得出「哪里是山脊」
      var op = 0.16 + 0.5 * (i / Math.max(1, lines - 1));
      svg.appendChild(el("path", {
        d: d,
        fill: "none",
        stroke: opts.stroke || "currentColor",
        "stroke-width": opts.strokeWidth || 1,
        "stroke-opacity": op.toFixed(2),
        "stroke-linecap": "round"
      }));
    }
    return svg;
  }

  /* ---------------- 2 · 印章式章节徽章 ----------------
     圆形母题 + 环形刻度。刻度数 = ticks（传该章节数），
     已完成的刻度用实心，其余用淡色——刻度是进度，不是装饰。

     opts: { no, label, ticks, done, size, stroke } */
  function seal(opts) {
    opts = opts || {};
    var size = opts.size || 88;
    var r = size / 2;
    var ticks = Math.max(1, opts.ticks || 8);
    var done = opts.done == null ? ticks : opts.done;
    var svg = el("svg", {
      viewBox: "0 0 " + size + " " + size,
      width: size, height: size,
      class: "draw-seal" + (opts.class ? " " + opts.class : ""),
      role: "img",
      "aria-label": (opts.label || "") + " " + (opts.no || "")
    });
    var c = r;
    var ring = r - 3;
    // 外环
    svg.appendChild(el("circle", {
      cx: c, cy: c, r: ring,
      fill: "none", stroke: opts.stroke || "currentColor",
      "stroke-width": 1, "stroke-opacity": 0.5
    }));
    // 环形刻度：每格代表一节。刻度从外环根部起笔，读起来是一圈刻度盘，
    // 而不是悬在圆里的一圈短划。
    var gap = 360 / ticks;
    for (var i = 0; i < ticks; i++) {
      var a = (-90 + i * gap) * Math.PI / 180;
      var r1 = ring, r2 = ring - (i < done ? 11 : 7);
      svg.appendChild(el("line", {
        x1: (c + Math.cos(a) * r1).toFixed(2),
        y1: (c + Math.sin(a) * r1).toFixed(2),
        x2: (c + Math.cos(a) * r2).toFixed(2),
        y2: (c + Math.sin(a) * r2).toFixed(2),
        stroke: opts.stroke || "currentColor",
        "stroke-width": i < done ? 1.8 : 1,
        "stroke-opacity": i < done ? 0.95 : 0.28
      }));
    }
    // 编号：等宽字体，数字等宽才能在任何字号下居中。
    // 字号按 size 推算而不是写死 px —— 印章被 CSS 缩放时编号跟着缩放。
    var t = el("text", {
      x: c, y: c,
      "text-anchor": "middle",
      "dominant-baseline": "central",
      "font-size": (size * (opts.no && opts.no.length > 2 ? 0.2 : 0.26)).toFixed(1),
      class: "draw-seal__no"
    });
    t.textContent = opts.no || "";
    svg.appendChild(t);
    return svg;
  }

  /* ---------------- 3 · 相力符号 ----------------
     由基本几何体构成，每个符号对应一种「相」的形态。
     全部用 1px 线 + 零圆角，与站点的新粗野取向一致。

     kind: "fold" 折叠 | "flow" 流动 | "knot" 纠缠 | "void" 虚相 */
  function sigil(kind, opts) {
    opts = opts || {};
    var size = opts.size || 48;
    var s = size, m = s / 2;
    var svg = el("svg", {
      viewBox: "0 0 " + s + " " + s,
      width: s, height: s,
      class: "draw-sigil draw-sigil--" + kind,
      "aria-hidden": "true"
    });
    var st = {
      fill: "none", stroke: opts.stroke || "currentColor",
      "stroke-width": opts.strokeWidth || 1.25, "stroke-linejoin": "miter"
    };
    function add(name, attrs) {
      var n = el(name, attrs);
      for (var k in st) n.setAttribute(k, st[k]);
      svg.appendChild(n);
      return n;
    }
    if (kind === "fold") {
      // 折叠：三个嵌套的方形逐层旋转
      for (var i = 0; i < 3; i++) {
        var w = s * (0.78 - i * 0.2);
        add("rect", {
          x: m - w / 2, y: m - w / 2, width: w, height: w,
          transform: "rotate(" + (i * 15) + " " + m + " " + m + ")",
          "stroke-opacity": (0.95 - i * 0.22).toFixed(2)
        });
      }
    } else if (kind === "flow") {
      // 流动：三条错位的正弦线
      for (var j = 0; j < 3; j++) {
        var o = (j - 1) * s * 0.17, d = "M" + (s * 0.1) + " " + (m + o);
        for (var k = 1; k <= 8; k++) {
          var x = s * 0.1 + (s * 0.8 * k) / 8;
          var y = m + o + Math.sin((k / 8) * Math.PI * 2 + j * 0.9) * s * 0.13;
          d += "L" + x.toFixed(1) + " " + y.toFixed(1);
        }
        add("path", { d: d, "stroke-opacity": (0.95 - j * 0.25).toFixed(2) });
      }
    } else if (kind === "knot") {
      // 纠缠：两个互锁的三角
      add("polygon", { points: tri(m, m, s * 0.36, 0), "stroke-opacity": 0.95 });
      add("polygon", { points: tri(m, m, s * 0.36, 180), "stroke-opacity": 0.6 });
    } else if (kind === "void") {
      // 虚相：断开的圆环 + 中心点
      add("circle", { cx: m, cy: m, r: s * 0.32, "stroke-dasharray": "5 4" });
      add("line", { x1: m, y1: m - s * 0.14, x2: m, y2: m + s * 0.14 });
      add("line", { x1: m - s * 0.14, y1: m, x2: m + s * 0.14, y2: m });
    } else {
      // base / 未定态：单个方框 + 中心点。相态名认不出时的兜底，
      // 语义是「还没定性」，不是「随便画个框」。
      add("rect", { x: m - s * 0.28, y: m - s * 0.28, width: s * 0.56, height: s * 0.56, "stroke-opacity": 0.7 });
      add("circle", { cx: m, cy: m, r: s * 0.045, "stroke-opacity": 0.9 });
    }
    return svg;
  }

  function tri(cx, cy, r, rot) {
    var p = [];
    for (var i = 0; i < 3; i++) {
      var a = (rot - 90 + i * 120) * Math.PI / 180;
      p.push((cx + Math.cos(a) * r).toFixed(1) + "," + (cy + Math.sin(a) * r).toFixed(1));
    }
    return p.join(" ");
  }

  /* ---------------- 4 · 坐标网（档案底纹） ----------------
     细线网格 + 十字准星。十字数量对应 cols/rows 的交点，
     用极低透明度，只做「暗示结构存在」，不抢文字。 */
  function grid(opts) {
    opts = opts || {};
    var w = opts.w || 320, h = opts.h || 200;
    var cell = opts.cell || 40;
    var svg = el("svg", {
      viewBox: "0 0 " + w + " " + h,
      width: w, height: h,
      // 底纹要铺满容器：关掉等比缩放，同时让描边保持 1px 不被拉粗。
      preserveAspectRatio: "none",
      class: "draw-grid", "aria-hidden": "true"
    });
    var d = "";
    for (var x = cell; x < w; x += cell) d += "M" + x + " 0V" + h;
    for (var y = cell; y < h; y += cell) d += "M0 " + y + "H" + w;
    svg.appendChild(el("path", {
      d: d, fill: "none", stroke: opts.stroke || "currentColor",
      "stroke-width": 1, "stroke-opacity": (opts.opacity || 0.08),
      "vector-effect": "non-scaling-stroke"
    }));
    // 十字准星：每隔 2 格一个，形成疏密节奏
    var cd = "", arm = opts.arm || 4;
    for (var gx = cell * 2; gx < w; gx += cell * 2) {
      for (var gy = cell * 2; gy < h; gy += cell * 2) {
        cd += "M" + (gx - arm) + " " + gy + "H" + (gx + arm) +
              "M" + gx + " " + (gy - arm) + "V" + (gy + arm);
      }
    }
    if (cd) {
      svg.appendChild(el("path", {
        d: cd, fill: "none", stroke: opts.stroke || "currentColor",
        "stroke-width": 1, "stroke-opacity": (opts.opacity || 0.08) * 2.4,
        "vector-effect": "non-scaling-stroke"
      }));
    }
    return svg;
  }

  /* ---------------- 5 · 纸张颗粒（Canvas） ----------------
     颗粒只做极低透明度（.03–.06）。过量会显脏——
     这是「暗黑高对比」风格卡里的明确禁忌。 */
  function grain(canvas, opts) {
    opts = opts || {};
    var w = opts.w || canvas.clientWidth || 320;
    var h = opts.h || canvas.clientHeight || 200;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(2, Math.round(w * dpr));
    canvas.height = Math.max(2, Math.round(h * dpr));
    var ctx = canvas.getContext("2d");
    if (!ctx) return canvas;
    var img = ctx.createImageData(canvas.width, canvas.height);
    var r = rng(opts.seed || 7);
    var amp = opts.amount == null ? 26 : opts.amount;
    for (var i = 0; i < img.data.length; i += 4) {
      var v = (r() - 0.5) * amp;
      var c = v > 0 ? 255 : 0;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = c;
      img.data[i + 3] = Math.min(255, Math.abs(v) * (opts.alpha == null ? 1 : opts.alpha));
    }
    ctx.putImageData(img, 0, 0);
    return canvas;
  }

  /* ---------------- 6 · 章节标尺 ----------------
     一条横向刻度尺，刻度数 = 该章节数，当前位置高亮。
     比「01 / 08」这种文字更直观，且同样是信息而非装饰。 */
  function ruler(opts) {
    opts = opts || {};
    var w = opts.w || 200, h = opts.h || 18;
    var ticks = Math.max(1, opts.ticks || 8);
    var cur = opts.current == null ? 0 : opts.current;
    var svg = el("svg", {
      viewBox: "0 0 " + w + " " + h, width: w, height: h,
      // 标尺要跟容器同宽：刻度间距随宽度伸缩，描边仍锁 1px。
      preserveAspectRatio: "none",
      class: "draw-ruler", "aria-hidden": "true"
    });
    var step = w / ticks;
    var d = "", dc = "";
    for (var i = 0; i <= ticks; i++) {
      var x = Math.round(i * step) + 0.5;
      var tall = i % 4 === 0;
      var seg = "M" + x + " 0V" + (tall ? h : h * 0.55);
      if (i <= cur) dc += seg; else d += seg;
    }
    if (d) svg.appendChild(el("path", {
      d: d, fill: "none", stroke: opts.stroke || "currentColor",
      "stroke-width": 1, "stroke-opacity": 0.32,
      "vector-effect": "non-scaling-stroke"
    }));
    if (dc) svg.appendChild(el("path", {
      d: dc, fill: "none", stroke: opts.accent || "currentColor",
      "stroke-width": 1, "stroke-opacity": 0.95,
      "vector-effect": "non-scaling-stroke"
    }));
    return svg;
  }

  /* ============================================================
     7 · 折叠链（相力键）
     ------------------------------------------------------------
     「相」的微观构型在设定里被比作蛋白质：相力键彼此折叠、盘旋、链接，
     折叠正确就是「有序的相」，折叠错误就是「朊相」。
     所以这里不画抽象图标，而是真的画一条链：
       · 链走在六边形网格上（自回避：不重复占用同一格）
       · 链上相邻残基之间画「相力键」（1px 实线）
       · 序列上不相邻、空间上却相邻的两个残基之间画「远程接触」（1px 虚线）
         —— 蛋白质折叠的稳定恰恰来自这些远程接触，数量越多结构越稳固
       · 朊相：把链的某一段换成错误走向，这一段及其接触改用点缀色
     接触数 = 折叠稳固度，是可读的数据，不是装饰。

     opts: { w, h, n 残基数, seed, misfold 错误折叠的起始残基号（0 起）,
             misfoldLen 错误段长度, compact 0–1 越接近 1 越紧凑 }
     ============================================================ */
  var HEX = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]];

  function hexKey(q, r) { return q + "," + r; }

  /** 找离原点最近的空格，作为第二条链的起点。 */
  function freeCell(occ, maxR) {
    for (var rad = 1; rad <= maxR; rad++) {
      for (var q = -rad; q <= rad; q++) {
        for (var rr = Math.max(-rad, -q - rad); rr <= Math.min(rad, -q + rad); rr++) {
          if (!occ[hexKey(q, rr)]) return [q, rr];
        }
      }
    }
    return [maxR + 1, 0];
  }

  /** 六边形闭环：沿六个方向各走 radius 步，正好回到起点。
      「自循环稳态泵」这类必须首尾相接的构型用随机游走是走不出来的。
      offset 用来把环挪开——两个环咬合时需要错位。 */
  function ringCells(radius, offset) {
    var dirs = [[0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1], [1, 0]];
    var out = [], q = radius, r = 0;
    for (var d = 0; d < 6; d++) {
      for (var i = 0; i < radius; i++) {
        out.push([q, r]);
        q += dirs[d][0];
        r += dirs[d][1];
      }
    }
    if (offset) out = out.map(function (c) { return [c[0] + offset[0], c[1] + offset[1]]; });
    return out;
  }

  /** 弥散点：在六边形网格上随机撒点，互不重叠。
      「无序相」没有键，所以不能画成链——但仍要落在同一套网格上，
      否则和旁边的折叠标本放在一起会像两种不同的坐标系。 */
  function scatterCells(n, seed, occ, radius) {
    var r = rng(seed);
    var out = [], guard = 0;
    while (out.length < n && guard++ < 6000) {
      var q = Math.round((r() * 2 - 1) * radius);
      var rr = Math.round((r() * 2 - 1) * radius);
      if (Math.abs(q + rr) > radius) continue;
      var k = hexKey(q, rr);
      if (occ[k]) continue;
      occ[k] = 1;
      out.push([q, rr]);
    }
    return out;
  }

  /** 在六边形网格上走一条自回避的链。
      compact 的含义是「往已有结构那边靠」的强度，范围 −1…1：
        > 0  吸引：贴着已有的链走 → 折叠越紧、远程接触越多（有序）
        = 0  纯随机游走 → 既不贴也不躲（折叠中）
        < 0  排斥：专往空处走 → 链被撑开、接触稀少（无序 / 错误折叠）
      早先的写法是 score = nb·compact + rand·(1−compact)，compact 只能为正，
      结果 0.55 和 0.95 走出同一条链——「折叠中」和「有序态」画出来一模一样。
      改成带符号后三种状态才真正分得开。

      misfold 区间内强制用负的 compact：朊相不是「同一构型换颜色」，
      而是这一段折错了方向、戳到结构外面去，接触数因此真的掉下来。

      occ / start 让多条链共用一张网格：第二条链从第一条链的空位出发，
      不会画到第一条链身上去。 */
  function foldWalk(n, seed, compact, mfFrom, mfLen, occ, start) {
    var r = rng(seed);
    occ = occ || {};
    var s = start || [0, 0];
    var cells = [s];
    occ[hexKey(s[0], s[1])] = 1;
    var mfEnd = mfFrom < 0 ? -1 : mfFrom + mfLen - 1;
    for (var i = 1; i < n; i++) {
      var cur = cells[i - 1];
      var inMis = mfFrom >= 0 && i >= mfFrom && i <= mfEnd;
      // 错误折叠段：反向走，并且比正常的「排斥」更极端
      var k = inMis ? -Math.max(0.75, Math.abs(compact)) : compact;
      var cands = [];
      for (var d = 0; d < 6; d++) {
        var q = cur[0] + HEX[d][0], rr = cur[1] + HEX[d][1];
        if (occ[hexKey(q, rr)]) continue;
        // 候选格周围已被占用的邻居数：越多说明「贴得越紧」
        var nb = 0;
        for (var e = 0; e < 6; e++) {
          if (occ[hexKey(q + HEX[e][0], rr + HEX[e][1])]) nb++;
        }
        cands.push({ q: q, r: rr, score: nb * k + r() * (1 - Math.abs(k)) });
      }
      if (!cands.length) break; // 走进死胡同就停，链长随之变短——这是真实的失败，不是 bug
      cands.sort(function (a, b) { return b.score - a.score; });
      var pick = cands[0];
      cells.push([pick.q, pick.r]);
      occ[hexKey(pick.q, pick.r)] = 1;
    }
    return { cells: cells, occ: occ };
  }

  /* opts: {
       w, h, label, seed, accentVar, fit（默认 true；false 时不缩放，用于「破格」）
       chains: [{ n, seed, compact, misfold, misfoldLen, ring, scatter, bonds,
                  gaps: [], closed }]
     }
     不传 chains 时把 opts 自己当成一条链。 */
  function foldChain(opts) {
    opts = opts || {};
    var w = opts.w || 320, h = opts.h || 320;
    var stroke = opts.stroke || "currentColor";
    // SVG 的 presentation attribute 不解析 var()，主题色只能走 style 属性，
    // 否则深浅两套主题下点缀色会失效、朊相段直接变成黑色。
    var accentCss = "var(" + (opts.accentVar || "--plate-accent") + ", #C8452C)";
    var baseSeed = opts.seed == null ? 1 : opts.seed;
    var specs = opts.chains || [opts];

    // ---- 1. 生成：所有链共用一张六边形网格 ----
    var occ = {};
    var chains = specs.map(function (sp, ci) {
      var n = Math.max(2, sp.n || 24);
      var seed = sp.seed == null ? baseSeed + ci * 7919 : sp.seed;
      var cells;
      if (sp.ring) {
        cells = ringCells(sp.ring, sp.offset);
      } else if (sp.scatter) {
        cells = scatterCells(n, seed, occ, sp.radius || 4);
      } else {
        var start = ci === 0 ? [0, 0] : freeCell(occ, 12);
        cells = foldWalk(n, seed, sp.compact == null ? 0.6 : sp.compact,
                         sp.misfold == null ? -1 : sp.misfold, sp.misfoldLen || 0,
                         occ, start).cells;
      }
      // 环与散点也要登记占位，后面的链才避得开
      cells.forEach(function (c) { occ[hexKey(c[0], c[1])] = 1; });
      return { spec: sp, cells: cells };
    });

    // ---- 2. 坐标：六边形网格 → 像素 ----
    function px(c) { return [c[0] + c[1] * 0.5, c[1] * 0.866]; }
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    chains.forEach(function (ch) {
      ch.cells.forEach(function (c) {
        var p = px(c);
        if (p[0] < minX) minX = p[0];
        if (p[0] > maxX) maxX = p[0];
        if (p[1] < minY) minY = p[1];
        if (p[1] > maxY) maxY = p[1];
      });
    });
    // 留白按画布比例给（而不是固定 14px），主体在任何尺寸下都占同样的比重。
    var pad = Math.round(Math.min(w, h) * 0.07);
    var unit;
    if (opts.fit === false) {
      // 破格：不缩放，让链自己长出画框，由 viewBox 裁掉——「超出常规标尺」是画出来的
      unit = opts.unit || Math.min(w, h) / 7;
    } else {
      var sx = (w - pad * 2) / Math.max(1e-6, maxX - minX || 1);
      var sy = (h - pad * 2) / Math.max(1e-6, maxY - minY || 1);
      unit = Math.min(sx, sy);
    }
    var ox = (w - (maxX - minX) * unit) / 2 - minX * unit;
    var oy = (h - (maxY - minY) * unit) / 2 - minY * unit;

    var svg = el("svg", {
      viewBox: "0 0 " + w + " " + h,
      width: w, height: h,
      class: "draw-fold" + (opts.class ? " " + opts.class : ""),
      role: "img",
      "aria-label": opts.label || "相力键折叠构型"
    });

    // ---- 3. 逐链：接触 → 主链 → 节点 ----
    var totalRes = 0, totalCon = 0;
    var dContact = "", dContactMis = "", dMain = "", dMis = "", dGap = "";
    var nodes = [];

    chains.forEach(function (ch) {
      var cells = ch.cells, sp = ch.spec, len = cells.length;
      function P(i) { var q = px(cells[i]); return [ox + q[0] * unit, oy + q[1] * unit]; }
      var mfFrom = sp.misfold == null ? -1 : sp.misfold;
      var mfEnd = mfFrom < 0 ? -1 : mfFrom + sp.misfoldLen - 1;
      function inMis(i) { return mfFrom >= 0 && i >= mfFrom && i <= mfEnd; }
      var gaps = sp.gaps || [];

      // 远程接触：序列距离 > 1 且空间相邻。数量 = 折叠稳固度。
      // 散点（无序相）没有键，接触也不成立——画出来会变成一团乱线，
      // 正好和「弥散、无规律」的意思相反，所以整段跳过。
      if (!sp.scatter && sp.contacts !== false) {
        for (var a = 0; a < len; a++) {
          for (var b = a + 2; b < len; b++) {
            var dq = cells[a][0] - cells[b][0], dr = cells[a][1] - cells[b][1];
            if (Math.abs(dq) <= 1 && Math.abs(dr) <= 1 && Math.abs(dq + dr) <= 1) {
              var A = P(a), B = P(b);
              var seg = "M" + A[0].toFixed(1) + " " + A[1].toFixed(1) +
                        "L" + B[0].toFixed(1) + " " + B[1].toFixed(1);
              if (inMis(a) || inMis(b)) dContactMis += seg; else dContact += seg;
              totalCon++;
            }
          }
        }
      }

      // 主链。gaps 里的位置断开不画——「排异」是链真的断在那儿。
      // 散点没有键，主链也不画：否则散点会被按生成顺序连成一团乱线，
      // 读起来像「一条乱走的链」，和无序相「弥散、无规律」正好相反。
      if (sp.bonds !== false && !sp.scatter) {
        for (var k = 1; k < len; k++) {
          if (gaps.indexOf(k) >= 0) continue;
          var p0 = P(k - 1), p1 = P(k);
          var s2 = "M" + p0[0].toFixed(1) + " " + p0[1].toFixed(1) +
                   "L" + p1[0].toFixed(1) + " " + p1[1].toFixed(1);
          if (inMis(k) || inMis(k - 1)) dMis += s2; else dMain += s2;
        }
        // 闭环：把首尾接上。环本身首尾相邻，画出来是实线；
        // 强行闭合的非环链用虚线，诚实表示「这一段是补上去的」。
        if (sp.closed && len > 2) {
          var pa = P(len - 1), pb = P(0);
          var seg2 = "M" + pa[0].toFixed(1) + " " + pa[1].toFixed(1) +
                     "L" + pb[0].toFixed(1) + " " + pb[1].toFixed(1);
          if (sp.ring) dMain += seg2; else dGap += seg2;
        }
      }

      for (var m = 0; m < len; m++) {
        var c = P(m);
        nodes.push({
          x: c[0], y: c[1],
          end: (m === 0 || m === len - 1) && !sp.ring && !sp.scatter,
          mis: inMis(m)
        });
      }
      totalRes += len;
    });

    if (dContact) svg.appendChild(el("path", {
      d: dContact, fill: "none", stroke: stroke, "stroke-width": 1,
      "stroke-opacity": 0.34, "stroke-dasharray": "2 3",
      "vector-effect": "non-scaling-stroke"
    }));
    if (dContactMis) svg.appendChild(el("path", {
      d: dContactMis, fill: "none", "stroke-width": 1,
      "stroke-opacity": 0.8, "stroke-dasharray": "2 3",
      style: "stroke:" + accentCss,
      "vector-effect": "non-scaling-stroke"
    }));
    if (dMain) svg.appendChild(el("path", {
      d: dMain, fill: "none", stroke: stroke, "stroke-width": 1,
      "stroke-opacity": 0.9, "stroke-linecap": "round",
      "vector-effect": "non-scaling-stroke"
    }));
    if (dGap) svg.appendChild(el("path", {
      d: dGap, fill: "none", stroke: stroke, "stroke-width": 1,
      "stroke-opacity": 0.5, "stroke-dasharray": "4 4",
      "vector-effect": "non-scaling-stroke"
    }));
    if (dMis) svg.appendChild(el("path", {
      d: dMis, fill: "none", "stroke-width": 1.4,
      "stroke-opacity": 1, "stroke-linecap": "round",
      style: "stroke:" + accentCss,
      "vector-effect": "non-scaling-stroke"
    }));

    // 残基节点：1px 空心小方块（硬边，与全站零圆角一致），
    // 首尾两端用实心，读者能看出链从哪开始、到哪结束。
    var nr = Math.max(1.8, Math.min(4.2, unit * 0.2));
    nodes.forEach(function (nd) {
      var node = el("rect", {
        x: (nd.x - nr).toFixed(2), y: (nd.y - nr).toFixed(2),
        width: (nr * 2).toFixed(2), height: (nr * 2).toFixed(2),
        "stroke-width": 1,
        "stroke-opacity": nd.end ? 1 : 0.75,
        "vector-effect": "non-scaling-stroke"
      });
      // 空心节点的填充必须等于图版底色，否则会透出后面的接触虚线。
      node.setAttribute("style",
        "fill:" + (nd.mis ? accentCss : (nd.end ? stroke : "var(--plate-bg, #0E100F)")) +
        ";stroke:" + (nd.mis ? accentCss : stroke));
      svg.appendChild(node);
    });

    // 读数：把「折叠得有多稳」变成可读的数字，而不是让人猜
    svg.__meta = { residues: totalRes, contacts: totalCon, chains: chains.length };
    return svg;
  }

  /* ============================================================
     8 · 放射对称标本（多元梦相）
     ------------------------------------------------------------
     《永相录》收录的多元梦相是「内部拓扑构型极其精妙」的存在。
     博物图版的做法是：中心囊 + 嵌套球壳 + 穿孔阵列 + 放射刺，
     全部由对称阶数 n 推导——n 相同就是同一类，n 不同就是不同类。
     这比「给每个梦相画一个图标」更符合设定：它们本来就是同一套
     折叠规则演化到极致后的不同阶数。

     opts: { size, n 对称阶数, shells 壳层数 1–3, spines 刺数（默认 = n）,
             seed, core 中心囊是否实心 }
     ============================================================ */
  function specimen(opts) {
    opts = opts || {};
    var size = opts.size || 240;
    var c = size / 2;
    var R = c - Math.round(size * 0.03);
    var n = Math.max(3, opts.n || 8);
    var shells = Math.max(1, Math.min(3, opts.shells || 2));
    var spines = opts.spines == null ? n : opts.spines;
    var seed = opts.seed || 1;
    var r = rng(seed);
    var stroke = opts.stroke || "currentColor";
    // 同 foldChain：主题色必须走 style，presentation attribute 不解析 var()
    var accentCss = "var(" + (opts.accentVar || "--plate-accent") + ", #C8452C)";
    var phase = r() * Math.PI * 2;

    var svg = el("svg", {
      viewBox: "0 0 " + size + " " + size,
      width: size, height: size,
      class: "draw-specimen" + (opts.class ? " " + opts.class : ""),
      role: "img",
      "aria-label": opts.label || "放射对称标本"
    });

    // 壳层半径按层数自适应：层数少时唯一那层往外放，主体照样撑满画布。
    // 固定用 0.30/0.55/0.78 的话，单壳标本会缩在中间、四周空一大圈。
    var ratio = shells === 1 ? [0.56] : shells === 2 ? [0.4, 0.72] : [0.34, 0.58, 0.82];
    var radii = ratio.map(function (k) { return R * k; });
    var opac = [0.9, 0.62, 0.38];
    var outer = radii[radii.length - 1];

    // 外晕：最外一圈点线，暗示「能量场边界」
    svg.appendChild(el("circle", {
      cx: c, cy: c, r: (R * 0.97).toFixed(2),
      fill: "none", stroke: stroke, "stroke-width": 1,
      "stroke-opacity": 0.2, "stroke-dasharray": "1 5",
      "vector-effect": "non-scaling-stroke"
    }));

    // 放射刺：长度分三档循环，长短交替才有张力；刺数必须可数
    var sd = "";
    for (var i = 0; i < spines; i++) {
      var a = phase + (i / spines) * Math.PI * 2;
      var tier = i % 3;
      var r2 = R * (tier === 0 ? 1.0 : tier === 1 ? 0.78 : 0.9);
      sd += "M" + (c + Math.cos(a) * outer).toFixed(2) + " " + (c + Math.sin(a) * outer).toFixed(2) +
            "L" + (c + Math.cos(a) * r2).toFixed(2) + " " + (c + Math.sin(a) * r2).toFixed(2);
    }
    svg.appendChild(el("path", {
      d: sd, fill: "none", stroke: stroke, "stroke-width": 1,
      "stroke-opacity": 0.58, "vector-effect": "non-scaling-stroke"
    }));

    // 球壳：把壳圈本身切成「壁 + 孔」——孔就是缺口，不再另画小圆。
    // 另画小圆会糊成一串珠子，读不出是「壳上有孔」；缺口才像图版上的穿孔。
    // 第 k 层的孔数 = n × (k+1)，越外层孔越密。
    for (var k = 0; k < radii.length; k++) {
      var holes = n * (k + 1);
      var circ = 2 * Math.PI * radii[k];
      var gap = circ / holes;              // 一个孔距
      var hole = gap * 0.34;               // 孔占孔距的三分之一
      svg.appendChild(el("circle", {
        cx: c, cy: c, r: radii[k].toFixed(2),
        fill: "none", stroke: stroke, "stroke-width": 1,
        "stroke-opacity": opac[k],
        // 虚线从相位起笔，让孔落在两条辐条之间
        "stroke-dasharray": (gap - hole).toFixed(2) + " " + hole.toFixed(2),
        "stroke-dashoffset": (gap * 0.5 + (phase / (Math.PI * 2)) * gap).toFixed(2),
        "vector-effect": "non-scaling-stroke"
      }));
      // 孔壁：每层壳内外各一圈细线，把缺口围成「有厚度的壳」
      var th = Math.max(1.5, radii[k] * 0.035);
      [radii[k] - th, radii[k] + th].forEach(function (rr, idx) {
        svg.appendChild(el("circle", {
          cx: c, cy: c, r: rr.toFixed(2),
          fill: "none", stroke: stroke, "stroke-width": 1,
          "stroke-opacity": (idx === 0 ? 0.3 : 0.16),
          "vector-effect": "non-scaling-stroke"
        }));
      });
    }

    // 辐条：把中心囊与最内壳连起来，n 根
    var r0 = R * 0.085, rd = "";
    for (var s = 0; s < n; s++) {
      var as = phase + (s / n) * Math.PI * 2;
      rd += "M" + (c + Math.cos(as) * r0).toFixed(2) + " " + (c + Math.sin(as) * r0).toFixed(2) +
            "L" + (c + Math.cos(as) * radii[0]).toFixed(2) + " " + (c + Math.sin(as) * radii[0]).toFixed(2);
    }
    svg.appendChild(el("path", {
      d: rd, fill: "none", stroke: stroke, "stroke-width": 1,
      "stroke-opacity": 0.42, "vector-effect": "non-scaling-stroke"
    }));

    // 中心囊：全图唯一允许的实心重色，也是唯一的高饱和暖色
    var core = el("circle", {
      cx: c, cy: c, r: r0.toFixed(2),
      "stroke-width": 1,
      "vector-effect": "non-scaling-stroke"
    });
    core.setAttribute("style",
      "fill:" + (opts.core === false ? "none" : accentCss) + ";stroke:" + accentCss);
    svg.appendChild(core);
    svg.__meta = { n: n, shells: shells, spines: spines };
    return svg;
  }

  /* ============================================================
     9 · 卷须藤蔓（rinceau）—— 中世纪边饰的基本语汇
     ------------------------------------------------------------
     一条主茎沿条带长轴正弦摆动，每半个周期甩出一个对数螺线涡卷，
     涡卷中心点一颗泥金，茎上交替长小叶。

     装饰必须承载信息（rule-decor-must-carry-info）——所以涡卷不是装饰：
       units[i].size   涡卷大小   → 编码「这一段有多长」（时长 / 篇幅）
       units[i].leaves 叶片数     → 编码「这一段里有几件事」
       units[i].bud    朱砂花蕾   → 标记「关键节点」
     不传 units 就退化成纯装饰边饰，只允许用在没有任何可编码量的地方。

     配色走 style 属性：SVG presentation attribute 不解析 var()，
     写成 stroke="var(--x)" 在主题切换时会失效。

     opts: { h 条带短边, n 涡卷数 | units, pitch 节距倍数（默认 2.5，长轴 = n × h × pitch）,
             vertical, seed, inkVar, leafVar, goldVar, accentVar }
     ============================================================ */
  function rinceau(opts) {
    opts = opts || {};
    var vertical = !!opts.vertical;
    var units = opts.units || null;
    var n = units ? units.length : (opts.n || 3);
    var T = opts.h || 48;               // 条带短边
    var pitch = opts.pitch || 1.8;
    // 长轴由涡卷数推导，不让调用方拍脑袋给宽度：
    // 条带会被容器等比缩放，涡卷大小恒为短边的 0.32，
    // 所以「涡卷多大」只由 h 决定，「有几个」只由 n 决定——两者互不干扰。
    var L = n * T * pitch;
    var w = vertical ? T : L, h = vertical ? L : T;
    var seed = opts.seed || 1;
    var r = rng(seed);

    var inkCss  = "var(" + (opts.inkVar    || "--codex-ink")   + ", #4D4A3F)";
    var leafCss = "var(" + (opts.leafVar   || "--codex-green") + ", #6D6950)";
    var goldCss = "var(" + (opts.goldVar   || "--codex-gold")  + ", #BF975B)";
    var redCss  = "var(" + (opts.accentVar || "--codex-red")   + ", #A9684A)";

    var svg = el("svg", {
      viewBox: "0 0 " + w.toFixed(1) + " " + h.toFixed(1),
      width: w.toFixed(1), height: h.toFixed(1),
      class: "draw-rinceau" + (opts.class ? " " + opts.class : ""),
      preserveAspectRatio: "xMidYMid meet",
      role: "img",
      "aria-label": opts.label || "卷须边饰"
    });

    // 条带坐标 (u 沿长轴, v 沿短轴) → 画布坐标
    function pt(u, v) {
      var x = vertical ? v : u, y = vertical ? u : v;
      return x.toFixed(2) + " " + y.toFixed(2);
    }

    var P0 = L / n;                    // 一个涡卷的节距
    // 摆幅给到短边的 0.2：摆幅越大，涡卷半径上限越高（两者同向）。
    // 涡卷半径上限 = (T/2 + amp) / 2 = 0.35T。摆幅太小主茎就成了一条直线，
    // 涡卷像「茎上挂了几个圈」，读不出是藤蔓在走。
    var amp = T * 0.2;
    function stemV(u) { return T / 2 + amp * Math.sin((u / P0) * Math.PI); }

    // ---- 颜料层（在下）：叶片与花蕾 ----
    var pig = el("g", { class: "rinceau__pigment" });
    // ---- 墨线层（在上）：主茎与涡卷 ----
    var ink = el("g", { class: "rinceau__ink" });
    var dots = el("g", { class: "rinceau__gold" });

    var leafCount = 0, volutes = 0;

    for (var i = 0; i < n; i++) {
      var un = units ? units[i] : {};
      var size = un.size == null ? 0.55 + r() * 0.45 : Math.max(0.3, Math.min(1, un.size));
      var u0 = (i + 0.5) * P0;
      var sv = stemV(u0);
      // 涡卷卷进主茎的凹侧：主茎在这一段往哪边鼓，涡卷就往另一边卷
      var side = sv > T / 2 ? -1 : 1;
      var R = T * 0.33 * size;
      var Cv = sv + side * R;
      var turns = 1.7 + 0.6 * size;
      var a0 = -side * Math.PI / 2;    // 起点正对主茎
      var steps = Math.max(24, Math.round(turns * 30));

      // 涡卷拆成两段，外粗内细——线宽递减才有「卷进去」的立体感。
      // 整条路径只能一个线宽，不拆就成了一根等宽的蚊香。
      // steps 可能是奇数，steps/2 会是小数，「k === steps/2」永远不成立，
      // 第二段路径就会以 L 开头——SVG 直接报「Expected moveto path command」。
      // 用一个显式的布尔量记录「第二段是否已经起笔」。
      var d1 = "", d2 = "", d2Open = false;
      var half = Math.round(steps / 2);
      for (var k = 0; k <= steps; k++) {
        var th = (k / steps) * turns * Math.PI * 2;
        var rr = R * (1 - 0.86 * (k / steps));
        var ang = a0 + side * th;
        var px = u0 + Math.cos(ang) * rr, py = Cv + Math.sin(ang) * rr;
        if (k <= half) d1 += (k ? "L" : "M") + pt(px, py);
        if (k >= half) { d2 += (d2Open ? "L" : "M") + pt(px, py); d2Open = true; }
      }
      [d1, d2].forEach(function (d, idx) {
        if (!d) return;
        var p = el("path", { d: d, fill: "none", "stroke-linecap": "round",
          "stroke-width": idx === 0 ? 1.6 : 0.9 });
        p.setAttribute("style", "stroke:" + inkCss);
        ink.appendChild(p);
      });
      volutes++;

      // 涡卷中心一颗泥金：全条带唯一的金色，面积必须小
      var gd = el("circle", { cx: vertical ? Cv : u0, cy: vertical ? u0 : Cv,
        r: Math.max(1.4, T * 0.045).toFixed(2) });
      gd.setAttribute("style", "fill:" + goldCss);
      dots.appendChild(gd);

      // 朱砂花蕾：只在数据标了「关键节点」的地方开
      if (un.bud) {
        // 花蕾放在涡卷外缘、不压涡卷线：压在涡卷里会被读成「涡卷上有个红点」
        var ba = a0 + side * Math.PI * 0.62;
        var bd = el("circle", {
          cx: (vertical ? Cv + Math.sin(ba) * R * 1.12 : u0 + Math.cos(ba) * R * 1.12).toFixed(2),
          cy: (vertical ? u0 + Math.cos(ba) * R * 1.12 : Cv + Math.sin(ba) * R * 1.12).toFixed(2),
          r: Math.max(2, T * 0.06).toFixed(2)
        });
        bd.setAttribute("style", "fill:" + redCss);
        pig.appendChild(bd);
      }

      // 叶片：数量 = 这一段的事件数。沿主茎两侧交替，避开涡卷根部。
      var lv = un.leaves == null ? 2 : un.leaves;
      for (var j = 0; j < lv; j++) {
        var f = lv === 1 ? 0.5 : (j + 0.5) / lv;
        var lu = u0 - P0 * 0.5 + f * P0;
        // 跳过涡卷附着点附近，那里已经有涡卷了
        if (Math.abs(lu - u0) < P0 * 0.2) lu += (lu < u0 ? -1 : 1) * P0 * 0.22;
        var lsv = stemV(lu);
        var slope = (stemV(lu + 1) - stemV(lu - 1)) / 2;
        var tang = Math.atan2(slope, 1);
        var ls = (j % 2 ? 1 : -1) * (side > 0 ? -1 : 1);
        var la = tang + ls * 0.66;
        var len = T * 0.27, wid = T * 0.11;
        var bx = lu, by = lsv;
        var tx = bx + Math.cos(la) * len, ty = by + Math.sin(la) * len;
        var nx = -Math.sin(la) * wid, ny = Math.cos(la) * wid;
        var mx = (bx + tx) / 2, my = (by + ty) / 2;
        var ld = "M" + pt(bx, by) +
                 "Q" + pt(mx + nx, my + ny) + " " + pt(tx, ty) +
                 "Q" + pt(mx - nx, my - ny) + " " + pt(bx, by) + "Z";
        var lp = el("path", { d: ld });
        lp.setAttribute("style", "fill:" + leafCss + ";fill-opacity:.68");
        pig.appendChild(lp);
        leafCount++;
      }
    }

    // 主茎：最后画，压在叶片上面
    var sd = "", sN = Math.max(40, Math.round(L / 4));
    for (var s = 0; s <= sN; s++) {
      var su = (s / sN) * L;
      sd += (s ? "L" : "M") + pt(su, stemV(su));
    }
    var sp = el("path", { d: sd, fill: "none", "stroke-linecap": "round", "stroke-width": 1.8 });
    sp.setAttribute("style", "stroke:" + inkCss);
    ink.appendChild(sp);

    svg.appendChild(pig);
    svg.appendChild(ink);
    svg.appendChild(dots);
    svg.__meta = { volutes: volutes, leaves: leafCount, units: n, w: w, h: h };
    return svg;
  }

  /* ============================================================
     10 · 命数轮（rota）—— 手工上色木刻风格的同心转盘
     ------------------------------------------------------------
     文艺复兴「可转纸盘」（volvelle）的读法：外圈是尺，内圈是分区，
     指针转到哪就读哪。《Astronomicum Caesareum》（1540）就是这个结构。

     这里的两个量都必须承载信息：
       · 环宽 ∝ log(命数)  —— 1000→10 跨两个数量级，线性刻度会把
         「无相 10」压成一条看不见的线；取对数后「凡人 10 命数」那一环
         反而最宽（0.70 个数量级），正好说明常规生命是最厚的底。
       · 外圈刻度 = 同一条对数尺，指针读数与环宽是同一把尺，不会打架。

     线色分离（风格卡铁律）：颜料层在下、墨线层在上，色块整体偏移
     1.5px 模拟手工上色的不精确，且半透明让刻度透出来。

     opts: { size, tiers:[{ name, value, latin, tint }]（内→外）,
             sweep 指针扫过的角度（默认 300°）, seed,
             inkVar, goldVar, greenVar, blueVar, accentVar, pointer }
     ============================================================ */
  function rota(opts) {
    opts = opts || {};
    var size = opts.size || 320;
    var c = size / 2;
    // 外圈要放刻度数字，留出比图版更宽的边
    var R = c - Math.round(size * 0.13);
    var tiers = opts.tiers || [];
    var n = tiers.length;
    var sweep = opts.sweep == null ? 300 : opts.sweep;

    var inkCss   = "var(" + (opts.inkVar    || "--codex-ink")   + ", #4D4A3F)";
    var goldCss  = "var(" + (opts.goldVar   || "--codex-gold")  + ", #BF975B)";
    var greenCss = "var(" + (opts.greenVar  || "--codex-green") + ", #6D6950)";
    var blueCss  = "var(" + (opts.blueVar   || "--codex-blue")  + ", #768F95)";
    var redCss   = "var(" + (opts.accentVar || "--codex-red")   + ", #A9684A)";
    var tints = { gold: goldCss, green: greenCss, blue: blueCss, red: redCss };

    var svg = el("svg", {
      viewBox: "0 0 " + size + " " + size,
      width: size, height: size,
      class: "draw-rota" + (opts.class ? " " + opts.class : ""),
      role: "img",
      "aria-label": opts.label || "命数轮"
    });
    if (!n) return svg;

    // ---- 环半径：环宽 ∝ 相邻两境的 log 命数差 ----
    var r0 = R * (opts.coreRatio || 0.17);
    var lg = tiers.map(function (t) { return Math.log(Math.max(1, t.value)); });
    var total = lg[0] - lg[n - 1] || 1;
    var radii = [r0];
    for (var i = 1; i < n; i++) {
      radii.push(radii[i - 1] + (R - r0) * (lg[i - 1] - lg[i]) / total);
    }
    var lo = lg[n - 1], hi = lg[0];
    var loV = Math.exp(lo), hiV = Math.exp(hi);
    // 命数 → 角度：外圈那条对数尺，起点在正上方（最小命数）
    function ang(v) {
      var t = (Math.log(Math.max(1, v)) - lo) / (hi - lo || 1);
      return -Math.PI / 2 + (t * sweep * Math.PI) / 180;
    }

    var pig = el("g", { class: "rota__pigment" });
    var ink = el("g", { class: "rota__ink" });
    var marks = el("g", { class: "rota__marks" });
    var bands = [];

    // ---- 颜料层：色环的内外半径各带一点随机偏差，模拟手工上色的不精确 ----
    // 早先是把整个色环平移 1.5px，结果同心圆错位，看起来像渲染重影而不是手绘。
    // 真实的手工上色是「颜色填在线框里，但没填满 / 填过头」——
    // 圆心不动、边界不准，才像人干的。
    var rr = rng(opts.seed || 1);
    var wob = Math.max(2, size * 0.015);
    for (var p = 0; p < n; p++) {
      var ro = radii[p] + (rr() - 0.45) * wob, ri = p === 0 ? 0 : radii[p - 1] + (rr() - 0.55) * wob;
      if (ri < 0) ri = 0;
      var tint = tiers[p].tint ? tints[tiers[p].tint] : null;
      if (!tint) { bands.push(null); continue; }
      var d = "M" + (c - ro).toFixed(2) + " " + c +
              "A" + ro.toFixed(2) + " " + ro.toFixed(2) + " 0 1 0 " + (c + ro).toFixed(2) + " " + c +
              "A" + ro.toFixed(2) + " " + ro.toFixed(2) + " 0 1 0 " + (c - ro).toFixed(2) + " " + c + "Z";
      if (ri > 0) {
        d += "M" + (c - ri).toFixed(2) + " " + c +
             "A" + ri.toFixed(2) + " " + ri.toFixed(2) + " 0 1 0 " + (c + ri).toFixed(2) + " " + c +
             "A" + ri.toFixed(2) + " " + ri.toFixed(2) + " 0 1 0 " + (c - ri).toFixed(2) + " " + c + "Z";
      }
      var band = el("path", { d: d, "fill-rule": "evenodd", "data-i": p });
      band.setAttribute("style", "fill:" + tint + ";fill-opacity:" + (p === 0 ? ".68" : ".44"));
      pig.appendChild(band);
      bands.push(band);
    }

    // ---- 墨线层：环界。环内不放任何文字 ----
    // 环宽最窄的只有 6–9px，罗马数字塞进去必然压线；而且窄环放不下就会跳号，
    // 读者会以为漏了一境。境界名单独放在组件的图例里，转盘保持纯图形。
    var rings = [];
    for (var q = 0; q < n; q++) {
      var edge = q === 0 || q === n - 1;
      var cir = el("circle", { cx: c, cy: c, r: radii[q].toFixed(2), fill: "none",
        "stroke-width": edge ? 1.9 : 1.2 });
      cir.setAttribute("style", "stroke:" + inkCss + ";stroke-opacity:" + (edge ? ".85" : ".62"));
      ink.appendChild(cir);
      rings.push(cir);
    }

    // ---- 外圈对数尺 ----
    // 主刻度 = 各境命数（与环界同值，指针读数直接落在环上）；
    // 次刻度 = 每个数量级的十分位。
    var rim = R + Math.round(size * 0.02);
    var minorD = "", majorD = "";
    function tick(v, len, into) {
      var a = ang(v), ca = Math.cos(a), sa = Math.sin(a);
      into += "M" + (c + ca * (rim - len)).toFixed(2) + " " + (c + sa * (rim - len)).toFixed(2) +
             "L" + (c + ca * rim).toFixed(2) + " " + (c + sa * rim).toFixed(2);
      return into;
    }
    for (var dec = Math.floor(lo) - 1; dec <= Math.ceil(hi); dec++) {
      for (var m = 1; m < 10; m++) {
        var v = m * Math.pow(10, dec);
        if (v < loV * 0.999 || v > hiV * 1.001) continue;
        minorD = tick(v, m === 1 ? 7 : 4, minorD);
      }
    }
    tiers.forEach(function (t) { majorD = tick(t.value, 11, majorD); });
    [[minorD, 1, ".45"], [majorD, 1.4, ".8"]].forEach(function (cfg) {
      if (!cfg[0]) return;
      var tp = el("path", { d: cfg[0], fill: "none", "stroke-width": cfg[1] });
      tp.setAttribute("style", "stroke:" + inkCss + ";stroke-opacity:" + cfg[2]);
      ink.appendChild(tp);
    });
    // 尺的两端：起点与终点各一条短横，标出「这一圈从哪到哪」
    var capD = "";
    [loV, hiV].forEach(function (v) {
      var a = ang(v), ca = Math.cos(a), sa = Math.sin(a);
      capD += "M" + (c + ca * (rim - 13)).toFixed(2) + " " + (c + sa * (rim - 13)).toFixed(2) +
              "L" + (c + ca * (rim + 4)).toFixed(2) + " " + (c + sa * (rim + 4)).toFixed(2);
    });
    var cp = el("path", { d: capD, fill: "none", "stroke-width": 1.8 });
    cp.setAttribute("style", "stroke:" + inkCss);
    ink.appendChild(cp);

    // 尺上的数字：只标各境命数，贴在外圈外侧
    var vals = [], lastA = -99;
    var minGap = (size * 0.052) / rim;      // 标签宽度换算成弧度
    tiers.forEach(function (t) {
      var a = ang(t.value), lr = rim + size * 0.048;
      // 必须用绝对差：外圈尺扫过 300°，相邻两境的角会跨过 0° 回绕，
      // 用 a - lastA 会得到负数，把该显示的标签全跳掉。
      if (lastA > -50 && Math.abs(a - lastA) < minGap) return;
      lastA = a;
      var lx = c + Math.cos(a) * lr, ly = c + Math.sin(a) * lr;
      var lab = el("text", {
        x: lx.toFixed(2), y: (ly + 3.2).toFixed(2),
        "text-anchor": Math.cos(a) > 0.35 ? "start" : Math.cos(a) < -0.35 ? "end" : "middle",
        class: "rota__val", "font-size": Math.max(9, size * 0.032).toFixed(1)
      });
      lab.textContent = String(t.value);
      lab.setAttribute("style", "fill:" + inkCss + ";fill-opacity:.85");
      marks.appendChild(lab);
      vals.push(lab);
    });

    // ---- 指针：全图唯一的朱砂，也是唯一的可动件 ----
    // 做成一根有份量的指针（不是一根细针）：杆身有宽度，末端一个三角，
    // 根部压一个墨色轴钉——木刻指针的读法靠的是「尖端落在哪一格」。
    var ptr = el("g", { class: "rota__ptr" });
    var hw = Math.max(2.6, size * 0.012);
    var tipY = c - rim + 2, baseY = c - rim + Math.max(16, size * 0.07);
    var body = el("path", {
      d: "M" + (c - hw).toFixed(2) + " " + c +
         "L" + (c - hw).toFixed(2) + " " + baseY.toFixed(2) +
         "L" + (c - hw * 3).toFixed(2) + " " + baseY.toFixed(2) +
         "L" + c + " " + tipY.toFixed(2) +
         "L" + (c + hw * 3).toFixed(2) + " " + baseY.toFixed(2) +
         "L" + (c + hw).toFixed(2) + " " + baseY.toFixed(2) +
         "L" + (c + hw).toFixed(2) + " " + c + "Z"
    });
    body.setAttribute("style", "fill:" + redCss + ";fill-opacity:.88");
    ptr.appendChild(body);
    var hub = el("circle", { cx: c, cy: c, r: Math.max(2.4, r0 * 0.13).toFixed(2) });
    hub.setAttribute("style", "fill:" + inkCss);
    ptr.appendChild(hub);

    svg.appendChild(pig);
    svg.appendChild(ink);
    svg.appendChild(marks);
    svg.appendChild(ptr);

    var meta = {
      tiers: n, radii: radii, sweep: sweep, c: c, R: R, rim: rim, size: size,
      lo: loV, hi: hiV, ang: ang, pointer: ptr, bands: bands, rings: rings, vals: vals,
      // 角度（度，0 = 正上方，顺时针）→ 命数
      valueAt: function (deg) {
        var t = Math.max(0, Math.min(1, deg / sweep));
        return Math.exp(lo + t * (hi - lo));
      },
      // 命数 → 指针角度（度）
      degOf: function (v) {
        return ((ang(v) + Math.PI / 2) * 180) / Math.PI;
      },
      // 命数落在哪一环（0 = 最内 / 最高）
      tierAt: function (v) {
        for (var k = 0; k < n; k++) if (v >= tiers[k].value * 0.999) return k;
        return n - 1;
      },
      // 把指针转到 deg，并高亮它所在的那一环
      set: function (deg) {
        var d = Math.max(0, Math.min(sweep, deg));
        ptr.setAttribute("transform", "rotate(" + d.toFixed(2) + " " + c + " " + c + ")");
        var v = meta.valueAt(d), ti = meta.tierAt(v);
        for (var k = 0; k < n; k++) {
          var on = k === ti;
          if (bands[k]) bands[k].setAttribute("style",
            "fill:" + tints[tiers[k].tint] + ";fill-opacity:" + (on ? ".78" : (k === 0 ? ".56" : ".34")));
          rings[k].setAttribute("style", "stroke:" + inkCss + ";stroke-opacity:" +
            (on ? "1" : (k === 0 || k === n - 1 ? ".8" : ".55")) +
            ";stroke-width:" + (on ? 2.4 : (k === 0 || k === n - 1 ? 1.8 : 1.2)));
        }
        return { value: v, tier: ti };
      }
    };
    meta.set(meta.degOf(opts.value == null ? tiers[n - 1].value : opts.value));
    svg.__meta = meta;
    return svg;
  }

  return {
    contour: contour,
    seal: seal,
    sigil: sigil,
    grid: grid,
    grain: grain,
    ruler: ruler,
    foldChain: foldChain,
    specimen: specimen,
    rinceau: rinceau,
    rota: rota,
    rng: rng,
    hash: hash,
    noiseField: noiseField
  };
})();

/* ============================================================
   FX — 质感与交互引擎
   印象主义点彩 / 砂岩浮雕 / 相力折叠 / 扁球体舆图 / 移动城市
   ============================================================ */
window.FX = (function () {
  "use strict";

  var DPR = Math.min(window.devicePixelRatio || 1, 1.6);
  var registry = [];      // 需要在重渲染时清理的动画句柄
  var imgCache = {};

  /* ---------------- 基础 ---------------- */
  function sizeCanvas(cv, w, h) {
    cv.width = Math.max(2, Math.round(w * DPR));
    cv.height = Math.max(2, Math.round(h * DPR));
    return cv;
  }

  function loadImage(src) {
    if (imgCache[src]) return imgCache[src];
    var p = new Promise(function (res, rej) {
      var im = new Image();
      im.onload = function () { res(im); };
      im.onerror = function () { rej(new Error("图片加载失败: " + src)); };
      im.src = src;
    });
    imgCache[src] = p;
    return p;
  }

  function cover(ctx, img, w, h, zoom, ox, oy) {
    var iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    var s = Math.max(w / iw, h / ih) * (zoom || 1);
    var dw = iw * s, dh = ih * s;
    var dx = (w - dw) / 2 + (ox || 0), dy = (h - dh) / 2 + (oy || 0);
    return { x: dx, y: dy, w: dw, h: dh, s: s };
  }

  function rand(seed) {
    var s = seed % 2147483647;
    if (s <= 0) s += 2147483646;
    return function () {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };
  }

  function hexToRgb(hex) {
    var h = (hex || "#888888").replace("#", "");
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function jitter(rgb, amt, r) {
    var d = (r() - 0.5) * 2 * amt;
    return [
      Math.max(0, Math.min(255, rgb[0] + d + (r() - 0.5) * amt)),
      Math.max(0, Math.min(255, rgb[1] + d + (r() - 0.5) * amt)),
      Math.max(0, Math.min(255, rgb[2] + d + (r() - 0.5) * amt))
    ];
  }

  /* ---------------- 印象主义点彩 ---------------- */
  // 注意：这里的 w / h 已经是「设备像素」（调用方传的是 cv.width / cv.height），
  // 不能再乘 DPR——否则高分屏上笔触层会大一圈，图像只填满左上角一块。
  function buildStrokes(src, w, h, seed, density) {
    var cv = document.createElement("canvas");
    cv.width = Math.max(2, Math.round(w));
    cv.height = Math.max(2, Math.round(h));
    var ctx = cv.getContext("2d");
    var r = rand(seed || 7);
    var sw = src.width, sh = src.height;
    var sctx = src.getContext("2d");
    var data = sctx.getImageData(0, 0, sw, sh).data;
    var area = w * h;
    // 笔触尺寸随画布对角线缩放：首屏大画幅用长笔触，画框小尺寸自动变细，图像才可辨
    var D = Math.sqrt(w * w + h * h);
    var k = Math.max(0.2, Math.min(1.5, D / 1720));
    var total = Math.round((area / (D * D)) * 30000 * (density || 1));

    // 底色层（underpainting）：先把原图淡淡铺一层，笔触之间不漏底，形才不会散
    ctx.globalAlpha = 0.86;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(src, 0, 0, w, h);
    ctx.globalAlpha = 1;

    var passes = [
      { n: total * 0.2, len: [28 * k, 52 * k], wd: [7 * k, 14 * k], a: 0.85, j: 16 },
      { n: total * 0.34, len: [13 * k, 26 * k], wd: [3.6 * k, 8 * k], a: 0.88, j: 14 },
      { n: total * 0.46, len: [5 * k, 12 * k], wd: [1.6 * k, 3.6 * k], a: 0.9, j: 12 }
    ];
    passes.forEach(function (p) {
      for (var i = 0; i < p.n; i++) {
        var x = r() * w, y = r() * h;
        var px = Math.min(sw - 1, Math.floor((x / w) * sw));
        var py = Math.min(sh - 1, Math.floor((y / h) * sh));
        var k2 = (py * sw + px) * 4;
        var col = jitter([data[k2], data[k2 + 1], data[k2 + 2]], p.j, r);
        var len = p.len[0] + r() * (p.len[1] - p.len[0]);
        var wd = p.wd[0] + r() * (p.wd[1] - p.wd[0]);
        // 笔触方向：水平偏随机，模拟印象派的短笔触
        var ang = (r() - 0.5) * 0.9 + (r() < 0.25 ? Math.PI / 2 : 0);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(ang);
        ctx.fillStyle = "rgba(" + col[0].toFixed(0) + "," + col[1].toFixed(0) + "," + col[2].toFixed(0) + "," + p.a + ")";
        ctx.fillRect(-len / 2, -wd / 2, len, wd);
        ctx.restore();
      }
    });
    return cv;
  }

  function downsample(img, w, h) {
    var s = document.createElement("canvas");
    var sw = Math.max(2, Math.min(480, Math.round(w / 3)));
    var sh = Math.max(2, Math.round(sw * (h / w)));
    s.width = sw;
    s.height = sh;
    var c = s.getContext("2d", { willReadFrequently: true });
    var box = cover(c, img, s.width, s.height);
    c.drawImage(img, box.x, box.y, box.w, box.h);
    return s;
  }

  /* 砂岩浮雕（Canvas 卷积） */
  function emboss(img, w, h, tone) {
    var cv = document.createElement("canvas");
    cv.width = Math.max(2, Math.round(w));
    cv.height = Math.max(2, Math.round(h));
    var c = cv.getContext("2d", { willReadFrequently: true });
    var box = cover(c, img, cv.width, cv.height);
    c.drawImage(img, box.x, box.y, box.w, box.h);
    var src = c.getImageData(0, 0, cv.width, cv.height);
    var d = src.data, out = new Uint8ClampedArray(d.length);
    var W = cv.width, H = cv.height;
    var tr = (tone && tone[0]) || 214, tg = (tone && tone[1]) || 178, tb = (tone && tone[2]) || 140;
    for (var y = 0; y < H; y++) {
      for (var x = 0; x < W; x++) {
        var i = (y * W + x) * 4;
        var xm = x > 0 ? x - 1 : x, xp = x < W - 1 ? x + 1 : x;
        var ym = y > 0 ? y - 1 : y, yp = y < H - 1 ? y + 1 : y;
        var g = function (xx, yy) {
          var k = (yy * W + xx) * 4;
          return 0.299 * d[k] + 0.587 * d[k + 1] + 0.114 * d[k + 2];
        };
        var v = -g(xm, ym) - g(xm, y) - g(x, ym) + g(xp, y) + g(x, yp) + g(xp, yp);
        var b = Math.max(0, Math.min(255, 128 + v * 1.15));
        out[i] = (b / 255) * tr;
        out[i + 1] = (b / 255) * tg;
        out[i + 2] = (b / 255) * tb;
        out[i + 3] = 255;
      }
    }
    src.data.set(out);
    c.putImageData(src, 0, 0);
    return cv;
  }

  /* 程序化占位画（无图时）—— w / h 同样是设备像素 */
  function placeholder(w, h, palette, seed) {
    var cv = document.createElement("canvas");
    cv.width = Math.max(2, Math.round(w));
    cv.height = Math.max(2, Math.round(h));
    var ctx = cv.getContext("2d");
    var r = rand(seed || 3);
    var cols = (palette && palette.length ? palette : ["#B4472B", "#C08A2E", "#2A1B14"]).map(hexToRgb);
    ctx.fillStyle = "rgb(" + cols[cols.length - 1].join(",") + ")";
    ctx.fillRect(0, 0, w, h);
    var n = Math.round((w * h) / 90);
    for (var i = 0; i < n; i++) {
      var c = cols[Math.floor(r() * cols.length)];
      var cc = jitter(c, 26, r);
      var y = r();
      // 上半偏冷/暗，下半偏暖：制造地平线感
      var bias = y < 0.45 ? cols[cols.length - 1] : cols[0];
      if (r() < 0.45) cc = jitter(bias, 18, r);
      ctx.save();
      ctx.translate(r() * w, y * h);
      ctx.rotate((r() - 0.5) * 1.2);
      ctx.fillStyle = "rgba(" + cc.map(function (v) { return v.toFixed(0); }).join(",") + "," + (0.5 + r() * 0.45) + ")";
      var len = 14 + r() * 60, wd = 4 + r() * 16;
      ctx.fillRect(-len / 2, -wd / 2, len, wd);
      ctx.restore();
    }
    // 画布织纹
    ctx.globalAlpha = 0.06;
    ctx.strokeStyle = "#000";
    for (var x = 0; x < w; x += 3) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
    for (var yy = 0; yy < h; yy += 3) { ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(w, yy); ctx.stroke(); }
    ctx.globalAlpha = 1;
    return cv;
  }

  /* 通用画框渲染器：mode = oil | relief | original */
  function Frame(canvas, opts) {
    var self = this;
    this.cv = canvas;
    this.opts = opts || {};
    this.mode = opts.mode || "oil";
    this.src = null;        // 原始图（Image 或 Canvas）
    this.strokes = null;
    this.relief = null;
    this.pointer = null;
    this.raf = 0;
    this.ready = false;

    this.draw = function () {
      if (!self.ready) return;
      var w = self.cv.width, h = self.cv.height;
      var ctx = self.cv.getContext("2d");
      ctx.clearRect(0, 0, w, h);
      if (self.mode === "original") {
        var b = cover(ctx, self.src, w, h);
        ctx.drawImage(self.src, b.x, b.y, b.w, b.h);
        return;
      }
      if (self.mode === "relief") {
        ctx.drawImage(self.relief, 0, 0, w, h);
        return;
      }
      // oil：点彩 + 光标透镜
      ctx.drawImage(self.strokes, 0, 0, w, h);
      if (self.pointer) {
        var R = Math.max(w, h) * 0.2;
        var px = self.pointer.x * w, py = self.pointer.y * h;
        var lens = self.lens || (self.lens = document.createElement("canvas"));
        var lr = Math.round(R * 2);
        if (lens.width !== lr) { lens.width = lr; lens.height = lr; }
        var lc = lens.getContext("2d");
        lc.clearRect(0, 0, lr, lr);
        var bb = cover(lc, self.src, lr, lr);
        var ox = (px - R) * (bb.w / w), oy = (py - R) * (bb.h / h);
        lc.drawImage(self.src, bb.x - ox, bb.y - oy, bb.w, bb.h);
        lc.globalCompositeOperation = "destination-in";
        var g = lc.createRadialGradient(R, R, R * 0.45, R, R, R);
        g.addColorStop(0, "rgba(0,0,0,1)");
        g.addColorStop(1, "rgba(0,0,0,0)");
        lc.fillStyle = g;
        lc.fillRect(0, 0, lr, lr);
        lc.globalCompositeOperation = "source-over";
        ctx.drawImage(lens, px - R, py - R);
        // 透镜细环
        ctx.strokeStyle = "rgba(243,236,221,.55)";
        ctx.lineWidth = Math.max(1, DPR);
        ctx.beginPath();
        ctx.arc(px, py, R * 0.98, 0, Math.PI * 2);
        ctx.stroke();
      }
    };

    this.setMode = function (m) {
      self.mode = m;
      if (m === "relief" && !self.relief && self.src) {
        self.relief = emboss(self.src, Math.min(900, self.cv.width), Math.min(900, self.cv.height), self.opts.tone);
      }
      self.draw();
    };

    this.setSource = function (src) {
      self.src = src;
      self.strokes = buildStrokes(downsample(src, self.cv.width, self.cv.height), self.cv.width, self.cv.height, self.opts.seed || 11, self.opts.density || 1);
      self.relief = null;
      self.ready = true;
      if (self.mode === "relief") self.setMode("relief");
      else self.draw();
    };

    this.pointerMove = function (e) {
      var rect = self.cv.getBoundingClientRect();
      self.pointer = {
        x: (e.clientX - rect.left) / rect.width,
        y: (e.clientY - rect.top) / rect.height
      };
      if (!self.raf) {
        self.raf = requestAnimationFrame(function () { self.raf = 0; self.draw(); });
      }
    };
    this.pointerLeave = function () {
      self.pointer = null;
      self.draw();
    };

    canvas.addEventListener("pointermove", this.pointerMove);
    canvas.addEventListener("pointerleave", this.pointerLeave);
    registry.push(function () {
      canvas.removeEventListener("pointermove", self.pointerMove);
      canvas.removeEventListener("pointerleave", self.pointerLeave);
    });
  }

  /* ---------------- 相力折叠 ---------------- */
  function Fold(canvas, opts) {
    var self = this;
    var ctx = canvas.getContext("2d");
    var N = 78;
    var pts = [];
    var target = 0, p = 0;
    var raf = 0, t0 = performance.now();
    var onState = opts && opts.onState;

    function layout() {
      var w = canvas.width, h = canvas.height;
      var r = rand(23);
      pts = [];
      for (var i = 0; i < N; i++) {
        var u = i / (N - 1);
        // 目标：双螺旋 + 折叠片层
        var ang = u * Math.PI * 4.2;
        var rad = Math.min(w, h) * (0.2 + 0.12 * Math.sin(u * Math.PI * 2));
        var tx = w / 2 + Math.cos(ang) * rad * 1.25;
        var ty = h / 2 + Math.sin(ang) * rad * 0.78 + (u - 0.5) * h * 0.2;
        pts.push({
          sx: r() * w, sy: r() * h,
          tx: tx, ty: ty,
          ph: r() * Math.PI * 2,
          sp: 0.4 + r() * 0.9,
          delay: r() * 0.35,
          size: 1.4 + r() * 2.2
        });
      }
    }

    function frame(now) {
      var w = canvas.width, h = canvas.height;
      var tt = (now - t0) / 1000;
      p += (target - p) * 0.055;
      ctx.clearRect(0, 0, w, h);

      // 背景细网格
      ctx.strokeStyle = "rgba(23,19,15,.06)";
      ctx.lineWidth = 1;
      var step = Math.round(Math.min(w, h) / 12);
      for (var gx = step; gx < w; gx += step) { ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke(); }
      for (var gy = step; gy < h; gy += step) { ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke(); }

      var pos = [];
      for (var i = 0; i < pts.length; i++) {
        var q = pts[i];
        var k = Math.max(0, Math.min(1, (p - q.delay) / (1 - q.delay)));
        var e = k * k * (3 - 2 * k);
        var driftX = Math.cos(tt * q.sp + q.ph) * (1 - e) * 14;
        var driftY = Math.sin(tt * q.sp * 1.3 + q.ph) * (1 - e) * 14;
        pos.push([q.sx + (q.tx - q.sx) * e + driftX, q.sy + (q.ty - q.sy) * e + driftY, e, q]);
      }

      // 相力键
      ctx.lineWidth = Math.max(1, DPR * 0.9);
      for (var a = 0; a < pos.length; a++) {
        for (var b = a + 1; b < pos.length; b++) {
          var dx = pos[a][0] - pos[b][0], dy = pos[a][1] - pos[b][1];
          var d2 = dx * dx + dy * dy;
          var lim = (pos[a][2] > 0.5 && pos[b][2] > 0.5) ? Math.pow(Math.min(w, h) * 0.09, 2) : Math.pow(Math.min(w, h) * 0.06, 2);
          if (d2 < lim) {
            var al = (1 - d2 / lim) * (0.15 + 0.5 * Math.min(pos[a][2], pos[b][2]));
            ctx.strokeStyle = "rgba(180,71,43," + al.toFixed(3) + ")";
            ctx.beginPath();
            ctx.moveTo(pos[a][0], pos[a][1]);
            ctx.lineTo(pos[b][0], pos[b][1]);
            ctx.stroke();
          }
        }
      }

      // 粒子
      for (var j = 0; j < pos.length; j++) {
        var pt = pos[j];
        var rad = pt[3].size * DPR * (1 + pt[2] * 0.5);
        ctx.fillStyle = pt[2] > 0.6 ? "rgba(180,71,43,.92)" : "rgba(23,19,15,.55)";
        ctx.beginPath();
        ctx.arc(pt[0], pt[1], rad, 0, Math.PI * 2);
        ctx.fill();
      }

      if (onState) onState(p);
      raf = requestAnimationFrame(frame);
    }

    function resize() {
      var r = canvas.getBoundingClientRect();
      sizeCanvas(canvas, r.width || 400, r.height || 300);
      layout();
    }
    resize();
    raf = requestAnimationFrame(frame);

    function down(e) { e.preventDefault(); target = 1; }
    function up() { target = 0; }
    canvas.addEventListener("pointerdown", down);
    window.addEventListener("pointerup", up);
    canvas.addEventListener("keydown", function (e) {
      if (e.key === " " || e.key === "Enter") { e.preventDefault(); target = 1; }
    });
    canvas.addEventListener("keyup", function () { target = 0; });
    registry.push(function () {
      cancelAnimationFrame(raf);
      canvas.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", up);
    });
    return { set: function (v) { target = v; } };
  }

  /* ---------------- 扁球体舆图 ----------------
     一个可拖拽的扁球体投影 + 五个有语义的图层 + 一条认知年代轴 + 测距估算。

     设计约束（来自风格卡 style-card-atlas-ui 与记忆库）：
       · 图层开关就是图例项，不另设控制面板（rule-legend-is-the-switch）
       · 图例线型与地图线型读同一份 LAYER_STYLE（rule-legend-swatch-matches-map）
       · 年代轴是连续量 → 滑块；图层是二值 → 开关（rule-continuous-filter-uses-slider）
       · 测距是「模式」，单独放，且 Esc / 再点一次都能退出（rule-mode-tools-separate）
       · 界面只用 2 档字重、3 种颜色（rule-atlas-ui-two-weights / rule-color-count） */

  /* 线型单点定义：图例 swatch 与地图共用，改一处两处都变 */
  var LAYER_STYLE = {
    route: {
      land: { dash: [], w: 1.4, op: 0.62, label: "陆路" },
      sea: { dash: [5 * 1, 4 * 1], w: 1.2, op: 0.55, label: "海路" },
      under: { dash: [2, 3], w: 1.2, op: 0.5, label: "暗道" }
    },
    portal: {
      ok: { dash: [], op: 0.95, label: "可用" },
      broken: { dash: [3, 3], op: 0.5, label: "损坏" }
    },
    threat: {
      seep: { label: "渗透" },
      front: { label: "锋线" },
      rift: { label: "异常" }
    }
  };

  var PIN_COLORS = {
    main: "#d9793f", outer: "#d8a544", edge: "#9b6fd0",
    back: "#4f9aa8", beyond: "#ede6d8"
  };

  function Globe(canvas, data, onSelect) {
    var ctx = canvas.getContext("2d");
    var pins = (data && data.items) || [];
    var eras = (data && data.eras) || [];
    var routes = (data && data.routes) || [];
    var portals = (data && data.portals) || [];
    var aether = (data && data.aether) || [];
    var threats = (data && data.threats) || [];
    var yousha = data && data.yousha;
    var travel = (data && data.travel) || {};

    var FLAT = 0.84;                       // 扁球体压扁系数
    var rotY = 0.05, rotX = 0.18, targetY = rotY, targetX = rotX;
    var zoom = 1, targetZoom = 1;
    var dragging = false, lx = 0, ly = 0, moved = false;
    var proj = [], stops = [], raf = 0;
    var active = null;
    var mode = null;                       // null | "measure"
    var measure = [];                      // 测距已选端点
    var onMeasure = null, onMode = null;

    var layers = {};
    (data && data.layers || []).forEach(function (l) { layers[l.id] = l.on !== false; });

    var eraIdx = eras.length ? eras.length - 1 : -1;
    var known = null;                      // 当前年代已探明的 id 集合
    function setKnown() {
      known = null;
      if (eraIdx >= 0 && eras[eraIdx]) {
        known = {};
        (eras[eraIdx].reveal || []).forEach(function (id) { known[id] = 1; });
      }
    }
    setKnown();
    function isKnown(pin) {
      // 游沙城不在这条年代轴上：它在任何年代都存在
      if (pin.kind === "yousha") return true;
      return !known || !!known[pin.id];
    }

    function size() {
      var r = canvas.getBoundingClientRect();
      sizeCanvas(canvas, r.width || 480, r.height || 480);
    }

    function project(lon, lat) {
      var la = (lat * Math.PI) / 180, lo = ((lon * Math.PI) / 180) - rotY;
      var x = Math.cos(la) * Math.sin(lo);
      var y = Math.sin(la);
      var z = Math.cos(la) * Math.cos(lo);
      var y2 = y * Math.cos(rotX) - z * Math.sin(rotX);
      var z2 = y * Math.sin(rotX) + z * Math.cos(rotX);
      return { x: x, y: y2, z: z2 };
    }

    /* 大圆弧插值：两点之间在球面上走最短路径。
       平面直线在球面上是错的——跨半球的航线必须沿大圆走。 */
    function greatCircle(a, b, n) {
      var la1 = (a.lat * Math.PI) / 180, lo1 = (a.lon * Math.PI) / 180;
      var la2 = (b.lat * Math.PI) / 180, lo2 = (b.lon * Math.PI) / 180;
      var v1 = [Math.cos(la1) * Math.cos(lo1), Math.cos(la1) * Math.sin(lo1), Math.sin(la1)];
      var v2 = [Math.cos(la2) * Math.cos(lo2), Math.cos(la2) * Math.sin(lo2), Math.sin(la2)];
      var dot = Math.max(-1, Math.min(1, v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2]));
      var om = Math.acos(dot), so = Math.sin(om);
      var out = [];
      for (var i = 0; i <= n; i++) {
        var t = i / n;
        var k1, k2;
        if (so < 1e-6) { k1 = 1 - t; k2 = t; }
        else { k1 = Math.sin((1 - t) * om) / so; k2 = Math.sin(t * om) / so; }
        var vx = v1[0] * k1 + v2[0] * k2, vy = v1[1] * k1 + v2[1] * k2, vz = v1[2] * k1 + v2[2] * k2;
        out.push({
          lon: (Math.atan2(vy, vx) * 180) / Math.PI,
          lat: (Math.asin(Math.max(-1, Math.min(1, vz))) * 180) / Math.PI
        });
      }
      return { pts: out, deg: (om * 180) / Math.PI };
    }

    function pinById(id) {
      for (var i = 0; i < pins.length; i++) if (pins[i].id === id) return pins[i];
      return null;
    }

    /* 画一条球面折线：只在可见半球上落笔，背面的段自动断开 */
    function strokeGeo(pts, style, color) {
      var started = false;
      ctx.beginPath();
      for (var i = 0; i < pts.length; i++) {
        var p = project(pts[i].lon, pts[i].lat);
        if (p.z < 0.02) { started = false; continue; }
        var sx = cx + p.x * R, sy = cy - p.y * R * FLAT;
        if (!started) { ctx.moveTo(sx, sy); started = true; } else ctx.lineTo(sx, sy);
      }
      ctx.setLineDash(style.dash ? style.dash.map(function (d) { return d * DPR; }) : []);
      ctx.lineWidth = (style.w || 1) * DPR;
      ctx.strokeStyle = color;
      ctx.globalAlpha = style.op == null ? 1 : style.op;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }

    /* 标签避让：记下已占用的矩形，重叠就换位置，都不行就不画名字。
       两个地点靠得近时（比如暗墟与暗阶），硬画两个标签必然叠字。 */
    function placeLabel(text, sx, sy, taken) {
      var fs = 11 * DPR, pad = 3 * DPR;
      ctx.font = "600 " + fs + 'px "Noto Sans SC Variable", sans-serif';
      var w = ctx.measureText(text).width, h = fs;
      var tries = [
        [sx + 7 * DPR, sy + 4 * DPR],
        [sx - w - 7 * DPR, sy + 4 * DPR],
        [sx - w / 2, sy - 9 * DPR],
        [sx - w / 2, sy + 18 * DPR]
      ];
      for (var i = 0; i < tries.length; i++) {
        var x = tries[i][0], y = tries[i][1];
        var box = { x1: x - pad, y1: y - h, x2: x + w + pad, y2: y + pad };
        // 出画布的候选直接跳过：靠边的地点（如界外）会自动落到左侧那一档
        if (box.x1 < 0 || box.x2 > canvas.width || box.y1 < 0 || box.y2 > canvas.height) continue;
        var hit = false;
        for (var j = 0; j < taken.length; j++) {
          var t = taken[j];
          if (!(box.x2 < t.x1 || box.x1 > t.x2 || box.y2 < t.y1 || box.y1 > t.y2)) { hit = true; break; }
        }
        if (!hit) { taken.push(box); return { x: x, y: y, w: w }; }
      }
      return null;
    }

    var cx = 0, cy = 0, R = 0;

    function draw() {
      var w = canvas.width, h = canvas.height;
      R = Math.min(w, h) * 0.42 * zoom;
      cx = w / 2; cy = h / 2;
      ctx.clearRect(0, 0, w, h);

      // 球体：三层径向渐变，避免纯色底发闷（rule-dark-needs-gradient）
      var g = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.1, cx, cy, R * 1.05);
      g.addColorStop(0, "#3a2c22");
      g.addColorStop(0.55, "#241a14");
      g.addColorStop(1, "#0f0b09");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(cx, cy, R, R * FLAT, 0, 0, Math.PI * 2);
      ctx.fill();

      // 相力浓度：点阵采样。数值来自设定（生朝漠稀薄 / 光落白地汹涌）。
      // 画成点而不是色块——色块会盖住经纬网和大陆轮廓；
      // 点距取 6°、透明度封顶 .5，让它始终是「底纹」而不是「前景」。
      if (layers.aether && aether.length) {
        for (var la = -78; la <= 78; la += 6) {
          for (var lo = -180; lo < 180; lo += 6) {
            var pp = project(lo, la);
            if (pp.z < 0.02) continue;
            var v = aetherAt(lo, la);
            if (v < 0.08) continue;
            var ax = cx + pp.x * R, ay = cy - pp.y * R * FLAT;
            ctx.globalAlpha = Math.min(0.5, v * 0.55);
            ctx.fillStyle = "#d8a544";
            ctx.fillRect(ax - 1.1 * DPR, ay - 1.1 * DPR, 2.2 * DPR, 2.2 * DPR);
          }
        }
        ctx.globalAlpha = 1;
      }

      // 威胁带：同心虚线环。环的圈数 = 威胁强度，不用填充色。
      // 采样点给到 96——环半径大时点太少，dash 会被拉成放射状条纹。
      if (layers.threat && threats.length) {
        threats.forEach(function (t) {
          var rings = 3;
          for (var k = 1; k <= rings; k++) {
            var rr = (t.r * k) / rings;
            var pts = [];
            for (var a = 0; a <= 96; a++) {
              var ang = (a / 96) * Math.PI * 2;
              var rlat = t.lat + Math.sin(ang) * rr * 0.9;
              // 环跨过极点时，采样点会在屏幕上挤成一团，虚线被压成放射状条纹。
              // 纬度夹到 ±85° 以内，环在极点前收口。
              pts.push({ lon: t.lon + Math.cos(ang) * rr, lat: Math.max(-85, Math.min(85, rlat)) });
            }
            strokeGeo(pts, {
              dash: t.kind === "seep" ? [2, 5] : t.kind === "front" ? [7, 4] : [1, 4],
              w: 1, op: 0.42 - k * 0.08
            }, "#b4472b");
          }
        });
      }

      // 经纬网
      ctx.lineWidth = Math.max(1, DPR * 0.6);
      for (var lat = -60; lat <= 60; lat += 30) {
        ctx.beginPath();
        var started = false;
        for (var lon = -180; lon <= 180; lon += 6) {
          var p = project(lon, lat);
          if (p.z < 0) { started = false; continue; }
          var sx = cx + p.x * R, sy = cy - p.y * R * FLAT;
          if (!started) { ctx.moveTo(sx, sy); started = true; } else ctx.lineTo(sx, sy);
        }
        ctx.strokeStyle = "rgba(237,230,216,.13)";
        ctx.stroke();
      }
      for (var lon2 = -180; lon2 < 180; lon2 += 30) {
        ctx.beginPath();
        var st2 = false;
        for (var lat2 = -80; lat2 <= 80; lat2 += 5) {
          var p2 = project(lon2, lat2);
          if (p2.z < 0) { st2 = false; continue; }
          var sx2 = cx + p2.x * R, sy2 = cy - p2.y * R * FLAT;
          if (!st2) { ctx.moveTo(sx2, sy2); st2 = true; } else ctx.lineTo(sx2, sy2);
        }
        ctx.strokeStyle = "rgba(237,230,216,.1)";
        ctx.stroke();
      }

      // 正面大陆（噪声扰动的陆块）
      var r = rand(91);
      var blob = [];
      for (var b = 0; b < 64; b++) {
        var ang2 = (b / 64) * Math.PI * 2;
        var rr2 = 1 + 0.16 * Math.sin(ang2 * 3 + 1.2) + 0.1 * Math.sin(ang2 * 7) + (r() - 0.5) * 0.08;
        blob.push([Math.cos(ang2) * 62 * rr2, Math.sin(ang2) * 46 * rr2]);
      }
      ctx.beginPath();
      var first = true;
      for (var b2 = 0; b2 <= blob.length; b2++) {
        var q = blob[b2 % blob.length];
        var pb = project(q[0], q[1]);
        if (pb.z < 0) { first = true; continue; }
        var bx = cx + pb.x * R, by = cy - pb.y * R * FLAT;
        if (first) { ctx.moveTo(bx, by); first = false; } else ctx.lineTo(bx, by);
      }
      ctx.fillStyle = "rgba(192,138,46,.2)";
      ctx.fill();
      ctx.strokeStyle = "rgba(216,165,68,.55)";
      ctx.lineWidth = Math.max(1, DPR);
      ctx.stroke();

      // 商路：走大圆弧，不走平面直线
      if (layers.route) {
        routes.forEach(function (rt) {
          var A = pinById(rt.a), B = pinById(rt.b);
          if (!A || !B) return;
          var st = LAYER_STYLE.route[rt.kind] || LAYER_STYLE.route.land;
          // 两端都没探明的商路不画——年代轴上它还不存在
          if (!isKnown(A) && !isKnown(B)) return;
          var gc = greatCircle(A, B, 28);
          strokeGeo(gc.pts, st, "#d8a544");
        });
      }

      // 游沙城：刑弼的环形轨迹 + 四季停靠点。
      // 环在球面上只有六七十像素，四个季节标签硬画必然挤成一团——
      // 所以标签不画，改为停靠点可点（点开在详情面板里看季节与说明）。
      var seasonMarks = [];
      if (layers.yousha && yousha) {
        var ypts = [];
        for (var ya = 0; ya <= 72; ya++) {
          var t2 = (ya / 72) * Math.PI * 2;
          var ox = Math.cos(t2) * yousha.rx, oy = Math.sin(t2) * yousha.ry;
          var cr = Math.cos((yousha.rot * Math.PI) / 180), sr = Math.sin((yousha.rot * Math.PI) / 180);
          ypts.push({
            lon: yousha.cx + ox * cr - oy * sr,
            lat: yousha.cy + ox * sr + oy * cr
          });
        }
        strokeGeo(ypts, { dash: [6, 3], w: 1.3, op: 0.8 }, "#ede6d8");
        (yousha.stops || []).forEach(function (s, si) {
          var ang3 = s.at * Math.PI * 2;
          var ox2 = Math.cos(ang3) * yousha.rx, oy2 = Math.sin(ang3) * yousha.ry;
          var cr2 = Math.cos((yousha.rot * Math.PI) / 180), sr2 = Math.sin((yousha.rot * Math.PI) / 180);
          var sp = project(yousha.cx + ox2 * cr2 - oy2 * sr2, yousha.cy + ox2 * sr2 + oy2 * cr2);
          if (sp.z < 0.02) return;
          var qx = cx + sp.x * R, qy = cy - sp.y * R * FLAT;
          var isAct = active && active.id === "yousha-" + si;
          ctx.strokeStyle = "#ede6d8";
          ctx.lineWidth = isAct ? 1.5 * DPR : DPR;
          ctx.beginPath();
          ctx.arc(qx, qy, (isAct ? 5 : 3.4) * DPR, 0, Math.PI * 2);
          if (isAct) { ctx.fillStyle = "rgba(237,230,216,.3)"; ctx.fill(); }
          ctx.stroke();
          seasonMarks.push({
            x: qx, y: qy,
            pin: {
              id: "yousha-" + si, kind: "yousha", face: "front",
              name: s.name, tag: "游沙城 · " + s.season + "季",
              summary: s.note,
              body: "刑弼沿近乎永恒不变的周期性环形轨迹缓慢潜行。游沙城的位置决定登城、补给、贸易与限时事件的时机。"
            }
          });
        });
      }

      // 传送阵：菱形。可用 = 实线实心，损坏 = 虚线空心。
      // 先把它们的占位记进 taken，地点标签才会避开（否则菱形会压住标签）
      var portalBoxes = [];
      if (layers.portal) {
        portals.forEach(function (pt) {
          var pp2 = project(pt.lon, pt.lat);
          if (pp2.z < 0.02) return;
          var px = cx + pp2.x * R, py = cy - pp2.y * R * FLAT;
          var s2 = 4 * DPR, ok = pt.state === "ok";
          var st3 = ok ? LAYER_STYLE.portal.ok : LAYER_STYLE.portal.broken;
          portalBoxes.push({ x1: px - s2 - 2, y1: py - s2 - 2, x2: px + s2 + 2, y2: py + s2 + 2 });
          ctx.setLineDash(ok ? [] : st3.dash.map(function (d) { return d * DPR; }));
          ctx.strokeStyle = ok ? "rgba(237,230,216,.8)" : "rgba(237,230,216,.5)";
          ctx.lineWidth = DPR;
          ctx.globalAlpha = st3.op;
          ctx.beginPath();
          ctx.moveTo(px, py - s2); ctx.lineTo(px + s2, py);
          ctx.lineTo(px, py + s2); ctx.lineTo(px - s2, py);
          ctx.closePath();
          if (ok) { ctx.fillStyle = "rgba(237,230,216,.35)"; ctx.fill(); }
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.globalAlpha = 1;
        });
      }

      // 轮廓
      ctx.beginPath();
      ctx.ellipse(cx, cy, R, R * FLAT, 0, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(237,230,216,.45)";
      ctx.lineWidth = Math.max(1, DPR);
      ctx.stroke();

      // 测距弧线：比商路更亮，且两端有端点标记
      if (mode === "measure" && measure.length === 2) {
        var gc2 = greatCircle(measure[0], measure[1], 40);
        strokeGeo(gc2.pts, { dash: [], w: 2, op: 0.95 }, "#ff4788");
      }

      // 地点
      proj = [];
      var taken = portalBoxes.slice();
      pins.forEach(function (pin) {
        var s;
        if (pin.face === "beyond") {
          s = { x: 1.28, y: 0.72, z: 1, sx: cx + R * 0.98, sy: cy - R * 0.86 };
        } else {
          var p3 = project(pin.lon, pin.lat);
          s = { x: p3.x, y: p3.y, z: p3.z, sx: cx + p3.x * R, sy: cy - p3.y * R * FLAT };
        }
        proj.push({ pin: pin, s: s });
        var vis = s.z > 0.02;
        var isAct = active && active.id === pin.id;
        var col = PIN_COLORS[pin.kind] || "#ede6d8";
        var kn = isKnown(pin);

        ctx.globalAlpha = vis ? 1 : 0.28;
        if (kn) {
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(s.sx, s.sy, (isAct ? 5.2 : 3.2) * DPR, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // 未探明：空心虚线圈。读者一眼能看出「这里有东西，但还不知道是什么」
          ctx.strokeStyle = col;
          ctx.lineWidth = DPR;
          ctx.setLineDash([2 * DPR, 2 * DPR]);
          ctx.beginPath();
          ctx.arc(s.sx, s.sy, 3.6 * DPR, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        if (isAct) {
          ctx.strokeStyle = col;
          ctx.lineWidth = DPR;
          ctx.beginPath();
          ctx.arc(s.sx, s.sy, 10 * DPR, 0, Math.PI * 2);
          ctx.stroke();
        }
        // 测距端点
        if (mode === "measure" && measure.indexOf(pin) >= 0) {
          ctx.strokeStyle = "#ff4788";
          ctx.lineWidth = 1.5 * DPR;
          ctx.beginPath();
          ctx.arc(s.sx, s.sy, 8 * DPR, 0, Math.PI * 2);
          ctx.stroke();
        }
        if ((vis || isAct) && (kn || pin.face === "beyond")) {
          var pos = placeLabel(pin.name, s.sx, s.sy, taken);
          if (pos) {
            ctx.font = "600 " + (11 * DPR) + 'px "Noto Sans SC Variable", sans-serif';
            ctx.textAlign = "left";
            ctx.fillStyle = "rgba(237,230,216,.92)";
            ctx.fillText(pin.name, pos.x, pos.y);
          }
        }
        ctx.globalAlpha = 1;
      });

      // 游沙城停靠点并入命中表，绘制顺序在地点之后（它们更小、更具体）
      stops = seasonMarks;

      // 界外标记连线：把球体上的「此处之外」引到界外那一点
      ctx.strokeStyle = "rgba(237,230,216,.3)";
      ctx.setLineDash([3 * DPR, 4 * DPR]);
      ctx.beginPath();
      ctx.moveTo(cx + R * 0.72, cy - R * 0.6);
      ctx.lineTo(cx + R * 0.98, cy - R * 0.86);
      ctx.stroke();
      ctx.setLineDash([]);
      var bx = cx + R * 0.98, by = cy - R * 0.86;
      ctx.font = "600 " + (11 * DPR) + 'px "Noto Sans SC Variable", sans-serif';
      ctx.textAlign = "left";
      ctx.fillStyle = "rgba(237,230,216,.75)";
      ctx.fillText("界外", bx + 8 * DPR, by - 12 * DPR);
    }

    /* 相力浓度场：各源按高斯衰减叠加。
       采样 4° 网格 × 39 × 90 ≈ 3500 点，只在可见半球落笔。 */
    function aetherAt(lon, lat) {
      var v = 0;
      for (var i = 0; i < aether.length; i++) {
        var a = aether[i];
        var dx = lon - a.lon, dy = lat - a.lat;
        if (dx > 180) dx -= 360; else if (dx < -180) dx += 360;
        var d2 = dx * dx + dy * dy;
        var rr = a.r * a.r;
        if (d2 > rr * 2.6) continue;
        v = Math.max(v, a.v * Math.exp(-d2 / (rr * 0.55)));
      }
      return v;
    }

    function tick() {
      rotY += (targetY - rotY) * 0.12;
      rotX += (targetX - rotX) * 0.12;
      zoom += (targetZoom - zoom) * 0.16;
      draw();
      if (Math.abs(targetY - rotY) > 0.001 || Math.abs(targetX - rotX) > 0.001 ||
          Math.abs(targetZoom - zoom) > 0.002) {
        raf = requestAnimationFrame(tick);
      } else { raf = 0; }
    }
    function kick() { if (!raf) raf = requestAnimationFrame(tick); }

    /* 命中测试：找离点击最近的地点。半径随缩放放大，否则放大后点不准。 */
    function hit(mx, my) {
      var best = null, bd = 1e9;
      // 游沙城停靠点先测：它们比地点标记小，且常和「生朝漠」挨得近
      stops.forEach(function (m) {
        var d = Math.pow(m.x - mx, 2) + Math.pow(m.y - my, 2);
        if (d < bd) { bd = d; best = m.pin; }
      });
      var slim = Math.pow(13 * DPR * Math.max(1, zoom * 0.9), 2);
      if (best && bd < slim) return best;
      proj.forEach(function (o) {
        if (o.s.z <= 0.02 && o.pin.face !== "beyond") return;
        var d = Math.pow(o.s.sx - mx, 2) + Math.pow(o.s.sy - my, 2);
        if (d < bd) { bd = d; best = o.pin; }
      });
      var lim = Math.pow(26 * DPR * Math.max(1, zoom * 0.9), 2);
      return best && bd < lim ? best : null;
    }

    canvas.addEventListener("pointerdown", function (e) {
      dragging = true; moved = false; lx = e.clientX; ly = e.clientY;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", function (e) {
      if (!dragging) return;
      var dx = e.clientX - lx, dy = e.clientY - ly;
      if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
      lx = e.clientX; ly = e.clientY;
      targetY -= dx * 0.008;
      targetX = Math.max(-0.9, Math.min(0.9, targetX + dy * 0.006));
      kick();
    });
    canvas.addEventListener("pointerup", function (e) {
      dragging = false;
      if (moved) return;
      var rect = canvas.getBoundingClientRect();
      var mx = (e.clientX - rect.left) * DPR, my = (e.clientY - rect.top) * DPR;
      var pin = hit(mx, my);
      if (!pin) return;
      if (mode === "measure") { pick(pin); return; }
      // 未探明的地点不可选中——它在这一年还不存在；界外地点始终可选
      if (!isKnown(pin) && pin.face !== "beyond") return;
      active = pin;
      onSelect(pin);
      draw();
    });

    // 滚轮缩放：只在按住 Ctrl/⌘ 时接管，否则会把页面滚动卡住
    canvas.addEventListener("wheel", function (e) {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      targetZoom = Math.max(0.7, Math.min(2.6, targetZoom * (e.deltaY < 0 ? 1.12 : 0.89)));
      kick();
    }, { passive: false });

    canvas.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && mode) { setMode(null); e.preventDefault(); }
    });

    function setMode(m) {
      mode = m;
      measure = [];
      draw();
      if (onMode) onMode(mode);
      if (onMeasure) onMeasure([]);
    }

    /* 选一个测距端点。画布点击与列表点击都走这里，两条路径行为一致。 */
    function pick(pin) {
      if (mode !== "measure" || !pin || !isKnown(pin)) return;
      if (measure.indexOf(pin) < 0) measure.push(pin);
      if (measure.length > 2) measure = [measure[measure.length - 1]];
      draw();
      if (onMeasure) onMeasure(measure.slice());
    }

    /* 行程估算：距离走大圆弧，消耗按 travel 表算。
       相力环境取两端浓度均值——生朝漠会让恢复速率掉 70%。 */
    function estimate(a, b) {
      var gc = greatCircle(a, b, 2);
      var km = gc.deg * (travel.kmPerDeg || 111);
      var li = km * (travel.liPerKm || 2);
      var days = (travel.speeds || []).map(function (s) {
        return { k: s.k, v: s.v, d: Math.max(1, Math.round(li / s.v)), note: s.note };
      });
      var ref = days.length ? days[0].d : 1;
      var va = aetherAt(a.lon, a.lat), vb = aetherAt(b.lon, b.lat);
      // 沿途相力取两端的最低值：只要有一端稀薄，这趟路就得按稀薄算
      var worst = Math.min(va, vb);
      return {
        deg: gc.deg, km: km, li: li, days: days,
        water: Math.round(ref * (travel.waterPerDay || 3)),
        food: Math.round(ref * (travel.foodPerDay || 1.6)),
        aether: worst,
        aetherPenalty: worst < 0.25 ? (travel.aetherPenalty || 0.7) : 0
      };
    }

    size();
    draw();

    return {
      focus: function (pin) {
        active = pin;
        if (pin.kind === "yousha") { draw(); onSelect(pin); return; }
        if (pin.face === "back") { targetY = Math.PI - ((pin.lon * Math.PI) / 180); }
        else if (pin.face === "beyond") { targetY = -0.4; targetX = 0.2; }
        else { targetY = (pin.lon * Math.PI) / 180; targetX = (pin.lat * Math.PI) / 180 * 0.5; }
        kick();
        onSelect(pin);
      },
      view: function (name) {
        if (name === "back") { targetY = Math.PI; targetX = 0.2; }
        else if (name === "outer") { targetY = -0.9; targetX = -0.5; }
        else { targetY = 0.05; targetX = 0.18; }
        kick();
      },
      redraw: function () { size(); draw(); },
      setLayer: function (id, on) { layers[id] = !!on; draw(); },
      getLayer: function (id) { return !!layers[id]; },
      setEra: function (i) { eraIdx = i; setKnown(); draw(); },
      getEra: function () { return eraIdx; },
      setMode: setMode,
      pick: pick,
      getMode: function () { return mode; },
      zoomBy: function (f) {
        targetZoom = Math.max(0.7, Math.min(2.6, targetZoom * f));
        kick();
      },
      resetView: function () {
        targetY = 0.05; targetX = 0.18; targetZoom = 1; kick();
      },
      estimate: estimate,
      isKnown: isKnown,
      onMeasure: function (fn) { onMeasure = fn; },
      onMode: function (fn) { onMode = fn; },
      dispose: function () { if (raf) cancelAnimationFrame(raf); raf = 0; }
    };
  }
  Globe.STYLE = LAYER_STYLE;

  /* ---------------- 游沙城轨迹 ---------------- */
  function Route(canvas, stops) {
    var ctx = canvas.getContext("2d");
    var t = 0.08, dir = 1, raf = 0, auto = true;
    var onStop = null;

    function size() {
      var r = canvas.getBoundingClientRect();
      sizeCanvas(canvas, r.width || 480, r.height || 330);
    }

    function pos(u) {
      var w = canvas.width, h = canvas.height;
      var a = u * Math.PI * 2 - Math.PI / 2;
      return [w / 2 + Math.cos(a) * w * 0.34, h / 2 + Math.sin(a) * h * 0.3];
    }

    function draw() {
      var w = canvas.width, h = canvas.height;
      ctx.clearRect(0, 0, w, h);
      // 沙丘纹理
      var r = rand(5);
      ctx.strokeStyle = "rgba(180,71,43,.16)";
      ctx.lineWidth = DPR;
      for (var i = 0; i < 26; i++) {
        var y = (i / 26) * h + r() * 10;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.bezierCurveTo(w * 0.3, y - 12 * r(), w * 0.6, y + 12 * r(), w, y);
        ctx.stroke();
      }
      // 环形轨迹
      ctx.setLineDash([6 * DPR, 6 * DPR]);
      ctx.strokeStyle = "rgba(23,19,15,.4)";
      ctx.lineWidth = DPR * 1.2;
      ctx.beginPath();
      for (var u = 0; u <= 1.001; u += 0.01) {
        var p = pos(u);
        if (u === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // 站点
      stops.forEach(function (s, i) {
        var sp = pos(i / stops.length);
        ctx.fillStyle = "rgba(23,19,15,.75)";
        ctx.beginPath();
        ctx.arc(sp[0], sp[1], 3.2 * DPR, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = "600 " + (10.5 * DPR) + 'px "Noto Sans SC Variable", sans-serif';
        ctx.fillStyle = "rgba(23,19,15,.7)";
        ctx.textAlign = "center";
        ctx.fillText(s.name, sp[0], sp[1] - 9 * DPR);
      });

      // 刑弼 + 游沙城
      var c = pos(t);
      ctx.save();
      ctx.translate(c[0], c[1]);
      // 巨兽
      ctx.fillStyle = "#2a1b14";
      ctx.beginPath();
      ctx.ellipse(0, 4 * DPR, 26 * DPR, 10 * DPR, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#3a261b";
      ctx.beginPath();
      ctx.ellipse(-22 * DPR, 7 * DPR, 9 * DPR, 6 * DPR, 0, 0, Math.PI * 2);
      ctx.fill();
      // 城
      ctx.fillStyle = "#efe7d6";
      for (var k = -3; k <= 3; k++) {
        var hh = (6 + Math.abs((k * 7) % 5)) * DPR;
        ctx.fillRect(k * 6 * DPR - 2.5 * DPR, -4 * DPR - hh, 5 * DPR, hh);
      }
      ctx.beginPath();
      ctx.arc(0, -14 * DPR, 5 * DPR, Math.PI, 0);
      ctx.fill();
      ctx.restore();

      // 标注
      ctx.font = "700 " + (11 * DPR) + 'px "Noto Sans SC Variable", sans-serif';
      ctx.fillStyle = "#b4472b";
      ctx.textAlign = "left";
      ctx.fillText("游沙城", c[0] + 32 * DPR, c[1] + 4 * DPR);
    }

    function loop() {
      if (auto) {
        t += 0.0009 * dir;
        if (t > 1) t -= 1;
        draw();
        if (onStop) {
          var idx = Math.round(t * stops.length) % stops.length;
          onStop(idx);
        }
      }
      raf = requestAnimationFrame(loop);
    }

    size();
    draw();
    raf = requestAnimationFrame(loop);

    return {
      set: function (v) { auto = false; t = v; draw(); },
      auto: function () { auto = true; },
      redraw: function () { size(); draw(); },
      onStop: function (fn) { onStop = fn; },
      stop: function () { cancelAnimationFrame(raf); }
    };
  }

  /* ---------------- 迷你走势线 ---------------- */
  function spark(canvas, data, up) {
    var r = canvas.getBoundingClientRect();
    sizeCanvas(canvas, r.width || 120, r.height || 26);
    var ctx = canvas.getContext("2d");
    var w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    if (!data || data.length < 2) return;
    var min = Math.min.apply(null, data), max = Math.max.apply(null, data);
    var span = max - min || 1;
    ctx.beginPath();
    for (var i = 0; i < data.length; i++) {
      var x = (i / (data.length - 1)) * w;
      var y = h - ((data[i] - min) / span) * (h - 4 * DPR) - 2 * DPR;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = up ? "#c0392b" : "#1f7a5a";
    ctx.lineWidth = Math.max(1.2, DPR * 1.1);
    ctx.stroke();
    var last = data[data.length - 1];
    var ly = h - ((last - min) / span) * (h - 4 * DPR) - 2 * DPR;
    ctx.fillStyle = up ? "#c0392b" : "#1f7a5a";
    ctx.beginPath();
    ctx.arc(w - 1.5 * DPR, ly, 2 * DPR, 0, Math.PI * 2);
    ctx.fill();
  }

  /* ---------------- 入场动效 ---------------- */
  var io = null;
  function observe(root) {
    if (!("IntersectionObserver" in window)) {
      (root || document).querySelectorAll(".rv, .chapter").forEach(function (el) {
        el.classList.add("is-in");
      });
      return;
    }
    if (!io) {
      io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting) {
            en.target.classList.add("is-in");
            io.unobserve(en.target);
          }
        });
      }, { rootMargin: "0px 0px -8% 0px", threshold: 0.06 });
    }
    (root || document).querySelectorAll(".rv, .chapter").forEach(function (el) {
      if (!el.classList.contains("is-in")) io.observe(el);
    });
  }

  /* ---------------- 清理 ---------------- */
  function dispose() {
    registry.forEach(function (fn) { try { fn(); } catch (e) {} });
    registry = [];
  }

  function toast(msg) {
    var el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("is-on");
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.classList.remove("is-on"); }, 3200);
  }
  window.toast = toast;

  return {
    Frame: Frame,
    Fold: Fold,
    Globe: Globe,
    Route: Route,
    spark: spark,
    placeholder: placeholder,
    loadImage: loadImage,
    observe: observe,
    dispose: dispose,
    toast: toast,
    DPR: DPR,
    sizeCanvas: sizeCanvas
  };
})();

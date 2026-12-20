/* ============================================================
   Render — 把内容数据渲染成 DOM
   ============================================================ */
window.Render = (function () {
  "use strict";

  /* ---------------- DOM 工具 ---------------- */
  function h(tag, props) {
    var el = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (k) {
        var v = props[k];
        if (v == null || v === false) return;
        if (k === "class") el.className = v;
        else if (k === "html") el.innerHTML = v;
        else if (k === "text") el.textContent = v;
        else if (k.slice(0, 2) === "on" && typeof v === "function") el.addEventListener(k.slice(2), v);
        else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
        else el.setAttribute(k, v === true ? "" : v);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      append(el, arguments[i]);
    }
    return el;
  }

  function append(el, child) {
    if (child == null || child === false) return;
    if (Array.isArray(child)) child.forEach(function (c) { append(el, c); });
    else if (child instanceof Node) el.appendChild(child);
    else el.appendChild(document.createTextNode(String(child)));
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  /* 轻量标记：**粗体** *强调* 换行 */
  function md(s) {
    if (!s) return "";
    var t = esc(s);
    t = t.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
    t = t.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
    t = t.replace(/\n/g, "<br>");
    return t;
  }

  /* 列表条目正文：首行正常，其余行作为附属说明 */
  function mdItem(s) {
    if (!s) return "";
    var lines = String(s).split("\n");
    var out = md(lines[0] || "");
    for (var i = 1; i < lines.length; i++) {
      if (!lines[i].trim()) continue;
      out += '<span class="sub">' + md(lines[i]) + "</span>";
    }
    return out;
  }

  function plain(s) {
    return String(s == null ? "" : s).replace(/\*\*/g, "").replace(/\*/g, "");
  }

  /* ---------------- 块：通用外壳 ---------------- */
  function shell(b, inner, extraClass) {
    var el = h("div", {
      class: "blk blk--" + b.type + (extraClass ? " " + extraClass : "") + (b.dreamOnly ? " is-dream" : ""),
      id: b.id,
      "data-bid": b.id,
      "data-type": b.type
    });
    if (b.dreamOnly) el.setAttribute("data-dream-min", Store.levelOf(b.dreamMin == null ? 31 : b.dreamMin));
    if (b.kicker) el.appendChild(h("div", { class: "blk__kicker", text: b.kicker }));
    if (b.title) el.appendChild(h("h4", { class: "blk__title", html: md(b.title) }));
    if (b.note) el.appendChild(h("p", { class: "blk__note", html: md(b.note) }));
    append(el, inner);
    el.appendChild(ops(b.id));
    return el;
  }

  function ops(bid) {
    return h("div", { class: "blk__ops" },
      h("button", { type: "button", "data-act": "edit", "data-bid": bid, title: "编辑" }, "改"),
      h("button", { type: "button", "data-act": "up", "data-bid": bid, title: "上移" }, "↑"),
      h("button", { type: "button", "data-act": "down", "data-bid": bid, title: "下移" }, "↓"),
      h("button", { type: "button", "data-act": "dup", "data-bid": bid, title: "复制" }, "复制"),
      h("button", { type: "button", "data-act": "del", "data-bid": bid, class: "del", title: "删除" }, "删")
    );
  }

  /* ---------------- 折叠：长介绍默认收起 ----------------
     呼应设定里的「折叠 / 展开」：收起时像把纸折起来，展开时整段展开。
     展开状态记在内存里，重新渲染（编辑后）不会被打回原形。 */
  var openFolds = {};
  function foldable(node, o) {
    var mode = o.force || "auto";
    if (mode === "never") return node;
    if (mode === "auto" && (o.size || 0) < (o.threshold || 240)) return node;

    var fid = o.id;
    var wrap = h("div", { class: "foldable", "data-fid": fid, style: { "--fold-h": o.h || "11em" } });
    var inner = h("div", { class: "foldable__inner", id: fid + "-in" }, node);
    var lab = h("span", { class: "foldable__lab" });
    var btn = h("button", {
      type: "button", class: "foldable__btn",
      "aria-expanded": "false", "aria-controls": fid + "-in"
    }, lab, h("i", { class: "foldable__rule" }), h("span", { class: "foldable__ico" }));
    wrap.appendChild(inner);
    wrap.appendChild(btn);

    function label(open) {
      lab.textContent = open
        ? (o.closeText || "收起")
        : (o.openText || "展开全文") + (o.size ? " · 约 " + o.size + (o.unit || " 字") : "");
    }

    function setOpen(open, instant) {
      wrap.classList.toggle("is-open", open);
      btn.setAttribute("aria-expanded", open ? "true" : "false");
      label(open);
      if (open) openFolds[fid] = true; else delete openFolds[fid];
      if (instant) { inner.style.maxHeight = open ? "none" : ""; return; }
      if (open) {
        inner.style.maxHeight = inner.scrollHeight + "px";
        var done = function () {
          if (wrap.classList.contains("is-open")) inner.style.maxHeight = "none";
          inner.removeEventListener("transitionend", done);
        };
        inner.addEventListener("transitionend", done);
      } else {
        inner.style.maxHeight = inner.scrollHeight + "px";
        void inner.offsetHeight; // 强制回流，让过渡从当前高度开始收
        inner.style.maxHeight = "";
      }
    }

    btn.addEventListener("click", function () { setOpen(!wrap.classList.contains("is-open")); });
    setOpen(!!openFolds[fid], true);
    return wrap;
  }

  /* ---------------- 块：各类渲染器 ---------------- */
  var R = {};

  R.prose = function (b) {
    var body = (b.body || []).map(function (p, i) {
      return h("p", { class: (!b.title && i === 0) ? "lead-p" : "", html: md(p) });
    });
    var chars = (b.body || []).join("").length;
    return shell(b, foldable(h("div", { class: "foldable__body" }, body), {
      id: "f-" + b.id, size: chars, threshold: 240, h: "11em", force: b.fold
    }));
  };

  R.list = function (b) {
    var items = (b.items || []).map(function (it) {
      var hasT = !!(it.t && it.t.trim());
      return h("div", { class: "item" + (hasT ? "" : " item--plain") },
        hasT ? h("div", { class: "item__t", html: md(it.t) }) : null,
        h("div", { class: "item__d", html: mdItem(it.d) })
      );
    });
    var el = shell(b, foldable(h("div", { class: "items" }, items), {
      id: "f-" + b.id, size: (b.items || []).length, threshold: 5, unit: " 条", h: "15rem",
      openText: "展开全部条目", closeText: "收起条目", force: b.fold
    }));
    if (b.ordered) el.classList.add("is-ordered");
    return el;
  };

  R.check = function (b) {
    var items = (b.items || []).map(function (it, i) {
      var row = h("div", {
        class: "item" + (it.done ? " is-done" : ""),
        role: "checkbox", tabindex: "0", "aria-checked": it.done ? "true" : "false"
      },
        h("span", { class: "box" }),
        h("div", { class: "item__d", html: (it.t ? '<b class="item__t">' + md(it.t) + "</b>" : "") + mdItem(it.d) })
      );
      function toggle() {
        Store.commit(function (s) {
          var hit = Store.findBlock(b.id);
          if (!hit) return;
          var cur = hit.block.items[i];
          if (!cur) return;
          cur.done = !cur.done;
          row.classList.toggle("is-done", cur.done);
          row.setAttribute("aria-checked", cur.done ? "true" : "false");
        }, "check", true);
      }
      row.addEventListener("click", toggle);
      row.addEventListener("keydown", function (e) {
        if (e.key === " " || e.key === "Enter") { e.preventDefault(); toggle(); }
      });
      return row;
    });
    return shell(b, foldable(h("div", { class: "items" }, items), {
      id: "f-" + b.id, size: (b.items || []).length, threshold: 5, unit: " 条", h: "15rem",
      openText: "展开全部条目", closeText: "收起条目", force: b.fold
    }));
  };

  R.table = function (b) {
    var thead = h("thead", null, h("tr", null, (b.head || []).map(function (c) {
      return h("th", { scope: "col", html: md(c) });
    })));
    var tbody = h("tbody", null, (b.rows || []).map(function (row) {
      return h("tr", null, row.map(function (c) { return h("td", { html: md(c) }); }));
    }));
    return shell(b, foldable([
      h("div", { class: "table-wrap" }, h("table", null, thead, tbody)),
      b.note ? h("p", { class: "table-note", html: md(b.note) }) : null
    ], {
      id: "f-" + b.id, size: (b.rows || []).length, threshold: 9, unit: " 行", h: "19rem",
      openText: "展开整张表", closeText: "收起表格", force: b.fold
    }));
  };

  R.quote = function (b) {
    return shell(b, foldable([
      h("p", { html: md(b.text) }),
      b.source ? h("cite", { text: b.source }) : null
    ], {
      id: "f-" + b.id, size: (b.text || "").length, threshold: 110, h: "7.5em",
      openText: "展开引文", closeText: "收起", force: b.fold
    }));
  };

  /* 五相法刻度尺 */
  R.ladder = function (b) {
    var steps = b.items || [];
    var active = 0;
    var ruler = h("div", { class: "ladder__ruler", style: { "--n": steps.length }, role: "listbox", "aria-label": b.title || "境界" });
    var ticks = steps.map(function (s, i) {
      var t = h("button", {
        type: "button", class: "ladder__tick", "data-i": i, role: "option"
      },
        h("span", { class: "no", text: String(i + 1).padStart(2, "0") }),
        h("span", { class: "dot" }),
        h("span", { class: "nm", text: s.name })
      );
      ruler.appendChild(t);
      return t;
    });
    var panel = h("div", { class: "ladder__panel" });

    function fateNum(s) {
      var m = String(s || "").match(/[\d.]+/);
      return m ? parseFloat(m[0]) : 10;
    }

    function paint() {
      ticks.forEach(function (t, i) {
        t.classList.toggle("is-active", i === active);
        t.classList.toggle("is-passed", i < active);
        t.setAttribute("aria-selected", i === active ? "true" : "false");
      });
      var s = steps[active] || {};
      var f = fateNum(s.fate);
      var w = Math.max(0.02, Math.min(1, Math.log(f / 10) / Math.log(100)));
      panel.innerHTML = "";
      append(panel, [
        h("div", null,
          h("div", { class: "ladder__name", text: s.name || "" }),
          h("div", { class: "ladder__en", text: s.en || "" }),
          h("div", { class: "ladder__metaphor", html: md(s.metaphor) }),
          h("p", { class: "ladder__body", html: md(s.body) })
        ),
        h("dl", { class: "ladder__facts" },
          h("div", { class: "ladder__fact" },
            h("dt", { text: "参考基础命数" }),
            h("dd", null,
              h("div", { class: "ladder__fate" }, h("b", { text: s.fate || "—" }), h("span", { text: b.unit || "命数" })),
              h("div", { class: "ladder__bar" }, h("i", { style: { width: (w * 100).toFixed(1) + "%" } }))
            )
          ),
          h("div", { class: "ladder__fact" }, h("dt", { text: "战力／篇章刻度" }), h("dd", { html: md(s.power || "—") })),
          h("div", { class: "ladder__fact" }, h("dt", { text: "外在显相形态" }), h("dd", { html: md(s.manifest) })),
          h("div", { class: "ladder__fact" }, h("dt", { text: "典型代表人物" }), h("dd", { html: md(s.figures) }))
        )
      ]);
    }

    function setActive(i) {
      active = Math.max(0, Math.min(steps.length - 1, i));
      paint();
    }

    ticks.forEach(function (t, i) {
      t.addEventListener("click", function () { setActive(i); });
      t.addEventListener("mouseenter", function () { setActive(i); });
    });
    ruler.addEventListener("keydown", function (e) {
      if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); setActive(active + 1); }
      if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); setActive(active - 1); }
    });
    ruler.setAttribute("tabindex", "0");
    paint();

    var el = shell(b, h("div", { class: "ladder" }, ruler, panel,
      h("div", { class: "ladder__hint" },
        h("span", { text: "← → 键或悬停切换境界" }),
        h("span", { text: "命数刻度为对数示意" })
      )
    ));
    return el;
  };

  /* 扁球体舆图 */
  R.globe = function (b) {
    var pins = b.items || [];
    var eras = b.eras || [];
    var layerDefs = b.layers || [];
    var travel = b.travel || {};

    var stage = h("div", { class: "globe__stage" },
      h("canvas", { "data-fx": "globe", tabindex: "0", role: "img",
        "aria-label": "扁球体世界舆图，可拖拽旋转；按住 Ctrl 滚轮缩放" })
    );
    var canvas = stage.querySelector("canvas");
    var list = h("div", { class: "globe__list" });
    var detail = h("div", { class: "globe__detail" });
    var trip = h("div", { class: "globe__trip", hidden: "hidden" });

    /* 视角切换 */
    var ctrl = h("div", { class: "globe__ctrl" },
      h("button", { type: "button", "data-view": "front", class: "is-on" }, "正面"),
      h("button", { type: "button", "data-view": "back" }, "背面 · 暗域"),
      h("button", { type: "button", "data-view": "outer" }, "外域")
    );

    /* 模式类工具单独一条，不混进图例（rule-mode-tools-separate） */
    var btnMeasure = h("button", { type: "button", class: "globe__tool", "aria-pressed": "false" }, "测距 · 行程估算");
    var tools = h("div", { class: "globe__tools" },
      btnMeasure,
      h("button", { type: "button", class: "globe__tool", "data-zoom": "in", title: "放大" }, "＋"),
      h("button", { type: "button", class: "globe__tool", "data-zoom": "out", title: "缩小" }, "－"),
      h("button", { type: "button", class: "globe__tool", "data-zoom": "reset" }, "复位")
    );

    /* 认知年代轴：连续量 → 滑块（rule-continuous-filter-uses-slider） */
    var eraNote = h("p", { class: "globe__era-note" });
    var eraOut = h("output", { class: "globe__era-out" });
    var eraSlider = null;
    var eraBox = null;
    if (eras.length > 1) {
      eraSlider = h("input", {
        type: "range", class: "globe__era-slider",
        min: "0", max: String(eras.length - 1), step: "1",
        value: String(eras.length - 1),
        "aria-label": "认知年代：拖动查看各时期人类已探明的范围"
      });
      eraBox = h("div", { class: "globe__era" },
        h("div", { class: "globe__era-head" },
          h("span", { class: "globe__lab", text: "认知边界" }),
          eraOut
        ),
        eraSlider,
        h("div", { class: "globe__era-scale" },
          h("span", { text: eras[0].short }),
          h("span", { text: eras[eras.length - 1].short })
        ),
        eraNote
      );
    }

    /* 图例 = 图层开关（rule-legend-is-the-switch）。
       swatch 用和地图同一份 LAYER_STYLE 渲染，不是简化色块。 */
    var STY = (window.FX && FX.Globe && FX.Globe.STYLE) || {};
    function swatch(layerId) {
      var NS = "http://www.w3.org/2000/svg";
      var svg = document.createElementNS(NS, "svg");
      svg.setAttribute("viewBox", "0 0 24 12");
      svg.setAttribute("class", "globe__sw");
      svg.setAttribute("aria-hidden", "true");
      function add(tag, attrs) {
        var e = document.createElementNS(NS, tag);
        Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
        svg.appendChild(e);
        return e;
      }
      if (layerId === "route") {
        [STY.route.land, STY.route.sea, STY.route.under].forEach(function (s, i) {
          add("path", {
            d: "M1 " + (2.5 + i * 3.5) + "H23", fill: "none", stroke: "#d8a544",
            "stroke-width": s.w, "stroke-opacity": s.op,
            "stroke-dasharray": s.dash && s.dash.length ? s.dash.join(" ") : ""
          });
        });
      } else if (layerId === "portal") {
        [STY.portal.ok, STY.portal.broken].forEach(function (s, i) {
          var x = 6 + i * 12;
          add("path", {
            d: "M" + x + " 2L" + (x + 4) + " 6L" + x + " 10L" + (x - 4) + " 6Z",
            fill: i === 0 ? "rgba(237,230,216,.85)" : "none", stroke: "#ede6d8",
            "stroke-width": 1, "stroke-opacity": s.op,
            "stroke-dasharray": i === 1 ? "2 2" : ""
          });
        });
      } else if (layerId === "aether") {
        [0.25, 0.6, 0.95].forEach(function (v, i) {
          for (var k = 0; k < 4; k++) {
            add("rect", {
              x: 2 + k * 5 + i * 0.5, y: 2 + i * 3, width: 2.4, height: 2.4,
              fill: "#d8a544", "fill-opacity": v
            });
          }
        });
      } else if (layerId === "threat") {
        [STY.threat.seep, STY.threat.front, STY.threat.rift].forEach(function (s, i) {
          add("path", {
            d: "M1 " + (2.5 + i * 3.5) + "H23", fill: "none", stroke: "#b4472b",
            "stroke-width": 1, "stroke-opacity": 0.6,
            "stroke-dasharray": i === 0 ? "2 4" : i === 1 ? "6 3" : "1 3"
          });
        });
      } else if (layerId === "yousha") {
        add("path", {
          d: "M1 6H23", fill: "none", stroke: "#ede6d8", "stroke-width": 1.3,
          "stroke-dasharray": "6 3"
        });
        add("circle", { cx: 12, cy: 6, r: 2.6, fill: "none", stroke: "#ede6d8", "stroke-width": 1 });
      }
      return svg;
    }

    var layerRows = [];
    var legend = h("div", { class: "globe__legend" });
    var groups = {};
    layerDefs.forEach(function (l) {
      if (!groups[l.group]) {
        groups[l.group] = h("div", { class: "globe__lg-group" },
          h("div", { class: "globe__lab", text: l.group })
        );
        legend.appendChild(groups[l.group]);
      }
      var row = h("button", {
        type: "button", class: "globe__lg", "data-layer": l.id,
        "aria-pressed": l.on !== false ? "true" : "false",
        title: l.desc || ""
      },
        swatch(l.id),
        h("span", { class: "nm", text: l.name }),
        h("span", { class: "ct", text: l.on !== false ? "显" : "隐" })
      );
      groups[l.group].appendChild(row);
      layerRows.push({ def: l, row: row });
    });

    var rows = pins.map(function (p) {
      var row = h("button", { type: "button", class: "globe__pin", "data-kind": p.kind, "data-id": p.id || p.name },
        h("span", { class: "kind" }),
        h("span", { class: "nm", text: p.name }),
        h("span", { class: "tg", text: p.tag || "" })
      );
      list.appendChild(row);
      return row;
    });

    var api = null;
    var quiet = true; // 首次选中不滚动，避免页面加载时被拉离首屏

    function paintKnown() {
      rows.forEach(function (r, i) {
        var kn = api ? api.isKnown(pins[i]) : true;
        r.classList.toggle("is-unknown", !kn);
        r.disabled = !kn;
      });
      if (api && active && !api.isKnown(active)) { active = null; detail.innerHTML = ""; }
    }

    function paintEra() {
      if (!eraSlider) return;
      var e = eras[+eraSlider.value];
      eraOut.textContent = "新历 " + e.year + " · " + e.label;
      eraNote.textContent = e.note || "";
    }

    var active = null;
    function select(pin) {
      active = pin;
      rows.forEach(function (r) { r.classList.toggle("is-active", r.getAttribute("data-id") === (pin.id || pin.name)); });
      detail.innerHTML = "";
      append(detail, [
        h("h5", { text: pin.name }),
        h("div", { class: "tag", text: pin.tag || "" }),
        h("p", { html: md(pin.summary) }),
        pin.body ? h("p", { html: md(pin.body) }) : null
      ]);
      var act = list.querySelector(".is-active");
      if (!act || quiet) return;
      // 只在列表容器内部滚动，绝不移动整页视口
      var top = act.offsetTop, bot = top + act.offsetHeight;
      if (top < list.scrollTop) list.scrollTop = top - 4;
      else if (bot > list.scrollTop + list.clientHeight) list.scrollTop = bot - list.clientHeight + 4;
    }

    /* 行程估算面板：数字全部来自设定（移动消耗时间、净水和口粮） */
    function paintTrip(sel) {
      if (!sel || sel.length < 2) {
        trip.hidden = true;
        trip.innerHTML = "";
        if (sel && sel.length === 1) {
          trip.hidden = false;
          append(trip, [
            h("div", { class: "globe__lab", text: "测距" }),
            h("p", { class: "globe__trip-tip", text: "已选「" + sel[0].name + "」，再点一个地点。" })
          ]);
        }
        return;
      }
      var a = sel[0], bb = sel[1];
      var r = api.estimate(a, bb);
      trip.hidden = false;
      trip.innerHTML = "";
      append(trip, [
        h("div", { class: "globe__lab", text: "行程估算 · " + a.name + " → " + bb.name }),
        h("div", { class: "globe__trip-row" },
          h("span", { class: "k", text: "大圆距离" }),
          h("span", { class: "v", text: Math.round(r.li).toLocaleString("en-US") + " " + (travel.unit || "里") }),
          h("span", { class: "n", text: r.deg.toFixed(1) + "°" })
        ),
        h("div", { class: "globe__trip-days" },
          r.days.map(function (d) {
            return h("div", { class: "globe__trip-row", title: d.note },
              h("span", { class: "k", text: d.k }),
              h("span", { class: "v", text: d.d + " 天" }),
              h("span", { class: "n", text: d.v + " 里/日" })
            );
          })
        ),
        h("div", { class: "globe__trip-row" },
          h("span", { class: "k", text: "净水 · 口粮" }),
          h("span", { class: "v", text: r.water + " 升 · " + r.food + " 份" }),
          h("span", { class: "n", text: "按步行计 · 每人" })
        ),
        h("div", { class: "globe__trip-row" },
          h("span", { class: "k", text: "沿途相力" }),
          h("span", { class: "v", text: r.aether < 0.25 ? "稀薄" : r.aether < 0.6 ? "中等" : "充盈" }),
          h("span", { class: "n", text: r.aetherPenalty ? "恢复 −" + Math.round(r.aetherPenalty * 100) + "%" : "恢复正常" })
        ),
        h("p", { class: "globe__trip-tip", text: (travel.portalCost || "") + "。距离与消耗为示意换算，设定未给出主大陆绝对尺度。" })
      ]);
    }

    rows.forEach(function (row, i) {
      row.addEventListener("click", function () {
        if (!api || !api.isKnown(pins[i])) return;
        // 测距模式下点列表行 = 选端点；否则是「查看这个地点」
        if (api.getMode() === "measure") { api.pick(pins[i]); return; }
        api.focus(pins[i]);
      });
    });

    ctrl.querySelectorAll("button").forEach(function (btn) {
      btn.addEventListener("click", function () {
        ctrl.querySelectorAll("button").forEach(function (b) { b.classList.remove("is-on"); });
        btn.classList.add("is-on");
        if (api) api.view(btn.getAttribute("data-view"));
      });
    });

    layerRows.forEach(function (o) {
      o.row.addEventListener("click", function () {
        var on = o.row.getAttribute("aria-pressed") !== "true";
        o.row.setAttribute("aria-pressed", on ? "true" : "false");
        o.row.querySelector(".ct").textContent = on ? "显" : "隐";
        if (api) api.setLayer(o.def.id, on);
      });
    });

    if (eraSlider) {
      eraSlider.addEventListener("input", function () {
        paintEra();
        if (api) { api.setEra(+eraSlider.value); paintKnown(); }
      });
    }

    btnMeasure.addEventListener("click", function () {
      if (!api) return;
      var on = api.getMode() !== "measure";
      api.setMode(on ? "measure" : null);
    });
    tools.querySelectorAll("[data-zoom]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (!api) return;
        var z = btn.getAttribute("data-zoom");
        if (z === "in") api.zoomBy(1.25);
        else if (z === "out") api.zoomBy(0.8);
        else api.resetView();
      });
    });

    var el = shell(b, h("div", { class: "globe" },
      h("div", { class: "globe__col" }, stage, ctrl, tools, trip),
      h("div", { class: "globe__col" },
        eraBox,
        layerDefs.length ? h("div", { class: "globe__legend-box" },
          h("div", { class: "globe__lab", text: "图层" }), legend) : null,
        list, detail,
        b.projectionNote ? h("div", { class: "globe__proj", text: b.projectionNote }) : null
      )
    ));

    el.__init = function () {
      api = FX.Globe(canvas, b, select);
      api.onMeasure(paintTrip);
      api.onMode(function (m) {
        btnMeasure.setAttribute("aria-pressed", m === "measure" ? "true" : "false");
        btnMeasure.classList.toggle("is-on", m === "measure");
        stage.classList.toggle("is-measuring", m === "measure");
        if (m !== "measure") { trip.hidden = true; trip.innerHTML = ""; }
      });
      paintEra();
      paintKnown();
      if (pins[0]) select(pins[0]);
      quiet = false;
    };
    el.__resize = function () { if (api) api.redraw(); };
    el.__dispose = function () { if (api) api.dispose(); api = null; };
    return el;
  };

  /* 相力折叠 */
  /* 相态名 → 符号形态。靠关键词推出来，不是随手挑的图标。
     整块里只要有一个相态认得出符号，认不出的就画「未定态」方框——
     一排三个相态只有两个带图标会被看成 bug；反过来一个都认不出就整排不画，
     无意义的符号比留白更糟。 */
  var SIGIL_KEYS = [
    { re: /折叠|折|叠/, kind: "fold" },
    { re: /流|涌|循|洄/, kind: "flow" },
    { re: /纠缠|缠|结|锁|缚/, kind: "knot" },
    { re: /虚|空|无|散|寂/, kind: "void" }
  ];
  function sigilOf(name) {
    var s = String(name || "");
    for (var i = 0; i < SIGIL_KEYS.length; i++) {
      if (SIGIL_KEYS[i].re.test(s)) return SIGIL_KEYS[i].kind;
    }
    return null;
  }

  R.fold = function (b) {
    var states = b.items || [];
    var stage = h("div", { class: "fold__stage", tabindex: "0", role: "img", "aria-label": "相力键折叠示意：按住折叠，松开解构" },
      h("canvas", { "data-fx": "fold" }),
      h("div", { class: "fold__cta", text: "按住 · 折叠" })
    );
    var kinds = states.map(function (s) { return sigilOf(s.k); });
    var any = kinds.some(function (k) { return !!k; });
    var rows = states.map(function (s, i) {
      var kind = any ? (kinds[i] || "base") : null;
      return h("div", { class: "fold__state" },
        h("div", { class: "fold__key" },
          kind && window.Draw ? h("span", { class: "fold__sigil", "aria-hidden": "true" }, Draw.sigil(kind)) : null,
          h("b", { text: s.k })
        ),
        h("span", { html: md(s.d) })
      );
    });
    var el = shell(b, h("div", { class: "fold" },
      h("div", null, stage),
      h("div", null,
        h("div", { class: "fold__states" }, rows),
        b.hint ? h("p", { class: "fold__hint", html: md(b.hint) }) : null
      )
    ));
    el.__init = function () {
      FX.Fold(stage.querySelector("canvas"), {
        onState: function (p) {
          var idx = p < 0.15 ? 0 : p < 0.8 ? 1 : 2;
          rows.forEach(function (r, i) { r.classList.toggle("is-on", i === idx); });
        }
      });
    };
    el.__resize = function () { /* 折叠画布自适应由 CSS 负责 */ };
    return el;
  };

  /* ---------------- 标本图版 ----------------
     把一组并列的「个体」当成标本陈列：中心大图 + 两侧镜像成对的小图，
     每个标本贴等宽编号，四角放短标注。点任意小图把它换到中心。

     为什么做成图版而不是一排图标：
       这套设定的核心是「相的折叠构型」——无序、折叠中、有序、朊相，
       以及五相法七境各自的构型。它们不是并列的图标，是同一套规则下的
       不同状态。博物图版的「中心大图 + 镜像小图」正好表达这种关系：
       你可以一眼扫过全部形态，再把其中一个拿到中间细看。

     数据形状：
       { type:"plate", title, kicker, latin, plateNo:"I", note,
         items:[{ no, name, latin, art:{...}, notes:[{k,v}], body }] }
     art 直接透传给 Draw.foldChain / Draw.specimen（art.type 区分）。 */
  var ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];

  R.plate = function (b) {
    var figs = b.items || [];
    // 默认中心放数据里指定的标本；没指定就放第一个。
    // 图版的第一印象取决于中心那一格，不能默认落在最稀的那个上。
    var active = Math.max(0, Math.min(figs.length - 1, b.active || 0));

    var stage = h("div", { class: "plate__stage" });
    var notes = h("div", { class: "plate__notes" });
    var foot = h("div", { class: "plate__foot" });
    var els = [];

    function artOf(f) {
      if (!window.Draw || !f.art) return null;
      if (f.art.type === "specimen") return Draw.specimen(f.art);
      return Draw.foldChain(f.art);
    }

    // 槽位：中心 1 个大位，其余左右镜像成对；落单的那个放底部居中。
    // 镜像成对是图版的基本秩序——乱撒会像撒芝麻，读不出「这是一组」。
    // m 是「卫星数」= 标本总数 − 1（中心已经占了一个）。
    // 早先按总数算槽位却只填 n−1 个，右下角会空着、最后一个标本跑到左下。
    function slots(m) {
      var p = Math.floor(m / 2), l = m - p * 2;
      // 只有一对卫星时把整组往上提一点：中心与底部各占一截，
      // 顶部空一大块会让图版看起来像没做完。
      var cy = p <= 1 ? 44 : 50;
      var out = [{ x: 50, y: cy, s: 40 }];
      for (var j = 0; j < p; j++) {
        // 三行时行距要留出编号的位置：上一行的编号贴在图框下沿 12px 处，
        // 行距不够就会压到下一行的图形顶上。
        var y = p === 1 ? cy : 19 + (62 * j) / (p - 1);
        out.push({ x: 15, y: y, s: 21 });
        out.push({ x: 85, y: y, s: 21 });
      }
      if (l) out.push({ x: 50, y: 84, s: 22 });
      return out;
    }

    function paint() {
      stage.innerHTML = "";
      els = [];
      var sl = slots(Math.max(0, figs.length - 1));
      var si = 1;
      figs.forEach(function (f, i) {
        var isC = i === active;
        var s = isC ? sl[0] : sl[si++];
        if (!s) return;
        var art = artOf(f);
        var btn = h("button", {
          type: "button",
          class: "plate__fig" + (isC ? " is-center" : "") + (f.empty ? " is-empty" : "") +
            (f.art && f.art.fit === false ? " is-beyond" : ""),
          style: { left: s.x + "%", top: s.y + "%", width: s.s + "%" },
          "aria-pressed": isC ? "true" : "false",
          "aria-label": (f.no ? f.no + " " : "") + (f.name || "")
        },
          h("span", { class: "plate__art" }, f.empty ? null : art),
          h("span", { class: "plate__no", text: f.no || String(i + 1).padStart(2, "0") }),
          h("span", { class: "plate__cap", text: f.name || "" })
        );
        btn.addEventListener("click", function () { active = i; paint(); });
        stage.appendChild(btn);
        els.push(btn);
      });

      var cur = figs[active] || {};
      notes.innerHTML = "";
      (cur.notes || []).slice(0, 4).forEach(function (nt, k) {
        notes.appendChild(h("div", { class: "plate__note", "data-c": "abcd"[k] },
          h("dt", { text: nt.k }),
          h("dd", { html: md(nt.v) })
        ));
      });

      foot.innerHTML = "";
      var meta = els[active] && els[active].querySelector("svg");
      var m = meta && meta.__meta;
      append(foot, [
        h("div", { class: "plate__name" },
          h("b", { text: cur.name || "" }),
          cur.latin ? h("span", { text: cur.latin }) : null
        ),
        cur.body ? h("p", { class: "plate__body", html: md(cur.body) }) : null,
        m ? h("div", { class: "plate__read" },
          h("span", null, "残基 ", h("b", { text: String(m.residues == null ? m.n : m.residues) })),
          m.contacts != null ? h("span", null, "远程接触 ", h("b", { text: String(m.contacts) })) : null,
          m.chains != null ? h("span", null, "链 ", h("b", { text: String(m.chains) })) : null,
          m.shells != null ? h("span", null, "壳层 ", h("b", { text: String(m.shells) })) : null,
          m.spines != null ? h("span", null, "刺 ", h("b", { text: String(m.spines) })) : null
        ) : null
      ]);
    }
    paint();

    return shell(b, h("div", { class: "plate" },
      h("div", { class: "plate__win" },
        h("div", { class: "plate__head" },
          h("span", { class: "plate__cls", text: b.kicker || "" }),
          h("span", { class: "plate__title" },
            h("b", { text: b.title || "" }),
            b.latin ? h("i", { text: b.latin }) : null
          ),
          h("span", { class: "plate__pno", text: "PLATE " + (ROMAN[b.plateNo] || b.plateNo || "I") })
        ),
        stage,
        notes
      ),
      foot,
      h("div", { class: "plate__hint" },
        h("span", { text: "点任意标本换到中心" }),
        h("span", { text: "虚线 = 远程接触 ｜ 实线 = 相力键 ｜ 红 = 错误折叠" })
      )
    ));
  };

  /* ---------------- 编年卷轴 ----------------
     横向展开的手卷，把一段「有先后」的历史画成一条可以展开的纸。

     为什么是卷轴而不是时间轴：
       这三段历史的跨度差了一个数量级（前 1300—前 500 是 800 年，
       奥利弗那一段只有「前后」几十年）。按比例画时间轴，短的那段会
       缩成一条线。卷轴不按比例——它按叙事顺序等宽排布，每一栏讲一件事，
       这正是手卷的读法：手卷是「一段一段看过去」，不是「按刻度读数」。

     比例信息没有丢，交给卷须边饰去承载（rule-decor-must-carry-info）：
       · 涡卷大小 ∝ sqrt(该纪元时长)
       · 叶片数 = 该纪元的事件数
       · 朱砂花蕾 = 关键节点

     数据形状：
       { type:"scroll", title, latin, note, colophon, seal,
         eras:[{ no, name, span, years, key, lead, events:[{ y, t, d }] }] } */
  R.scroll = function (b) {
    var eras = b.eras || [];
    var maxY = Math.max.apply(null, eras.map(function (e) { return e.years || 1; }).concat([1]));

    var sheet = h("div", { class: "scroll__sheet codex__paper" },
      h("div", { class: "scroll__lead" },
        h("span", { class: "scroll__label", text: "卷首" }),
        h("h5", { class: "scroll__title", text: b.title || "" }),
        b.latin ? h("span", { class: "scroll__latin", text: b.latin }) : null,
        b.lead ? h("p", { class: "scroll__note", html: md(b.lead) }) : null,
        // 卷首在窄屏上会比纪元栏矮一大截，底部空出一大片。
        // 这块空白给它一个用处：告诉读者「向右展开」。
        h("span", { class: "scroll__go", "aria-hidden": "true", text: "展开 →" })
      )
    );

    var eraEls = [];
    eras.forEach(function (e) {
      // 一条藤蔓固定三个涡卷，大小承载时长：800 年最大、50 年最小。
      // 早先每个纪元只给一个涡卷，size 差异落在 4–14px 之间，肉眼读不出来；
      // 三个涡卷并排，大小的对比才有参照物。
      var k = Math.sqrt(e.years || 1) / Math.sqrt(maxY);
      var units = [0, 1, 2].map(function () {
        return { size: 0.45 + 0.55 * k, leaves: 0, bud: false };
      });
      // 叶片数 = 事件数，均摊到三个涡卷上；余数从前往后分
      var ev = (e.events || []).length;
      for (var i = 0; i < ev; i++) units[i % 3].leaves++;
      // 花蕾只开在第一个涡卷上：标「这一纪元是关键节点」，不是每一朵都开
      units[0].bud = !!e.key;
      var era = h("section", { class: "scroll__era" },
        h("header", { class: "scroll__era-head" },
          h("span", { class: "scroll__num", text: e.no || "" }),
          h("h5", { class: "scroll__rubric", text: e.name || "" }),
          h("span", { class: "scroll__span", text: e.span || "" })
        ),
        h("div", { class: "scroll__vine" },
          window.Draw ? Draw.rinceau({ h: 56, pitch: 2.05, units: units, seed: 11 + eras.indexOf(e) }) : null),
        e.lead ? h("p", { class: "scroll__lead-p", html: md(e.lead) }) : null,
        h("ol", { class: "scroll__events" }, (e.events || []).map(function (ev) {
          return h("li", { class: "scroll__ev" },
            h("span", { class: "scroll__ev-y", text: ev.y || "" }),
            h("b", { text: ev.t || "" }),
            ev.d ? h("span", { class: "scroll__ev-d", html: md(ev.d) }) : null
          );
        }))
      );
      eraEls.push(era);
      sheet.appendChild(era);
    });

    sheet.appendChild(h("div", { class: "scroll__colophon" },
      h("span", { text: "跋" }),
      h("p", { html: md(b.colophon || "") }),
      b.seal ? h("span", { class: "scroll__seal", text: b.seal }) : null
    ));

    var viewport = h("div", { class: "scroll__viewport", tabindex: "0", role: "group",
      "aria-label": (b.title || "编年卷轴") + "，横向滚动展开" }, sheet);
    var read = h("div", { class: "scroll__read" });

    function mark() {
      var vw = viewport.getBoundingClientRect();
      var mid = vw.left + vw.width / 2, best = 0, bd = 1e9;
      eraEls.forEach(function (el, i) {
        var r = el.getBoundingClientRect();
        var d = Math.abs((r.left + r.width / 2) - mid);
        if (d < bd) { bd = d; best = i; }
      });
      var e = eras[best] || {};
      read.innerHTML = "";
      append(read, [
        h("span", null, "卷至 ", h("b", { text: e.no || "" }), " · ", h("b", { text: e.name || "" })),
        h("span", null, " 跨度 ", h("b", { text: e.span || "" })),
        h("span", null, " 事件 ", h("b", { text: String((e.events || []).length) }))
      ]);
      eraEls.forEach(function (el, i) { el.classList.toggle("is-on", i === best); });
    }
    viewport.addEventListener("scroll", mark, { passive: true });

    var el = shell(b, h("div", { class: "scroll" },
      h("div", { class: "scroll__frame" },
        h("div", { class: "scroll__roller", "aria-hidden": "true" }),
        viewport,
        h("div", { class: "scroll__roller", "aria-hidden": "true" })
      ),
      h("div", { class: "scroll__foot" },
        read,
        h("span", { text: "横向拖动展开 ｜ 涡卷大小 = 纪元时长 ｜ 叶片 = 事件数 ｜ 红蕾 = 关键节点" })
      )
    ));
    // 读数先给第 0 栏兜底：__init 只在「所在小节已展开」时才会被调用，
    // 抽屉关着的时候没人调 mark()，读数区会一直空着。
    mark();
    el.__init = function () { requestAnimationFrame(mark); };
    el.__resize = function () { mark(); };
    return el;
  };

  /* ---------------- 命数轮 ----------------
     手工上色木刻风格的同心转盘：环宽 ∝ log 命数，外圈是同一条对数尺，
     指针转到哪读哪。这是文艺复兴「可转纸盘」（volvelle）的读法。

     为什么环宽取对数：命数从 10 到 1000 跨两个数量级，线性刻度会把
     「无相 10」压成一条看不见的线。取对数后「凡人 10 命数」那一环反而最宽
     （0.70 个数量级）——正好说明常规生命是最厚的那层底。

     转盘里不放任何文字：最窄的环只有 6–9px，罗马数字塞进去必然压线，
     而且窄环放不下就会跳号，读者会以为漏了一境。境界名单独成表。

     数据形状：
       { type:"rota", title, latin, plateNo, note,
         tiers:[{ no, name, value, latin, mech, form, note }] }（内→外，命数由高到低） */
  R.rota = function (b) {
    var tiers = b.tiers || [];
    var svg = window.Draw ? Draw.rota({ size: 380, tiers: tiers, seed: 5, value: tiers.length ? tiers[0].value : 10 }) : null;
    var meta = svg && svg.__meta;

    var dial = h("div", { class: "rota__dial", tabindex: "0", role: "slider",
      "aria-label": "命数指针", "aria-valuemin": "0", "aria-valuemax": "300" }, svg);
    var rows = [];
    var read = h("div", { class: "rota__read" });

    function paint(deg) {
      if (!meta) return;
      var st = meta.set(deg);
      var t = tiers[st.tier] || {};
      dial.setAttribute("aria-valuenow", String(Math.round(deg)));
      dial.setAttribute("aria-valuetext", Math.round(st.value) + " 命数 · " + (t.name || ""));
      rows.forEach(function (r, i) { r.classList.toggle("is-on", i === st.tier); });
      read.innerHTML = "";
      append(read, [
        h("dt", { text: "读数" }),
        h("dd", null, h("b", { text: String(Math.round(st.value)) }), " 命数 · ",
          h("b", { text: t.no || "" }), " ", t.name || ""),
        h("dt", { text: "机制" }),
        h("dd", { html: md(t.mech || "") }),
        h("dt", { text: "显相" }),
        h("dd", { html: md(t.form || "") })
      ]);
    }

    // 图例：罗马数字贴左、命数贴右，环宽占比条让「哪一环最厚」也读得出来
    var maxW = 1;
    tiers.forEach(function (t, i) {
      var w = i === 0 ? 1 : (Math.log(tiers[i - 1].value) - Math.log(t.value));
      if (w > maxW) maxW = w;
    });
    var legend = h("div", { class: "rota__legend" }, tiers.map(function (t, i) {
      var w = i === 0 ? 1 : (Math.log(tiers[i - 1].value) - Math.log(t.value));
      var row = h("button", { type: "button", class: "rota__row",
        style: { "--w": (w / maxW * 100).toFixed(1) + "%" } },
        h("i", { text: t.no || "" }),
        h("b", { text: t.name || "" }),
        h("span", { text: "~ " + t.value }),
        h("em")
      );
      row.addEventListener("click", function () { if (meta) paint(meta.degOf(t.value)); });
      rows.push(row);
      return row;
    }));

    if (meta) {
      function degFromEvent(ev) {
        var r = svg.getBoundingClientRect();
        var x = ev.clientX - (r.left + r.width / 2), y = ev.clientY - (r.top + r.height / 2);
        // 0° = 正上方，顺时针
        return (Math.atan2(x, -y) * 180) / Math.PI;
      }
      function norm(d) { return d < 0 ? d + 360 : d; }
      var dragging = false;
      dial.addEventListener("pointerdown", function (ev) {
        dragging = true; dial.classList.add("is-drag");
        try { dial.setPointerCapture(ev.pointerId); } catch (e) {}
        paint(Math.min(meta.sweep, norm(degFromEvent(ev))));
        ev.preventDefault();
      });
      dial.addEventListener("pointermove", function (ev) {
        if (!dragging) return;
        var d = norm(degFromEvent(ev));
        // 尺只扫过 300°，落在缺口里的角度钳到最近的一端
        paint(d > meta.sweep + (360 - meta.sweep) / 2 ? 0 : Math.min(meta.sweep, d));
      });
      var end = function () { dragging = false; dial.classList.remove("is-drag"); };
      dial.addEventListener("pointerup", end);
      dial.addEventListener("pointercancel", end);
      dial.addEventListener("keydown", function (ev) {
        var cur = parseFloat(dial.getAttribute("aria-valuenow") || "0");
        if (ev.key === "ArrowRight" || ev.key === "ArrowUp") { paint(Math.min(meta.sweep, cur + 6)); ev.preventDefault(); }
        else if (ev.key === "ArrowLeft" || ev.key === "ArrowDown") { paint(Math.max(0, cur - 6)); ev.preventDefault(); }
        else if (ev.key === "Home") { paint(0); ev.preventDefault(); }
        else if (ev.key === "End") { paint(meta.sweep); ev.preventDefault(); }
      });
      paint(meta.degOf(tiers[0].value));
    }

    return shell(b, h("div", { class: "rota" },
      h("div", { class: "rota__win codex__paper" },
        h("div", { class: "rota__head" },
          h("h5", { class: "rota__title" }, b.title || "", b.latin ? h("i", { text: b.latin }) : null),
          h("span", { class: "rota__pno", text: "ROTA " + (ROMAN[b.plateNo] || b.plateNo || "I") })
        ),
        h("div", { class: "rota__body" }, dial, legend),
        read
      ),
      h("div", { class: "rota__hint" },
        h("span", { text: "拖动指针或点图例 ｜ 环宽 ∝ log 命数 ｜ 最外环无色 = 无相（凡人无显相）" }),
        b.note ? h("span", { text: plain(b.note) }) : null
      )
    ));
  };

  /* 游沙城轨迹 */
  R.route = function (b) {
    var stops = b.items || [];
    var stage = h("div", { class: "route__stage" }, h("canvas", { "data-fx": "route" }));
    var out = h("output", { text: "" });
    var range = h("input", { type: "range", min: "0", max: "1000", value: "80", "aria-label": "轨迹位置" });
    var rows = stops.map(function (s, i) {
      return h("div", { class: "route__stop" },
        h("span", { class: "sn", text: String(i + 1).padStart(2, "0") }),
        h("div", null, h("b", { text: s.name + (s.season ? " · " + s.season : "") }), h("span", { html: md(s.note) }))
      );
    });
    var api = null;
    function mark(i) {
      rows.forEach(function (r, k) { r.classList.toggle("is-on", k === i); });
      var s = stops[i];
      if (s) out.textContent = s.season ? s.name + " · " + s.season : s.name;
    }
    range.addEventListener("input", function () {
      if (api) api.set(Number(range.value) / 1000);
      mark(Math.round((Number(range.value) / 1000) * stops.length) % Math.max(1, stops.length));
    });
    var el = shell(b, h("div", { class: "route" },
      h("div", null, stage, h("div", { class: "route__scrub" }, h("span", { class: "kicker", text: "轨迹" }), range, out)),
      h("div", null,
        h("div", { class: "route__stops" }, rows),
        h("ul", { class: "route__rules" }, (b.rules || []).map(function (t) { return h("li", { html: md(t) }); }))
      )
    ));
    el.__init = function () {
      api = FX.Route(stage.querySelector("canvas"), stops);
      api.onStop(function (i) {
        mark(i);
        if (document.activeElement !== range) range.value = String(Math.round((i / Math.max(1, stops.length)) * 1000));
      });
    };
    el.__resize = function () { if (api) api.redraw(); };
    return el;
  };

  /* 阿罗城汇牌 */
  R.ticker = function (b) {
    var pairs = (b.items || []).map(function (p) {
      return {
        city: p.city, pair: p.pair, base: Number(p.base) || 100,
        vol: Number(p.vol) || 0.1, rumor: p.rumor,
        price: Number(p.base) || 100, hist: []
      };
    });
    var log = h("div", { class: "ticker__log", text: "汇牌随风翻动。点「制造危机」看一次清算。" });
    var board = h("div", { class: "ticker__board" });
    var rows = pairs.map(function (p, i) {
      var rate = h("span", { class: "rate" });
      var chg = h("span", { class: "chg" });
      var cv = h("canvas");
      var row = h("div", { class: "ticker__row" },
        h("div", null, h("div", { class: "city", text: p.city }), h("div", { class: "pair", text: p.pair })),
        h("div", { class: "spark" }, cv),
        h("div", { class: "rumor", text: p.rumor || "" }),
        h("div", null, rate, chg)
      );
      row.addEventListener("click", function () {
        log.innerHTML = "<b>" + esc(p.city) + "</b> · " + esc(p.pair) + "：市面传闻「" + esc(p.rumor || "无") + "」。";
      });
      board.appendChild(row);
      return { row: row, rate: rate, chg: chg, cv: cv, p: p, i: i };
    });

    function paint() {
      rows.forEach(function (r) {
        var p = r.p;
        r.rate.textContent = p.price.toFixed(1);
        var d = ((p.price - p.base) / p.base) * 100;
        r.chg.textContent = (d >= 0 ? "+" : "") + d.toFixed(1) + "%";
        r.chg.className = "chg " + (d >= 0 ? "up" : "down");
        FX.spark(r.cv, p.hist, d >= 0);
      });
    }

    function step() {
      rows.forEach(function (r) {
        var p = r.p;
        var drift = (Math.random() - 0.5) * 2 * p.vol * 0.35;
        p.price = Math.max(1, p.price * (1 + drift));
        p.hist.push(p.price);
        if (p.hist.length > 34) p.hist.shift();
      });
      paint();
    }

    var btn = h("button", { type: "button", class: "ticker__btn" }, "制造危机");
    btn.addEventListener("click", function () {
      var r = rows[Math.floor(Math.random() * rows.length)];
      if (!r) return;
      r.p.price = Math.max(1, r.p.price * 0.58);
      r.p.hist.push(r.p.price);
      r.row.classList.add("is-crash");
      setTimeout(function () { r.row.classList.remove("is-crash"); }, 2600);
      log.innerHTML = "「投资人」出动：<b>" + esc(r.p.city) + "</b> 的 " + esc(r.p.pair) +
        " 汇率崩盘，违约组织被连夜拆分变卖。交易中心很快又恢复了车水马龙。";
      paint();
    });

    var el = shell(b, [
      h("div", { class: "ticker__head" },
        h("span", { class: "kicker", text: "涨 = 红 · 跌 = 绿（荒漠惯例）" }),
        btn
      ),
      board,
      log,
      h("ul", { class: "ticker__legend" }, (b.legend || []).map(function (t) { return h("li", { html: md(t) }); }))
    ]);

    var timer = 0;
    el.__init = function () {
      for (var i = 0; i < 24; i++) step();
      timer = setInterval(step, 1400);
      FX._timers = FX._timers || [];
      FX._timers.push(timer);
    };
    return el;
  };

  /* 人物档案 */
  /* ---------------- 人物立绘 ----------------
     立绘存在浏览器本地（Store.art，键名 rid:<人物id>），不上传服务器。
     没有立绘时显示浮雕质感的首字占位。 */
  function artKey(entry) { return "rid:" + entry.id; }

  function portrait(entry, cls, idx) {
    var src = Store.artOf(artKey(entry));
    var box = h("span", { class: cls + (src ? " has-img" : "") });
    if (src) {
      box.appendChild(h("img", { src: src, alt: entry.name + " 立绘", loading: "lazy" }));
    } else {
      box.appendChild(h("span", { class: cls + "__ph", text: (entry.name || "?").charAt(0) }));
      // 占位块也带编号：空位是「待补的档案」，不是一块纯色。
      if (idx != null) {
        box.appendChild(h("span", {
          class: cls + "__no",
          text: String(idx).padStart(2, "0")
        }));
      }
    }
    return box;
  }

  /* 上传/替换立绘：返回 { pick, drop } 两个接入点 */
  function portraitUploader(entry, onDone) {
    function pick() {
      var inp = h("input", { type: "file", accept: "image/*" });
      inp.addEventListener("change", function () {
        var f = inp.files && inp.files[0];
        if (!f) return;
        compress(f, function (dataUrl) {
          if (Store.setArt(artKey(entry), dataUrl)) {
            FX.toast("已更新立绘：" + entry.name);
            if (onDone) onDone();
          }
        });
      });
      inp.click();
    }
    function drop(e) {
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (!f) return;
      compress(f, function (dataUrl) {
        if (Store.setArt(artKey(entry), dataUrl)) {
          FX.toast("已更新立绘：" + entry.name);
          if (onDone) onDone();
        }
      });
    }
    return { pick: pick, drop: drop };
  }

  R.roster = function (b) {
    var all = Store.get().roster || [];
    var groups = (b.groups && b.groups.length) ? b.groups : ["核心人物", "北林区与学院", "主线与终战"];
    var q = "", g = "";
    var grid = h("div", { class: "roster__grid" });
    var count = h("span", { class: "roster__count" });
    var tabs = h("div", { class: "roster__tabs" });
    var input = h("input", { class: "roster__search", type: "search", placeholder: "检索姓名、定位、阵营……", "aria-label": "检索人物" });

    function drawTabs() {
      tabs.innerHTML = "";
      var list = ["全部"].concat(groups);
      list.forEach(function (name) {
        var btn = h("button", { type: "button", class: name === (g || "全部") ? "is-on" : "", text: name });
        btn.addEventListener("click", function () { g = name === "全部" ? "" : name; drawTabs(); draw(); });
        tabs.appendChild(btn);
      });
    }

    function draw() {
      var list = all.filter(function (e) {
        if (g && e.group !== g) return false;
        if (!q) return true;
        var hay = [e.name, e.role, e.level, e.group, e.source].concat(e.facts || []).join(" ").toLowerCase();
        return hay.indexOf(q) >= 0;
      });
      grid.innerHTML = "";
      if (!list.length) {
        grid.appendChild(h("div", { class: "roster__empty", text: "没有匹配的人物。" }));
      }
      list.forEach(function (e, i) {
        var card = h("button", { type: "button", class: "roster__card", "data-rid": e.id },
          portrait(e, "roster__art", i + 1),
          h("span", { class: "roster__info" },
            h("span", { class: "lv", text: e.level || e.group || "" }),
            h("span", { class: "nm", text: e.name }),
            h("span", { class: "rl", text: e.role || "" }),
            h("span", { class: "mt" },
              h("span", { text: e.group || "" }),
              h("span", { text: (e.facts || []).length + " 条事实" }),
              (e.todo || []).length ? h("span", { text: "待补 " + e.todo.length }) : null,
              Store.artOf(artKey(e)) ? h("span", { class: "has-art", text: "有立绘" }) : null
            )
          )
        );
        card.addEventListener("click", function () { App.openProfile(e.id); });
        grid.appendChild(card);
      });
      count.textContent = list.length + " / " + all.length;
    }

    input.addEventListener("input", function () { q = input.value.trim().toLowerCase(); draw(); });
    drawTabs();
    draw();

    var el = shell(b, h("div", { class: "roster" },
      h("div", { class: "roster__bar" }, tabs, input, count),
      grid
    ));
    return el;
  };

  /* 人物详情（抽屉内容） */
  function profile(entry) {
    var layers = [
      { k: "facts", label: "原文明确", desc: "可直接在材料中找到的事实" },
      { k: "induct", label: "跨材料归纳", desc: "不同文件合并后的有限整理" },
      { k: "polish", label: "润色建议", desc: "可选方案，均非既定设定" },
      { k: "todo", label: "待补／待确认", desc: "材料未提供或存在歧义" }
    ];
    var up = portraitUploader(entry, function () { App.openProfile(entry.id); });
    var hasArt = !!Store.artOf(artKey(entry));
    var art = h("div", {
      class: "profile__art" + (hasArt ? "" : " is-empty"), tabindex: "0", role: "button",
      "aria-label": "上传或替换 " + entry.name + " 的立绘",
      title: "点击或拖入图片，替换立绘"
    }, portrait(entry, "profile__art-box"),
      h("span", { class: "profile__art-hint", text: hasArt ? "替换立绘" : "＋ 立绘位 · 点击或拖入图片" })
    );
    art.addEventListener("click", up.pick);
    art.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); up.pick(); }
    });
    art.addEventListener("dragover", function (e) { e.preventDefault(); art.classList.add("is-drop"); });
    art.addEventListener("dragleave", function () { art.classList.remove("is-drop"); });
    art.addEventListener("drop", function (e) { e.preventDefault(); art.classList.remove("is-drop"); up.drop(e); });

    var root = h("div", { class: "profile" },
      h("div", { class: "profile__top" },
        art,
        h("div", { class: "profile__head" },
          h("div", { class: "profile__name", text: entry.name }),
          h("div", { class: "profile__meta" },
            h("span", { text: entry.group || "" }),
            h("span", { text: entry.level || "" }),
            entry.source ? h("span", { text: entry.source }) : null
          ),
          entry.role ? h("p", { class: "profile__role", html: md(entry.role) }) : null,
          Store.artOf(artKey(entry)) ? h("button", {
            type: "button", class: "profile__art-clear",
            onclick: function () { Store.clearArt(artKey(entry)); App.openProfile(entry.id); }
          }, "还原立绘") : null
        )
      )
    );
    layers.forEach(function (L) {
      var arr = entry[L.k] || [];
      if (!arr.length) return;
      root.appendChild(h("div", { class: "profile__layer", "data-layer": L.k },
        h("h4", null, L.label, h("small", { text: L.desc + " · " + arr.length + " 条" })),
        foldable(h("ul", null, arr.map(function (t) { return h("li", { html: md(t) }); })), {
          id: "f-" + entry.id + "-" + L.k, size: arr.length, threshold: 5, unit: " 条", h: "17rem",
          openText: "展开全部 " + arr.length + " 条", closeText: "收起", force: "auto"
        })
      ));
    });
    (entry.tables || []).forEach(function (tb) {
      root.appendChild(h("div", { class: "profile__layer", "data-layer": "table" },
        h("h4", null, "附表"),
        h("div", { class: "table-wrap" },
          h("table", null,
            h("thead", null, h("tr", null, tb.head.map(function (c) { return h("th", { html: md(c) }); }))),
            h("tbody", null, tb.rows.map(function (r) {
              return h("tr", null, r.map(function (c) { return h("td", { html: md(c) }); }));
            }))
          )
        )
      ));
    });
    return root;
  }

  /* 核心循环 */
  R.loop = function (b) {
    var steps = b.items || [];
    var active = 0;
    var NS = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 200 200");
    var ring = document.createElementNS(NS, "circle");
    ring.setAttribute("cx", 100); ring.setAttribute("cy", 100); ring.setAttribute("r", 78);
    ring.setAttribute("fill", "none");
    ring.setAttribute("stroke", "currentColor");
    ring.setAttribute("stroke-opacity", ".22");
    ring.setAttribute("stroke-width", "0.6");
    svg.appendChild(ring);
    var arc = document.createElementNS(NS, "circle");
    arc.setAttribute("cx", 100); arc.setAttribute("cy", 100); arc.setAttribute("r", 78);
    arc.setAttribute("fill", "none");
    arc.setAttribute("stroke", "var(--accent)");
    arc.setAttribute("stroke-width", "1.6");
    arc.setAttribute("stroke-linecap", "butt");
    arc.setAttribute("transform", "rotate(-90 100 100)");
    svg.appendChild(arc);

    var nodes = steps.map(function (s, i) {
      var a = (i / steps.length) * Math.PI * 2 - Math.PI / 2;
      var x = 100 + Math.cos(a) * 78, y = 100 + Math.sin(a) * 78;
      var g = document.createElementNS(NS, "g");
      g.setAttribute("class", "loop__node");
      g.setAttribute("transform", "translate(" + x.toFixed(2) + " " + y.toFixed(2) + ")");
      var c = document.createElementNS(NS, "circle");
      c.setAttribute("r", 8);
      c.setAttribute("fill", "var(--bg)");
      c.setAttribute("stroke", "var(--fg)");
      c.setAttribute("stroke-width", "0.8");
      var t = document.createElementNS(NS, "text");
      t.setAttribute("text-anchor", "middle");
      t.setAttribute("y", "3.2");
      t.setAttribute("fill", "var(--fg)");
      t.textContent = String(i + 1).padStart(2, "0");
      g.appendChild(c); g.appendChild(t);
      g.addEventListener("click", function () { set(i); });
      g.addEventListener("mouseenter", function () { set(i); });
      svg.appendChild(g);
      return g;
    });

    var detail = h("div", { class: "loop__detail" });
    function set(i) {
      active = (i + steps.length) % steps.length;
      nodes.forEach(function (n, k) {
        n.classList.toggle("is-on", k === active);
        n.querySelector("circle").setAttribute("fill", k === active ? "var(--accent)" : "var(--bg)");
        n.querySelector("text").setAttribute("fill", k === active ? "var(--paper)" : "var(--fg)");
      });
      var per = (1 / Math.max(1, steps.length)) * 2 * Math.PI * 78;
      arc.setAttribute("stroke-dasharray", per.toFixed(2) + " 999");
      arc.setAttribute("transform", "rotate(" + ((active / steps.length) * 360 - 90).toFixed(2) + " 100 100)");
      var s = steps[active] || {};
      detail.innerHTML = "";
      append(detail, [
        h("div", { class: "no", text: "环节 " + String(active + 1).padStart(2, "0") + " / " + String(steps.length).padStart(2, "0") }),
        h("h5", { text: s.t || "" }),
        h("p", { html: md(s.d) }),
        h("div", { class: "loop__nav" },
          h("button", { type: "button", "aria-label": "上一环节", onclick: function () { set(active - 1); } }, "←"),
          h("button", { type: "button", "aria-label": "下一环节", onclick: function () { set(active + 1); } }, "→")
        )
      ]);
    }
    set(0);

    var el = shell(b, h("div", { class: "loop" },
      h("div", { class: "loop__ring" }, svg),
      detail
    ));
    return el;
  };

  /* 双科技树 */
  R.dualtree = function (b) {
    var rows = (b.items || []).map(function (t) {
      return h("div", { class: "dualtree__row" },
        h("div", { class: "dualtree__tier" }, h("b", { text: t.name }), h("i")),
        h("div", { class: "dualtree__col dualtree__col--tech" }, (t.tech || []).map(function (x) { return h("span", { class: "chip", text: x }); })),
        h("div", { class: "dualtree__col dualtree__col--cross" }, h("div", { class: "dualtree__cross", html: md(t.cross) })),
        h("div", { class: "dualtree__col dualtree__col--dream" }, (t.dream || []).map(function (x) { return h("span", { class: "chip", text: x }); }))
      );
    });
    return shell(b, h("div", { class: "dualtree" },
      h("div", { class: "dualtree__head" },
        h("span", { text: "常规科技 · 沙铁／内燃／社会工程" }),
        h("span", { text: "双线交叉" }),
        h("span", { text: "梦相成长 · 修炼／相术／规则" })
      ),
      rows
    ));
  };

  /* 梦质化区间 */
  R.meter = function (b) {
    var bands = b.items || [];
    var track = h("div", { class: "meter__track" });
    var els = bands.map(function (bd, i) {
      var el = h("div", { class: "meter__band", "data-i": i, text: bd.range });
      track.appendChild(el);
      return el;
    });
    var range = h("input", { type: "range", min: "0", max: "100", value: "0", "aria-label": "梦质化程度" });
    var read = h("div", { class: "meter__read" });
    var sync = h("input", { type: "checkbox", checked: true, id: "meterSync" });
    function bandOf(v) {
      for (var i = 0; i < bands.length; i++) {
        if (v >= bands[i].from && v <= bands[i].to) return i;
      }
      return bands.length - 1;
    }
    function paint(v) {
      var i = bandOf(v);
      els.forEach(function (e, k) { e.classList.toggle("is-on", k === i); });
      var bd = bands[i] || {};
      read.innerHTML = "";
      append(read, [
        h("div", { class: "meter__val" }, String(v), h("small", { text: "%" })),
        h("div", { class: "meter__cell" }, h("dt", { text: "状态" }), h("div", { class: "meter__state", text: bd.name || "" })),
        h("div", { class: "meter__cell" },
          h("dt", { text: "收益" }), h("dd", { html: md(bd.gain) }),
          h("dt", { style: { marginTop: "0.6rem" }, text: "风险与反馈" }), h("dd", { html: md(bd.risk) })
        )
      ]);
    }
    range.addEventListener("input", function () {
      var v = Number(range.value);
      paint(v);
      if (sync.checked && window.App && App.setDream) App.setDream(v, true);
    });
    paint(0);
    return shell(b, h("div", { class: "meter" },
      track,
      h("div", { class: "meter__slider" }, range),
      read,
      h("label", { class: "meter__sync" }, sync, "同步到全站梦质化（右上角滑杆）")
    ));
  };

  /* 决策矩阵 */
  R.matrix = function (b) {
    var rows = b.items || [];
    var cur = "";
    var tabs = h("div", { class: "matrix__tabs" });
    var list = h("div");
    function badgeKey(s) {
      if (/拍板/.test(s)) return "拍板";
      if (/验证|校准|节点表/.test(s)) return "验证";
      if (/共识/.test(s)) return "共识";
      return "暂缓";
    }
    function draw() {
      tabs.innerHTML = "";
      ["全部", "拍板", "验证", "共识", "暂缓"].forEach(function (name) {
        var btn = h("button", { type: "button", class: (name === (cur || "全部")) ? "is-on" : "", text: name });
        btn.addEventListener("click", function () { cur = name === "全部" ? "" : name; draw(); });
        tabs.appendChild(btn);
      });
      list.innerHTML = "";
      rows.filter(function (r) { return !cur || badgeKey(r.s || "") === cur; }).forEach(function (r) {
        list.appendChild(h("div", { class: "matrix__row" },
          h("div", { class: "matrix__q", html: md(r.q) }),
          h("div", { class: "matrix__a", html: md(r.a) }),
          h("span", { class: "badge", "data-s": badgeKey(r.s || ""), text: r.s || "" })
        ));
      });
    }
    draw();
    return shell(b, h("div", { class: "matrix" }, tabs, list));
  };

  /* 画廊 */
  R.gallery = function (b) {
    var slots = b.items || [];
    var grid = h("div", { class: "gallery" });
    slots.forEach(function (slot, i) {
      var cv = h("canvas");
      var box = h("div", { class: "frame__box", "data-ratio": slot.ratio || "4:3", tabindex: "0", role: "button", "aria-label": "查看 " + (slot.title || "画框") }, cv);
      var mode = "oil";
      var frame = null;
      var src = null;
      var local = Store.artOf(slot.id);

      function boot() {
        var rect = box.getBoundingClientRect();
        FX.sizeCanvas(cv, rect.width || 480, rect.height || 320);
        frame = new FX.Frame(cv, { mode: "oil", seed: 11 + i * 7, tone: (slot.palette && hexToRgbSafe(slot.palette[1])) || [214, 178, 140] });
        var img = local || slot.image;
        if (img) {
          FX.loadImage(img).then(function (im) { src = im; frame.setSource(im); })
            .catch(function () {
              var ph = FX.placeholder(cv.width, cv.height, slot.palette, 5 + i);
              src = ph; frame.setSource(ph); frame.setMode("relief");
              mode = "relief";
            });
        } else {
          var ph2 = FX.placeholder(cv.width, cv.height, slot.palette, 5 + i);
          src = ph2; frame.setSource(ph2); frame.setMode("relief");
          mode = "relief";
          syncTools();
        }
      }

      var tools = h("div", { class: "frame__tools" });
      function syncTools() {
        tools.innerHTML = "";
        [["oil", "油画"], ["relief", "浮雕"], ["original", "原图"]].forEach(function (m) {
          var btn = h("button", { type: "button", class: mode === m[0] ? "is-on" : "", text: m[1] });
          btn.addEventListener("click", function (e) {
            e.stopPropagation();
            mode = m[0];
            if (frame) frame.setMode(mode);
            syncTools();
          });
          tools.appendChild(btn);
        });
        var up = h("button", { type: "button", text: "换图" });
        up.addEventListener("click", function (e) { e.stopPropagation(); pick(); });
        tools.appendChild(up);
        if (local) {
          var rm = h("button", { type: "button", text: "还原" });
          rm.addEventListener("click", function (e) { e.stopPropagation(); Store.clearArt(slot.id); });
          tools.appendChild(rm);
        }
      }

      function pick() {
        var inp = h("input", { type: "file", accept: "image/*" });
        inp.addEventListener("change", function () {
          var f = inp.files && inp.files[0];
          if (!f) return;
          compress(f, function (dataUrl) {
            if (Store.setArt(slot.id, dataUrl)) {
              FX.toast("已替换：" + (slot.title || "画框"));
            }
          });
        });
        inp.click();
      }

      box.addEventListener("click", function () { App.openLightbox(slot, src, mode); });
      box.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); App.openLightbox(slot, src, mode); }
      });
      box.addEventListener("dragover", function (e) { e.preventDefault(); box.style.outline = "2px solid var(--accent)"; });
      box.addEventListener("dragleave", function () { box.style.outline = ""; });
      box.addEventListener("drop", function (e) {
        e.preventDefault(); box.style.outline = "";
        var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (!f) return;
        compress(f, function (dataUrl) {
          if (Store.setArt(slot.id, dataUrl)) FX.toast("已替换：" + (slot.title || "画框"));
        });
      });

      syncTools();
      box.appendChild(h("span", { class: "frame__badge", text: slot.status || "预留位" }));

      var wide = slot.ratio === "16:9";
      var cap = h("figcaption", null,
        h("div", { class: "frame__meta" },
          h("span", { class: "frame__title", text: slot.title || "未命名" }),
          h("span", { class: "frame__no", text: String(i + 1).padStart(2, "0") })
        ),
        h("p", { class: "frame__cap", html: md(slot.caption) }),
        h("div", { class: "frame__sw" }, (slot.palette || []).map(function (c) {
          return h("i", { style: { background: c }, title: c });
        }))
      );
      // 工具条放在 figure 上（不是画框里）：桌面端绝对定位浮在画面右上角，
      // 手机端自动落到画面下方，不遮挡图片。
      var frameEl = h("figure", { class: "frame" + (wide ? " frame--wide" : "") }, box, tools, cap);
      grid.appendChild(frameEl);
      frameEl.__init = boot;
      frameEl.__resize = function () { if (src && frame) { frame.setSource(src); } };
    });
    var el = shell(b, grid);
    return el;
  };

  function hexToRgbSafe(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
    if (!m) return null;
    var n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  /* 压缩上传图片 */
  function compress(file, cb) {
    var reader = new FileReader();
    reader.onload = function () {
      var im = new Image();
      im.onload = function () {
        var max = 1500;
        var s = Math.min(1, max / Math.max(im.width, im.height));
        var cv = document.createElement("canvas");
        cv.width = Math.round(im.width * s);
        cv.height = Math.round(im.height * s);
        cv.getContext("2d").drawImage(im, 0, 0, cv.width, cv.height);
        cb(cv.toDataURL("image/jpeg", 0.82));
      };
      im.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  /* 色板 */
  R.palette = function (b) {
    var groups = (b.items || []).map(function (g) {
      var sw = h("div", { class: "palette-sw" });
      (g.colors || []).forEach(function (line) {
        var m = /^(.+?)\s+(#[0-9a-fA-F]{3,8})$/.exec(String(line).trim());
        if (!m) return;
        var btn = h("button", { type: "button", class: "swatch", title: "点击复制 " + m[2] },
          h("i", { style: { background: m[2] } }),
          h("b", { text: m[1] }),
          h("span", { text: m[2].toUpperCase() })
        );
        btn.addEventListener("click", function () {
          if (navigator.clipboard) navigator.clipboard.writeText(m[2]);
          FX.toast("已复制 " + m[2].toUpperCase());
        });
        sw.appendChild(btn);
      });
      return h("div", { class: "palette-group" }, h("h5", { text: g.name }), sw);
    });
    return shell(b, h("div", { class: "palette-groups" }, groups));
  };

  /* ---------------- 章节 ---------------- */
  function blockEl(b) {
    var fn = R[b.type];
    var el = fn ? fn(b) : R.prose({ type: "prose", title: b.title, body: ["（未支持的内容类型：" + b.type + "）"] });
    el.classList.add("rv");
    return el;
  }

  /* ---------------- 节：抽屉式折叠 ----------------
     内容多的时候 60 个节全部平铺，页面会长到八万像素。
     改成抽屉：折叠时只剩一行「编号 + 标题 + 块数」，点开才出内容。
     展开状态记在 localStorage，重新渲染（编辑后）不会被打回原形。 */
  var SEC_KEY = "xunmeng.secopen.v1";
  var openSecs = {};
  try { openSecs = JSON.parse(localStorage.getItem(SEC_KEY) || "{}") || {}; }
  catch (e) { openSecs = {}; }
  function saveSecs() {
    try { localStorage.setItem(SEC_KEY, JSON.stringify(openSecs)); }
    catch (e) { /* 无痕模式等：忽略 */ }
  }

  /* 画布类效果必须等元素有尺寸了才能初始化。
     折叠的节里画布宽高都是 0，初始化只会画出一片空白，
     所以留到节第一次展开时再初始化。 */
  function initSection(secEl) {
    secEl.querySelectorAll(".blk, .frame").forEach(function (el) {
      if (el.__init) {
        try { el.__init(); } catch (e) { console.error(e); }
        el.__init = null;
      } else if (el.__resize) {
        try { el.__resize(); } catch (e) {}
      }
    });
  }

  function setSecOpen(secEl, open, silent) {
    if (!secEl) return;
    var sid = secEl.getAttribute("data-sid");
    secEl.classList.toggle("is-open", !!open);
    var btn = secEl.querySelector(".sec__toggle");
    if (btn) btn.setAttribute("aria-expanded", open ? "true" : "false");
    if (open) openSecs[sid] = 1; else delete openSecs[sid];
    if (!silent) saveSecs();
    if (open) initSection(secEl);
    // 目录靠 getBoundingClientRect 量位置，折叠状态一变缓存就失效
    if (window.Toc && Toc.invalidate) Toc.invalidate();
  }

  function openSecById(id) {
    openSecs[id] = 1;
    saveSecs();
    var el = document.getElementById(id);
    if (el && el.classList.contains("sec")) setSecOpen(el, true, true);
  }

  function setChapterSecs(chapterEl, open) {
    if (!chapterEl) return;
    chapterEl.querySelectorAll(".sec").forEach(function (s) { setSecOpen(s, open, true); });
    saveSecs();
  }

  /* 跳转前调用：目标在折叠的节里就先展开，否则滚过去是一片空白 */
  function reveal(target) {
    var el = typeof target === "string" ? document.getElementById(target) : target;
    if (!el) return null;
    var sec = el.closest ? el.closest(".sec") : null;
    if (sec && !sec.classList.contains("is-open")) setSecOpen(sec, true);
    return el;
  }

  /* 滚到目标。跨两屏以上直接跳，短的才平滑滚：
     页面有两万多像素，平滑滚过去要飞两秒多，用户点目录是想「到那里」，
     不是想看页面飞一遍。 */
  function travelTo(node, block) {
    if (!node) return;
    var dist = Math.abs(node.getBoundingClientRect().top);
    node.scrollIntoView({
      behavior: dist > window.innerHeight * 2 ? "instant" : "smooth",
      block: block || "start"
    });
  }

  function sectionEl(sec) {
    var blocks = sec.blocks || [];
    var open = !!openSecs[sec.id];
    var el = h("section", { class: "sec" + (open ? " is-open" : ""), id: sec.id, "data-sid": sec.id },
      h("div", { class: "sec__head" },
        h("h3", { class: "sec__title" },
          h("button", {
            type: "button", class: "sec__toggle",
            "aria-expanded": open ? "true" : "false",
            "aria-controls": sec.id + "-body"
          },
            h("span", { class: "sec__no", text: sec.no || "" }),
            h("span", { class: "sec__title-t", html: md(sec.title || "") }),
            h("span", { class: "sec__tail" },
              h("span", { class: "sec__cnt", text: blocks.length + " 块" }),
              h("i", { class: "sec__ico", "aria-hidden": "true" })
            )
          )
        ),
        h("div", { class: "sec__ops" },
          h("button", { type: "button", "data-act": "sec-edit", "data-sid": sec.id }, "改标题"),
          h("button", { type: "button", "data-act": "sec-up", "data-sid": sec.id }, "↑"),
          h("button", { type: "button", "data-act": "sec-down", "data-sid": sec.id }, "↓"),
          h("button", { type: "button", "data-act": "sec-del", "data-sid": sec.id, class: "del" }, "删节")
        )
      ),
      h("div", { class: "sec__body", id: sec.id + "-body" },
        blocks.map(blockEl),
        h("button", { type: "button", class: "add-btn", "data-act": "add-block", "data-sid": sec.id }, "＋ 新增内容块")
      )
    );
    el.querySelector(".sec__toggle").addEventListener("click", function () {
      setSecOpen(el, !el.classList.contains("is-open"));
    });
    return el;
  }

  /* ---------------- 章节头的代码绘制 ----------------
     两样东西都由该章节的真实数据推出来，不是随手调的装饰参数：
       · 等高线  线数 = 内容块数 ÷ 6（下限 4），种子 = 章节 id → 密与疏就是内容量
       · 标尺    刻度数 = 节数，挂在原来那条分隔线下面 → 一眼看出本章几节
     两者都只用 1px 发丝线 + 墨色透明度，不引入新颜色。 */
  function chapterTally(ch) {
    var secs = ch.sections || [];
    var blocks = secs.reduce(function (a, s) { return a + (s.blocks || []).length; }, 0);
    return secs.length + " 节 · " + blocks + " 块";
  }

  function chapterArt(ch) {
    if (!window.Draw) return null;
    var secs = ch.sections || [];
    var blocks = secs.reduce(function (a, s) { return a + (s.blocks || []).length; }, 0);
    // 下限 4：再少就只剩几个孤岛，看着像脏点不像地形。
    // 上限 10：12 条以上线条会挤成一片灰，反而盖过右上角的留白。
    var lines = Math.max(4, Math.min(10, Math.round(blocks / 6)));
    return [
      h("div", { class: "chapter__topo", "aria-hidden": "true" },
        Draw.contour({
          w: 640, h: 360, cols: 56, rows: 32,
          lines: lines,
          seed: Draw.hash(ch.id || ch.no || "x")
        })),
      h("div", { class: "chapter__ruler", "aria-hidden": "true" },
        Draw.ruler({ w: 1200, h: 15, ticks: Math.max(1, secs.length), current: -1 }))
    ];
  }

  function chapterEl(ch) {
    var el = h("article", {
      class: "chapter", id: ch.id, "data-cid": ch.id,
      "data-theme": ch.theme || themeOf(ch.id)
    },
      h("header", { class: "chapter__head" },
        chapterArt(ch),
        h("div", { class: "chapter__no", text: ch.no || "" }),
        h("div", { class: "chapter__meta" },
          h("span", { class: "kicker", text: ch.kicker || "" }),
          h("h2", { class: "chapter__title", text: ch.title || "" }),
          ch.subtitle ? h("p", { class: "chapter__sub", text: ch.subtitle }) : null,
          ch.lead ? foldable(h("p", { class: "chapter__lead", html: md(ch.lead) }), {
            id: "f-lead-" + ch.id, size: ch.lead.length, threshold: 90, h: "5.6em",
            openText: "展开导语", closeText: "收起导语", force: ch.fold
          }) : null,
          ch.source ? h("div", { class: "chapter__src", text: "来源：" + ch.source }) : null,
          h("div", { class: "sec__ctrl" },
            h("span", { class: "sec__ctrl__n", text: chapterTally(ch) }),
            h("button", { type: "button", "data-act": "sec-open-all", "data-cid": ch.id }, "全部展开"),
            h("button", { type: "button", "data-act": "sec-close-all", "data-cid": ch.id }, "全部收起")
          ),
          h("div", { class: "chap__ops" },
            h("button", { type: "button", "data-act": "chap-edit", "data-cid": ch.id }, "改章节"),
            h("button", { type: "button", "data-act": "chap-up", "data-cid": ch.id }, "↑"),
            h("button", { type: "button", "data-act": "chap-down", "data-cid": ch.id }, "↓"),
            h("button", { type: "button", "data-act": "add-sec", "data-cid": ch.id }, "＋ 新增节"),
            h("button", { type: "button", "data-act": "chap-del", "data-cid": ch.id, class: "del" }, "删章节")
          )
        )
      ),
      h("div", { class: "chapter__body" }, (ch.sections || []).map(sectionEl))
    );
    if (ch.id === "archive") {
      var body = el.querySelector(".chapter__body");
      body.appendChild(archivePanel());
    }
    return el;
  }

  function themeOf(id) {
    if (id === "geo" || id === "art") return "ink";
    if (id === "desert") return "sand";
    return "paper";
  }

  /* ---------------- 档案室面板 ---------------- */
  function archivePanel() {
    var s = Store.get();
    var q = "", type = "";
    var listEl = h("div", { class: "arch__list" });
    var stats = h("span", { class: "arch__stats" });
    var search = h("input", { type: "search", placeholder: "过滤条目……", "aria-label": "过滤条目" });
    var sel = h("select", { "aria-label": "按类型过滤" },
      h("option", { value: "" }, "全部类型"),
      Schema.types().map(function (t) { return h("option", { value: t }, Schema.label(t)); })
    );

    function count() {
      var nb = 0, ns = 0;
      s.chapters.forEach(function (c) {
        ns += (c.sections || []).length;
        (c.sections || []).forEach(function (sec) { nb += (sec.blocks || []).length; });
      });
      stats.textContent = s.chapters.length + " 章 · " + ns + " 节 · " + nb + " 块 · " + (s.roster || []).length + " 人物 · v" + (s.rev || 1);
    }

    function preview(b) {
      if (b.title) return b.title;
      if (b.text) return plain(b.text);
      if (b.body && b.body[0]) return plain(b.body[0]);
      if (b.items && b.items[0]) return plain((b.items[0].t || "") + " " + (b.items[0].d || b.items[0].name || b.items[0].q || ""));
      if (b.head) return b.head.join(" / ");
      return "（空）";
    }

    function draw() {
      listEl.innerHTML = "";
      s.chapters.forEach(function (ch) {
        var rows = [];
        (ch.sections || []).forEach(function (sec) {
          (sec.blocks || []).forEach(function (b) {
            var hay = (preview(b) + " " + (b.kicker || "") + " " + (b.note || "")).toLowerCase();
            if (type && b.type !== type) return;
            if (q && hay.indexOf(q) < 0) return;
            rows.push({ sec: sec, b: b });
          });
        });
        if (!rows.length) return;
        var chap = h("div", { class: "arch__chap" },
          h("h4", null, h("span", { class: "num", text: ch.no || "" }), ch.title,
            h("span", { class: "cnt", text: rows.length + " 条" }))
        );
        var curSec = null, secEl = null;
        rows.forEach(function (r) {
          if (r.sec !== curSec) {
            curSec = r.sec;
            secEl = h("div", { class: "arch__sec" }, h("h5", null,
              curSec.no ? h("span", { class: "no", text: curSec.no }) : null,
              h("span", { text: curSec.title || "引言" })
            ));
            chap.appendChild(secEl);
          }
          secEl.appendChild(h("div", { class: "arch__item" },
            h("span", { class: "ty", text: Schema.label(r.b.type) }),
            h("span", { class: "tx", html: "<b>" + esc(preview(r.b)) + "</b>" + (r.b.dreamOnly ? " · 仅梦质化" : "") }),
            h("span", { class: "ops" },
              h("button", { type: "button", "data-act": "jump", "data-bid": r.b.id }, "定位"),
              h("button", { type: "button", "data-act": "edit", "data-bid": r.b.id }, "改"),
              h("button", { type: "button", "data-act": "up", "data-bid": r.b.id }, "↑"),
              h("button", { type: "button", "data-act": "down", "data-bid": r.b.id }, "↓"),
              h("button", { type: "button", "data-act": "del", "data-bid": r.b.id, class: "del" }, "删")
            )
          ));
        });
        listEl.appendChild(chap);
      });
      if (!listEl.children.length) listEl.appendChild(h("p", { class: "roster__empty", text: "没有匹配的条目。" }));
    }

    search.addEventListener("input", function () { q = search.value.trim().toLowerCase(); draw(); });
    sel.addEventListener("change", function () { type = sel.value; draw(); });

    var ARCH_KEY = "xunmeng.archopen.v1";
    var open = false;
    try { open = localStorage.getItem(ARCH_KEY) === "1"; } catch (e) { /* 无痕模式 */ }

    var toggle = h("button", {
      type: "button", class: "arch__btn arch__btn--toggle",
      "aria-expanded": open ? "true" : "false"
    }, open ? "收起条目" : "展开条目");

    var panel = h("div", { class: "arch" + (open ? " is-open" : ""), id: "archivePanel" },
      // 档案柜格子底纹：索引区配网格，语义正好对得上。
      // 透明度由 CSS 压到「暗示结构存在」，不与条目文字抢对比。
      window.Draw ? h("div", { class: "arch__grid", "aria-hidden": "true" },
        Draw.grid({ w: 640, h: 400, cell: 40, opacity: 0.07, arm: 4 })) : null,
      h("div", { class: "arch__bar" },
        // 全部条目平铺出来有一万四千米高，默认收起；工具栏留着，随时能用
        toggle,
        h("button", { type: "button", class: "arch__btn", "data-act": "export-js" }, "导出 data.js"),
        h("button", { type: "button", class: "arch__btn", "data-act": "export-js-art", title: "把上传过的美术与立绘一并内嵌，方便打包发给别人" }, "导出 data.js（含图片）"),
        h("button", { type: "button", class: "arch__btn", "data-act": "export-json" }, "导出 JSON 备份"),
        h("button", { type: "button", class: "arch__btn", "data-act": "import" }, "导入"),
        h("button", { type: "button", class: "arch__btn", "data-act": "add-chapter" }, "＋ 新增章节"),
        h("button", { type: "button", class: "arch__btn arch__btn--danger", "data-act": "reset" }, "恢复原稿"),
        stats
      ),
      h("div", { class: "arch__filter" }, search, sel),
      listEl
    );
    toggle.addEventListener("click", function () {
      open = !open;
      panel.classList.toggle("is-open", open);
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
      toggle.textContent = open ? "收起条目" : "展开条目";
      try { localStorage.setItem(ARCH_KEY, open ? "1" : "0"); } catch (e) { /* 无痕模式 */ }
    });
    count();
    draw();
    panel.__redraw = function () { s = Store.get(); count(); draw(); };
    return panel;
  }

  /* ---------------- 整页 ---------------- */
  function chapters(root) {
    var s = Store.get();
    root.innerHTML = "";
    s.chapters.forEach(function (ch) { root.appendChild(chapterEl(ch)); });
  }

  function nav(root) {
    var s = Store.get();
    root.innerHTML = "";
    s.chapters.forEach(function (ch) {
      root.appendChild(h("a", { href: "#" + ch.id, "data-cid": ch.id },
        h("span", { class: "num", text: ch.no || "" }),
        h("span", { text: ch.title })
      ));
    });
  }

  function footer(root) {
    var s = Store.get();
    var m = s.meta || {};
    root.innerHTML = "";
    append(root, [
      h("div", { class: "footer__grid" },
        h("div", null,
          h("div", { class: "footer__title", text: (m.title || "") + " · " + (m.subtitle || "") }),
          h("p", { class: "footer__sub", text: m.tagline || "" })
        ),
        h("div", null,
          h("h3", { text: "章节" }),
          h("ul", null, s.chapters.map(function (c) {
            return h("li", null, h("a", { href: "#" + c.id, text: (c.no ? c.no + " · " : "") + c.title }));
          }))
        ),
        h("div", null,
          h("h3", { text: "归档" }),
          h("ul", null,
            h("li", { text: "版本：" + (m.edition || "") }),
            h("li", { text: "更新：" + (m.updated || "") }),
            h("li", null, h("a", { href: "#archive", text: "进入档案室 →" }))
          )
        )
      ),
      h("div", { class: "footer__bottom" },
        h("span", { text: "设定归档站 · 本地编辑 · 可导出固化" }),
        h("span", { text: "数据源：" + (Store.hasLocal() ? "浏览器本地存档" : (s.source === "snapshot" ? "data/snapshot.js" : "data/content.js")) })
      )
    ]);
  }

  function hero() {
    var m = Store.get().meta || {};
    var hero = m.hero || {};
    function set(id, v) { var el = document.getElementById(id); if (el) el.textContent = v || ""; }
    set("heroKicker", hero.kicker);
    set("heroLatin", m.latin);
    set("heroEdition", m.edition);
    set("heroTitle", m.title);
    set("heroSub", m.subtitle);
    set("heroTagline", m.tagline);
    var lead = document.getElementById("heroLead");
    if (lead) lead.innerHTML = md(hero.lead);
    var stats = document.getElementById("heroStats");
    if (stats) {
      stats.innerHTML = "";
      (hero.stats || []).forEach(function (s) {
        stats.appendChild(h("div", null, h("dt", { text: s.k }), h("dd", null, s.v, h("small", { text: s.u || "" }))));
      });
    }
    var cta = document.getElementById("heroCta");
    if (cta) {
      cta.innerHTML = "";
      (hero.cta || []).forEach(function (c) {
        cta.appendChild(h("a", { href: c.href, text: c.label }));
      });
    }
  }

  /* 初始化所有画布类效果（DOM 插入后调用） */
  function initEffects(root) {
    (root || document).querySelectorAll(".blk, .frame").forEach(function (el) {
      // 折叠的节里画布宽高都是 0，此刻初始化只会画出一片空白。
      // 留到节第一次展开时由 initSection 初始化。
      if (el.__init && !el.closest(".sec:not(.is-open)")) {
        try { el.__init(); } catch (e) { console.error(e); }
        el.__init = null;
      }
    });
    FX.observe(root);
  }

  function resizeEffects() {
    document.querySelectorAll(".blk, .frame").forEach(function (el) {
      if (el.__resize) { try { el.__resize(); } catch (e) {} }
    });
  }

  return {
    h: h, md: md, esc: esc, plain: plain,
    blockEl: blockEl, sectionEl: sectionEl, chapterEl: chapterEl,
    chapters: chapters, nav: nav, footer: footer, hero: hero,
    profile: profile, archivePanel: archivePanel,
    initEffects: initEffects, resizeEffects: resizeEffects,
    setSecOpen: setSecOpen, openSecById: openSecById,
    setChapterSecs: setChapterSecs, reveal: reveal, travelTo: travelTo,
    compress: compress
  };
})();

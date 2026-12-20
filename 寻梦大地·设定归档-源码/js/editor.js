/* ============================================================
   Editor — 档案室：增删改调
   表单由 Schema 驱动；所有操作最终落到 Store.commit
   ============================================================ */
window.Editor = (function () {
  "use strict";

  var h = Render.h;

  /* ---------------- 表单基元 ---------------- */
  function row(label, control, hint) {
    return h("div", { class: "form__row" }, h("label", { text: label }), control, hint ? h("div", { class: "form__hint", text: hint }) : null);
  }

  function parseLines(t) {
    return String(t || "").split("\n").map(function (s) { return s.trim(); }).filter(Boolean);
  }
  function parseParas(t) {
    return String(t || "").split(/\n\s*\n/).map(function (s) { return s.trim(); }).filter(Boolean);
  }
  function parseTable(t) {
    return String(t || "").split("\n").map(function (line) {
      return line.split("|").map(function (c) { return c.trim(); });
    }).filter(function (r) { return r.length && r.some(Boolean); });
  }
  function tableToText(arr) {
    return (arr || []).map(function (r) { return (r || []).join(" | "); }).join("\n");
  }

  function field(f, obj, ctx) {
    var v = obj[f.k];
    var el;
    switch (f.t) {
      case "text":
        el = h("input", { type: "text", value: v == null ? "" : v });
        el.addEventListener("input", function () { obj[f.k] = el.value; });
        break;
      case "number":
        el = h("input", { type: "number", value: v == null ? 0 : v, step: "any" });
        el.addEventListener("input", function () { obj[f.k] = Number(el.value); });
        break;
      case "textarea":
        el = h("textarea", { rows: "4" });
        el.value = v == null ? "" : v;
        el.addEventListener("input", function () { obj[f.k] = el.value; });
        break;
      case "paras":
        el = h("textarea", { rows: "7" });
        el.value = (v || []).join("\n\n");
        el.addEventListener("input", function () { obj[f.k] = parseParas(el.value); });
        break;
      case "lines":
        el = h("textarea", { rows: "5" });
        el.value = (v || []).join("\n");
        el.addEventListener("input", function () { obj[f.k] = parseLines(el.value); });
        break;
      case "table":
        el = h("textarea", { rows: "6" });
        el.value = tableToText(v);
        el.addEventListener("input", function () { obj[f.k] = parseTable(el.value); });
        break;
      case "check":
        el = h("input", { type: "checkbox" });
        el.checked = !!v;
        el.addEventListener("change", function () {
          obj[f.k] = el.checked;
          if (ctx && ctx.onChange) ctx.onChange(f.k, el.checked);
        });
        break;
      case "select":
        el = h("select", null, (f.options || []).map(function (o) {
          return h("option", { value: o[0], selected: String(v) === String(o[0]) }, o[1]);
        }));
        el.addEventListener("change", function () {
          var raw = el.value;
          obj[f.k] = isNaN(Number(raw)) ? raw : Number(raw);
        });
        break;
      case "image":
        el = h("div", null,
          h("input", { type: "text", value: v == null ? "" : v, placeholder: "assets/art/xxx.webp" }),
          h("button", { type: "button", class: "form__add", style: { marginTop: "0.4rem" } }, "从本地选择图片（存入浏览器）")
        );
        var inp = el.querySelector("input");
        inp.addEventListener("input", function () { obj[f.k] = inp.value; });
        el.querySelector("button").addEventListener("click", function () {
          var fi = h("input", { type: "file", accept: "image/*" });
          fi.addEventListener("change", function () {
            var file = fi.files && fi.files[0];
            if (!file) return;
            Render.compress(file, function (dataUrl) {
              if (!obj.id) obj.id = Store.uid("art");
              if (Store.setArt(obj.id, dataUrl)) {
                FX.toast("图片已存入浏览器，画框会立即更新。");
                if (ctx && ctx.onArt) ctx.onArt();
              }
            });
          });
          fi.click();
        });
        break;
      case "items":
        el = itemsField(f, obj);
        break;
      default:
        el = h("input", { type: "text", value: v == null ? "" : v });
        el.addEventListener("input", function () { obj[f.k] = el.value; });
    }
    var wrap = row(f.label || f.k, el, f.hint);
    if (f.showIf) {
      wrap.setAttribute("data-showif", f.showIf);
      wrap.hidden = !obj[f.showIf];
    }
    return wrap;
  }

  function itemsField(f, obj) {
    if (!Array.isArray(obj[f.k])) obj[f.k] = [];
    var list = h("div", { class: "form__items" });

    function redraw() {
      list.innerHTML = "";
      obj[f.k].forEach(function (it, i) {
        if (!it) it = obj[f.k][i] = {};
        var body = h("div", null, (f.sub || []).map(function (sf) {
          return field(sf, it, { onArt: function () { App.rerender(); } });
        }));
        list.appendChild(h("div", { class: "form__item" },
          h("div", { class: "form__item-head" },
            h("b", { text: f.label + " " + String(i + 1).padStart(2, "0") }),
            h("span", { class: "ops" },
              h("button", { type: "button", title: "上移", onclick: function () { swap(i, i - 1); } }, "↑"),
              h("button", { type: "button", title: "下移", onclick: function () { swap(i, i + 1); } }, "↓"),
              h("button", { type: "button", title: "删除", onclick: function () { obj[f.k].splice(i, 1); redraw(); } }, "删")
            )
          ),
          body
        ));
      });
      list.appendChild(h("button", {
        type: "button", class: "form__add",
        onclick: function () {
          var blank = {};
          (f.sub || []).forEach(function (sf) { blank[sf.k] = sf.t === "check" ? false : sf.t === "number" ? 0 : (sf.t === "lines" || sf.t === "paras" || sf.t === "table") ? [] : ""; });
          obj[f.k].push(blank);
          redraw();
        }
      }, "＋ 添加" + f.label));
    }
    function swap(a, b) {
      var arr = obj[f.k];
      if (b < 0 || b >= arr.length) return;
      var t = arr[a]; arr[a] = arr[b]; arr[b] = t;
      redraw();
    }
    redraw();
    return list;
  }

  function buildForm(fields, draft, ctx) {
    var form = h("div", { class: "form" });
    fields.forEach(function (f) { form.appendChild(field(f, draft, ctx)); });
    // showIf 联动
    function sync() {
      form.querySelectorAll("[data-showif]").forEach(function (el) {
        var key = el.getAttribute("data-showif");
        el.hidden = !draft[key];
      });
    }
    form.addEventListener("change", sync);
    form.addEventListener("input", sync);
    sync();
    return form;
  }

  /* ---------------- 块编辑 ---------------- */
  function openBlock(bid) {
    var hit = Store.findBlock(bid);
    if (!hit) return;
    var draft = JSON.parse(JSON.stringify(hit.block));
    var typeSel = h("select", null, Schema.types().map(function (t) {
      return h("option", { value: t, selected: t === draft.type }, Schema.label(t));
    }));

    var body = h("div");
    function rebuild() {
      body.innerHTML = "";
      body.appendChild(buildForm(Schema.fields(draft.type), draft));
    }
    typeSel.addEventListener("change", function () {
      var nb = Schema.blank(typeSel.value);
      ["id", "kicker", "title", "note", "dreamOnly", "dreamMin"].forEach(function (k) {
        if (draft[k] != null) nb[k] = draft[k];
      });
      draft = nb;
      rebuild();
    });
    rebuild();

    var foot = h("div", { class: "form__foot" },
      h("button", { type: "button", class: "btn btn--ghost", onclick: function () { App.closeDrawer(); } }, "取消"),
      h("button", { type: "button", class: "btn btn--primary", onclick: save }, "保存")
    );

    function save() {
      Store.commit(function () {
        var cur = Store.findBlock(bid);
        if (!cur) return;
        cur.section.blocks[cur.index] = draft;
      }, "edit");
      App.closeDrawer();
      FX.toast("已保存");
    }

    App.drawer("编辑内容块 · " + Schema.label(draft.type), h("div", null,
      row("类型", typeSel, "换类型会保留标题、眉题与说明"),
      body,
      foot
    ));
  }

  /* ---------------- 新增块 ---------------- */
  function addBlock(sid) {
    var grid = h("div", { class: "palette-groups" });
    Schema.types().forEach(function (t) {
      var b = h("button", { type: "button", class: "arch__btn", style: { textAlign: "left", padding: "0.7rem 0.9rem" } }, Schema.label(t));
      b.addEventListener("click", function () {
        var blk = Schema.blank(t);
        Store.commit(function () {
          var sec = Store.findSection(sid);
          if (!sec) return;
          sec.section.blocks.push(blk);
        }, "add");
        Render.openSecById(sid);   // 目标节可能是收起的，先拉开
        openBlock(blk.id);
      });
      grid.appendChild(b);
    });
    App.drawer("新增内容块", h("div", null,
      h("p", { class: "form__hint", style: { marginBottom: "1rem" } }, "选择一种版式。创建后可以随时改类型。"),
      grid
    ));
  }

  /* ---------------- 节 / 章 ---------------- */
  function openSection(sid) {
    var hit = Store.findSection(sid);
    if (!hit) return;
    var draft = JSON.parse(JSON.stringify(hit.section));
    var fields = [
      { k: "no", t: "text", label: "编号" },
      { k: "title", t: "text", label: "节标题" }
    ];
    App.drawer("编辑节", h("div", null,
      buildForm(fields, draft),
      h("div", { class: "form__foot" },
        h("button", { type: "button", class: "btn btn--ghost", onclick: function () { App.closeDrawer(); } }, "取消"),
        h("button", { type: "button", class: "btn btn--primary", onclick: function () {
          Store.commit(function () {
            var cur = Store.findSection(sid);
            if (!cur) return;
            cur.section.no = draft.no;
            cur.section.title = draft.title;
          }, "edit");
          App.closeDrawer();
        } }, "保存")
      )
    ));
  }

  function addSection(cid) {
    var sec = { id: Store.uid("s"), no: "", title: "新的一节", blocks: [] };
    Store.commit(function () {
      var c = Store.findChapter(cid);
      if (!c) return;
      sec.no = String((c.chapter.sections || []).length + 1).padStart(2, "0");
      c.chapter.sections.push(sec);
    }, "add");
    Render.openSecById(sec.id);   // 新建的节默认是收起的，先拉开才能看见
    openSection(sec.id);
  }

  function openChapter(cid) {
    var hit = Store.findChapter(cid);
    if (!hit) return;
    var draft = JSON.parse(JSON.stringify(hit.chapter));
    var fields = [
      { k: "no", t: "text", label: "编号" },
      { k: "title", t: "text", label: "标题" },
      { k: "subtitle", t: "text", label: "副标题" },
      { k: "kicker", t: "text", label: "眉题" },
      { k: "lead", t: "textarea", label: "导语" },
      {
        k: "fold", t: "select", label: "导语折叠",
        options: [["auto", "自动（导语长时收起）"], ["always", "总是收起"], ["never", "不折叠"]]
      },
      { k: "source", t: "text", label: "来源" },
      { k: "theme", t: "select", label: "底色", options: [["paper", "纸白"], ["sand", "沙色"], ["ink", "墨黑"]] }
    ];
    App.drawer("编辑章节", h("div", null,
      buildForm(fields, draft),
      h("div", { class: "form__foot" },
        h("button", { type: "button", class: "btn btn--ghost", onclick: function () { App.closeDrawer(); } }, "取消"),
        h("button", { type: "button", class: "btn btn--primary", onclick: function () {
          Store.commit(function () {
            var cur = Store.findChapter(cid);
            if (!cur) return;
            ["no", "title", "subtitle", "kicker", "lead", "fold", "source", "theme"].forEach(function (k) {
              cur.chapter[k] = draft[k];
            });
          }, "edit");
          App.closeDrawer();
        } }, "保存")
      )
    ));
  }

  function addChapter() {
    var ch = {
      id: Store.uid("ch"),
      no: String(Store.get().chapters.length).padStart(2, "0"),
      title: "新章节",
      subtitle: "",
      kicker: "",
      lead: "",
      source: "手工策展",
      theme: "paper",
      sections: [{ id: Store.uid("s"), no: "01", title: "新的一节", blocks: [] }]
    };
    Store.commit(function (s) { s.chapters.push(ch); }, "add");
    openChapter(ch.id);
    setTimeout(function () {
      Render.travelTo(document.getElementById(ch.id), "start");
    }, 120);
  }

  /* ---------------- 增删改调 ---------------- */
  function move(arr, i, j) {
    if (j < 0 || j >= arr.length) return false;
    var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    return true;
  }

  function actBlock(bid, act) {
    if (act === "edit") return openBlock(bid);
    if (act === "jump") return App.jump(bid);
    var ok = true;
    Store.commit(function () {
      var hit = Store.findBlock(bid);
      if (!hit) { ok = false; return; }
      var arr = hit.section.blocks;
      if (act === "up") ok = move(arr, hit.index, hit.index - 1);
      else if (act === "down") ok = move(arr, hit.index, hit.index + 1);
      else if (act === "dup") {
        var copy = JSON.parse(JSON.stringify(hit.block));
        copy.id = Store.uid("b");
        if (copy.title) copy.title = copy.title + "（副本）";
        arr.splice(hit.index + 1, 0, copy);
      } else if (act === "del") {
        if (!confirm("删除这个内容块？可以在「档案室」里用「恢复原稿」找回。")) { ok = false; return; }
        arr.splice(hit.index, 1);
      }
    }, "edit");
    if (!ok && act !== "del") FX.toast("已经到头了");
  }

  function actSection(sid, act) {
    if (act === "sec-edit") return openSection(sid);
    Store.commit(function () {
      var hit = Store.findSection(sid);
      if (!hit) return;
      var arr = hit.chapter.sections;
      if (act === "sec-up") move(arr, hit.index, hit.index - 1);
      else if (act === "sec-down") move(arr, hit.index, hit.index + 1);
      else if (act === "sec-del") {
        if (!confirm("删除整节（含其中所有内容块）？")) return;
        arr.splice(hit.index, 1);
      }
    }, "edit");
  }

  function actChapter(cid, act) {
    if (act === "chap-edit") return openChapter(cid);
    if (act === "add-sec") return addSection(cid);
    Store.commit(function (s) {
      var hit = Store.findChapter(cid);
      if (!hit) return;
      if (act === "chap-up") move(s.chapters, hit.index, hit.index - 1);
      else if (act === "chap-down") move(s.chapters, hit.index, hit.index + 1);
      else if (act === "chap-del") {
        if (!confirm("删除整章「" + hit.chapter.title + "」？")) return;
        s.chapters.splice(hit.index, 1);
      }
    }, "edit");
  }

  /* ---------------- 导入导出 ---------------- */
  function download(name, text, mime) {
    var blob = new Blob([text], { type: mime || "text/plain;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = h("a", { href: url, download: name });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  function doExportJS(withArt) {
    download("snapshot.js", Store.exportJS(withArt), "text/javascript;charset=utf-8");
    FX.toast(withArt
      ? "已导出含图片的 snapshot.js：放进 data/ 目录后重新运行 node tools/bundle.mjs，别人就能看到你传过的图。"
      : "已导出 snapshot.js：把它放进 data/ 目录覆盖同名文件即可固化。");
  }

  function doExportJSON() {
    download("xunmeng-archive.json", Store.exportJSON(), "application/json;charset=utf-8");
    FX.toast("已导出 JSON 备份。");
  }

  function doImport() {
    var fi = h("input", { type: "file", accept: ".json,.js,application/json,text/javascript" });
    fi.addEventListener("change", function () {
      var f = fi.files && fi.files[0];
      if (!f) return;
      var rd = new FileReader();
      rd.onload = function () {
        try {
          Store.importText(String(rd.result));
          FX.toast("导入完成。");
        } catch (e) {
          FX.toast("导入失败：" + e.message);
        }
      };
      rd.readAsText(f);
    });
    fi.click();
  }

  function doReset() {
    if (!confirm("恢复到原稿（data/ 目录里的内容）？浏览器里的所有修改都会丢失。")) return;
    Store.reset();
    FX.toast("已恢复原稿。");
  }

  /* ---------------- 事件委托 ---------------- */
  function onClick(e) {
    var t = e.target.closest("[data-act]");
    if (!t) return;
    var act = t.getAttribute("data-act");
    var bid = t.getAttribute("data-bid");
    var sid = t.getAttribute("data-sid");
    var cid = t.getAttribute("data-cid");

    if (bid && ["edit", "up", "down", "dup", "del", "jump"].indexOf(act) >= 0) return actBlock(bid, act);
    if (sid && act === "add-block") return addBlock(sid);
    if (sid && act.indexOf("sec-") === 0) return actSection(sid, act);
    if (cid && (act === "sec-open-all" || act === "sec-close-all")) {
      return Render.setChapterSecs(document.getElementById(cid), act === "sec-open-all");
    }
    if (cid && act === "add-sec") return actChapter(cid, act);
    if (cid && act.indexOf("chap-") === 0) return actChapter(cid, act);
    if (act === "add-chapter") return addChapter();
    if (act === "export-js") return doExportJS(false);
    if (act === "export-js-art") return doExportJS(true);
    if (act === "export-json") return doExportJSON();
    if (act === "import") return doImport();
    if (act === "reset") return doReset();
  }

  return { onClick: onClick, openBlock: openBlock, addBlock: addBlock, openChapter: openChapter, addChapter: addChapter };
})();

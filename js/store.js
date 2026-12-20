/* ============================================================
   Store — 内容状态与本地归档
   数据优先级：data/snapshot.js（导出的固化版本）
              > localStorage（浏览器里的编辑结果）
              > data/content.js + roster.js + curated.js（原稿）
   ============================================================ */
window.Store = (function () {
  "use strict";

  var KEY = "xunmeng.archive.v1";
  var ART_KEY = "xunmeng.art.v1";
  var listeners = [];
  var state = null;

  /* ---------- 工具 ---------- */
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function uid(prefix) {
    return (prefix || "id") + "-" + Date.now().toString(36) + "-" +
      Math.random().toString(36).slice(2, 6);
  }

  /* ---------- 从原稿构建 ---------- */
  function buildFromFiles() {
    var chapters = clone(window.ARCHIVE_CHAPTERS || []);
    var roster = clone(window.ARCHIVE_ROSTER || []);
    var meta = clone(window.ARCHIVE_META || {});
    var curated = window.ARCHIVE_CURATED || { rules: [], chapters: [] };

    (curated.rules || []).forEach(function (rule) {
      try { applyRule(chapters, rule); }
      catch (e) { console.warn("[curated] 规则失败", rule, e); }
    });
    (curated.chapters || []).forEach(function (c) { chapters.push(clone(c)); });

    return {
      meta: meta,
      chapters: chapters,
      roster: roster,
      rev: 1,
      source: "files"
    };
  }

  function eachBlock(chapters, fn) {
    chapters.forEach(function (ch) {
      (ch.sections || []).forEach(function (sec) {
        (sec.blocks || []).forEach(function (b, i) { fn(b, sec, ch, i); });
      });
    });
  }

  function findBlock(chapters, id) {
    var hit = null;
    eachBlock(chapters, function (b, sec, ch, i) {
      if (b.id === id) hit = { block: b, section: sec, chapter: ch, index: i };
    });
    return hit;
  }

  function findSection(chapters, id) {
    for (var i = 0; i < chapters.length; i++) {
      var secs = chapters[i].sections || [];
      for (var j = 0; j < secs.length; j++) {
        if (secs[j].id === id) return { section: secs[j], chapter: chapters[i], index: j };
      }
    }
    return null;
  }

  function applyRule(chapters, rule) {
    if (rule.mode === "drop") {
      // 把若干块从原稿里摘掉：给「同一段内容换一种呈现」用。
      // 比 replace 干净——replace 只能一块换一块，一个组件吃掉六块时得写六条规则。
      (rule.targets || []).forEach(function (id) {
        var hit = findBlock(chapters, id);
        if (!hit) { console.warn("[curated] 找不到要摘掉的块", id); return; }
        hit.section.blocks.splice(hit.index, 1);
      });
      return;
    }
    if (rule.mode === "replace") {
      var hit = findBlock(chapters, rule.target);
      if (!hit) { console.warn("[curated] 找不到块", rule.target); return; }
      hit.section.blocks[hit.index] = clone(rule.block);
      return;
    }
    if (rule.mode === "flag") {
      var h2 = findBlock(chapters, rule.target);
      if (!h2) { console.warn("[curated] 找不到块", rule.target); return; }
      Object.assign(h2.block, rule.set || {});
      return;
    }
    if (rule.mode === "insert") {
      var blk = clone(rule.block);
      if (rule.after) {
        var h3 = findBlock(chapters, rule.after);
        if (h3) { h3.section.blocks.splice(h3.index + 1, 0, blk); return; }
        console.warn("[curated] 找不到锚点块", rule.after);
      }
      var s = findSection(chapters, rule.at);
      if (!s) { console.warn("[curated] 找不到节", rule.at); return; }
      if (rule.position === "start") s.section.blocks.unshift(blk);
      else s.section.blocks.push(blk);
    }
  }

  /* ---------- 归一化 ---------- */
  function normalize(s) {
    if (!s || !s.chapters) return s;
    s.roster = s.roster || [];
    s.meta = s.meta || {};
    s.art = s.art || {};
    eachBlock(s.chapters, function (b) {
      if (b.dreamOnly && b.dreamMin == null) b.dreamMin = 31;
      if (b.dreamMin != null) b.dreamMin = levelOf(b.dreamMin);
      if (!b.id) b.id = uid("b");
    });
    s.chapters.forEach(function (ch) {
      if (!ch.id) ch.id = uid("ch");
      (ch.sections || []).forEach(function (sec) {
        if (!sec.id) sec.id = uid("s");
      });
    });
    s.roster.forEach(function (r) { if (!r.id) r.id = uid("r"); });
    return s;
  }

  function levelOf(v) {
    var n = Number(v);
    if (isNaN(n)) return 1;
    if (n <= 3) return n;              // 已经是层级
    if (n <= 30) return 0;
    if (n <= 70) return 1;
    if (n <= 99) return 2;
    return 3;
  }

  /* ---------- 读写 ---------- */
  function loadArt() {
    try {
      var raw = localStorage.getItem(ART_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (e) { return {}; }
  }

  function init() {
    var snap = window.ARCHIVE_SNAPSHOT;
    if (snap && snap.chapters) {
      state = normalize(clone(snap));
      state.source = "snapshot";
    } else {
      state = normalize(buildFromFiles());
    }
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) {
        var saved = JSON.parse(raw);
        if (saved && saved.chapters) {
          state = normalize(saved);
          state.source = "local";
        }
      }
    } catch (e) { console.warn("[store] 读取本地存档失败", e); }
    // 图片：快照里带的作为底图，浏览器本地传过的优先
    var fromSnap = (snap && snap.art) || {};
    var fromLocal = loadArt();
    state.art = {};
    Object.keys(fromSnap).forEach(function (k) { state.art[k] = fromSnap[k]; });
    Object.keys(fromLocal).forEach(function (k) { state.art[k] = fromLocal[k]; });
    return state;
  }

  function save() {
    try {
      var copy = clone(state);
      delete copy.art;
      localStorage.setItem(KEY, JSON.stringify(copy));
      return true;
    } catch (e) {
      console.error("[store] 保存失败", e);
      if (window.toast) window.toast("保存失败：浏览器本地存储已满或被禁用");
      return false;
    }
  }

  function saveArt() {
    try {
      localStorage.setItem(ART_KEY, JSON.stringify(state.art || {}));
      return true;
    } catch (e) {
      console.error("[store] 美术资源保存失败", e);
      if (window.toast) window.toast("图片太大，浏览器本地存储放不下了。可以先删除几张旧图。");
      return false;
    }
  }

  function notify(reason) {
    listeners.forEach(function (fn) { try { fn(state, reason); } catch (e) { console.error(e); } });
  }

  /* ---------- 公开接口 ---------- */
  var api = {
    init: init,
    get: function () { return state || (state = init()); },
    uid: uid,
    levelOf: levelOf,
    subscribe: function (fn) { listeners.push(fn); },
    commit: function (mutator, reason, silent) {
      mutator(state);
      state.rev = (state.rev || 1) + 1;
      state.source = "local"; // 一旦有改动，数据源即变为浏览器本地存档
      save();
      if (!silent) notify(reason || "edit");
    },
    refresh: function (reason) { notify(reason || "refresh"); },

    findBlock: function (id) { return findBlock(state.chapters, id); },
    findSection: function (id) { return findSection(state.chapters, id); },
    findChapter: function (id) {
      for (var i = 0; i < state.chapters.length; i++) {
        if (state.chapters[i].id === id) return { chapter: state.chapters[i], index: i };
      }
      return null;
    },
    findRoster: function (id) {
      for (var i = 0; i < state.roster.length; i++) {
        if (state.roster[i].id === id) return { entry: state.roster[i], index: i };
      }
      return null;
    },

    /* 美术位 */
    setArt: function (slotId, dataUrl) {
      state.art = state.art || {};
      state.art[slotId] = dataUrl;
      if (!saveArt()) { delete state.art[slotId]; return false; }
      notify("art");
      return true;
    },
    clearArt: function (slotId) {
      if (state.art) delete state.art[slotId];
      saveArt();
      notify("art");
    },
    artOf: function (slotId) { return (state.art || {})[slotId] || null; },

    /* 导入导出 */
    exportJSON: function () {
      var copy = clone(state);
      return JSON.stringify(copy, null, 1);
    },
    exportJS: function (withArt) {
      var copy = clone(state);
      if (!withArt) delete copy.art;
      var note = withArt
        ? "   含美术与立绘（图片以 data URI 内嵌，体积较大）。放进 data/ 目录后，重新运行 node tools/bundle.mjs 即可把图片一起打包给别人。\n"
        : "   由网页「档案室」导出。把它保存为 data/snapshot.js 即可固化。\n";
      return "/* 寻梦大地 · 设定归档快照\n" + note +
        "   导出时间：" + new Date().toISOString() + " */\n" +
        "window.ARCHIVE_SNAPSHOT = " + JSON.stringify(copy, null, 1) + ";\n";
    },
    importText: function (text) {
      var data = null;
      var t = text.trim();
      if (t.charAt(0) === "{") {
        data = JSON.parse(t);
      } else {
        var m = t.match(/ARCHIVE_SNAPSHOT\s*=\s*([\s\S]*?);\s*$/);
        if (!m) throw new Error("无法识别的文件格式");
        data = JSON.parse(m[1]);
      }
      if (!data || !data.chapters) throw new Error("文件里没有章节数据");
      state = normalize(data);
      state.source = "local";
      save();
      saveArt();
      notify("import");
      return state;
    },
    reset: function () {
      try { localStorage.removeItem(KEY); localStorage.removeItem(ART_KEY); } catch (e) {}
      state = normalize(buildFromFiles());
      state.art = {};
      notify("reset");
      return state;
    },
    hasLocal: function () { return state && state.source === "local"; }
  };

  return api;
})();

/* ============================================================
   Schema — 内容块字段定义（驱动档案室的表单）
   新增一种内容块时：在这里加一条，渲染器与编辑器都会自动支持。
   ============================================================ */
window.Schema = (function () {
  "use strict";

  var DREAM = [
    [0, "始终可见"],
    [1, "异感态 · 31% 以上"],
    [2, "坠梦临界 · 71% 以上"],
    [3, "彻底梦质化 · 100%"]
  ];

  var COMMON = [
    { k: "kicker", t: "text", label: "眉题（可空）" },
    { k: "title", t: "text", label: "标题" }
  ];

  var DREAM_FIELDS = [
    { k: "dreamOnly", t: "check", label: "仅梦质化可见（隐藏设定）" },
    {
      k: "dreamMin", t: "select", label: "显形阈值",
      options: DREAM, showIf: "dreamOnly"
    }
  ];

  /* 折叠：自动 = 内容超过阈值时默认收起 */
  var FOLD = {
    k: "fold", t: "select", label: "折叠",
    options: [["auto", "自动（内容长时收起）"], ["always", "总是收起"], ["never", "不折叠"]]
  };

  function item(label, sub) {
    return { k: "items", t: "items", label: label, sub: sub };
  }

  var T = {
    prose: {
      label: "正文",
      fields: COMMON.concat([
        { k: "body", t: "paras", label: "段落（空行分段）" }
      ], DREAM_FIELDS, [FOLD])
    },
    list: {
      label: "列表",
      fields: COMMON.concat([
        { k: "ordered", t: "check", label: "使用编号" },
        item("条目", [
          { k: "t", t: "text", label: "小标题（可空）" },
          { k: "d", t: "textarea", label: "正文（换行会保留）" }
        ])
      ], DREAM_FIELDS, [FOLD])
    },
    check: {
      label: "清单",
      fields: COMMON.concat([
        item("条目", [
          { k: "t", t: "text", label: "小标题（可空）" },
          { k: "d", t: "textarea", label: "正文" },
          { k: "done", t: "check", label: "已完成" }
        ])
      ], DREAM_FIELDS, [FOLD])
    },
    table: {
      label: "表格",
      fields: COMMON.concat([
        { k: "head", t: "table", label: "表头（用 | 分隔）" },
        { k: "rows", t: "table", label: "数据行（每行一行，单元格用 | 分隔）" },
        { k: "note", t: "text", label: "表下注（可空）" }
      ], DREAM_FIELDS, [FOLD])
    },
    quote: {
      label: "引文",
      fields: [
        { k: "kicker", t: "text", label: "眉题（可空）" },
        { k: "title", t: "text", label: "标题（可空）" },
        { k: "text", t: "textarea", label: "引文正文" },
        { k: "source", t: "text", label: "出处（可空）" }
      ].concat(DREAM_FIELDS, [FOLD])
    },
    ladder: {
      label: "五相法刻度尺",
      fields: COMMON.concat([
        { k: "note", t: "textarea", label: "说明" },
        { k: "unit", t: "text", label: "命数单位名" },
        item("境界", [
          { k: "name", t: "text", label: "境界名" },
          { k: "en", t: "text", label: "拉丁名" },
          { k: "metaphor", t: "text", label: "核心机制隐喻" },
          { k: "manifest", t: "textarea", label: "外在显相形态" },
          { k: "fate", t: "text", label: "参考基础命数" },
          { k: "power", t: "text", label: "战力刻度" },
          { k: "figures", t: "text", label: "典型代表人物" },
          { k: "body", t: "textarea", label: "说明" }
        ])
      ])
    },
    globe: {
      label: "扁球体舆图",
      fields: COMMON.concat([
        { k: "note", t: "textarea", label: "说明" },
        { k: "projectionNote", t: "text", label: "测绘注记" },
        item("地点", [
          { k: "name", t: "text", label: "名称" },
          {
            k: "kind", t: "select", label: "类型",
            options: [["main", "主大陆"], ["outer", "外域"], ["edge", "正背交界"], ["back", "大地背面"], ["beyond", "界外"]]
          },
          { k: "face", t: "select", label: "所在面", options: [["front", "正面"], ["back", "背面"], ["beyond", "界外"]] },
          { k: "lon", t: "number", label: "经度（-180~180）" },
          { k: "lat", t: "number", label: "纬度（-90~90）" },
          { k: "tag", t: "text", label: "一句话标签" },
          { k: "summary", t: "textarea", label: "摘要" },
          { k: "body", t: "textarea", label: "详情" }
        ])
      ])
    },
    plate: {
      label: "标本图版",
      fields: COMMON.concat([
        { k: "latin", t: "text", label: "拉丁副题" },
        { k: "plateNo", t: "text", label: "图版号（罗马数字）" },
        { k: "active", t: "number", label: "默认放中心的标本序号（从 0 起）" },
        { k: "note", t: "textarea", label: "说明" },
        {
          k: "items", t: "items", label: "标本",
          sub: [
            { k: "no", t: "text", label: "编号" },
            { k: "name", t: "text", label: "名称" },
            { k: "latin", t: "text", label: "学名" },
            { k: "body", t: "textarea", label: "说明" },
            { k: "empty", t: "check", label: "未载位次（只画虚线圈）" }
          ]
        }
      ])
    },
    scroll: {
      label: "编年卷轴",
      fields: COMMON.concat([
        { k: "latin", t: "text", label: "拉丁副题" },
        { k: "note", t: "textarea", label: "卷首引言" },
        { k: "colophon", t: "textarea", label: "跋" },
        { k: "seal", t: "text", label: "印文（\n 分行）" },
        {
          k: "eras", t: "items", label: "纪元",
          sub: [
            { k: "no", t: "text", label: "罗马数字" },
            { k: "name", t: "text", label: "纪元名（朱砂 rubric）" },
            { k: "span", t: "text", label: "年代跨度" },
            { k: "years", t: "number", label: "时长（年）—— 决定涡卷大小" },
            { k: "key", t: "check", label: "关键节点（开一朵朱砂花蕾）" },
            { k: "lead", t: "textarea", label: "引言" },
            {
              k: "events", t: "items", label: "事件",
              sub: [
                { k: "y", t: "text", label: "年份" },
                { k: "t", t: "text", label: "事件名" },
                { k: "d", t: "textarea", label: "说明" }
              ]
            }
          ]
        }
      ])
    },
    rota: {
      label: "命数轮",
      fields: COMMON.concat([
        { k: "latin", t: "text", label: "拉丁副题" },
        { k: "plateNo", t: "text", label: "盘号（罗马数字）" },
        { k: "note", t: "textarea", label: "说明" },
        {
          k: "tiers", t: "items", label: "境界（内→外，命数由高到低）",
          sub: [
            { k: "no", t: "text", label: "罗马数字" },
            { k: "name", t: "text", label: "境界名" },
            { k: "value", t: "number", label: "命数（环宽 ∝ log 差）" },
            {
              k: "tint", t: "select", label: "套色",
              options: [["gold", "泥金"], ["green", "铜绿"], ["blue", "褪色蓝"], ["red", "朱砂"], ["", "不上色"]]
            },
            { k: "mech", t: "text", label: "机制隐喻" },
            { k: "form", t: "textarea", label: "外在显相形态" }
          ]
        }
      ])
    },
    fold: {
      label: "相力折叠",
      fields: COMMON.concat([
        { k: "body", t: "textarea", label: "说明" },
        { k: "hint", t: "textarea", label: "提示" },
        item("状态", [
          { k: "k", t: "text", label: "状态名" },
          { k: "d", t: "textarea", label: "描述" }
        ])
      ])
    },
    route: {
      label: "移动城市轨迹",
      fields: COMMON.concat([
        { k: "note", t: "textarea", label: "说明" },
        { k: "rules", t: "lines", label: "规则（每行一条）" },
        item("站点", [
          { k: "name", t: "text", label: "地名" },
          { k: "season", t: "text", label: "季节" },
          { k: "note", t: "textarea", label: "说明" }
        ])
      ])
    },
    ticker: {
      label: "汇牌沙盘",
      fields: COMMON.concat([
        { k: "note", t: "textarea", label: "说明" },
        { k: "legend", t: "lines", label: "图例（每行一条）" },
        item("货币对", [
          { k: "city", t: "text", label: "城邦" },
          { k: "pair", t: "text", label: "货币名" },
          { k: "base", t: "number", label: "基准价" },
          { k: "vol", t: "number", label: "波动率（0~1）" },
          { k: "rumor", t: "text", label: "市面传闻" }
        ])
      ])
    },
    roster: {
      label: "人物档案",
      fields: COMMON.concat([
        { k: "note", t: "textarea", label: "说明" },
        { k: "groups", t: "lines", label: "分组（每行一个）" }
      ])
    },
    loop: {
      label: "循环图",
      fields: COMMON.concat([
        item("环节", [
          { k: "t", t: "text", label: "环节名" },
          { k: "d", t: "textarea", label: "说明" }
        ])
      ])
    },
    dualtree: {
      label: "双科技树",
      fields: COMMON.concat([
        { k: "note", t: "textarea", label: "说明" },
        item("阶段", [
          { k: "name", t: "text", label: "阶段名" },
          { k: "tech", t: "lines", label: "常规科技（每行一个）" },
          { k: "dream", t: "lines", label: "梦相成长（每行一个）" },
          { k: "cross", t: "textarea", label: "双线交叉" }
        ])
      ])
    },
    meter: {
      label: "风险区间",
      fields: COMMON.concat([
        { k: "note", t: "textarea", label: "说明" },
        item("区间", [
          { k: "range", t: "text", label: "区间文字" },
          { k: "from", t: "number", label: "起（%）" },
          { k: "to", t: "number", label: "止（%）" },
          { k: "name", t: "text", label: "状态名" },
          { k: "gain", t: "textarea", label: "收益" },
          { k: "risk", t: "textarea", label: "风险与反馈" }
        ])
      ])
    },
    matrix: {
      label: "决策矩阵",
      fields: COMMON.concat([
        item("问题", [
          { k: "q", t: "text", label: "问题" },
          { k: "a", t: "textarea", label: "推荐方案" },
          {
            k: "s", t: "select", label: "状态",
            options: [["拍板", "推荐拍板"], ["验证", "待验证"], ["共识", "延续共识"], ["暂缓", "暂缓"]]
          }
        ])
      ])
    },
    gallery: {
      label: "画廊",
      fields: COMMON.concat([
        { k: "note", t: "textarea", label: "说明" },
        item("画框", [
          { k: "title", t: "text", label: "标题" },
          { k: "caption", t: "textarea", label: "说明" },
          { k: "ratio", t: "select", label: "画幅", options: [["16:9", "16:9"], ["4:3", "4:3"], ["1:1", "1:1"], ["3:4", "3:4"]] },
          { k: "image", t: "image", label: "图片地址（可空，拖入图片可上传）" },
          { k: "palette", t: "lines", label: "占位色板（每行一个 #HEX）" },
          { k: "status", t: "text", label: "状态标注" }
        ])
      ])
    },
    palette: {
      label: "色板",
      fields: COMMON.concat([
        item("分组", [
          { k: "name", t: "text", label: "分组名" },
          { k: "colors", t: "lines", label: "颜色（每行：名称 #HEX）" }
        ])
      ])
    }
  };

  /* 新建块时的默认值 */
  function blank(type) {
    var b = { id: Store.uid("b"), type: type, title: "", kicker: "" };
    switch (type) {
      case "prose": b.body = [""]; break;
      case "list": b.items = [{ t: "", d: "" }]; break;
      case "check": b.items = [{ t: "", d: "", done: false }]; break;
      case "table": b.head = ["列一", "列二"]; b.rows = [["", ""]]; break;
      case "quote": b.text = ""; break;
      case "loop": b.items = [{ t: "", d: "" }]; break;
      case "dualtree": b.items = [{ name: "", tech: [], dream: [], cross: "" }]; break;
      case "meter": b.items = [{ range: "", from: 0, to: 30, name: "", gain: "", risk: "" }]; break;
      case "matrix": b.items = [{ q: "", a: "", s: "验证" }]; break;
      case "gallery": b.items = [{ title: "", caption: "", ratio: "4:3", image: "", palette: [], status: "预留位" }]; break;
      case "palette": b.items = [{ name: "", colors: [] }]; break;
      case "route": b.items = [{ name: "", season: "", note: "" }]; b.rules = []; break;
      case "ticker": b.items = [{ city: "", pair: "", base: 100, vol: 0.1, rumor: "" }]; b.legend = []; break;
      case "ladder": b.items = [{ name: "", en: "", metaphor: "", manifest: "", fate: "", power: "", figures: "", body: "" }]; break;
      case "globe": b.items = [{ name: "", kind: "main", face: "front", lon: 0, lat: 0, tag: "", summary: "", body: "" }]; break;
      case "fold": b.items = [{ k: "", d: "" }]; break;
      case "plate": b.items = [{ no: "01", name: "", latin: "", body: "" }]; break;
      case "scroll": b.eras = [{ no: "I", name: "", span: "", years: 100, events: [{ y: "", t: "", d: "" }] }]; break;
      case "rota": b.tiers = [{ no: "I", name: "", value: 10, tint: "", mech: "", form: "" }]; break;
      case "roster": b.groups = []; break;
    }
    return b;
  }

  function label(type) { return (T[type] && T[type].label) || type; }
  function fields(type) { return (T[type] && T[type].fields) || []; }
  function types() { return Object.keys(T); }

  return { types: types, fields: fields, label: label, blank: blank, DREAM: DREAM };
})();

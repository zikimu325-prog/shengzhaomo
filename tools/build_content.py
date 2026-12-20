# -*- coding: utf-8 -*-
"""
把桌面上的设定原稿（Markdown / Word 提取文本）结构化为站点内容数据。

输入：
  C:\\Users\\Donkiuli\\Desktop\\1.1.1.md      核心力量体系（上）
  C:\\Users\\Donkiuli\\Desktop\\1.1.2.md      核心力量体系（下）
  C:\\Users\\Donkiuli\\Desktop\\1..2.2.md     学院城设定全案
  C:\\Users\\Donkiuli\\Desktop\\1.2.0.md      地理格局与势力分布
  C:\\Users\\Donkiuli\\Desktop\\1.2.3.md      生朝漠设定全案
  _extract/outline.txt                      独立游戏设计大纲（Word 提取）
  _extract/chars.txt                        人物设定整理（Word 提取）

输出：
  data/content.js   window.ARCHIVE_CHAPTERS
  data/roster.js    window.ARCHIVE_ROSTER
  _build/index.txt  块 ID 索引（供 curated.js 引用）

用法： python tools/build_content.py
"""
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DESKTOP = r"C:\Users\Donkiuli\Desktop"
EXTRACT = os.path.join(ROOT, "_extract")


# ---------------------------------------------------------------- 文本清洗
def clean_inline(s):
    """把原稿里的 LaTeX 记号转成纯文本，保留 **粗体** / *斜体* 标记。"""
    s = s.replace("\\sim", "~").replace("\\%", "%").replace("\\times", "×")
    s = s.replace("\\rightarrow", "→").replace("\\ldots", "…")
    s = re.sub(r"\\text\{([^}]*)\}", r"\1", s)
    s = re.sub(r"\\mathrm\{([^}]*)\}", r"\1", s)
    s = re.sub(r"\$([^$]{0,60})\$", r"\1", s)
    s = s.replace("$", "")
    s = s.replace("\\", "")
    s = re.sub(r"\s+", " ", s).strip()
    return s


def split_kv(text):
    """'**标题**：正文' / '*提出者*：正文' / '身份：正文' -> (标题, 正文)"""
    t = clean_inline(text)
    m = re.match(r"^\*\*(.+?)\*\*\s*[：:]\s*(.*)$", t)
    if m:
        return m.group(1).strip(), m.group(2).strip()
    m = re.match(r"^\*(.+?)\*\s*[：:]\s*(.*)$", t)
    if m:
        return m.group(1).strip(), m.group(2).strip()
    # 首行是独立的粗体短句 -> 当作条目标题
    m = re.match(r"^\*\*(.{2,40}?)\*\*\s*(?:\n|$)(.*)$", t, re.S)
    if m:
        return m.group(1).strip(), m.group(2).strip()
    m = re.match(r"^([^：:，。、]{1,12})\s*[：:]\s*(.+)$", t)
    if m:
        return m.group(1).strip(), m.group(2).strip()
    return "", t


# ---------------------------------------------------------------- 通用解析器
class Builder:
    """把线性文本流解析成 section -> block 结构。"""

    def __init__(self, top_level=1):
        self.sections = []
        self.cur = None
        self.block = None          # 当前 prose block
        self.para = []
        self.items = None
        self.ordered = False
        self.table = None
        self.quote = []
        self.top_level = top_level  # 标题层级 <= top_level 视为「节」

    # --- 收尾
    def flush_para(self):
        if self.para:
            text = clean_inline(" ".join(self.para))
            if text:
                self.ensure_block().setdefault("body", []).append(text)
            self.para = []

    def flush_list(self):
        if self.items:
            self.ensure_section()["blocks"].append(
                {"type": "list", "ordered": self.ordered, "items": self.items}
            )
            self.items = None

    def flush_table(self):
        if self.table:
            rows = self.table
            head = rows[0] if rows else []
            body = rows[1:]
            self.ensure_section()["blocks"].append(
                {"type": "table", "head": head, "rows": body}
            )
            self.table = None

    def flush_quote(self):
        if self.quote:
            text = clean_inline(" ".join(self.quote))
            self.ensure_section()["blocks"].append({"type": "quote", "text": text})
            self.quote = []

    def flush_all(self):
        self.flush_para()
        self.flush_list()
        self.flush_table()
        self.flush_quote()

    # --- 结构
    def ensure_section(self):
        if self.cur is None:
            self.cur = {"title": "", "blocks": []}
            self.sections.append(self.cur)
        return self.cur

    def ensure_block(self):
        self.ensure_section()
        if self.block is None:
            self.block = {"type": "prose", "title": "", "body": []}
            self.cur["blocks"].append(self.block)
        return self.block

    def new_section(self, title):
        self.flush_all()
        self.block = None
        self.cur = {"title": clean_inline(title), "blocks": []}
        self.sections.append(self.cur)

    def new_block(self, title, kicker=""):
        self.flush_all()
        self.block = {
            "type": "prose",
            "title": clean_inline(title),
            "kicker": kicker,
            "body": [],
        }
        self.ensure_section()["blocks"].append(self.block)

    # --- 输入
    def heading(self, level, text):
        if level <= self.top_level:
            self.new_section(text)
        else:
            self.new_block(text)

    def line(self, raw):
        s = raw.rstrip()
        if not s.strip():
            self.flush_para()
            return
        if re.match(r"^\s*(-{3,}|\*{3,}|_{3,})\s*$", s):
            self.flush_para()
            return
        m = re.match(r"^(#{1,4})\s+(.*)$", s)
        if m:
            self.heading(len(m.group(1)), m.group(2))
            return
        if s.lstrip().startswith("|"):
            self.flush_para()
            self.flush_list()
            cells = [clean_inline(c) for c in s.strip().strip("|").split("|")]
            if all(re.match(r"^:?-{2,}:?$", c) for c in cells if c):
                return
            if self.table is None:
                self.table = []
            self.table.append(cells)
            return
        if s.lstrip().startswith(">"):
            self.flush_para()
            self.flush_list()
            self.flush_table()
            self.quote.append(re.sub(r"^\s*>\s?", "", s))
            return
        m = re.match(r"^(\s*)([\*\-\+]|\d+[.)])\s+(.*)$", s)
        if m:
            self.flush_para()
            self.flush_table()
            self.flush_quote()
            indent, marker, text = m.group(1), m.group(2), m.group(3)
            ordered = bool(re.match(r"^\d", marker))
            if indent == "":
                if self.items is None:
                    self.items = []
                    self.ordered = ordered
                t, d = split_kv(text)
                self.items.append({"t": t, "d": d})
            else:
                if self.items:
                    t, d = split_kv(text)
                    last = self.items[-1]
                    prefix = ("· **%s**：" % t) if t else "· "
                    last["d"] = (last["d"] + "\n" + prefix + d).strip()
                else:
                    self.para.append(text)
            return
        # 普通段落
        self.flush_list()
        self.flush_table()
        self.flush_quote()
        self.para.append(s.strip())


def parse_markdown(path, top_level=2):
    """Markdown：# 视为文档标题（忽略），## 为「节」，### 及以下为块标题。"""
    b = Builder(top_level=top_level)
    with open(path, encoding="utf-8") as f:
        for ln in f:
            if re.match(r"^#\s+", ln):
                continue
            b.line(ln)
    b.flush_all()
    return b.sections


def parse_docx_text(path, top_level=1):
    """解析 Word 提取文本：[Heading n] / [?] / [TABLE] ... [/TABLE]"""
    with open(path, encoding="utf-8") as f:
        lines = f.read().split("\n")
    return feed_builder(lines, None, top_level=top_level)


# ---------------------------------------------------------------- 组装
def finalize(chapter_id, chap_no, sections, drop_first=False):
    """补全 section / block 的 id 与序号。"""
    out = []
    for si, sec in enumerate(sections, start=1):
        blocks = []
        for bi, blk in enumerate(sec["blocks"], start=1):
            blk = dict(blk)
            blk["id"] = "b-%s-%02d-%02d" % (chap_no, si, bi)
            blocks.append(blk)
        if not blocks:
            continue
        out.append(
            {
                "id": "s-%s-%02d" % (chap_no, si),
                "no": "%02d" % si,
                "title": sec["title"] or "引言",
                "blocks": blocks,
            }
        )
    return out


def js_dump(obj):
    return json.dumps(obj, ensure_ascii=False, indent=1)


def write_js(path, var, obj, header=""):
    with open(path, "w", encoding="utf-8") as f:
        f.write(header)
        f.write("window.%s = " % var)
        f.write(js_dump(obj))
        f.write(";\n")
    print("  ->", os.path.relpath(path, ROOT), os.path.getsize(path) // 1024, "KB")


# ---------------------------------------------------------------- 人物档案
ROSTER_GROUPS = {
    "二、核心人物档案": "核心人物",
    "三、北林区与学院人物": "北林区与学院",
    "四、主线与终战人物": "主线与终战",
}


def read_docx_chunks(path):
    """按 一级标题 / 二级标题 切成块：[(h1, [(h2, [原始行...])])]"""
    groups = []
    cur_group = None
    cur_sub = None
    with open(path, encoding="utf-8") as f:
        for ln in f:
            ln = ln.rstrip("\n")
            m = re.match(r"^\[Heading (\d)\]\s*(.*)$", ln)
            if m:
                lvl, text = int(m.group(1)), m.group(2)
                if lvl == 1:
                    cur_group = (text, [])
                    groups.append(cur_group)
                    cur_sub = None
                    continue
                if lvl == 2 and cur_group is not None:
                    cur_sub = (text, [])
                    cur_group[1].append(cur_sub)
                    continue
            if cur_group is None:
                cur_group = ("", [])
                groups.append(cur_group)
            if cur_sub is None:
                cur_sub = (None, [])
                cur_group[1].append(cur_sub)
            cur_sub[1].append(ln)
    return groups


def iter_docx_items(lines):
    """把 Word 提取文本行转成事件流。"""
    in_table = False
    rows = []
    for ln in lines:
        ln = ln.rstrip("\n")
        if ln == "[TABLE]":
            in_table, rows = True, []
            continue
        if ln == "[/TABLE]":
            in_table = False
            if rows:
                yield ("table", rows)
            rows = []
            continue
        if in_table:
            rows.append([clean_inline(c) for c in ln.split(" | ")])
            continue
        if re.match(r"^\[toc \d+\]", ln):
            continue
        m = re.match(r"^\[Heading (\d)\]\s*(.*)$", ln)
        if m:
            yield ("heading", int(m.group(1)), m.group(2))
            continue
        m = re.match(r"^\[\?\]\s?(.*)$", ln)
        if m:
            yield ("para", m.group(1))
            continue
        if ln.strip():
            yield ("para", ln)


def feed_builder(lines, section_title=None, top_level=1):
    b = Builder(top_level=top_level)
    if section_title is not None:
        b.new_section(section_title)
    for ev in iter_docx_items(lines):
        kind = ev[0]
        if kind == "heading":
            b.heading(ev[1], ev[2])
        elif kind == "table":
            b.flush_all()
            b.table = ev[1]
            b.flush_table()
        elif kind == "para":
            if ev[1].strip():
                b.line(ev[1])
                b.flush_para()   # Word 段落逐条独立，不合并
            else:
                b.flush_para()
    b.flush_all()
    return b.sections


def parse_roster(path):
    """把人物设定整理稿解析成结构化人物条目 + 章节文本。"""
    groups = read_docx_chunks(path)
    overview = {}
    entries = []
    text_sections = []

    for h1, subs in groups:
        title = h1 or ""
        if title.startswith("一、人物总览"):
            for h2, lines in subs:
                for sec in feed_builder(lines, None, top_level=9):
                    for blk in sec["blocks"]:
                        if blk["type"] == "table":
                            for row in blk["rows"]:
                                if not row:
                                    continue
                                overview[row[0]] = {
                                    "role": row[1] if len(row) > 1 else "",
                                    "source": row[2] if len(row) > 2 else "",
                                    "level": row[3] if len(row) > 3 else "",
                                }
            continue

        group = None
        for k, v in ROSTER_GROUPS.items():
            if title.startswith(k):
                group = v
        if group is None:
            merged = []
            for h2, lines in subs:
                merged.extend(lines)
            text_sections.extend(feed_builder(merged, title, top_level=1))
            continue

        # ---- 解析一个人物小节
        for h2, lines in subs:
            if h2 is None:
                continue
            name = h2
            entry = {
                "name": name,
                "group": group,
                "source": "",
                "facts": [],
                "induct": [],
                "polish": [],
                "todo": [],
                "tables": [],
            }
            bucket = "facts"
            for sec in feed_builder(lines, None, top_level=9):
                t = sec["title"] or ""
                if t.startswith("原文明确信息"):
                    bucket = "facts"
                elif t.startswith("跨材料归纳"):
                    bucket = "induct"
                elif t.startswith("润色建议"):
                    bucket = "polish"
                elif t.startswith("待补"):
                    bucket = "todo"
                elif t:
                    bucket = "facts"
                for blk in sec["blocks"]:
                    if blk["type"] == "table":
                        cells = " ".join(blk["head"] + [c for r in blk["rows"] for c in r])
                        if "资料来源" in cells or "来源" in cells:
                            flat = [x for x in blk["head"] if x] + [
                                x for r in blk["rows"] for x in r if x
                            ]
                            entry["source"] = " ".join(flat)
                        else:
                            entry["tables"].append(
                                {"head": blk["head"], "rows": blk["rows"]}
                            )
                        continue
                    if blk["type"] == "prose":
                        for p in blk.get("body", []):
                            add_roster_line(entry, bucket, p)
                        continue
                    if blk["type"] == "list":
                        for it in blk["items"]:
                            line = ("**%s**：" % it["t"] if it["t"] else "") + it["d"]
                            add_roster_line(entry, bucket, line)
                        continue
                    if blk["type"] == "quote":
                        add_roster_line(entry, bucket, blk["text"])
            entries.append(entry)

    # ---- 用总览表补全定位 / 来源 / 层级
    for e in entries:
        key = e["name"]
        ov = overview.get(key)
        if ov is None:
            for k, v in overview.items():
                if key in k or k in key:
                    ov = v
                    break
        if ov:
            e["role"] = ov["role"]
            e["level"] = ov["level"]
            if not e["source"]:
                e["source"] = ov["source"]
        e.setdefault("role", "")
        e.setdefault("level", "")

    # ---- 拆分「A与B」双人小节（表头含“人物”）
    split_entries = []
    for e in entries:
        m = re.match(r"^(.+?)与(.+)$", e["name"])
        if m and e["tables"] and any("人物" in h for h in e["tables"][0]["head"]):
            tb = e["tables"][0]
            idx = [i for i, h in enumerate(tb["head"]) if h == "人物"]
            if idx:
                ci = idx[0]
                for row in tb["rows"]:
                    if len(row) <= ci:
                        continue
                    nm = row[ci]
                    known = nm in overview or any(nm in k for k in overview)
                    if not known:
                        continue
                    sub = {
                        "name": nm,
                        "group": e["group"],
                        "source": e["source"],
                        "facts": [],
                        "induct": [],
                        "polish": [],
                        "todo": [],
                        "tables": [],
                    }
                    for i, h in enumerate(tb["head"]):
                        if i == ci or i >= len(row):
                            continue
                        val = row[i]
                        if not val:
                            continue
                        if "待补" in h:
                            sub["todo"].append(val)
                        else:
                            sub["facts"].append("**%s**：%s" % (h, val))
                    ov = overview.get(nm)
                    if ov:
                        sub["role"], sub["level"] = ov["role"], ov["level"]
                    split_entries.append(sub)
                continue
        split_entries.append(e)
    entries = split_entries

    # ---- 紫黎 / 紫粒：H3 里分开的两人
    final = []
    for e in entries:
        if e["name"] == "紫黎与紫粒":
            final.append(e)
        else:
            final.append(e)
    entries = final

    for i, e in enumerate(entries, start=1):
        e["id"] = "r-%02d" % i
    return entries, text_sections, overview


def add_roster_line(entry, bucket, line):
    line = line.strip()
    if not line:
        return
    t, d = split_kv(line)
    if t in ("待补", "待确认", "待定", "待补／待确认"):
        entry["todo"].append(d)
        return
    if t in ("润色", "建议"):
        entry["polish"].append(d)
        return
    entry[bucket].append(line)


# ---------------------------------------------------------------- 主流程
def postprocess_docx(sections):
    """Word 稿的列表被压成了段落，这里按规则还原成列表 / 清单。"""
    for sec in sections:
        for i, blk in enumerate(sec["blocks"]):
            if blk["type"] != "prose":
                continue
            body = blk.get("body", [])
            if len(body) < 3:
                continue
            title = blk.get("title", "") or sec.get("title", "")
            if "清单" in title or "链路" in title:
                blk["type"] = "check"
                blk["items"] = [
                    dict(zip(("t", "d"), split_kv(p)), done=False) for p in body
                ]
                blk.pop("body", None)
                continue
            kv = sum(1 for p in body if re.match(r"^[^：:，。、]{2,20}\s*[：:]", p))
            if kv >= len(body) * 0.6:
                blk["type"] = "list"
                blk["ordered"] = False
                blk["items"] = [dict(zip(("t", "d"), split_kv(p))) for p in body]
                blk.pop("body", None)
    return sections


def main():
    os.makedirs(os.path.join(ROOT, "data"), exist_ok=True)
    os.makedirs(os.path.join(ROOT, "_build"), exist_ok=True)

    chapters = []
    index_lines = []

    def add_chapter(cid, no, title, subtitle, kicker, lead, sections, source):
        chapters.append(
            {
                "id": cid,
                "no": no,
                "title": title,
                "subtitle": subtitle,
                "kicker": kicker,
                "lead": lead,
                "source": source,
                "sections": sections,
            }
        )
        for sec in sections:
            index_lines.append("%s | %s | %s" % (sec["id"], cid, sec["title"]))
            for blk in sec["blocks"]:
                label = blk.get("title") or blk.get("text", "")[:24]
                index_lines.append(
                    "    %s | %s | %s" % (blk["id"], blk["type"], label)
                )

    # 01 相 · 力量体系
    p1 = parse_markdown(os.path.join(DESKTOP, "1.1.1.md"))
    p2 = parse_markdown(os.path.join(DESKTOP, "1.1.2.md"))
    power = p1 + p2
    add_chapter(
        "power",
        "01",
        "相",
        "核心力量体系",
        "卷一 · 力量",
        "“相”是这个世界独有的基础能量构成。它在微观上折叠如蛋白质，在宏观上颠覆常识；人类用一万年学会了引导它，又在三百年内开始畏惧它。",
        finalize("power", "01", power),
        "1.1.1.md / 1.1.2.md",
    )

    # 02 舆图
    geo = parse_markdown(os.path.join(DESKTOP, "1.2.0.md"))
    add_chapter(
        "geo",
        "02",
        "舆图",
        "地理格局与势力分布",
        "卷二 · 地理",
        "主大陆不是平面，而是一个悬浮在高维能量海中的巨型扁球体。正面是八大区域与政权，背面是暗域，四周是三大外域。",
        finalize("geo", "02", geo),
        "1.2.0.md",
    )

    # 03 学院城
    academy = parse_markdown(os.path.join(DESKTOP, "1..2.2.md"))
    add_chapter(
        "academy",
        "03",
        "学院城",
        "设定全案",
        "卷二（2）· 城邦",
        "雄踞主大陆北部山间平原的独立自治学术城邦，诞生于文明末世灭绝大战的灰烬之中。",
        finalize("academy", "03", academy),
        "1..2.2.md",
    )

    # 04 生朝漠
    desert = parse_markdown(os.path.join(DESKTOP, "1.2.3.md"))
    add_chapter(
        "desert",
        "04",
        "生朝漠",
        "设定全案",
        "卷二（3）· 地区",
        "三万年前是万物竞发的“生命朝阳”，三千年前因无止境的战争与掠夺沦为生态枯竭的荒漠乱世。",
        finalize("desert", "04", desert),
        "1.2.3.md",
    )

    # 05 人物
    entries, roster_text_sections, overview = parse_roster(
        os.path.join(EXTRACT, "chars.txt")
    )
    # 人物章节里跳过「阅读说明」之前的目录噪声，保留正文
    roster_sections = finalize("roster", "05", roster_text_sections)
    add_chapter(
        "roster",
        "05",
        "人物",
        "人物设定整理",
        "卷三 · 角色",
        "游戏／小说人物档案 · 关系索引 · 待补清单。整理范围：《寻梦大地 卷1》《主干》《涅芒；端木玖》。",
        roster_sections,
        "寻梦大地_人物设定整理.docx",
    )

    # 06 游戏大纲
    game = parse_docx_text(os.path.join(EXTRACT, "outline.txt"))
    game = [s for s in game if not s["title"].startswith("目录")]
    # 封面表与「目录」二字丢弃，其余无标题小节保留为引言
    cleaned = []
    for s in game:
        blocks = []
        for blk in s["blocks"]:
            if blk["type"] == "table" and not s["title"]:
                continue
            if blk["type"] == "prose" and not blk.get("title"):
                blk["body"] = [p for p in blk.get("body", []) if p.strip() != "目录"]
                if not blk["body"]:
                    continue
            blocks.append(blk)
        s["blocks"] = blocks
        if blocks:
            cleaned.append(s)
    game = cleaned
    for s in game:
        if not s["title"]:
            s["title"] = "引言"
    game = postprocess_docx(game)
    game_sections = finalize("game", "06", game)
    add_chapter(
        "game",
        "06",
        "游戏",
        "独立游戏设计大纲",
        "卷四 · 制作",
        "以生朝漠为初始舞台的 2D 独立游戏：融合高自由度角色扮演、策略博弈、生存探索、轻量城邦经营与多路线结局。",
        game_sections,
        "寻梦大地-生朝漠_独立游戏设计大纲_整合润色版(1).docx",
    )

    header = "/* 由 tools/build_content.py 自动生成，请勿手改；\n   修改原稿后重新运行脚本，或直接在网页「档案室」里编辑。 */\n"
    write_js(os.path.join(ROOT, "data", "content.js"), "ARCHIVE_CHAPTERS", chapters, header)

    # 人物条目
    for e in entries:
        for k in ("facts", "induct", "polish", "todo"):
            e[k] = [x for x in e[k] if x]
    write_js(
        os.path.join(ROOT, "data", "roster.js"),
        "ARCHIVE_ROSTER",
        entries,
        header,
    )

    with open(os.path.join(ROOT, "_build", "index.txt"), "w", encoding="utf-8") as f:
        f.write("\n".join(index_lines))

    print("章节", len(chapters), "人物", len(entries))
    for c in chapters:
        nb = sum(len(s["blocks"]) for s in c["sections"])
        print("  %s %s：%d 节 / %d 块" % (c["no"], c["title"], len(c["sections"]), nb))


if __name__ == "__main__":
    main()

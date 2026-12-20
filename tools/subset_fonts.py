#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
把 Noto Sans SC 的 101 个字体分块裁成「只含网页实际用到的字」。

用法：  python tools/subset_fonts.py
产物：  assets/fonts-lite/noto-sans-sc.css  +  assets/fonts-lite/noto-sans-sc/*.woff2

为什么要做：单文件版要把字体全部内联，完整中文字体 4.6 MB，
子集化后通常只剩几百 KB，手机才更容易打开。
注意：子集只覆盖「当前内容里出现过的字」。以后新增设定里有新字，
重新跑一次本脚本即可（tools/bundle.mjs 会自动调用）。
"""
import os
import re
import sys
import glob
import shutil

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
SRC_CSS = os.path.join(ROOT, "assets", "fonts", "noto-sans-sc.css")
SRC_DIR = os.path.join(ROOT, "assets", "fonts")
OUT_DIR = os.path.join(ROOT, "assets", "fonts-lite")
OUT_FONT_DIR = os.path.join(OUT_DIR, "noto-sans-sc")

# 扫描哪些文件来收集用字
SCAN = [
    "index.html",
    "data/*.js",
    "js/*.js",
    "css/*.css",
]


def collect_chars():
    chars = set()
    files = []
    for pat in SCAN:
        files.extend(glob.glob(os.path.join(ROOT, pat)))
    for f in files:
        with open(f, "r", encoding="utf-8", errors="ignore") as fh:
            chars.update(fh.read())
    # 去掉控制字符
    chars = {c for c in chars if ord(c) >= 0x20}
    return chars, len(files)


RANGE_RE = re.compile(r"U\+([0-9a-fA-F?]+)(?:-([0-9a-fA-F]+))?")


def parse_ranges(text):
    out = []
    for m in RANGE_RE.finditer(text):
        a = m.group(1)
        b = m.group(2)
        if "?" in a:
            lo = int(a.replace("?", "0"), 16)
            hi = int(a.replace("?", "F"), 16)
        elif b:
            lo, hi = int(a, 16), int(b, 16)
        else:
            lo = hi = int(a, 16)
        out.append((lo, hi))
    return out


def to_range_text(cps):
    """把码点集合压成 unicode-range 字符串"""
    cps = sorted(cps)
    parts = []
    i = 0
    n = len(cps)
    while i < n:
        j = i
        while j + 1 < n and cps[j + 1] == cps[j] + 1:
            j += 1
        if i == j:
            parts.append("U+%x" % cps[i])
        else:
            parts.append("U+%x-%x" % (cps[i], cps[j]))
        i = j + 1
    return ",".join(parts)


def main():
    if os.path.isdir(OUT_DIR):
        shutil.rmtree(OUT_DIR)
    os.makedirs(OUT_FONT_DIR, exist_ok=True)

    used, nfiles = collect_chars()
    used_cp = {ord(c) for c in used}
    print("扫描 %d 个文件，共 %d 个不同字符" % (nfiles, len(used_cp)))

    css = open(SRC_CSS, "r", encoding="utf-8").read()
    blocks = re.findall(r"/\*.*?\*/\s*@font-face\s*\{.*?\}", css, re.S)
    if not blocks:
        print("没有解析到 @font-face", file=sys.stderr)
        return 1

    out_css = [
        "/* 由 tools/subset_fonts.py 生成：只包含网页实际用到的字。",
        "   重新生成： python tools/subset_fonts.py */",
    ]
    kept = 0
    dropped = 0
    total_in = 0
    total_out = 0

    for blk in blocks:
        m_src = re.search(r"url\(\s*['\"]?([^'\")]+)['\"]?\s*\)", blk)
        m_rng = re.search(r"unicode-range:\s*([^;]+);", blk)
        if not m_src or not m_rng:
            continue
        rel = m_src.group(1)
        src_path = os.path.normpath(os.path.join(SRC_DIR, rel.lstrip("./")))
        if not os.path.exists(src_path):
            print("  ! 缺文件", src_path)
            continue
        total_in += os.path.getsize(src_path)

        ranges = parse_ranges(m_rng.group(1))
        want = set()
        for lo, hi in ranges:
            for cp in range(lo, hi + 1):
                if cp in used_cp:
                    want.add(cp)
        if not want:
            dropped += 1
            continue

        opts = subset.Options()
        opts.flavor = "woff2"
        opts.layout_features = ["*"]
        opts.notdef_outline = True
        opts.name_IDs = ["*"]
        opts.name_legacy = True
        opts.drop_tables += ["DSIG"]
        opts.recalc_bounds = True
        opts.ignore_missing_unicodes = True
        try:
            font = TTFont(src_path, fontNumber=0, lazy=False)
            sub = subset.Subsetter(options=opts)
            sub.populate(unicodes=want)
            sub.subset(font)
            out_name = os.path.basename(src_path)
            out_path = os.path.join(OUT_FONT_DIR, out_name)
            font.flavor = "woff2"
            font.save(out_path)
        except Exception as e:  # noqa
            print("  ! 子集化失败 %s：%s" % (os.path.basename(src_path), e))
            # 失败就原样保留，保证不丢字
            out_name = os.path.basename(src_path)
            out_path = os.path.join(OUT_FONT_DIR, out_name)
            shutil.copyfile(src_path, out_path)
            want = set()
            for lo, hi in ranges:
                want.update(range(lo, hi + 1))

        total_out += os.path.getsize(out_path)
        kept += 1

        new_blk = blk
        new_blk = re.sub(r"url\(\s*['\"]?[^'\")]+['\"]?\s*\)",
                         "url(./noto-sans-sc/%s)" % out_name, new_blk)
        if want:
            new_blk = re.sub(r"unicode-range:\s*[^;]+;",
                             "unicode-range: %s;" % to_range_text(sorted(want)), new_blk)
        out_css.append(new_blk)
        out_css.append("")

    out_css_path = os.path.join(OUT_DIR, "noto-sans-sc.css")
    with open(out_css_path, "w", encoding="utf-8") as fh:
        fh.write("\n".join(out_css))

    mb = lambda n: "%.2f MB" % (n / 1048576.0)
    print("保留 %d 个分块，丢弃 %d 个空分块" % (kept, dropped))
    print("字体体积 %s → %s" % (mb(total_in), mb(total_out)))
    print("输出：%s" % out_css_path)
    return 0


if __name__ == "__main__":
    sys.exit(main())

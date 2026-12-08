#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把导出的幻灯片 PNG 拼成 README 用的 2×2 总览图。

用法：python scripts/contact-sheet.py <slides 目录> <输出 PNG>
仅在重新生成配图时需要，依赖 Pillow。README 里的图已经提交，读者不必运行本脚本。
"""

from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image

CELL_W, CELL_H = 960, 540
GAP = 24
COLS = 2


def main(argv: list[str]) -> int:
    src = Path(argv[0] if argv else "docs/assets")
    out = Path(argv[1] if len(argv) > 1 else "docs/assets/deck-overview.png")
    slides = sorted(p for p in src.glob("slide-*.png"))
    if not slides:
        raise SystemExit(f"{src} 下没有 slide-*.png")

    rows = (len(slides) + COLS - 1) // COLS
    width = COLS * CELL_W + (COLS + 1) * GAP
    height = rows * CELL_H + (rows + 1) * GAP
    sheet = Image.new("RGB", (width, height), "#EEF1F4")

    for index, path in enumerate(slides):
        with Image.open(path) as img:
            tile = img.convert("RGB").resize((CELL_W, CELL_H), Image.LANCZOS)
        col = index % COLS
        row = index // COLS
        sheet.paste(tile, (GAP + col * (CELL_W + GAP), GAP + row * (CELL_H + GAP)))

    out.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out, optimize=True)
    print(f"{out} {sheet.size[0]}x{sheet.size[1]} {out.stat().st_size} bytes, {len(slides)} slides")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

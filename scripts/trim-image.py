#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""裁掉图片四周与背景同色的留白，保留固定内边距。

用法：python scripts/trim-image.py <输入 PNG> [输出 PNG] [上下内边距px]
无头浏览器截图时窗口高度往往大于内容高度，本脚本把多余底色裁掉。
"""

from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image, ImageChops


def main(argv: list[str]) -> int:
    src = Path(argv[0])
    out = Path(argv[1]) if len(argv) > 1 else src
    pad = int(argv[2]) if len(argv) > 2 else 0
    with Image.open(src) as img:
        rgb = img.convert("RGB")
        background = Image.new("RGB", rgb.size, rgb.getpixel((0, 0)))
        box = ImageChops.difference(rgb, background).getbbox()
        if box is None:
            print("整张图都是背景色，未裁剪")
            return 1
        left = max(0, box[0] - pad)
        top = max(0, box[1] - pad)
        right = min(rgb.size[0], box[2] + pad)
        bottom = min(rgb.size[1], box[3] + pad)
        cropped = rgb.crop((left, top, right, bottom))
        cropped.save(out, optimize=True)
    print(f"{out} {cropped.size[0]}x{cropped.size[1]} {Path(out).stat().st_size} bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

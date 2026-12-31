"""本地模拟模型共用的盒子插画。视频用同一个盒盖的开合动作演示异步生成。"""

from __future__ import annotations

import math
import subprocess
from functools import cache, lru_cache
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory

from PIL import Image, ImageDraw, ImageFilter, ImageOps

SIZE = 640
DURATION = 3
_FPS = 24


@cache
def _base() -> Image.Image:
    # 双倍分辨率绘制，缩小后让斜边平滑。
    bg = ImageOps.colorize(Image.radial_gradient("L"), "#4f5643", "#181918", whitepoint=175)
    canvas = bg.resize((SIZE * 2, SIZE * 2))
    shadow = Image.new("L", canvas.size)
    ImageDraw.Draw(shadow).ellipse((130, 885, 1150, 1140), fill=200)
    canvas.paste("#101110", (0, 0, *canvas.size), shadow.filter(ImageFilter.GaussianBlur(40)))
    draw = ImageDraw.Draw(canvas)
    draw.polygon([(240, 580), (640, 390), (1040, 580), (640, 770)], fill="#ecffa1")
    draw.polygon([(260, 580), (640, 402), (1020, 580), (640, 755)], fill="#a2c046")
    glow = Image.radial_gradient("L").point(lambda v: max(0, 255 - v * 2)).resize((700, 280))
    canvas.paste("#faffdf", (290, 455, 990, 735), glow)
    draw.polygon([(240, 580), (640, 770), (640, 1110), (240, 920)], fill="#4e514b")
    draw.polygon([(640, 770), (1040, 580), (1040, 920), (640, 1110)], fill="#252724")
    draw.line([(240, 582), (640, 772), (1040, 582)], fill="#e1ff67", width=6)
    draw.line([(640, 776), (640, 1108)], fill="#7e8375", width=3)
    # 正面小标记。
    for x, y in ((315, 890), (344, 904), (373, 918)):
        draw.line([(x, y), (x, y - 54)], fill="#e1ff67", width=13)
    return canvas.resize((SIZE, SIZE), Image.Resampling.LANCZOS)


@cache
def _lid() -> Image.Image:
    canvas = Image.new("RGBA", (SIZE * 2, SIZE * 2))
    draw = ImageDraw.Draw(canvas)
    y = 465
    draw.polygon([(226, y), (640, y - 196), (1054, y), (640, y + 196)], fill="#e8e9e1")
    draw.polygon([(226, y), (640, y + 196), (640, y + 304), (226, y + 108)], fill="#a8ab9f")
    draw.polygon([(640, y + 196), (1054, y), (1054, y + 108), (640, y + 304)], fill="#777b6e")
    draw.line([(226, y), (640, y + 196), (1054, y)], fill="#fdfdf9", width=5)
    draw.line([(226, y), (640, y - 196), (1054, y)], fill="#f6f7ed", width=4)
    return canvas.resize((SIZE, SIZE), Image.Resampling.LANCZOS)


def _frame(lift: int) -> Image.Image:
    frame = _base().copy()
    frame.paste(_lid(), (0, -lift), _lid())
    return frame


@lru_cache(maxsize=4)
def demo_png(index: int) -> bytes:
    buf = BytesIO()
    _frame((82, 0, 42, 108)[index % 4]).save(buf, format="PNG")
    return buf.getvalue()


@cache
def demo_video() -> bytes:
    # 一次编码后复用。用现有的 ffmpeg 输出可拖动、可抽封面的无声 MP4。
    half = _FPS * DURATION // 2
    frames = []
    for i in range(half + 1):
        buf = BytesIO()
        lift = round(45 * (1 + math.cos(math.pi * i / half)))
        _frame(lift).save(buf, format="PNG", compress_level=1)
        frames.append(buf.getvalue())
    with TemporaryDirectory() as temp:
        output = Path(temp) / "demo.mp4"
        subprocess.run(  # noqa: S603
            [  # noqa: S607
                "ffmpeg",
                "-v",
                "error",
                "-framerate",
                str(_FPS),
                "-i",
                "pipe:0",
                "-an",
                "-c:v",
                "libx264",
                "-threads",
                "2",
                "-pix_fmt",
                "yuv420p",
                "-preset",
                "veryfast",
                "-movflags",
                "+faststart",
                str(output),
            ],
            input=b"".join(frames + frames[-2:0:-1]),
            timeout=30,
            check=True,
        )
        return output.read_bytes()

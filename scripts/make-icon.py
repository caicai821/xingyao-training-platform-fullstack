"""生成桌面版应用图标：圆角渐变底 + 「星」字，输出多尺寸 ICO 与 PNG。"""
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import os

SIZE = 1024
BG_TOP = (127, 214, 182)
BG_BOTTOM = (34, 122, 95)
INK = (5, 35, 26)


def rounded_mask(size: int, radius: int) -> Image.Image:
    mask = Image.new("L", (size, size), 0)
    draw = ImageDraw.Draw(mask)
    draw.rounded_rectangle((0, 0, size - 1, size - 1), radius=radius, fill=255)
    return mask


def vertical_gradient(size: int, top, bottom) -> Image.Image:
    grad = Image.new("RGB", (1, size))
    for y in range(size):
        t = y / max(1, size - 1)
        grad.putpixel(
            (0, y),
            (
                int(top[0] + (bottom[0] - top[0]) * t),
                int(top[1] + (bottom[1] - top[1]) * t),
                int(top[2] + (bottom[2] - top[2]) * t),
            ),
        )
    return grad.resize((size, size))


def find_font(size: int):
    candidates = [
        r"C:\Windows\Fonts\msyhbd.ttc",
        r"C:\Windows\Fonts\msyh.ttc",
        r"C:\Windows\Fonts\simhei.ttf",
        "/System/Library/Fonts/PingFang.ttc",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    ]
    for path in candidates:
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, size)
            except OSError:
                continue
    return ImageFont.load_default()


def build() -> Image.Image:
    base = vertical_gradient(SIZE, BG_TOP, BG_BOTTOM).convert("RGBA")

    # 顶部柔光，让纯色底不至于太扁
    glow = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(glow)
    gdraw.ellipse((-SIZE * 0.35, -SIZE * 0.55, SIZE * 0.95, SIZE * 0.5), fill=(255, 255, 255, 46))
    base = Image.alpha_composite(base, glow)

    font = find_font(int(SIZE * 0.56))
    text = "星"
    draw = ImageDraw.Draw(base)
    box = draw.textbbox((0, 0), text, font=font)
    tw, th = box[2] - box[0], box[3] - box[1]
    tx = (SIZE - tw) / 2 - box[0]
    ty = (SIZE - th) / 2 - box[1]

    # 轻微投影，增加层次
    shadow = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    sdraw = ImageDraw.Draw(shadow)
    sdraw.text((tx, ty + SIZE * 0.012), text, font=font, fill=(4, 40, 30, 70))
    shadow = shadow.filter(ImageFilter.GaussianBlur(SIZE * 0.012))
    base = Image.alpha_composite(base, shadow)

    draw = ImageDraw.Draw(base)
    draw.text((tx, ty), text, font=font, fill=(255, 255, 255, 245))

    base.putalpha(rounded_mask(SIZE, int(SIZE * 0.225)))
    return base


def main() -> None:
    out_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "assets")
    os.makedirs(out_dir, exist_ok=True)
    icon = build()
    png_path = os.path.join(out_dir, "app-icon.png")
    icon.resize((512, 512), Image.LANCZOS).save(png_path)

    ico_path = os.path.join(out_dir, "icon.ico")
    icon.save(ico_path, format="ICO", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    print("written:", png_path)
    print("written:", ico_path)


if __name__ == "__main__":
    main()

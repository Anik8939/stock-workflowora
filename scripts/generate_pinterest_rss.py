#!/usr/bin/env python3
"""
Workflowora Stock — Anti-Spam Multi-Layout 2:3 Pinterest RSS Generator (v2.0)
=============================================================================
Reads window.STOCK_ASSETS from catalog.js, drips PINS_PER_DAY unique assets into
pinterest-feed.xml, and automatically renders a UNIQUE 1000x1500 (2:3) Pinterest
Pin image into media/pins/<id>-pin.jpg using:
  - 6 visually distinct Pin layouts (never repeating the same layout back-to-back)
  - Dynamic per-asset color palette extraction (no repetitive template colors)
  - Smart handling for 9:16 vertical, 16:9 landscape, and transparent PNG cutouts
  - 6 varied SEO title & description styles (zero copy-paste boilerplate)
  - Category & media-type diversity spacing to stay 100% Pinterest spam-safe

Dependencies: Pillow (PIL) on Python 3.9+ (gracefully falls back to original
thumbnail if Pillow is unavailable).
"""

import colorsys
import hashlib
import json
import os
import re
import sys
import urllib.parse
from datetime import datetime, timezone
from email.utils import format_datetime
from xml.sax.saxutils import escape as xml_escape

try:
    from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps
    HAS_PIL = True
except ImportError:
    HAS_PIL = False

SITE_URL = os.environ.get("SITE_URL", "https://stock.workflowora.com").rstrip("/")
CATALOG_PATH = os.environ.get("CATALOG_PATH", "catalog.js")
STATE_PATH = os.environ.get("STATE_PATH", "pinterest-rss-state.json")
FEED_PATH = os.environ.get("FEED_PATH", "pinterest-feed.xml")
PINS_DIR = os.environ.get("PINS_DIR", "media/pins")
PINS_PER_DAY = max(1, int(os.environ.get("PINS_PER_DAY", "2")))
MAX_FEED_ITEMS = max(10, int(os.environ.get("MAX_FEED_ITEMS", "60")))

PIN_W, PIN_H = 1000, 1500

FEED_TITLE = "Workflowora Stock — 4K Motion Loops, 8K Cutouts & Studio Bundles"
FEED_DESCRIPTION = (
    "Curated 4K 60fps seamless motion graphics, 8K transparent PNG studio cutouts, "
    "and commercial vector bundles with lifetime royalty-free licensing."
)

LAYOUT_NAMES = [
    "editorial_card",
    "glass_blur_float",
    "dark_cinema",
    "minimal_gallery",
    "bold_split_top",
    "pure_visual_focus",
]


# =============================================================================
# 1. CATALOG & STATE I/O
# =============================================================================
def load_catalog_assets(path: str) -> list:
    if not os.path.exists(path):
        raise FileNotFoundError(f"Catalog file not found: {path}")
    with open(path, "r", encoding="utf-8") as f:
        text = f.read()

    match = re.search(r"window\.STOCK_ASSETS\s*=\s*(\[[\s\S]*?\]);", text)
    if not match:
        raise ValueError("Could not find window.STOCK_ASSETS array in catalog.js")

    raw_array = match.group(1)
    try:
        assets = json.loads(raw_array)
    except json.JSONDecodeError:
        cleaned = re.sub(r",\s*([}\]])", r"\1", raw_array)
        assets = json.loads(cleaned)

    if not isinstance(assets, list):
        raise ValueError("window.STOCK_ASSETS is not a list")
    return assets


def load_state(path: str) -> dict:
    if os.path.exists(path):
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
        if isinstance(data, dict):
            data.setdefault("published", [])
            data.setdefault("skip_ids", [])
            data.setdefault("layout_cursor", 0)
            return data
    return {"published": [], "skip_ids": [], "layout_cursor": 0, "last_run_utc": None}


def save_state(path: str, state: dict) -> None:
    with open(path, "w", encoding="utf-8") as f:
        json.dump(state, f, indent=2, ensure_ascii=False)
        f.write("\n")


def clean_text(text: str) -> str:
    s = str(text or "")
    s = re.sub(r"Delivered as a clean,?\s*unwatermarked[^.]*\.?", "", s, flags=re.I)
    s = re.sub(r"\b(un)?watermarked\b", "", s, flags=re.I)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def stable_seed(asset_id: str) -> int:
    return int(hashlib.sha256(asset_id.encode("utf-8")).hexdigest()[:8], 16)


# =============================================================================
# 2. ANTI-SPAM COPY ENGINE (UNIQUE TITLES, HOOKS & HASHTAGS PER ASSET)
# =============================================================================
def get_short_badge(asset: dict) -> str:
    t = str(asset.get("type", "")).lower()
    res = str(asset.get("resolution", ""))
    if t == "bundle":
        if "8K" in res.upper() or "EPS" in res.upper():
            return "PRO VECTOR & 8K PACK"
        return "4K PNG BUNDLE"
    if t == "image":
        return "8K TRANSPARENT PNG" if "8K" in res.upper() else "STUDIO VISUAL"
    return "4K 60FPS LOOP" if "60" in str(asset.get("fps", "")) or "60fps" in str(asset.get("title", "")).lower() else "4K MOTION"


def build_pin_title(asset: dict, variant: int) -> str:
    raw = clean_text(asset.get("title", "Workflowora Stock Asset"))
    # Strip trailing format suffix when creating clean varied titles
    base = re.split(r"\s+[—–-]\s+(?:4K|8K|30×|40×|42×|48×|50×|51×)", raw, maxsplit=1)[0].strip()
    if len(base) < 12:
        base = raw
    atype = str(asset.get("type", "")).lower()
    cat = clean_text(asset.get("category", "")).split("&")[0].strip()

    options = [
        raw,
        f"{base} | {get_short_badge(asset).title()}",
        f"{base} for Creators & Editors" if atype == "video" else f"{base} — Clean Commercial Asset",
        f"{cat}: {base}" if cat and cat.lower() not in base.lower() else raw,
        f"{base} (Royalty-Free Master)",
        base,
    ]
    chosen = clean_text(options[variant % len(options)])
    if len(chosen) <= 100:
        return chosen
    cut = chosen[:97].rsplit(" ", 1)[0].rstrip("—-:,| ")
    return f"{cut}..."


def build_pin_description(asset: dict, variant: int) -> str:
    desc = clean_text(asset.get("description", ""))
    res = clean_text(asset.get("resolution", ""))
    cat = clean_text(asset.get("category", ""))
    atype = str(asset.get("type", "")).lower()
    price = asset.get("price")
    price_str = f"${price}" if price is not None else ""
    tags = [t.strip() for t in (asset.get("tags") or []) if isinstance(t, str) and t.strip()]

    # Vary hashtag count (0 to 4) so pins don't all look like bot-generated hashtag blocks
    tag_counts = [3, 2, 4, 0, 3, 2]
    n_tags = tag_counts[variant % len(tag_counts)]
    hashtags = []
    for t in tags[:n_tags]:
        slug = re.sub(r"[^a-zA-Z0-9]", "", t.title())
        if slug and 3 <= len(slug) <= 26:
            hashtags.append(f"#{slug}")

    use_case_map = {
        "video": "Built for YouTube B-roll, Reels, client commercials, and motion explainers.",
        "image": "Ready to drop into posters, brand decks, thumbnails, and editorial layouts.",
        "bundle": "Curated multi-asset studio pack with instant ZIP download for commercial projects.",
    }
    use_case = use_case_map.get(atype, "Ready for immediate commercial creative projects.")

    closers = [
        f"Clean master file ({res}) available for one-time commercial download." if res else "Instant clean master download.",
        f"{use_case} No subscription needed.",
        f"Inspect full resolution ({res}) and color harmony before downloading." if res else use_case,
        f"One-time commercial license{f' ({price_str})' if price_str else ''} — download clean files directly from Workflowora Stock.",
        f"Crafted for {cat.lower()} projects and client campaigns." if cat else use_case,
        f"Preview frame-by-frame or grab the clean {get_short_badge(asset).lower()} master directly.",
    ]

    parts = [desc] if desc else []
    parts.append(closers[variant % len(closers)])
    if hashtags:
        parts.append(" ".join(hashtags))

    full = re.sub(r"\s+", " ", " ".join(parts)).strip()
    if len(full) <= 490:
        return full
    cut = full[:487].rsplit(" ", 1)[0].rstrip(".,;:- ")
    return f"{cut}..."


# =============================================================================
# 3. DYNAMIC COLOR EXTRACTION & FONT UTILITIES (PIL)
# =============================================================================
FONT_BOLD_CANDIDATES = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    "/usr/share/fonts/truetype/ubuntu/Ubuntu-B.ttf",
    "/usr/share/fonts/opentype/urw-base35/NimbusSans-Bold.otf",
    "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf",
]
FONT_REG_CANDIDATES = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    "/usr/share/fonts/truetype/ubuntu/Ubuntu-R.ttf",
    "/usr/share/fonts/opentype/urw-base35/NimbusSans-Regular.otf",
    "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
]
FONT_SERIF_CANDIDATES = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf",
    "/usr/share/fonts/opentype/urw-base35/C059-Bold.otf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
]


def load_font(candidates: list, size: int):
    for p in candidates:
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                continue
    return ImageFont.load_default()


def hex_to_rgb(hex_str: str):
    h = str(hex_str or "").strip().lstrip("#")
    if len(h) == 6:
        try:
            return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))
        except ValueError:
            return None
    return None


def adjust_hsv(rgb, s_mult=1.0, v_set=None, v_mult=1.0, s_cap=None):
    r, g, b = [c / 255.0 for c in rgb]
    h, s, v = colorsys.rgb_to_hsv(r, g, b)
    s = min(1.0, max(0.0, s * s_mult))
    if s_cap is not None:
        s = min(s, s_cap)
    v = v_set if v_set is not None else min(1.0, max(0.0, v * v_mult))
    nr, ng, nb = colorsys.hsv_to_rgb(h, s, v)
    return (int(nr * 255), int(ng * 255), int(nb * 255))


def relative_luminance(rgb) -> float:
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]


def extract_dynamic_theme(img: "Image.Image", asset: dict) -> dict:
    """Extracts a harmonious, unique color theme from THIS asset's own artwork."""
    candidates = []
    # 1. Sample quantized pixels from actual image
    small = img.convert("RGB").resize((64, 64), Image.Resampling.BILINEAR)
    quant = small.quantize(colors=8, method=Image.Quantize.MEDIANCUT).convert("RGB")
    colors = sorted(quant.getcolors(64 * 64) or [], key=lambda x: -x[0])
    for count, rgb in colors:
        r, g, b = rgb
        h, s, v = colorsys.rgb_to_hsv(r / 255.0, g / 255.0, b / 255.0)
        candidates.append((rgb, s, v, count))

    # 2. Pick richest non-muddy accent color
    accent = None
    best_score = -1.0
    for rgb, s, v, count in candidates:
        if 0.16 <= v <= 0.92 and s >= 0.18:
            sc = s * 1.4 + min(0.5, count / 4096.0)
            if sc > best_score:
                best_score = sc
                accent = rgb

    # Fallback to catalog.js palette if image is very neutral/monochrome
    if accent is None and isinstance(asset.get("palette"), list):
        for hx in asset["palette"]:
            parsed = hex_to_rgb(hx)
            if parsed:
                accent = parsed
                break
    if accent is None:
        accent = (34, 92, 82)  # calm slate-teal fallback

    # Derive balanced theme tones uniquely tinted to this asset
    dark_bg = adjust_hsv(accent, s_mult=0.72, v_set=0.11, s_cap=0.55)
    rich_header = adjust_hsv(accent, s_mult=0.92, v_set=0.28, s_cap=0.72)
    soft_paper = adjust_hsv(accent, s_mult=0.18, v_set=0.96, s_cap=0.09)
    soft_mat = adjust_hsv(accent, s_mult=0.24, v_set=0.92, s_cap=0.12)
    bright_accent = adjust_hsv(accent, s_mult=1.05, v_set=0.86, s_cap=0.68)

    return {
        "accent": accent,
        "dark_bg": dark_bg,
        "rich_header": rich_header,
        "soft_paper": soft_paper,
        "soft_mat": soft_mat,
        "bright_accent": bright_accent,
        "ink_dark": (22, 22, 20),
        "ink_muted": (96, 94, 88),
        "ink_light": (248, 247, 243),
    }


def wrap_lines(draw: "ImageDraw.ImageDraw", text: str, font, max_w: int, max_lines: int = 3) -> list:
    words = text.split()
    lines = []
    cur = ""
    for w in words:
        test = f"{cur} {w}".strip()
        bbox = draw.textbbox((0, 0), test, font=font)
        if bbox[2] - bbox[0] <= max_w:
            cur = test
        else:
            if cur:
                lines.append(cur)
            cur = w
            if len(lines) >= max_lines:
                break
    if cur and len(lines) < max_lines:
        lines.append(cur)

    # Ellipsize last line if overflowed
    if len(lines) == max_lines and " ".join(lines) != " ".join(words):
        last = lines[-1]
        while last and draw.textbbox((0, 0), last + "...", font=font)[2] > max_w:
            last = last.rsplit(" ", 1)[0] if " " in last else last[:-1]
        lines[-1] = last.rstrip(".,;:-— ") + "..."
    return lines


def draw_rounded_image(canvas: "Image.Image", img: "Image.Image", box: tuple, radius: int = 24, shadow: bool = True):
    x, y, w, h = box
    resized = img.resize((w, h), Image.Resampling.LANCZOS).convert("RGBA")

    if shadow:
        sh_pad = 36
        sh = Image.new("RGBA", (w + sh_pad * 2, h + sh_pad * 2), (0, 0, 0, 0))
        sd = ImageDraw.Draw(sh)
        sd.rounded_rectangle(
            [sh_pad, sh_pad + 10, sh_pad + w, sh_pad + h + 10],
            radius=radius,
            fill=(0, 0, 0, 72),
        )
        sh = sh.filter(ImageFilter.GaussianBlur(18))
        canvas.alpha_composite(sh, (x - sh_pad, y - sh_pad))

    mask = Image.new("L", (w, h), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, w, h], radius=radius, fill=255)
    rounded = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    rounded.paste(resized, (0, 0), mask)
    canvas.alpha_composite(rounded, (x, y))


def prepare_source_image(local_path: str, soft_bg_rgb=(245, 243, 238)) -> "Image.Image":
    raw = Image.open(local_path)
    if raw.mode in ("RGBA", "LA") or (raw.mode == "P" and "transparency" in raw.info):
        rgba = raw.convert("RGBA")
        # Composite transparent PNG cutouts onto a clean studio alabaster background
        bg = Image.new("RGBA", rgba.size, (*soft_bg_rgb, 255))
        bg.alpha_composite(rgba)
        return bg.convert("RGB")
    return raw.convert("RGB")


def fit_cover(img: "Image.Image", target_w: int, target_h: int) -> "Image.Image":
    return ImageOps.fit(img, (target_w, target_h), method=Image.Resampling.LANCZOS, centering=(0.5, 0.5))


def fit_contain_dims(img_w: int, img_h: int, max_w: int, max_h: int) -> tuple:
    scale = min(max_w / img_w, max_h / img_h)
    return max(1, int(round(img_w * scale))), max(1, int(round(img_h * scale)))


def make_blurred_backdrop(img: "Image.Image", blur_radius: int = 34, tint_rgba=(12, 14, 16, 85)) -> "Image.Image":
    bg = fit_cover(img, PIN_W, PIN_H).filter(ImageFilter.GaussianBlur(blur_radius)).convert("RGBA")
    overlay = Image.new("RGBA", (PIN_W, PIN_H), tint_rgba)
    bg.alpha_composite(overlay)
    return bg


def draw_pill(draw: "ImageDraw.ImageDraw", x: int, y: int, text: str, font, bg_rgba, fg_rgb, pad_x=22, pad_y=10):
    bb = draw.textbbox((0, 0), text, font=font)
    tw, th = bb[2] - bb[0], bb[3] - bb[1]
    pw, ph = tw + pad_x * 2, th + pad_y * 2
    draw.rounded_rectangle([x, y, x + pw, y + ph], radius=ph // 2, fill=bg_rgba)
    draw.text((x + pad_x, y + pad_y - bb[1]), text, font=font, fill=fg_rgb)
    return pw, ph


# =============================================================================
# 4. SIX DISTINCT ANTI-SPAM 2:3 (1000 x 1500) PIN LAYOUT RENDERERS
# =============================================================================
def render_vertical_native(src: "Image.Image", asset: dict, theme: dict, layout_idx: int) -> "Image.Image":
    """For 9:16 vertical assets: crisp full-bleed 2:3 composition with subtle variation."""
    canvas = fit_cover(src, PIN_W, PIN_H).convert("RGBA")
    # Alternate between pure visual (no text at all) and subtle bottom editorial caption
    if layout_idx % 2 == 0:
        return canvas.convert("RGB")

    # Subtle bottom gradient scrim + clean minimal title
    grad = Image.new("RGBA", (PIN_W, 420), (0, 0, 0, 0))
    gd = ImageDraw.Draw(grad)
    for row in range(420):
        alpha = int((row / 420.0) ** 1.7 * 205)
        gd.line([(0, row), (PIN_W, row)], fill=(10, 12, 12, alpha))
    canvas.alpha_composite(grad, (0, PIN_H - 420))

    draw = ImageDraw.Draw(canvas)
    f_badge = load_font(FONT_BOLD_CANDIDATES, 22)
    f_title = load_font(FONT_BOLD_CANDIDATES if layout_idx % 4 == 1 else FONT_SERIF_CANDIDATES, 46)
    f_sub = load_font(FONT_REG_CANDIDATES, 24)

    badge = get_short_badge(asset)
    title_raw = re.split(r"\s+[—–-]\s+(?:4K|8K)", clean_text(asset.get("title", "")), maxsplit=1)[0].strip()
    lines = wrap_lines(draw, title_raw, f_title, PIN_W - 120, max_lines=2)

    cur_y = PIN_H - 120 - len(lines) * 58 - 64
    draw_pill(draw, 60, cur_y, badge, f_badge, (*theme["bright_accent"], 235), (18, 18, 16))
    cur_y += 62
    for ln in lines:
        draw.text((60, cur_y), ln, font=f_title, fill=(255, 255, 255))
        cur_y += 58
    draw.text((60, PIN_H - 72), "stock.workflowora.com", font=f_sub, fill=(230, 230, 224))
    return canvas.convert("RGB")


def render_pin_2x3(local_thumb_path: str, asset: dict, layout_name: str, out_path: str) -> bool:
    if not HAS_PIL or not local_thumb_path or not os.path.exists(local_thumb_path):
        return False

    src = prepare_source_image(local_thumb_path)
    theme = extract_dynamic_theme(src, asset)
    is_vertical = src.height > src.width * 1.12 or str(asset.get("orientation", "")).lower() == "vertical"

    if is_vertical:
        idx = LAYOUT_NAMES.index(layout_name) if layout_name in LAYOUT_NAMES else 0
        final_img = render_vertical_native(src, asset, theme, idx)
        os.makedirs(os.path.dirname(out_path), exist_ok=True)
        final_img.save(out_path, "JPEG", quality=92, optimize=True, progressive=True)
        return True

    short_title = re.split(
        r"\s+[—–-]\s+(?:4K|8K|30×|40×|42×|48×|50×|51×)",
        clean_text(asset.get("title", "Studio Asset")),
        maxsplit=1,
    )[0].strip()
    if len(short_title) < 10:
        short_title = clean_text(asset.get("title", "Studio Asset"))
    cat_label = clean_text(asset.get("category", "STUDIO ARCHIVE")).upper()
    badge_label = get_short_badge(asset)

    f_eyebrow = load_font(FONT_BOLD_CANDIDATES, 22)
    f_title_sans = load_font(FONT_BOLD_CANDIDATES, 50)
    f_title_serif = load_font(FONT_SERIF_CANDIDATES, 52)
    f_meta = load_font(FONT_REG_CANDIDATES, 26)
    f_small = load_font(FONT_BOLD_CANDIDATES, 22)

    # -------------------------------------------------------------------------
    # LAYOUT 1: editorial_card (Airy tinted paper + large full-bleed top art)
    # -------------------------------------------------------------------------
    if layout_name == "editorial_card":
        canvas = Image.new("RGBA", (PIN_W, PIN_H), (*theme["soft_paper"], 255))
        art_h = 840
        top_art = fit_cover(src, PIN_W, art_h).convert("RGBA")
        # Keep uncropped inset for bundle/PNG cutouts so nothing on edges gets cut
        if asset.get("type") in ("bundle", "image"):
            bg_strip = make_blurred_backdrop(src, blur_radius=28, tint_rgba=(*theme["soft_paper"], 120)).crop((0, 0, PIN_W, art_h))
            canvas.alpha_composite(bg_strip, (0, 0))
            cw, ch = fit_contain_dims(src.width, src.height, PIN_W - 96, art_h - 96)
            draw_rounded_image(canvas, src, ((PIN_W - cw) // 2, (art_h - ch) // 2, cw, ch), radius=24, shadow=True)
        else:
            canvas.alpha_composite(top_art, (0, 0))

        draw = ImageDraw.Draw(canvas)
        draw.text((72, art_h + 64), f"{cat_label}  •  {badge_label}", font=f_eyebrow, fill=theme["rich_header"])
        lines = wrap_lines(draw, short_title, f_title_serif, PIN_W - 144, max_lines=3)
        y = art_h + 114
        for ln in lines:
            draw.text((72, y), ln, font=f_title_serif, fill=theme["ink_dark"])
            y += 66

        # Minimal divider + subtle domain
        draw.rectangle([72, PIN_H - 135, 190, PIN_H - 131], fill=theme["rich_header"])
        draw.text((72, PIN_H - 102), "WORKFLOWORA STOCK  —  stock.workflowora.com", font=f_small, fill=theme["ink_muted"])
        final_img = canvas.convert("RGB")

    # -------------------------------------------------------------------------
    # LAYOUT 2: glass_blur_float (Full ambient color blur + floating card)
    # -------------------------------------------------------------------------
    elif layout_name == "glass_blur_float":
        canvas = make_blurred_backdrop(src, blur_radius=38, tint_rgba=(*theme["dark_bg"], 125))
        cw, ch = fit_contain_dims(src.width, src.height, PIN_W - 110, 760)
        cx = (PIN_W - cw) // 2
        cy = 240 + (760 - ch) // 2
        draw_rounded_image(canvas, src, (cx, cy, cw, ch), radius=28, shadow=True)

        draw = ImageDraw.Draw(canvas)
        # Centered top pill
        bb = draw.textbbox((0, 0), badge_label, font=f_eyebrow)
        pw = (bb[2] - bb[0]) + 48
        draw_pill(draw, (PIN_W - pw) // 2, 118, badge_label, f_eyebrow, (255, 255, 255, 232), theme["ink_dark"])

        # Floating frosted bottom glass card
        card_y = 1070
        draw.rounded_rectangle([64, card_y, PIN_W - 64, PIN_H - 86], radius=28, fill=(252, 251, 248, 238))
        lines = wrap_lines(draw, short_title, f_title_sans, PIN_W - 208, max_lines=2)
        ty = card_y + 46
        for ln in lines:
            lb = draw.textbbox((0, 0), ln, font=f_title_sans)
            draw.text(((PIN_W - (lb[2] - lb[0])) // 2, ty), ln, font=f_title_sans, fill=theme["ink_dark"])
            ty += 64
        sub = f"{cat_label.title()}  •  stock.workflowora.com"
        sb = draw.textbbox((0, 0), sub, font=f_meta)
        draw.text(((PIN_W - (sb[2] - sb[0])) // 2, PIN_H - 148), sub, font=f_meta, fill=theme["ink_muted"])
        final_img = canvas.convert("RGB")

    # -------------------------------------------------------------------------
    # LAYOUT 3: dark_cinema (Obsidian mood-tinted studio poster)
    # -------------------------------------------------------------------------
    elif layout_name == "dark_cinema":
        canvas = Image.new("RGBA", (PIN_W, PIN_H), (*theme["dark_bg"], 255))
        draw = ImageDraw.Draw(canvas)

        # Subtle top header
        draw.text((70, 82), "WORKFLOWORA ATELIER", font=f_eyebrow, fill=theme["bright_accent"])
        _bb = draw.textbbox((0, 0), badge_label, font=f_eyebrow)
        _pw = (_bb[2] - _bb[0]) + 44
        draw_pill(draw, PIN_W - 70 - _pw, 72, badge_label, f_eyebrow, (255, 255, 255, 26), theme["ink_light"])

        # Large crisp media showcase in center
        cw, ch = fit_contain_dims(src.width, src.height, PIN_W - 80, 720)
        cx, cy = (PIN_W - cw) // 2, 195 + (720 - ch) // 2
        draw_rounded_image(canvas, src, (cx, cy, cw, ch), radius=20, shadow=True)

        # Bold white title below
        lines = wrap_lines(draw, short_title, f_title_sans, PIN_W - 140, max_lines=3)
        ty = 980
        for ln in lines:
            draw.text((70, ty), ln, font=f_title_sans, fill=theme["ink_light"])
            ty += 66

        draw.rectangle([70, PIN_H - 150, PIN_W - 70, PIN_H - 148], fill=(255, 255, 255, 38))
        draw.text((70, PIN_H - 116), cat_label, font=f_eyebrow, fill=(185, 185, 180))
        dom = "stock.workflowora.com"
        db = draw.textbbox((0, 0), dom, font=f_eyebrow)
        draw.text((PIN_W - 70 - (db[2] - db[0]), PIN_H - 116), dom, font=f_eyebrow, fill=theme["bright_accent"])
        final_img = canvas.convert("RGB")

    # -------------------------------------------------------------------------
    # LAYOUT 4: minimal_gallery (Art-gallery poster — ultra-clean, zero spam feel)
    # -------------------------------------------------------------------------
    elif layout_name == "minimal_gallery":
        canvas = Image.new("RGBA", (PIN_W, PIN_H), (*theme["soft_mat"], 255))
        draw = ImageDraw.Draw(canvas)
        # Subtle inner gallery frame border
        draw.rounded_rectangle([42, 42, PIN_W - 42, PIN_H - 42], radius=22, outline=(20, 20, 18, 28), width=2)

        cw, ch = fit_contain_dims(src.width, src.height, PIN_W - 160, 880)
        cx, cy = (PIN_W - cw) // 2, 130 + (880 - ch) // 2
        draw_rounded_image(canvas, src, (cx, cy, cw, ch), radius=14, shadow=True)

        lines = wrap_lines(draw, short_title, f_title_serif, PIN_W - 180, max_lines=2)
        ty = 1110
        for ln in lines:
            lb = draw.textbbox((0, 0), ln, font=f_title_serif)
            draw.text(((PIN_W - (lb[2] - lb[0])) // 2, ty), ln, font=f_title_serif, fill=theme["ink_dark"])
            ty += 64

        meta_line = f"{badge_label}   •   {cat_label}"
        mb = draw.textbbox((0, 0), meta_line, font=f_eyebrow)
        draw.text(((PIN_W - (mb[2] - mb[0])) // 2, PIN_H - 148), meta_line, font=f_eyebrow, fill=theme["ink_muted"])
        final_img = canvas.convert("RGB")

    # -------------------------------------------------------------------------
    # LAYOUT 5: bold_split_top (Rich tinted headline header + clean lower art)
    # -------------------------------------------------------------------------
    elif layout_name == "bold_split_top":
        canvas = Image.new("RGBA", (PIN_W, PIN_H), (*theme["soft_paper"], 255))
        draw = ImageDraw.Draw(canvas)
        header_h = 540
        draw.rectangle([0, 0, PIN_W, header_h], fill=(*theme["rich_header"], 255))

        draw_pill(draw, 70, 74, badge_label, f_eyebrow, (*theme["bright_accent"], 255), (18, 18, 16))
        lines = wrap_lines(draw, short_title, f_title_sans, PIN_W - 140, max_lines=3)
        ty = 166
        for ln in lines:
            draw.text((70, ty), ln, font=f_title_sans, fill=(255, 255, 255))
            ty += 66
        draw.text((70, header_h - 76), f"{cat_label.title()}  •  stock.workflowora.com", font=f_meta, fill=(235, 232, 224))

        # Lower large artwork area
        area_y = header_h + 52
        area_h = PIN_H - area_y - 68
        cw, ch = fit_contain_dims(src.width, src.height, PIN_W - 104, area_h)
        cx, cy = (PIN_W - cw) // 2, area_y + (area_h - ch) // 2
        draw_rounded_image(canvas, src, (cx, cy, cw, ch), radius=24, shadow=True)
        final_img = canvas.convert("RGB")

    # -------------------------------------------------------------------------
    # LAYOUT 6: pure_visual_focus (Organic visual-first pin, minimal subtle tag)
    # -------------------------------------------------------------------------
    else:
        canvas = make_blurred_backdrop(src, blur_radius=32, tint_rgba=(16, 18, 18, 55))
        cw, ch = fit_contain_dims(src.width, src.height, PIN_W - 64, 1140)
        cx, cy = (PIN_W - cw) // 2, (PIN_H - ch) // 2
        draw_rounded_image(canvas, src, (cx, cy, cw, ch), radius=24, shadow=True)

        draw = ImageDraw.Draw(canvas)
        # Only a tiny subtle badge in the bottom-left corner so the Pin looks 100% organic
        draw_pill(draw, 54, PIN_H - 110, badge_label, f_eyebrow, (16, 18, 18, 195), (255, 255, 255), pad_x=20, pad_y=10)
        final_img = canvas.convert("RGB")

    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    final_img.save(out_path, "JPEG", quality=91, optimize=True, progressive=True)
    return True


# =============================================================================
# 5. SMART ANTI-SPAM ASSET SELECTION & RSS 2.0 XML GENERATION
# =============================================================================
def is_seasonal_holiday(asset: dict) -> bool:
    hay = f"{asset.get('title', '')} {asset.get('category', '')}".lower()
    return any(k in hay for k in ("christmas", "santa", "new year 2027", "holiday"))


def resolve_local_thumbnail(asset: dict) -> str:
    for key in ("thumbnail", "thumbnailFallback"):
        p = str(asset.get(key, "") or "").strip()
        if not p or p.startswith(("http://", "https://")):
            continue
        rel = p.lstrip("/")
        if os.path.exists(rel):
            return rel
        decoded = urllib.parse.unquote(rel)
        if os.path.exists(decoded):
            return decoded
    return ""


def build_public_url(rel_or_url: str) -> tuple:
    val = str(rel_or_url or "").strip()
    if not val:
        return "", "image/jpeg"
    if val.startswith(("http://", "https://")):
        parsed = urllib.parse.urlsplit(val)
        encoded_path = urllib.parse.quote(parsed.path, safe="/-_.~")
        url = urllib.parse.urlunsplit((parsed.scheme, parsed.netloc, encoded_path, parsed.query, ""))
    else:
        rel = val.lstrip("/").replace("\\", "/")
        encoded_path = urllib.parse.quote(rel, safe="/-_.~")
        url = f"{SITE_URL}/{encoded_path}"

    ext = os.path.splitext(val.split("?")[0])[1].lower()
    mime = {
        ".png": "image/png",
        ".webp": "image/webp",
        ".gif": "image/gif",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
    }.get(ext, "image/jpeg")
    return url, mime


def pick_next_assets(assets: list, published_ids: set, skip_ids: set, count: int, last_cat: str, last_type: str) -> list:
    candidates = [
        a for a in assets
        if a.get("id")
        and a["id"] not in published_ids
        and a["id"] not in skip_ids
        and a.get("thumbnail")
    ]
    if not candidates:
        return []

    candidates.sort(
        key=lambda a: (
            1 if is_seasonal_holiday(a) else 0,
            0 if a.get("featured") else 1,
            {"bundle": 0, "image": 1, "video": 2}.get(a.get("type", "video"), 3),
            a.get("id", ""),
        )
    )

    chosen = []
    used_types = {last_type} if last_type else set()
    used_cats = {last_cat} if last_cat else set()

    # Pass 1: maximize diversity across both type & category (and differ from yesterday's last item)
    for asset in candidates:
        if len(chosen) >= count:
            break
        t = asset.get("type", "")
        c = asset.get("category", "")
        if t not in used_types and c not in used_cats:
            chosen.append(asset)
            used_types.add(t)
            used_cats.add(c)

    # Pass 2: differ at least on category
    if len(chosen) < count:
        chosen_ids = {a["id"] for a in chosen}
        for asset in candidates:
            if len(chosen) >= count:
                break
            if asset["id"] not in chosen_ids and asset.get("category", "") not in used_cats:
                chosen.append(asset)
                chosen_ids.add(asset["id"])
                used_cats.add(asset.get("category", ""))

    # Pass 3: fill remaining
    if len(chosen) < count:
        chosen_ids = {a["id"] for a in chosen}
        for asset in candidates:
            if len(chosen) >= count:
                break
            if asset["id"] not in chosen_ids:
                chosen.append(asset)
                chosen_ids.add(asset["id"])

    return chosen


def generate_rss_xml(published_records: list, asset_map: dict, now_utc: datetime) -> str:
    recent = list(reversed(published_records[-MAX_FEED_ITEMS:]))
    build_date = format_datetime(now_utc)
    feed_self_url = f"{SITE_URL}/{os.path.basename(FEED_PATH)}"

    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/" xmlns:atom="http://www.w3.org/2005/Atom">',
        "  <channel>",
        f"    <title>{xml_escape(FEED_TITLE)}</title>",
        f"    <link>{xml_escape(SITE_URL + '/')}</link>",
        f"    <description>{xml_escape(FEED_DESCRIPTION)}</description>",
        "    <language>en-us</language>",
        f"    <lastBuildDate>{xml_escape(build_date)}</lastBuildDate>",
        f'    <atom:link href="{xml_escape(feed_self_url)}" rel="self" type="application/rss+xml" />',
    ]

    for rec in recent:
        asset_id = rec["id"]
        asset = asset_map.get(asset_id)
        if not asset:
            continue

        variant = rec.get("copy_variant", stable_seed(asset_id) % 6)
        title = rec.get("pin_title") or build_pin_title(asset, variant)
        desc = rec.get("pin_description") or build_pin_description(asset, variant)

        encoded_id = urllib.parse.quote(asset_id, safe="-_.")
        item_link = f"{SITE_URL}/?asset={encoded_id}#asset={encoded_id}"

        pin_rel = rec.get("pin_image") or ""
        img_source = pin_rel if pin_rel else asset.get("thumbnail", "")
        img_url, img_mime = build_public_url(img_source)
        if not img_url:
            continue

        pub_dt = datetime.fromisoformat(rec["pubDate_iso"])
        pub_rfc2822 = format_datetime(pub_dt)
        guid = f"workflowora-stock-{asset_id}"
        category = clean_text(asset.get("category", "Stock Assets"))

        lines.extend([
            "    <item>",
            f"      <title>{xml_escape(title)}</title>",
            f"      <link>{xml_escape(item_link)}</link>",
            f'      <guid isPermaLink="false">{xml_escape(guid)}</guid>',
            f"      <pubDate>{xml_escape(pub_rfc2822)}</pubDate>",
            f"      <category>{xml_escape(category)}</category>",
            f"      <description>{xml_escape(desc)}</description>",
            f'      <enclosure url="{xml_escape(img_url)}" length="0" type="{xml_escape(img_mime)}" />',
            f'      <media:content url="{xml_escape(img_url)}" medium="image" type="{xml_escape(img_mime)}" />',
            "    </item>",
        ])

    lines.extend([
        "  </channel>",
        "</rss>",
        "",
    ])
    return "\n".join(lines)


def main() -> int:
    assets = load_catalog_assets(CATALOG_PATH)
    asset_map = {a["id"]: a for a in assets if a.get("id")}
    state = load_state(STATE_PATH)

    published_records = state.get("published", [])
    published_ids = {r["id"] for r in published_records if isinstance(r, dict) and r.get("id")}
    skip_ids = set(state.get("skip_ids", []))
    layout_cursor = int(state.get("layout_cursor", len(published_records)))

    last_cat = ""
    last_type = ""
    if published_records:
        last_asset = asset_map.get(published_records[-1].get("id", ""), {})
        last_cat = last_asset.get("category", "")
        last_type = last_asset.get("type", "")

    now_utc = datetime.now(timezone.utc).replace(microsecond=0)
    next_batch = pick_next_assets(assets, published_ids, skip_ids, PINS_PER_DAY, last_cat, last_type)

    if not next_batch and os.path.exists(FEED_PATH):
        print(f"All {len(published_ids)} eligible catalog assets are already in the Pinterest RSS feed.")
        return 0

    for idx, asset in enumerate(next_batch):
        aid = asset["id"]
        layout_name = LAYOUT_NAMES[layout_cursor % len(LAYOUT_NAMES)]
        copy_variant = (layout_cursor + stable_seed(aid)) % 6
        layout_cursor += 1

        # Render unique 2:3 (1000x1500) Pin image into media/pins/<id>-pin.jpg
        pin_rel_path = f"{PINS_DIR.rstrip('/')}/{aid}-pin.jpg"
        local_thumb = resolve_local_thumbnail(asset)
        made_pin = False
        if local_thumb:
            try:
                made_pin = render_pin_2x3(local_thumb, asset, layout_name, pin_rel_path)
            except Exception as exc:
                print(f"Warning: 2:3 render failed for {aid} ({exc}); falling back to original thumbnail.")

        item_dt = now_utc.replace(second=(now_utc.second + idx) % 60)
        pin_title = build_pin_title(asset, copy_variant)
        pin_desc = build_pin_description(asset, copy_variant)

        published_records.append({
            "id": aid,
            "title": asset.get("title", ""),
            "pin_title": pin_title,
            "pin_description": pin_desc,
            "layout": layout_name if made_pin else "original_fallback",
            "copy_variant": copy_variant,
            "pin_image": pin_rel_path if made_pin else "",
            "pubDate_iso": item_dt.isoformat(),
        })
        print(
            f"Dripped {aid} | layout={layout_name if made_pin else 'fallback'} | "
            f"title={pin_title}"
        )

    state["published"] = published_records
    state["layout_cursor"] = layout_cursor
    state["last_run_utc"] = now_utc.isoformat()
    state["total_published"] = len(published_records)
    state["total_catalog_assets"] = len(assets)

    xml_content = generate_rss_xml(published_records, asset_map, now_utc)
    with open(FEED_PATH, "w", encoding="utf-8") as f:
        f.write(xml_content)
    save_state(STATE_PATH, state)

    print(
        f"Updated {FEED_PATH} ({min(len(published_records), MAX_FEED_ITEMS)} items in XML, "
        f"{len(published_records)}/{len(assets)} total dripped)."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())

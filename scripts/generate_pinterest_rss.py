#!/usr/bin/env python3
"""
Workflowora Stock — Atelier Luxury 2:3 Pinterest RSS Engine (v3.1)
==================================================================
Renders studio-grade, Figma/magazine-quality 1000x1500 (2:3) Pinterest Pins
using HTML/CSS + Headless Chrome (Playwright) at 2x Retina supersampling
(2000x3000 -> Lanczos 1000x1500 progressive JPEG), paired with:
  - 6 completely distinct luxury editorial layouts (zero template repetition)
  - 3 full-bleed vertical 9:16 cinema layouts for vertical assets
  - Dynamic per-asset 5-color harmony extraction (harmonized to each asset)
  - Authentic Workflowora Atelier typography (Cormorant Garamond, Plus Jakarta
    Sans, Inter) + real vector W monogram crest
  - Smart uncropped staging for 30x/50x Bundles & 8K Transparent PNG Cutouts
  - 6 varied anti-spam SEO titles & descriptions + category/type spacing
"""

import base64
import colorsys
import hashlib
import html as html_lib
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.parse
from datetime import datetime, timedelta, timezone
from email.utils import format_datetime
from xml.sax.saxutils import escape as xml_escape

from PIL import Image, ImageOps

try:
    from playwright.sync_api import sync_playwright
    HAS_PLAYWRIGHT = True
except ImportError:
    HAS_PLAYWRIGHT = False

SITE_URL = os.environ.get("SITE_URL", "https://stock.workflowora.com").rstrip("/")
CATALOG_PATH = os.environ.get("CATALOG_PATH", "catalog.js")
STATE_PATH = os.environ.get("STATE_PATH", "pinterest-rss-state.json")
FEED_PATH = os.environ.get("FEED_PATH", "pinterest-feed.xml")
PINS_DIR = os.environ.get("PINS_DIR", "media/pins")
PINS_PER_DAY = max(0, int(os.environ.get("PINS_PER_DAY", "2")))
MAX_FEED_ITEMS = max(10, int(os.environ.get("MAX_FEED_ITEMS", "60")))
REGENERATE_EXISTING = os.environ.get("REGENERATE_EXISTING", "false").strip().lower() in ("1", "true", "yes")
ENGINE_VERSION = "atelier_v3"

PIN_W, PIN_H = 1000, 1500

FEED_TITLE = "Workflowora Stock — 4K Motion Loops, 8K Cutouts & Studio Bundles"
FEED_DESCRIPTION = (
    "Curated 4K 60fps seamless motion graphics, 8K transparent PNG studio cutouts, "
    "and commercial vector bundles with lifetime royalty-free licensing."
)

LAYOUT_NAMES = [
    "atelier_monograph",
    "obsidian_cinema",
    "jewel_split_atelier",
    "frosted_ambient_glass",
    "editorial_magazine_cover",
    "quiet_gallery_plate",
]

VERTICAL_LAYOUTS = [
    "vertical_atelier_frame",
    "vertical_pure_gallery",
    "vertical_editorial_mast",
]

GOOGLE_FONTS_LINK = (
    "https://fonts.googleapis.com/css2?"
    "family=Cormorant+Garamond:ital,wght@0,500;0,600;1,500;1,600&"
    "family=Inter:wght@400;500;600;700&"
    "family=Plus+Jakarta+Sans:wght@600;700;800&display=swap"
)

W_MONOGRAM_SVG = (
    '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">'
    '<path d="M3.5 6.5L7.6 17.5H9.9L12 11.4L14.1 17.5H16.4L20.5 6.5H18L15.2 14.3'
    'L13 8H11L8.8 14.3L6 6.5H3.5Z" fill="currentColor"/></svg>'
)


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
            data.setdefault("layout_cursor", len(data.get("published", [])))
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


def esc(text: str) -> str:
    return html_lib.escape(str(text or ""), quote=True)


# =============================================================================
# 2. METADATA & ANTI-SPAM COPY ENGINE
# =============================================================================
def is_transparent_cutout(asset: dict) -> bool:
    hay = " ".join(
        str(asset.get(k, "") or "")
        for k in ("badge", "resolution", "format", "category", "title")
    ).lower()
    return any(tok in hay for tok in ("transparent", "alpha", "isolated png", "cutout"))


def get_short_badge(asset: dict) -> str:
    t = str(asset.get("type", "")).lower()
    res = str(asset.get("resolution", ""))
    title = str(asset.get("title", ""))
    if t == "bundle":
        cnt_m = re.search(r"(\d+)\s*[×x]", title + " " + res)
        cnt_prefix = f"{cnt_m.group(1)}× " if cnt_m else ""
        if "EPS" in res.upper() or "VECTOR" in title.upper():
            return f"{cnt_prefix}EPS & 8K BUNDLE"
        return f"{cnt_prefix}4K PNG BUNDLE"
    if t == "image":
        if is_transparent_cutout(asset):
            return "8K TRANSPARENT PNG" if "8K" in res.upper() else "TRANSPARENT PNG"
        return "8K STOCK IMAGE" if "8K" in res.upper() else "STUDIO VISUAL"
    badge_raw = str(asset.get("badge", "")).upper()
    if "MORPH" in badge_raw or "SIGNATURE" in badge_raw:
        return badge_raw[:24]
    return "4K 60FPS LOOP" if "60" in str(asset.get("fps", "")) or "60fps" in title.lower() else "4K MOTION LOOP"


def get_short_resolution(asset: dict) -> str:
    res = clean_text(asset.get("resolution", ""))
    if "7680" in res or "8K" in res.upper():
        return "8K UHD • 300 DPI"
    if "2160 × 3840" in res or "2160 x 3840" in res:
        return "4K VERTICAL 9:16"
    if "3840" in res or "4K" in res.upper():
        return "4K UHD • 3840×2160"
    if "EPS" in res.upper():
        return "VECTOR EPS + 8K JPG"
    return res[:26] if res else "4K UHD MASTER"


def get_short_format(asset: dict) -> str:
    t = str(asset.get("type", "")).lower()
    if t == "bundle":
        res = str(asset.get("resolution", "")).upper()
        return "ZIP (EPS + 8K)" if "EPS" in res else "ZIP (ALPHA PNG)"
    if t == "image":
        return "ALPHA PNG" if is_transparent_cutout(asset) else "8K JPG / PNG"
    return "MP4 / MOV • 60FPS"


def extract_clean_headline(asset: dict) -> str:
    raw = clean_text(asset.get("title", "Studio Visual Asset"))
    base = re.split(r"\s+[—–-]\s+(?:4K|8K|30×|40×|42×|48×|50×|51×)", raw, maxsplit=1)[0].strip()
    base = re.sub(r"\s*\(Vertical\s*9:16\)", "", base, flags=re.I).strip()
    return base if len(base) >= 10 else raw


def format_editorial_headline_html(title: str) -> str:
    """Styles the final 1-2 meaningful words in Cormorant Garamond italic for luxury craft."""
    words = title.split()
    if len(words) <= 2:
        return f'<em class="serif-accent">{esc(title)}</em>'
    split_count = 2 if len(words) >= 5 and len(" ".join(words[-2:])) <= 20 else 1
    lead = " ".join(words[:-split_count])
    tail = " ".join(words[-split_count:])
    return f'{esc(lead)} <em class="serif-accent">{esc(tail)}</em>'


def build_pin_title(asset: dict, variant: int) -> str:
    raw = clean_text(asset.get("title", "Workflowora Stock Asset"))
    base = extract_clean_headline(asset)
    atype = str(asset.get("type", "")).lower()
    cat = clean_text(asset.get("category", "")).split("&")[0].strip()

    options = [
        raw,
        f"{base} | {get_short_badge(asset).title()}",
        f"{base} for Creators & Editors" if atype == "video" else f"{base} — Clean Studio Asset",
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
        f"{use_case} No subscription required.",
        f"Inspect full resolution ({res}) and color harmony before downloading." if res else use_case,
        f"One-time commercial license{f' ({price_str})' if price_str else ''} — download clean files directly at Workflowora Stock.",
        f"Crafted for {cat.lower()} projects and client campaigns." if cat else use_case,
        f"Preview frame-by-frame or license the clean {get_short_badge(asset).lower()} master directly.",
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
# 3. DYNAMIC PER-ASSET COLOR HARMONY ENGINE
# =============================================================================
def rgb_to_hex(rgb) -> str:
    return "#{:02X}{:02X}{:02X}".format(
        max(0, min(255, int(rgb[0]))),
        max(0, min(255, int(rgb[1]))),
        max(0, min(255, int(rgb[2]))),
    )


def hex_to_rgb(hex_str: str):
    h = str(hex_str or "").strip().lstrip("#")
    if len(h) == 6:
        try:
            return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))
        except ValueError:
            return None
    return None


def adjust_hsv(rgb, s_mult=1.0, v_set=None, v_mult=1.0, s_cap=None, s_floor=0.0):
    r, g, b = [c / 255.0 for c in rgb]
    h, s, v = colorsys.rgb_to_hsv(r, g, b)
    s = min(1.0, max(s_floor, s * s_mult))
    if s_cap is not None:
        s = min(s, s_cap)
    v = v_set if v_set is not None else min(1.0, max(0.0, v * v_mult))
    nr, ng, nb = colorsys.hsv_to_rgb(h, s, v)
    return (int(nr * 255), int(ng * 255), int(nb * 255))


def extract_luxury_palette(img: "Image.Image", asset: dict) -> dict:
    """Extracts 5 authentic harmonious swatches + derived luxury studio tokens."""
    rgb_img = img.convert("RGB").resize((80, 80), Image.Resampling.BILINEAR)
    quant = rgb_img.quantize(colors=10, method=Image.Quantize.MEDIANCUT).convert("RGB")
    raw_colors = sorted(quant.getcolors(80 * 80) or [], key=lambda x: -x[0])

    # Build 5 distinct palette swatches (avoid near-pure white/black)
    swatches = []
    for _, rgb in raw_colors:
        lum = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]
        if lum > 242 or lum < 16:
            continue
        if all(((rgb[0] - c[0]) ** 2 + (rgb[1] - c[1]) ** 2 + (rgb[2] - c[2]) ** 2) ** 0.5 >= 42 for c in swatches):
            swatches.append(rgb)
        if len(swatches) >= 5:
            break

    # Supplement from catalog palette if needed
    if len(swatches) < 5 and isinstance(asset.get("palette"), list):
        for hx in asset["palette"]:
            p = hex_to_rgb(hx)
            if p and p not in swatches:
                swatches.append(p)
            if len(swatches) >= 5:
                break

    fallback_swatches = [(13, 74, 62), (184, 137, 64), (132, 169, 140), (212, 163, 115), (59, 56, 50)]
    for fb in fallback_swatches:
        if len(swatches) >= 5:
            break
        swatches.append(fb)

    # Choose the most expressive accent color for this asset
    accent = swatches[0]
    best_sc = -1.0
    for idx, rgb in enumerate(swatches):
        _, s, v = colorsys.rgb_to_hsv(rgb[0] / 255.0, rgb[1] / 255.0, rgb[2] / 255.0)
        if 0.18 <= v <= 0.90:
            sc = s * 1.55 + (0.25 if idx == 0 else 0.0)
            if sc > best_sc:
                best_sc = sc
                accent = rgb

    # Derived atelier tokens uniquely tinted to this asset
    deep_bg = adjust_hsv(accent, s_mult=0.68, v_set=0.10, s_cap=0.52)
    deep_bg2 = adjust_hsv(accent, s_mult=0.78, v_set=0.17, s_cap=0.58)
    jewel_top = adjust_hsv(accent, s_mult=0.88, v_set=0.25, s_cap=0.72, s_floor=0.28)
    jewel_bot = adjust_hsv(accent, s_mult=0.92, v_set=0.15, s_cap=0.76, s_floor=0.28)
    paper_bg = adjust_hsv(accent, s_mult=0.14, v_set=0.97, s_cap=0.06)
    mat_bg = adjust_hsv(accent, s_mult=0.20, v_set=0.93, s_cap=0.09)
    luminous = adjust_hsv(accent, s_mult=0.75, v_set=0.88, s_cap=0.44)
    gold = (231, 201, 146)

    return {
        "swatches": [rgb_to_hex(c) for c in swatches[:5]],
        "accent": rgb_to_hex(accent),
        "deep": rgb_to_hex(deep_bg),
        "deep2": rgb_to_hex(deep_bg2),
        "jewel_top": rgb_to_hex(jewel_top),
        "jewel_bot": rgb_to_hex(jewel_bot),
        "paper": rgb_to_hex(paper_bg),
        "mat": rgb_to_hex(mat_bg),
        "luminous": rgb_to_hex(luminous),
        "gold": rgb_to_hex(gold),
    }


def image_to_data_uri(local_path: str) -> tuple:
    """Loads local image, detects alpha/aspect, and returns (data_uri, width, height, has_alpha, pil_img)."""
    im = Image.open(local_path)
    has_alpha = im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info)
    w, h = im.size

    # Resize very large 4K/8K source files down to <=1800px so base64 HTML loads instantaneously in Chrome
    max_dim = 1800
    work = im.convert("RGBA") if has_alpha else im.convert("RGB")
    if max(w, h) > max_dim:
        work.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)

    buf = io.BytesIO()
    if has_alpha:
        work.save(buf, format="PNG", optimize=True)
        mime = "image/png"
    else:
        work.save(buf, format="JPEG", quality=92, optimize=True)
        mime = "image/jpeg"

    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:{mime};base64,{b64}", w, h, has_alpha, work


# =============================================================================
# 4. ATELIER LUXURY HTML/CSS TEMPLATES (6 HORIZONTAL + 3 VERTICAL)
# =============================================================================
COMMON_BASE_CSS = f"""
  @import url('{GOOGLE_FONTS_LINK}');
  * {{ box-sizing: border-box; margin: 0; padding: 0; }}
  html, body {{
    width: {PIN_W}px;
    height: {PIN_H}px;
    overflow: hidden;
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
    font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
  }}
  .pin {{
    position: relative;
    width: {PIN_W}px;
    height: {PIN_H}px;
    overflow: hidden;
  }}
  .serif-accent {{
    font-family: 'Cormorant Garamond', Georgia, serif;
    font-style: italic;
    font-weight: 600;
    letter-spacing: -0.005em;
  }}
  .grain {{
    position: absolute;
    inset: 0;
    pointer-events: none;
    opacity: 0.045;
    background-image: url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
    z-index: 90;
  }}
  .alpha-stage {{
    background-color: #f6f4ef;
    background-image:
      linear-gradient(45deg, #eae6dc 25%, transparent 25%),
      linear-gradient(-45deg, #eae6dc 25%, transparent 25%),
      linear-gradient(45deg, transparent 75%, #eae6dc 75%),
      linear-gradient(-45deg, transparent 75%, #eae6dc 75%);
    background-size: 28px 28px;
    background-position: 0 0, 0 14px, 14px -14px, -14px 0;
  }}
  .monogram-badge {{
    width: 34px;
    height: 34px;
    border-radius: 10px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }}
  .monogram-badge svg {{ width: 19px; height: 19px; display: block; }}
"""


def build_pin_html(asset: dict, data_uri: str, has_alpha: bool, is_vertical: bool, theme: dict, layout_name: str, issue_num: int) -> str:
    headline_plain = extract_clean_headline(asset)
    headline_html = format_editorial_headline_html(headline_plain)
    cat_upper = clean_text(asset.get("category", "STUDIO ARCHIVE")).upper()
    cat_short = cat_upper.split("&")[0].strip()
    badge = get_short_badge(asset)
    res_short = get_short_resolution(asset)
    fmt_short = get_short_format(asset)
    is_cutout_or_bundle = has_alpha or asset.get("type") == "bundle" or is_transparent_cutout(asset)
    archive_code = f"NO. {issue_num:03d}"

    swatches_html = "".join(
        f'<span class="sw-item"><i style="background:{hx}"></i><em>{hx}</em></span>'
        for hx in theme["swatches"]
    )
    swatches_dots_html = "".join(
        f'<i class="sw-dot" style="background:{hx}"></i>'
        for hx in theme["swatches"]
    )

    # Dynamic title sizing so long titles never clip or wrap awkwardly
    tlen = len(headline_plain)
    title_px = 54 if tlen <= 32 else (47 if tlen <= 48 else 41)
    mag_px = 68 if tlen <= 28 else (58 if tlen <= 44 else 50)

    # =========================================================================
    # VERTICAL 9:16 ASSETS (3 LUXURY FULL-BLEED VARIATIONS)
    # =========================================================================
    if is_vertical:
        if layout_name == "vertical_pure_gallery":
            body = f"""
            <style>
              {COMMON_BASE_CSS}
              .v-bg {{ position:absolute; inset:0; width:100%; height:100%; object-fit:cover; }}
              .v-pill {{
                position:absolute; left:46px; bottom:46px;
                display:inline-flex; align-items:center; gap:10px;
                padding:11px 20px; border-radius:999px;
                background:rgba(14,16,15,0.68);
                backdrop-filter:blur(16px);
                border:1px solid rgba(255,255,255,0.22);
                color:#f7f5f0; font-size:16px; font-weight:700;
                letter-spacing:0.12em; text-transform:uppercase;
              }}
              .v-pill .dot {{ width:8px; height:8px; border-radius:50%; background:{theme['gold']}; }}
            </style>
            <div class="pin">
              <img class="v-bg" src="{data_uri}" alt="" />
              <div class="v-pill"><span class="dot"></span>{esc(badge)}</div>
            </div>
            """
        elif layout_name == "vertical_editorial_mast":
            body = f"""
            <style>
              {COMMON_BASE_CSS}
              .v-bg {{ position:absolute; inset:0; width:100%; height:100%; object-fit:cover; }}
              .v-top-grad {{
                position:absolute; top:0; left:0; right:0; height:280px;
                background:linear-gradient(180deg, rgba(10,12,12,0.72) 0%, rgba(10,12,12,0) 100%);
              }}
              .v-bot-grad {{
                position:absolute; bottom:0; left:0; right:0; height:520px;
                background:linear-gradient(0deg, rgba(8,10,10,0.88) 0%, rgba(8,10,10,0.45) 58%, rgba(8,10,10,0) 100%);
              }}
              .v-mast {{
                position:absolute; top:48px; left:54px; right:54px;
                display:flex; align-items:center; justify-content:space-between;
                color:#ffffff;
              }}
              .v-brand {{ display:flex; align-items:center; gap:12px; font-size:18px; font-weight:700; letter-spacing:0.14em; text-transform:uppercase; }}
              .v-tag {{
                padding:8px 18px; border-radius:999px;
                background:rgba(255,255,255,0.16); backdrop-filter:blur(12px);
                border:1px solid rgba(255,255,255,0.28);
                font-size:15px; font-weight:700; letter-spacing:0.1em; text-transform:uppercase;
              }}
              .v-foot {{
                position:absolute; left:54px; right:54px; bottom:56px; color:#ffffff;
              }}
              .v-cat {{ font-size:16px; font-weight:700; letter-spacing:0.18em; text-transform:uppercase; color:{theme['gold']}; margin-bottom:14px; }}
              .v-title {{ font-family:'Plus Jakarta Sans',sans-serif; font-size:{title_px}px; font-weight:700; line-height:1.12; letter-spacing:-0.025em; margin-bottom:22px; }}
              .v-title .serif-accent {{ font-size:1.16em; color:{theme['gold']}; font-weight:500; }}
              .v-meta {{ display:flex; justify-content:space-between; align-items:center; padding-top:18px; border-top:1px solid rgba(255,255,255,0.24); font-size:16px; color:rgba(255,255,255,0.82); letter-spacing:0.06em; }}
            </style>
            <div class="pin">
              <img class="v-bg" src="{data_uri}" alt="" />
              <div class="v-top-grad"></div>
              <div class="v-bot-grad"></div>
              <div class="v-mast">
                <div class="v-brand">
                  <span class="monogram-badge" style="background:rgba(255,255,255,0.18);border:1px solid rgba(255,255,255,0.3);color:#fff;">{W_MONOGRAM_SVG}</span>
                  <span>WORKFLOWORA</span>
                </div>
                <span class="v-tag">{esc(badge)}</span>
              </div>
              <div class="v-foot">
                <div class="v-cat">{esc(cat_upper)} • {esc(archive_code)}</div>
                <h1 class="v-title">{headline_html}</h1>
                <div class="v-meta">
                  <span>{esc(res_short)}</span>
                  <span>stock.workflowora.com</span>
                </div>
              </div>
            </div>
            """
        else:  # vertical_atelier_frame
            body = f"""
            <style>
              {COMMON_BASE_CSS}
              .v-bg {{ position:absolute; inset:0; width:100%; height:100%; object-fit:cover; }}
              .v-frame {{
                position:absolute; inset:30px; border-radius:20px;
                border:1.5px solid rgba(231,201,146,0.52);
                pointer-events:none; z-index:20;
              }}
              .v-scrim {{
                position:absolute; left:0; right:0; bottom:0; height:470px;
                background:linear-gradient(0deg, rgba(10,12,12,0.92) 0%, rgba(10,12,12,0.52) 55%, rgba(10,12,12,0) 100%);
                z-index:10;
              }}
              .v-copy {{
                position:absolute; left:68px; right:68px; bottom:68px; z-index:30; text-align:center; color:#ffffff;
              }}
              .v-kicker {{
                display:inline-block; padding:7px 18px; border-radius:999px;
                background:rgba(231,201,146,0.18); border:1px solid rgba(231,201,146,0.5);
                color:{theme['gold']}; font-size:15px; font-weight:700; letter-spacing:0.16em; text-transform:uppercase;
                margin-bottom:18px;
              }}
              .v-title {{ font-family:'Cormorant Garamond',Georgia,serif; font-size:{mag_px}px; font-weight:600; line-height:1.06; margin-bottom:18px; }}
              .v-title .serif-accent {{ color:{theme['gold']}; }}
              .v-sub {{ font-size:16px; letter-spacing:0.14em; text-transform:uppercase; color:rgba(255,255,255,0.78); }}
            </style>
            <div class="pin">
              <img class="v-bg" src="{data_uri}" alt="" />
              <div class="v-scrim"></div>
              <div class="v-frame"></div>
              <div class="v-copy">
                <div class="v-kicker">{esc(badge)}</div>
                <h1 class="v-title">{headline_html}</h1>
                <div class="v-sub">{esc(cat_short)} &nbsp;•&nbsp; stock.workflowora.com</div>
              </div>
            </div>
            """
        return f"<!DOCTYPE html><html><head><meta charset='utf-8'></head><body>{body}</body></html>"

    # =========================================================================
    # LAYOUT 1: atelier_monograph (Sunlit Alabaster Editorial + Color Harmony)
    # =========================================================================
    if layout_name == "atelier_monograph":
        stage_cls = "art-box alpha-stage" if has_alpha else "art-box"
        img_fit = "contain" if is_cutout_or_bundle else "cover"
        img_pad = "24px" if is_cutout_or_bundle else "0"
        body = f"""
        <style>
          {COMMON_BASE_CSS}
          .pin {{
            background: linear-gradient(165deg, {theme['paper']} 0%, {theme['mat']} 100%);
            color: #161513;
            padding: 58px 60px 54px;
            display: flex;
            flex-direction: column;
          }}
          .outer-rule {{
            position: absolute; inset: 24px;
            border: 1px solid rgba(20,19,17,0.13);
            border-radius: 18px; pointer-events: none;
          }}
          .top-bar {{
            display: flex; align-items: center; justify-content: space-between;
            padding-bottom: 24px; border-bottom: 1px solid rgba(20,19,17,0.12);
            margin-bottom: 34px;
          }}
          .brand-lockup {{ display:flex; align-items:center; gap:12px; }}
          .brand-label {{ font-family:'Plus Jakarta Sans',sans-serif; font-size:17px; font-weight:800; letter-spacing:0.12em; text-transform:uppercase; color:#161513; }}
          .archive-tag {{ font-size:15px; font-weight:700; letter-spacing:0.16em; color:{theme['jewel_top']}; text-transform:uppercase; }}
          .art-wrap {{
            position: relative; width: 100%; height: 610px;
            border-radius: 22px; overflow: hidden;
            box-shadow: 0 28px 64px rgba(18,17,15,0.14), 0 4px 16px rgba(18,17,15,0.06);
            border: 1px solid rgba(20,19,17,0.08);
            margin-bottom: 42px;
            background: #ffffff;
          }}
          .art-box {{ width:100%; height:100%; display:flex; align-items:center; justify-content:center; padding:{img_pad}; }}
          .art-box img {{ width:100%; height:100%; object-fit:{img_fit}; border-radius:12px; }}
          .art-pill {{
            position:absolute; top:20px; left:20px;
            padding:9px 18px; border-radius:999px;
            background:rgba(20,19,17,0.82); backdrop-filter:blur(10px);
            color:{theme['gold']}; font-size:14px; font-weight:800; letter-spacing:0.12em; text-transform:uppercase;
          }}
          .eyebrow {{ font-size:15px; font-weight:700; letter-spacing:0.18em; text-transform:uppercase; color:{theme['jewel_top']}; margin-bottom:14px; }}
          .headline {{
            font-family:'Plus Jakarta Sans',sans-serif; font-size:{title_px}px; font-weight:700;
            line-height:1.12; letter-spacing:-0.03em; color:#141311; margin-bottom:32px;
          }}
          .headline .serif-accent {{ font-size:1.18em; color:{theme['jewel_top']}; }}
          .harmony-row {{
            display:flex; align-items:center; justify-content:space-between;
            padding:18px 22px; border-radius:16px;
            background:rgba(255,255,255,0.72); border:1px solid rgba(20,19,17,0.08);
            margin-top:auto; margin-bottom:26px;
          }}
          .harmony-lbl {{ font-size:13px; font-weight:700; letter-spacing:0.16em; text-transform:uppercase; color:#6d685e; }}
          .harmony-list {{ display:flex; align-items:center; gap:16px; }}
          .sw-item {{ display:flex; flex-direction:column; align-items:center; gap:5px; }}
          .sw-item i {{ width:32px; height:32px; border-radius:50%; display:block; border:2px solid #ffffff; box-shadow:0 2px 8px rgba(0,0,0,0.14); }}
          .sw-item em {{ font-style:normal; font-size:11px; font-weight:600; color:#6d685e; font-family:ui-monospace,monospace; }}
          .footer-bar {{
            display:flex; align-items:center; justify-content:space-between;
            font-size:15px; font-weight:600; color:#5a564d; letter-spacing:0.06em;
          }}
          .footer-domain {{ color:{theme['jewel_top']}; font-weight:700; }}
        </style>
        <div class="pin">
          <div class="grain"></div>
          <div class="outer-rule"></div>
          <div class="top-bar">
            <div class="brand-lockup">
              <span class="monogram-badge" style="background:{theme['jewel_top']};color:#fff;">{W_MONOGRAM_SVG}</span>
              <span class="brand-label">Workflowora Atelier</span>
            </div>
            <span class="archive-tag">Curated Edition • {esc(archive_code)}</span>
          </div>
          <div class="art-wrap">
            <div class="{stage_cls}"><img src="{data_uri}" alt="" /></div>
            <span class="art-pill">{esc(badge)}</span>
          </div>
          <div class="eyebrow">{esc(cat_upper)}</div>
          <h1 class="headline">{headline_html}</h1>
          <div class="harmony-row">
            <span class="harmony-lbl">Color Harmony</span>
            <div class="harmony-list">{swatches_html}</div>
          </div>
          <div class="footer-bar">
            <span>{esc(res_short)} &nbsp;•&nbsp; ROYALTY-FREE MASTER</span>
            <span class="footer-domain">stock.workflowora.com</span>
          </div>
        </div>
        """

    # =========================================================================
    # LAYOUT 2: obsidian_cinema (Dark Luxury Collector Poster + Gold Hairline)
    # =========================================================================
    elif layout_name == "obsidian_cinema":
        art_bg = "alpha-stage" if has_alpha else "cinema-img-bg"
        img_fit = "contain" if is_cutout_or_bundle else "cover"
        img_pad = "20px" if is_cutout_or_bundle else "0"
        body = f"""
        <style>
          {COMMON_BASE_CSS}
          .pin {{
            background: radial-gradient(ellipse 85% 55% at 50% 34%, {theme['deep2']} 0%, {theme['deep']} 68%, #070808 100%);
            color: #f8f6f1;
            padding: 62px 60px 56px;
            display: flex;
            flex-direction: column;
          }}
          .gold-frame {{
            position: absolute; inset: 24px;
            border: 1px solid rgba(231,201,146,0.32);
            border-radius: 20px; pointer-events: none;
          }}
          .top-row {{
            display:flex; align-items:center; justify-content:space-between;
            margin-bottom: 42px;
          }}
          .brand-wrap {{ display:flex; align-items:center; gap:12px; }}
          .brand-txt {{ font-family:'Plus Jakarta Sans',sans-serif; font-size:16px; font-weight:700; letter-spacing:0.18em; text-transform:uppercase; color:{theme['gold']}; }}
          .spec-pill {{
            padding:9px 20px; border-radius:999px;
            background:rgba(231,201,146,0.12); border:1px solid rgba(231,201,146,0.42);
            color:{theme['gold']}; font-size:14px; font-weight:700; letter-spacing:0.14em; text-transform:uppercase;
          }}
          .cinema-stage {{
            position:relative; width:100%; height:570px;
            border-radius:20px; overflow:hidden;
            border:1px solid rgba(255,255,255,0.14);
            box-shadow: 0 36px 80px rgba(0,0,0,0.58), 0 0 90px rgba(231,201,146,0.08);
            margin-bottom: 46px;
            display:flex; align-items:center; justify-content:center;
            padding:{img_pad};
          }}
          .cinema-img-bg {{ background:#0a0b0b; }}
          .cinema-stage img {{ width:100%; height:100%; object-fit:{img_fit}; border-radius:10px; }}
          .cat-kicker {{ font-size:15px; font-weight:700; letter-spacing:0.2em; text-transform:uppercase; color:rgba(231,201,146,0.82); margin-bottom:14px; }}
          .headline {{
            font-family:'Plus Jakarta Sans',sans-serif; font-size:{title_px}px; font-weight:700;
            line-height:1.12; letter-spacing:-0.025em; color:#ffffff; margin-bottom:36px;
          }}
          .headline .serif-accent {{ font-size:1.18em; color:{theme['gold']}; font-weight:500; }}
          .spec-grid {{
            display:grid; grid-template-columns:repeat(3, 1fr); gap:16px;
            padding:22px 24px; border-radius:16px;
            background:rgba(255,255,255,0.045); border:1px solid rgba(255,255,255,0.10);
            margin-top:auto; margin-bottom:30px;
          }}
          .spec-cell span {{ display:block; font-size:12px; font-weight:700; letter-spacing:0.15em; text-transform:uppercase; color:rgba(255,255,255,0.48); margin-bottom:6px; }}
          .spec-cell strong {{ display:block; font-size:17px; font-weight:600; color:#ffffff; }}
          .spec-cell strong.gold {{ color:{theme['gold']}; }}
          .foot {{
            display:flex; align-items:center; justify-content:space-between;
            padding-top:20px; border-top:1px solid rgba(231,201,146,0.22);
            font-size:16px; color:rgba(255,255,255,0.7); letter-spacing:0.08em;
          }}
          .foot-dots {{ display:flex; align-items:center; gap:8px; }}
          .sw-dot {{ width:16px; height:16px; border-radius:50%; display:inline-block; border:1.5px solid rgba(255,255,255,0.35); }}
        </style>
        <div class="pin">
          <div class="grain"></div>
          <div class="gold-frame"></div>
          <div class="top-row">
            <div class="brand-wrap">
              <span class="monogram-badge" style="background:rgba(231,201,146,0.14);border:1px solid rgba(231,201,146,0.45);color:{theme['gold']};">{W_MONOGRAM_SVG}</span>
              <span class="brand-txt">Workflowora Stock</span>
            </div>
            <span class="spec-pill">{esc(badge)}</span>
          </div>
          <div class="cinema-stage {art_bg}"><img src="{data_uri}" alt="" /></div>
          <div class="cat-kicker">{esc(cat_upper)}</div>
          <h1 class="headline">{headline_html}</h1>
          <div class="spec-grid">
            <div class="spec-cell"><span>Resolution</span><strong>{esc(res_short)}</strong></div>
            <div class="spec-cell"><span>Format</span><strong>{esc(fmt_short)}</strong></div>
            <div class="spec-cell"><span>License</span><strong class="gold">Commercial</strong></div>
          </div>
          <div class="foot">
            <div class="foot-dots">{swatches_dots_html}</div>
            <span>stock.workflowora.com</span>
          </div>
        </div>
        """

    # =========================================================================
    # LAYOUT 3: jewel_split_atelier (Signature Jewel-Tone Top + Floating Art)
    # =========================================================================
    elif layout_name == "jewel_split_atelier":
        art_bg = "alpha-stage" if has_alpha else "white-stage"
        img_fit = "contain" if is_cutout_or_bundle else "cover"
        img_pad = "22px" if is_cutout_or_bundle else "0"
        body = f"""
        <style>
          {COMMON_BASE_CSS}
          .pin {{ background:{theme['paper']}; display:flex; flex-direction:column; }}
          .jewel-top {{
            position:relative; height:675px; padding:66px 64px 120px;
            background: linear-gradient(155deg, {theme['jewel_top']} 0%, {theme['jewel_bot']} 100%);
            color:#ffffff; overflow:hidden;
          }}
          .jewel-top::before {{
            content:''; position:absolute; width:560px; height:560px; right:-160px; top:-160px;
            border-radius:50%; background:radial-gradient(circle, rgba(231,201,146,0.28) 0%, transparent 68%);
          }}
          .jewel-border {{
            position:absolute; inset:24px 24px 0 24px;
            border-top:1px solid rgba(231,201,146,0.38);
            border-left:1px solid rgba(231,201,146,0.38);
            border-right:1px solid rgba(231,201,146,0.38);
            border-radius:18px 18px 0 0; pointer-events:none;
          }}
          .top-meta {{
            position:relative; display:flex; align-items:center; justify-content:space-between;
            margin-bottom:44px;
          }}
          .pill-gold {{
            display:inline-flex; align-items:center; gap:8px;
            padding:9px 20px; border-radius:999px;
            background:{theme['gold']}; color:#141311;
            font-size:14px; font-weight:800; letter-spacing:0.12em; text-transform:uppercase;
          }}
          .cat-lbl {{ font-size:14px; font-weight:700; letter-spacing:0.18em; color:rgba(255,255,255,0.78); text-transform:uppercase; }}
          .headline {{
            position:relative; font-family:'Plus Jakarta Sans',sans-serif;
            font-size:{title_px + 2}px; font-weight:700; line-height:1.12; letter-spacing:-0.028em;
            color:#ffffff; margin-bottom:20px;
          }}
          .headline .serif-accent {{ font-size:1.18em; color:{theme['gold']}; font-weight:500; }}
          .subline {{
            position:relative; font-size:21px; color:rgba(255,255,255,0.82); font-weight:400; letter-spacing:0.01em;
          }}
          .float-card {{
            position:relative; z-index:20;
            margin: -115px 56px 0;
            height: 675px;
            border-radius: 26px;
            overflow: hidden;
            background: #ffffff;
            border: 8px solid #ffffff;
            box-shadow: 0 34px 72px rgba(14,18,16,0.22), 0 8px 20px rgba(14,18,16,0.08);
            display:flex; align-items:center; justify-content:center;
            padding:{img_pad};
          }}
          .white-stage {{ background:#f6f4ef; }}
          .float-card img {{ width:100%; height:100%; object-fit:{img_fit}; border-radius:18px; }}
          .bottom-bar {{
            margin-top:auto; padding:0 62px 54px;
            display:flex; align-items:center; justify-content:space-between;
          }}
          .b-left {{ display:flex; align-items:center; gap:12px; }}
          .b-name {{ font-family:'Plus Jakarta Sans',sans-serif; font-size:18px; font-weight:800; color:#141311; letter-spacing:-0.01em; }}
          .b-domain {{ font-size:16px; font-weight:700; color:{theme['jewel_top']}; letter-spacing:0.06em; }}
        </style>
        <div class="pin">
          <div class="grain"></div>
          <div class="jewel-top">
            <div class="jewel-border"></div>
            <div class="top-meta">
              <span class="pill-gold">{esc(badge)}</span>
              <span class="cat-lbl">{esc(cat_short)}</span>
            </div>
            <h1 class="headline">{headline_html}</h1>
            <div class="subline">{esc(res_short)} &nbsp;•&nbsp; Instant Clean Master Download</div>
          </div>
          <div class="float-card {art_bg}"><img src="{data_uri}" alt="" /></div>
          <div class="bottom-bar">
            <div class="b-left">
              <span class="monogram-badge" style="background:{theme['jewel_top']};color:#fff;">{W_MONOGRAM_SVG}</span>
              <span class="b-name">Workflowora Stock</span>
            </div>
            <span class="b-domain">stock.workflowora.com</span>
          </div>
        </div>
        """

    # =========================================================================
    # LAYOUT 4: frosted_ambient_glass (Rich Ambient Blur + Frosted Glass Card)
    # =========================================================================
    elif layout_name == "frosted_ambient_glass":
        art_bg = "alpha-stage" if has_alpha else "glass-inner-bg"
        img_fit = "contain" if is_cutout_or_bundle else "cover"
        img_pad = "20px" if is_cutout_or_bundle else "0"
        body = f"""
        <style>
          {COMMON_BASE_CSS}
          .pin {{ background:{theme['deep']}; position:relative; }}
          .ambient-bg {{
            position:absolute; inset:-40px; width:calc(100% + 80px); height:calc(100% + 80px);
            object-fit:cover; filter:blur(42px) saturate(1.25) brightness(0.62);
            transform:scale(1.06);
          }}
          .ambient-tint {{
            position:absolute; inset:0;
            background:linear-gradient(180deg, rgba(10,14,13,0.32) 0%, rgba(10,14,13,0.52) 100%);
          }}
          .content {{
            position:relative; z-index:10; height:100%;
            padding: 72px 58px 66px;
            display:flex; flex-direction:column; align-items:center; justify-content:space-between;
          }}
          .top-pill {{
            padding:10px 24px; border-radius:999px;
            background:rgba(255,255,255,0.16); backdrop-filter:blur(16px);
            border:1px solid rgba(255,255,255,0.32);
            color:#ffffff; font-size:15px; font-weight:700; letter-spacing:0.16em; text-transform:uppercase;
          }}
          .hero-frame {{
            width:100%; height:640px; border-radius:28px; overflow:hidden;
            border:1.5px solid rgba(255,255,255,0.28);
            box-shadow:0 36px 86px rgba(0,0,0,0.48);
            display:flex; align-items:center; justify-content:center;
            padding:{img_pad};
          }}
          .glass-inner-bg {{ background:#111; }}
          .hero-frame img {{ width:100%; height:100%; object-fit:{img_fit}; border-radius:16px; }}
          .glass-plate {{
            width:100%; padding:42px 46px 38px; border-radius:28px;
            background:rgba(252,250,245,0.92); backdrop-filter:blur(26px);
            border:1px solid rgba(255,255,255,0.85);
            box-shadow:0 24px 60px rgba(0,0,0,0.28);
            text-align:center; color:#141311;
          }}
          .g-cat {{ font-size:14px; font-weight:700; letter-spacing:0.18em; text-transform:uppercase; color:{theme['jewel_top']}; margin-bottom:14px; }}
          .g-title {{
            font-family:'Plus Jakarta Sans',sans-serif; font-size:{title_px - 2}px; font-weight:700;
            line-height:1.14; letter-spacing:-0.025em; margin-bottom:22px; color:#141311;
          }}
          .g-title .serif-accent {{ font-size:1.16em; color:{theme['jewel_top']}; }}
          .g-foot {{
            display:inline-flex; align-items:center; gap:12px;
            padding-top:18px; border-top:1px solid rgba(20,19,17,0.12);
            font-size:16px; font-weight:600; color:#57534a; letter-spacing:0.05em;
          }}
        </style>
        <div class="pin">
          <img class="ambient-bg" src="{data_uri}" alt="" />
          <div class="ambient-tint"></div>
          <div class="grain"></div>
          <div class="content">
            <span class="top-pill">{esc(badge)}</span>
            <div class="hero-frame {art_bg}"><img src="{data_uri}" alt="" /></div>
            <div class="glass-plate">
              <div class="g-cat">{esc(cat_upper)} • {esc(res_short)}</div>
              <h1 class="g-title">{headline_html}</h1>
              <div class="g-foot">
                <span class="monogram-badge" style="width:28px;height:28px;border-radius:8px;background:{theme['jewel_top']};color:#fff;">{W_MONOGRAM_SVG}</span>
                <span>stock.workflowora.com</span>
              </div>
            </div>
          </div>
        </div>
        """

    # =========================================================================
    # LAYOUT 5: editorial_magazine_cover (Silk-Gradient Magazine Cover)
    # =========================================================================
    elif layout_name == "editorial_magazine_cover":
        if is_cutout_or_bundle:
            top_media_html = f"""
              <img class="mag-blur" src="{data_uri}" alt="" />
              <div class="mag-center-stage {'alpha-stage' if has_alpha else ''}">
                <img src="{data_uri}" alt="" />
              </div>
            """
        else:
            top_media_html = f'<img class="mag-full" src="{data_uri}" alt="" />'

        body = f"""
        <style>
          {COMMON_BASE_CSS}
          .pin {{ background:{theme['deep']}; color:#ffffff; }}
          .mag-full {{ position:absolute; inset:0; width:100%; height:100%; object-fit:cover; }}
          .mag-blur {{
            position:absolute; inset:-30px; width:calc(100% + 60px); height:calc(100% + 60px);
            object-fit:cover; filter:blur(36px) brightness(0.55);
          }}
          .mag-center-stage {{
            position:absolute; top:140px; left:62px; right:62px; height:670px;
            border-radius:24px; overflow:hidden; padding:24px;
            background:#f7f5ef; display:flex; align-items:center; justify-content:center;
            box-shadow:0 36px 80px rgba(0,0,0,0.48);
          }}
          .mag-center-stage img {{ width:100%; height:100%; object-fit:contain; }}
          .mag-top-scrim {{
            position:absolute; top:0; left:0; right:0; height:240px;
            background:linear-gradient(180deg, rgba(8,10,10,0.72) 0%, rgba(8,10,10,0) 100%);
            z-index:10;
          }}
          .mag-bot-scrim {{
            position:absolute; bottom:0; left:0; right:0; height:760px;
            background:linear-gradient(0deg, {theme['deep']} 0%, {theme['deep']}E8 44%, rgba(8,10,10,0.52) 76%, rgba(8,10,10,0) 100%);
            z-index:10;
          }}
          .mag-header {{
            position:absolute; top:48px; left:60px; right:60px; z-index:20;
            display:flex; align-items:center; justify-content:space-between;
            font-size:15px; font-weight:700; letter-spacing:0.22em; text-transform:uppercase;
            color:rgba(255,255,255,0.88);
          }}
          .mag-body {{
            position:absolute; left:60px; right:60px; bottom:62px; z-index:20;
          }}
          .mag-kicker {{
            font-size:15px; font-weight:700; letter-spacing:0.2em; text-transform:uppercase;
            color:{theme['gold']}; margin-bottom:18px;
          }}
          .mag-title {{
            font-family:'Cormorant Garamond',Georgia,serif; font-size:{mag_px}px; font-weight:600;
            line-height:1.05; letter-spacing:-0.01em; color:#ffffff; margin-bottom:28px;
          }}
          .mag-title .serif-accent {{ color:{theme['gold']}; }}
          .mag-rule {{ width:96px; height:2px; background:{theme['gold']}; margin-bottom:24px; }}
          .mag-foot {{
            display:flex; align-items:center; justify-content:space-between;
            font-size:16px; color:rgba(255,255,255,0.82); letter-spacing:0.06em;
          }}
          .mag-badge {{
            padding:8px 18px; border-radius:999px;
            background:rgba(255,255,255,0.14); border:1px solid rgba(255,255,255,0.28);
            font-size:14px; font-weight:700; letter-spacing:0.12em; text-transform:uppercase; color:#fff;
          }}
        </style>
        <div class="pin">
          {top_media_html}
          <div class="mag-top-scrim"></div>
          <div class="mag-bot-scrim"></div>
          <div class="grain"></div>
          <div class="mag-header">
            <span>WORKFLOWORA ATELIER</span>
            <span>{esc(archive_code)}</span>
          </div>
          <div class="mag-body">
            <div class="mag-kicker">{esc(cat_upper)}</div>
            <h1 class="mag-title">{headline_html}</h1>
            <div class="mag-rule"></div>
            <div class="mag-foot">
              <span class="mag-badge">{esc(badge)}</span>
              <span>stock.workflowora.com</span>
            </div>
          </div>
        </div>
        """

    # =========================================================================
    # LAYOUT 6: quiet_gallery_plate (Museum Minimalist — Organic Anti-Spam)
    # =========================================================================
    else:
        art_bg = "alpha-stage" if has_alpha else "gal-inner"
        img_fit = "contain" if is_cutout_or_bundle else "cover"
        img_pad = "22px" if is_cutout_or_bundle else "0"
        body = f"""
        <style>
          {COMMON_BASE_CSS}
          .pin {{
            background: {theme['mat']};
            padding: 86px 70px 76px;
            display:flex; flex-direction:column; align-items:center; justify-content:space-between;
            color:#181715;
          }}
          .inner-mat {{
            position:absolute; inset:34px;
            border:1px solid rgba(20,19,17,0.11);
            border-radius:16px; pointer-events:none;
          }}
          .gal-frame {{
            width:100%; height:930px;
            border-radius:16px; overflow:hidden;
            background:#ffffff; padding:18px;
            box-shadow:0 30px 70px rgba(20,19,17,0.12), 0 4px 12px rgba(20,19,17,0.05);
          }}
          .gal-media {{
            width:100%; height:100%; border-radius:10px; overflow:hidden;
            display:flex; align-items:center; justify-content:center;
            padding:{img_pad};
          }}
          .gal-inner {{ background:#f3efe7; }}
          .gal-media img {{ width:100%; height:100%; object-fit:{img_fit}; }}
          .plaque {{
            width:100%; text-align:center; padding:0 24px;
          }}
          .plaque-title {{
            font-family:'Cormorant Garamond',Georgia,serif; font-size:{min(54, title_px + 4)}px; font-weight:600;
            line-height:1.12; color:#151412; margin-bottom:16px;
          }}
          .plaque-title .serif-accent {{ color:{theme['jewel_top']}; }}
          .plaque-meta {{
            font-size:15px; font-weight:700; letter-spacing:0.18em; text-transform:uppercase;
            color:#6d685e; margin-bottom:18px;
          }}
          .plaque-sw {{ display:inline-flex; align-items:center; gap:10px; }}
          .sw-dot {{ width:14px; height:14px; border-radius:50%; display:inline-block; border:1.5px solid #ffffff; box-shadow:0 1px 4px rgba(0,0,0,0.18); }}
        </style>
        <div class="pin">
          <div class="grain"></div>
          <div class="inner-mat"></div>
          <div class="gal-frame">
            <div class="gal-media {art_bg}"><img src="{data_uri}" alt="" /></div>
          </div>
          <div class="plaque">
            <h1 class="plaque-title">{headline_html}</h1>
            <div class="plaque-meta">{esc(badge)} &nbsp;•&nbsp; {esc(cat_short)} &nbsp;•&nbsp; WORKFLOWORA</div>
            <div class="plaque-sw">{swatches_dots_html}</div>
          </div>
        </div>
        """

    return f"<!DOCTYPE html><html lang='en'><head><meta charset='utf-8'></head><body>{body}</body></html>"


# =============================================================================
# 5. HIGH-DPI HEADLESS CHROME RENDERER (PLAYWRIGHT -> 2X RETINA -> LANCZOS JPG)
# =============================================================================
class AtelierChromeRenderer:
    def __init__(self):
        self._pw = None
        self._browser = None
        self._page = None
        self._chrome_bin = (
            shutil.which("google-chrome")
            or shutil.which("google-chrome-stable")
            or shutil.which("chromium")
            or shutil.which("chromium-browser")
        )

    def __enter__(self):
        if HAS_PLAYWRIGHT:
            self._pw = sync_playwright().start()
            launch_kwargs = {
                "headless": True,
                "args": ["--no-sandbox", "--disable-dev-shm-usage", "--font-render-hinting=none"],
            }
            if self._chrome_bin:
                launch_kwargs["executable_path"] = self._chrome_bin
            self._browser = self._pw.chromium.launch(**launch_kwargs)
            ctx = self._browser.new_context(
                viewport={"width": PIN_W, "height": PIN_H},
                device_scale_factor=2,
            )
            self._page = ctx.new_page()
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        if self._browser:
            try:
                self._browser.close()
            except Exception:
                pass
        if self._pw:
            try:
                self._pw.stop()
            except Exception:
                pass

    def render_html_to_jpg(self, html_doc: str, out_jpg_path: str) -> bool:
        os.makedirs(os.path.dirname(out_jpg_path), exist_ok=True)
        with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tf:
            tmp_png = tf.name

        try:
            if self._page is not None:
                self._page.set_content(html_doc, wait_until="networkidle", timeout=30000)
                self._page.evaluate("() => document.fonts ? document.fonts.ready : Promise.resolve()")
                self._page.wait_for_timeout(150)
                self._page.screenshot(path=tmp_png, full_page=False, type="png")
            elif self._chrome_bin:
                with tempfile.NamedTemporaryFile("w", suffix=".html", encoding="utf-8", delete=False) as hf:
                    hf.write(html_doc)
                    tmp_html = hf.name
                try:
                    cmd = [
                        self._chrome_bin,
                        "--headless=new",
                        "--no-sandbox",
                        "--disable-gpu",
                        "--hide-scrollbars",
                        f"--window-size={PIN_W},{PIN_H}",
                        "--force-device-scale-factor=2",
                        "--virtual-time-budget=6000",
                        f"--screenshot={tmp_png}",
                        f"file://{os.path.abspath(tmp_html)}",
                    ]
                    subprocess.run(cmd, check=True, capture_output=True, timeout=45)
                finally:
                    if os.path.exists(tmp_html):
                        os.remove(tmp_html)
            else:
                return False

            # Downsample 2x Retina PNG (2000x3000) -> razor-sharp 1000x1500 progressive JPEG
            im = Image.open(tmp_png).convert("RGB")
            if im.size != (PIN_W, PIN_H):
                im = im.resize((PIN_W, PIN_H), Image.Resampling.LANCZOS)
            im.save(out_jpg_path, "JPEG", quality=93, subsampling=0, optimize=True, progressive=True)
            return True
        finally:
            if os.path.exists(tmp_png):
                os.remove(tmp_png)


# =============================================================================
# 6. SMART ANTI-SPAM SELECTION & RSS 2.0 XML BUILDER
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
    if count <= 0:
        return []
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

    for asset in candidates:
        if len(chosen) >= count:
            break
        t, c = asset.get("type", ""), asset.get("category", "")
        if t not in used_types and c not in used_cats:
            chosen.append(asset)
            used_types.add(t)
            used_cats.add(c)

    if len(chosen) < count:
        chosen_ids = {a["id"] for a in chosen}
        for asset in candidates:
            if len(chosen) >= count:
                break
            if asset["id"] not in chosen_ids and asset.get("category", "") not in used_cats:
                chosen.append(asset)
                chosen_ids.add(asset["id"])
                used_cats.add(asset.get("category", ""))

    if len(chosen) < count:
        chosen_ids = {a["id"] for a in chosen}
        for asset in candidates:
            if len(chosen) >= count:
                break
            if asset["id"] not in chosen_ids:
                chosen.append(asset)
                chosen_ids.add(asset["id"])

    return chosen


def inspect_local_image(rel_or_url: str) -> tuple:
    """Returns (byte_size, width, height) for a local image file, or (0, 0, 0) if unavailable."""
    val = str(rel_or_url or "").strip()
    if not val or val.startswith(("http://", "https://")):
        return 0, 0, 0
    rel = val.lstrip("/").replace("\\", "/")
    candidates = [rel, urllib.parse.unquote(rel)]
    for path in candidates:
        if os.path.isfile(path):
            size = os.path.getsize(path)
            w, h = 0, 0
            try:
                with Image.open(path) as im:
                    w, h = im.size
            except Exception:
                pass
            return size, w, h
    return 0, 0, 0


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
        item_link = f"{SITE_URL}/?asset={encoded_id}"

        pin_rel = rec.get("pin_image") or ""
        img_source = pin_rel if pin_rel else asset.get("thumbnail", "")
        img_url, img_mime = build_public_url(img_source)
        if not img_url:
            continue

        img_bytes, img_w, img_h = inspect_local_image(img_source)
        if not img_w or not img_h:
            img_w, img_h = (PIN_W, PIN_H) if pin_rel else (1920, 1080)

        pub_dt = datetime.fromisoformat(rec["pubDate_iso"])
        pub_rfc2822 = format_datetime(pub_dt)
        guid = f"workflowora-stock-{asset_id}"
        category = clean_text(asset.get("category", "Stock Assets"))

        enclosure_line = (
            f'      <enclosure url="{xml_escape(img_url)}" length="{img_bytes}" type="{xml_escape(img_mime)}" />'
            if img_bytes > 0
            else None
        )
        media_line = (
            f'      <media:content url="{xml_escape(img_url)}" medium="image" '
            f'type="{xml_escape(img_mime)}" width="{img_w}" height="{img_h}" />'
        )

        item_lines = [
            "    <item>",
            f"      <title>{xml_escape(title)}</title>",
            f"      <link>{xml_escape(item_link)}</link>",
            f'      <guid isPermaLink="false">{xml_escape(guid)}</guid>',
            f"      <pubDate>{xml_escape(pub_rfc2822)}</pubDate>",
            f"      <category>{xml_escape(category)}</category>",
            f"      <description>{xml_escape(desc)}</description>",
        ]
        if enclosure_line:
            item_lines.append(enclosure_line)
        item_lines.extend([
            media_line,
            "    </item>",
        ])
        lines.extend(item_lines)

    lines.extend([
        "  </channel>",
        "</rss>",
        "",
    ])
    return "\n".join(lines)


def render_single_asset_pin(renderer: AtelierChromeRenderer, asset: dict, layout_idx: int, issue_num: int, out_path: str) -> tuple:
    local_thumb = resolve_local_thumbnail(asset)
    if not local_thumb:
        return False, "original_fallback"

    data_uri, w, h, has_alpha, pil_img = image_to_data_uri(local_thumb)
    is_vertical = (h > w * 1.12) or (str(asset.get("orientation", "")).lower() == "vertical")
    theme = extract_luxury_palette(pil_img, asset)
    chosen_layout = (
        VERTICAL_LAYOUTS[layout_idx % len(VERTICAL_LAYOUTS)]
        if is_vertical
        else LAYOUT_NAMES[layout_idx % len(LAYOUT_NAMES)]
    )
    html_doc = build_pin_html(asset, data_uri, has_alpha, is_vertical, theme, chosen_layout, issue_num)
    ok = renderer.render_html_to_jpg(html_doc, out_path)
    return ok, (chosen_layout if ok else "original_fallback")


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

    need_regen = [
        (i, rec)
        for i, rec in enumerate(published_records)
        if REGENERATE_EXISTING and rec.get("engine") != ENGINE_VERSION and rec.get("id") in asset_map
    ]

    feed_needs_heal = True
    if os.path.exists(FEED_PATH):
        try:
            with open(FEED_PATH, "r", encoding="utf-8") as ff:
                existing_xml = ff.read()
            feed_needs_heal = ('length="0"' in existing_xml) or ("#asset=" in existing_xml) or ('width="' not in existing_xml)
        except Exception:
            feed_needs_heal = True

    if not next_batch and not need_regen and not feed_needs_heal:
        print(f"All {len(published_ids)} eligible catalog assets are already up-to-date in {FEED_PATH}.")
        return 0

    with AtelierChromeRenderer() as renderer:
        # Optional one-time upgrade of existing pins to Atelier Luxury v3.0
        for rec_idx, rec in need_regen:
            aid = rec["id"]
            asset = asset_map[aid]
            pin_rel = f"{PINS_DIR.rstrip('/')}/{aid}-pin.jpg"
            ok, chosen_layout = render_single_asset_pin(renderer, asset, rec_idx, rec_idx + 1, pin_rel)
            if ok:
                rec["pin_image"] = pin_rel
                rec["layout"] = chosen_layout
                rec["engine"] = ENGINE_VERSION
                print(f"Upgraded existing pin to v3.0: {aid} | layout={chosen_layout}")

        # Drip today's fresh unique luxury Pins
        for idx, asset in enumerate(next_batch):
            aid = asset["id"]
            issue_num = len(published_records) + 1
            copy_variant = (layout_cursor + stable_seed(aid)) % 6
            pin_rel = f"{PINS_DIR.rstrip('/')}/{aid}-pin.jpg"
            ok, chosen_layout = render_single_asset_pin(renderer, asset, layout_cursor, issue_num, pin_rel)
            layout_cursor += 1

            item_dt = now_utc + timedelta(seconds=idx)
            pin_title = build_pin_title(asset, copy_variant)
            pin_desc = build_pin_description(asset, copy_variant)

            published_records.append({
                "id": aid,
                "title": asset.get("title", ""),
                "pin_title": pin_title,
                "pin_description": pin_desc,
                "layout": chosen_layout,
                "engine": ENGINE_VERSION if ok else "fallback",
                "copy_variant": copy_variant,
                "pin_image": pin_rel if ok else "",
                "pubDate_iso": item_dt.isoformat(),
            })
            print(f"Dripped v3.0 Pin: {aid} | layout={chosen_layout} | title={pin_title}")

    state["published"] = published_records
    state["layout_cursor"] = layout_cursor
    state["engine_version"] = ENGINE_VERSION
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

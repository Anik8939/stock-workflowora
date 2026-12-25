#!/usr/bin/env python3
"""
WORKFLOWORA STOCK — AUTOMATED PROGRAMMATIC SEO ENGINE (v1.0)
============================================================
Reads catalog.js and automatically generates:
  1. Individual SEO-optimized static HTML pages: assets/<slug>-<id>.html
  2. Category & Format Hub pages:                category/<slug>.html
  3. Full XML Sitemap with Image tags:           sitemap.xml
  4. Search-engine optimized robots file:        robots.txt

Zero external Python dependencies (100% Python Standard Library).
Designed to run automatically via GitHub Actions on every catalog.js update.
"""

import os
import re
import json
import html
import glob
from datetime import datetime, timezone
from urllib.parse import quote

SITE_URL = "https://stock.workflowora.com"
MAIN_SITE_URL = "https://www.workflowora.com"
BRAND_NAME = "Workflowora Stock"
SUPPORT_EMAIL = "stock@workflowora.com"
CATALOG_PATH = "catalog.js"
ASSETS_DIR = "assets"
CATEGORY_DIR = "category"


def slugify(text: str, max_len: int = 64) -> str:
    s = (text or "").lower()
    s = s.replace("&", " and ")
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    if len(s) > max_len:
        s = s[:max_len].rstrip("-")
    return s or "asset"


def encode_media_url(rel_path: str) -> str:
    if not rel_path:
        return ""
    if rel_path.startswith("http://") or rel_path.startswith("https://"):
        return rel_path
    parts = [quote(p) for p in rel_path.lstrip("/").split("/")]
    return f"{SITE_URL}/" + "/".join(parts)


def rel_media_src(rel_path: str) -> str:
    if not rel_path:
        return ""
    if rel_path.startswith("http://") or rel_path.startswith("https://"):
        return rel_path
    parts = [quote(p) for p in rel_path.lstrip("/").split("/")]
    return "../" + "/".join(parts)


def iso_duration(dur: str) -> str:
    # Converts "00:08" or "00:12" to "PT8S" / "PT12S"
    if not dur:
        return "PT10S"
    m = re.match(r"(\d+):(\d+)", dur.strip())
    if not m:
        return "PT10S"
    mins, secs = int(m.group(1)), int(m.group(2))
    if mins > 0:
        return f"PT{mins}M{secs}S"
    return f"PT{max(secs, 1)}S"


def load_catalog(path: str):
    with open(path, "r", encoding="utf-8") as f:
        raw = f.read()
    m = re.search(r"window\.STOCK_ASSETS\s*=\s*(\[[\s\S]*?\])\s*;", raw)
    if not m:
        raise RuntimeError("Could not locate window.STOCK_ASSETS array in catalog.js")
    assets = json.loads(m.group(1))
    return assets


def asset_filename(asset: dict) -> str:
    base = slugify(asset.get("title", ""), max_len=58)
    aid = slugify(asset.get("id", "item"), max_len=20)
    return f"{base}-{aid}.html"


def category_filename(category_name: str) -> str:
    return f"{slugify(category_name, max_len=50)}.html"


def get_related_assets(target: dict, all_assets: list, limit: int = 6) -> list:
    t_id = target.get("id")
    t_cat = target.get("category", "")
    t_type = target.get("type", "")
    t_tags = set(tag.lower() for tag in (target.get("tags") or []))
    scored = []
    for a in all_assets:
        if a.get("id") == t_id:
            continue
        score = 0
        if a.get("category") == t_cat:
            score += 5
        if a.get("type") == t_type:
            score += 3
        a_tags = set(tag.lower() for tag in (a.get("tags") or []))
        score += len(t_tags & a_tags) * 2
        scored.append((score, a.get("addedDate", ""), a))
    scored.sort(key=lambda x: (x[0], x[1]), reverse=True)
    return [x[2] for x in scored[:limit]]


def build_asset_faqs(asset: dict) -> list:
    atype = asset.get("type", "image")
    fmt = asset.get("format", "Clean Commercial Master")
    res = asset.get("resolution", "High Resolution")
    if atype == "video":
        return [
            (
                "Can I use this 4K motion loop in commercial client projects and YouTube videos?",
                "Yes. Every download includes a Lifetime Royalty-Free Commercial License covering unlimited YouTube channels, client commercials, social media ads, SaaS explainers, and broadcast presentations with zero recurring subscriptions."
            ),
            (
                "What file format and resolution are included after purchase?",
                f"You receive the clean, unwatermarked {res} master ({fmt}) delivered immediately via Polar.sh checkout. Compatible with Premiere Pro, After Effects, DaVinci Resolve, Final Cut Pro, CapCut, and Canva."
            ),
            (
                "Is the watermark removed in the purchased file?",
                "Yes. The preview shown on this page is watermarked for protection only. Your instant download contains the 100% clean, unwatermarked studio master."
            ),
        ]
    elif atype == "bundle":
        is_eps = "EPS" in (asset.get("badge", "") + asset.get("format", "")).upper()
        if is_eps:
            return [
                (
                    "Are the vector files 100% editable and scalable?",
                    f"Yes. This bundle delivers {res} ({fmt}). Every EPS vector file can be scaled infinitely without losing sharpness and customized in Adobe Illustrator, Affinity Designer, Inkscape, CorelDRAW, or Figma, while the bonus 8K JPGs work drag-and-drop in Canva and PowerPoint."
                ),
                (
                    "Does this bundle include a commercial license for client work?",
                    "Yes. One-time purchase grants a Lifetime Royalty-Free Commercial License for unlimited personal and client projects including websites, pitch decks, packaging mockups, YouTube thumbnails, and paid ad campaigns."
                ),
                (
                    "How do I receive my files after checkout?",
                    "Checkout is processed securely via Polar.sh (Cards, Apple Pay, Google Pay). Immediately after payment, you receive an instant download link for the clean, organized, watermark-free ZIP archive."
                ),
            ]
        return [
            (
                "Do all PNG files in this bundle have clean transparent backgrounds?",
                f"Yes. Every cutout in this pack ({res}) is delivered with crisp alpha transparency and zero background, ready for instant drag-and-drop into Photoshop, Canva, Figma, Illustrator, and video editors."
            ),
            (
                "Can I use these cutouts for commercial e-commerce and social media ads?",
                "Yes. A single one-time payment includes a Lifetime Royalty-Free Commercial License for unlimited client campaigns, Shopify/Etsy store banners, YouTube thumbnails, and print designs."
            ),
            (
                "How are the bundle files delivered?",
                "Immediately after secure checkout via Polar.sh, you get instant access to download the clean, unwatermarked ZIP archive with all studio masters organized neatly."
            ),
        ]
    else:
        return [
            (
                "Does this 8K PNG have a transparent background?",
                f"Yes. Delivered as {res} ({fmt}) with a clean alpha channel and zero watermark, ready to drop directly into Photoshop, Figma, Canva, Illustrator, or motion graphics projects."
            ),
            (
                "What does the Lifetime Royalty-Free Commercial License cover?",
                "You can use this asset across unlimited personal and commercial client projects, websites, advertisements, editorial layouts, and product mockups with no monthly subscription fees."
            ),
            (
                "How fast is delivery after purchase?",
                "Delivery is 100% instant through Polar.sh secure checkout (supports major cards, Apple Pay, and Google Pay)."
            ),
        ]


SHARED_CSS = """
:root {
  --bg: #f8f9fb;
  --surface: #ffffff;
  --surface-dark: #11141b;
  --text: #111827;
  --muted: #4b5563;
  --border: #e5e7eb;
  --accent: #0f766e;
  --accent-hover: #0d5f59;
  --gold: #d97706;
}
* { box-sizing: border-box; }
body {
  margin: 0;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, Helvetica, Arial, sans-serif;
  background: var(--bg);
  color: var(--text);
  line-height: 1.6;
  -webkit-font-smoothing: antialiased;
}
a { color: inherit; text-decoration: none; }
.topbar {
  position: sticky; top: 0; z-index: 50;
  background: rgba(255,255,255,0.94);
  backdrop-filter: blur(10px);
  border-bottom: 1px solid var(--border);
}
.topbar-inner {
  max-width: 1240px; margin: 0 auto; padding: 14px 20px;
  display: flex; align-items: center; justify-content: space-between; gap: 16px;
}
.brand {
  display: inline-flex; align-items: center; gap: 10px;
  font-weight: 800; font-size: 17px; letter-spacing: -0.02em;
}
.brand-mark {
  width: 30px; height: 30px; border-radius: 8px;
  background: #111827; color: #fff;
  display: inline-flex; align-items: center; justify-content: center;
  font-weight: 800; font-size: 15px;
}
.nav-links { display: flex; align-items: center; gap: 18px; font-size: 14px; font-weight: 600; color: var(--muted); }
.nav-links a:hover { color: var(--text); }
.container { max-width: 1240px; margin: 0 auto; padding: 24px 20px 64px; }
.breadcrumb {
  display: flex; flex-wrap: wrap; align-items: center; gap: 8px;
  font-size: 13px; color: var(--muted); margin-bottom: 20px;
}
.breadcrumb a:hover { color: var(--accent); text-decoration: underline; }
.hero-grid {
  display: grid; grid-template-columns: 1.35fr 1fr; gap: 32px; align-items: start;
}
@media (max-width: 920px) { .hero-grid { grid-template-columns: 1fr; } }
.media-card {
  background: var(--surface-dark);
  border-radius: 16px; overflow: hidden;
  border: 1px solid rgba(17,24,39,0.12);
  box-shadow: 0 12px 36px rgba(15,23,42,0.08);
  position: relative;
}
.media-stage {
  aspect-ratio: 16 / 9; width: 100%;
  display: flex; align-items: center; justify-content: center;
  background: #11141b; position: relative; overflow: hidden;
}
.media-stage img, .media-stage video {
  width: 100%; height: 100%; object-fit: contain; display: block;
}
.media-caption {
  padding: 12px 16px; background: #161a23; color: #cbd5e1;
  font-size: 12px; display: flex; justify-content: space-between; align-items: center; gap: 10px;
}
.fs-btn {
  position: absolute; right: 12px; bottom: 12px; z-index: 10;
  background: rgba(15,18,24,0.82); color: #fff;
  border: 1px solid rgba(255,255,255,0.24); border-radius: 999px;
  padding: 6px 12px; font-size: 12px; font-weight: 600; cursor: pointer;
}
.fs-btn:hover { background: rgba(255,255,255,0.2); }
.info-card {
  background: var(--surface); border: 1px solid var(--border);
  border-radius: 16px; padding: 26px;
  box-shadow: 0 8px 28px rgba(15,23,42,0.04);
}
.pill-row { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
.pill {
  font-size: 11px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase;
  padding: 4px 10px; border-radius: 999px;
  background: #eef2f6; color: #1f2937;
}
.pill-accent { background: #ecfdf5; color: #065f46; }
h1 {
  margin: 0 0 12px; font-size: 26px; line-height: 1.25; letter-spacing: -0.02em;
}
.desc { color: var(--muted); font-size: 15px; margin: 0 0 20px; }
.price-box {
  display: flex; align-items: baseline; justify-content: space-between;
  padding: 16px 0; border-top: 1px solid var(--border); border-bottom: 1px solid var(--border);
  margin-bottom: 18px;
}
.price-val { font-size: 32px; font-weight: 800; letter-spacing: -0.02em; }
.license-note { font-size: 13px; color: #065f46; font-weight: 600; }
.cta-btn {
  display: block; width: 100%; text-align: center;
  background: #111827; color: #ffffff;
  font-weight: 700; font-size: 16px; padding: 15px 20px;
  border-radius: 12px; transition: background 0.15s ease, transform 0.15s ease;
}
.cta-btn:hover { background: var(--accent); transform: translateY(-1px); }
.cta-sub {
  text-align: center; font-size: 12px; color: var(--muted); margin: 10px 0 20px;
}
.spec-grid {
  display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; margin-bottom: 20px;
}
.spec-item {
  background: #f9fafb; border: 1px solid var(--border);
  border-radius: 10px; padding: 10px 12px;
}
.spec-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); font-weight: 700; }
.spec-val { font-size: 13px; font-weight: 600; color: var(--text); margin-top: 2px; }
.palette-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 18px; }
.swatch {
  display: inline-flex; align-items: center; gap: 6px;
  border: 1px solid var(--border); border-radius: 999px;
  padding: 3px 10px 3px 4px; font-size: 12px; font-family: monospace; background: #fff;
}
.swatch-dot { width: 16px; height: 16px; border-radius: 999px; border: 1px solid rgba(0,0,0,0.12); }
.tag-row { display: flex; flex-wrap: wrap; gap: 6px; }
.tag {
  font-size: 12px; color: #374151; background: #f3f4f6;
  padding: 4px 10px; border-radius: 999px;
}
.section { margin-top: 48px; }
.section h2 { font-size: 21px; margin: 0 0 16px; letter-spacing: -0.015em; }
.faq-list { display: grid; gap: 12px; }
.faq-item {
  background: var(--surface); border: 1px solid var(--border);
  border-radius: 12px; padding: 16px 20px;
}
.faq-item h3 { margin: 0 0 6px; font-size: 15px; }
.faq-item p { margin: 0; font-size: 14px; color: var(--muted); }
.grid-cards {
  display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 18px;
}
.card {
  background: var(--surface); border: 1px solid var(--border);
  border-radius: 14px; overflow: hidden; display: flex; flex-direction: column;
  transition: transform 0.16s ease, box-shadow 0.16s ease;
}
.card:hover { transform: translateY(-3px); box-shadow: 0 12px 28px rgba(15,23,42,0.08); }
.card-thumb {
  aspect-ratio: 16 / 9; background: #11141b; position: relative; overflow: hidden;
}
.card-thumb img { width: 100%; height: 100%; object-fit: contain; display: block; }
.card-price {
  position: absolute; right: 10px; bottom: 10px;
  background: rgba(17,24,39,0.88); color: #fff;
  font-size: 12px; font-weight: 700; padding: 3px 9px; border-radius: 999px;
}
.card-body { padding: 14px; display: flex; flex-direction: column; gap: 6px; flex: 1; }
.card-meta { font-size: 11px; font-weight: 700; color: var(--accent); text-transform: uppercase; }
.card-title { font-size: 14px; font-weight: 700; line-height: 1.35; color: var(--text); }
.footer {
  margin-top: 64px; border-top: 1px solid var(--border);
  padding: 28px 20px; text-align: center; font-size: 13px; color: var(--muted);
  background: var(--surface);
}
.footer a { color: var(--text); font-weight: 600; margin: 0 10px; }
#fs-modal {
  display: none; position: fixed; inset: 0; z-index: 9999;
  background: rgba(8,10,14,0.95); align-items: center; justify-content: center; padding: 20px;
}
#fs-modal.open { display: flex; }
#fs-modal img { max-width: 94vw; max-height: 90vh; object-fit: contain; border-radius: 10px; cursor: zoom-in; }
#fs-modal.zoomed img { max-width: none; max-height: none; width: 180vw; cursor: zoom-out; }
#fs-close {
  position: fixed; top: 18px; right: 22px; background: rgba(255,255,255,0.16);
  color: #fff; border: 1px solid rgba(255,255,255,0.3); border-radius: 999px;
  width: 40px; height: 40px; font-size: 18px; cursor: pointer;
}
"""


def render_asset_page(asset: dict, related: list) -> str:
    aid = asset.get("id", "")
    title = asset.get("title", "Studio Asset")
    desc = asset.get("description", "")
    atype = asset.get("type", "image")
    category = asset.get("category", "Studio Visuals")
    price = asset.get("price", 19)
    badge = asset.get("badge", "COMMERCIAL ASSET")
    res = asset.get("resolution", "High Resolution")
    fmt = asset.get("format", "Clean Master")
    fps = asset.get("fps", "")
    dur = asset.get("duration", "")
    orient = asset.get("aspectRatio", "16:9")
    added = asset.get("addedDate", datetime.now(timezone.utc).strftime("%Y-%m-%d"))
    polar_url = asset.get("polarCheckoutUrl", f"{SITE_URL}/")
    palette = asset.get("palette") or []
    tags = asset.get("tags") or []

    fname = asset_filename(asset)
    canonical = f"{SITE_URL}/{ASSETS_DIR}/{fname}"
    cat_fname = category_filename(category)
    cat_url = f"{SITE_URL}/{CATEGORY_DIR}/{cat_fname}"

    thumb_abs = encode_media_url(asset.get("thumbnail", ""))
    thumb_rel = rel_media_src(asset.get("thumbnail", ""))
    thumb_fb_rel = rel_media_src(asset.get("thumbnailFallback", ""))
    vid_abs = encode_media_url(asset.get("previewVideo", ""))
    vid_rel = rel_media_src(asset.get("previewVideo", ""))

    meta_desc = desc[:155].rsplit(" ", 1)[0] + ("..." if len(desc) > 155 else "")
    page_title = f"{title} | {BRAND_NAME}"
    keywords_str = ", ".join(tags[:12])

    faqs = build_asset_faqs(asset)

    # JSON-LD Schemas
    product_ld = {
        "@context": "https://schema.org",
        "@type": "Product",
        "name": title,
        "description": desc,
        "sku": aid,
        "image": [thumb_abs] if thumb_abs else [],
        "category": category,
        "brand": {"@type": "Brand", "name": BRAND_NAME},
        "offers": {
            "@type": "Offer",
            "url": canonical,
            "priceCurrency": "USD",
            "price": str(price),
            "availability": "https://schema.org/InStock",
            "seller": {"@type": "Organization", "name": BRAND_NAME, "url": SITE_URL},
        },
    }

    if atype == "video" and vid_abs:
        media_ld = {
            "@context": "https://schema.org",
            "@type": "VideoObject",
            "name": title,
            "description": desc,
            "thumbnailUrl": [thumb_abs] if thumb_abs else [],
            "contentUrl": vid_abs,
            "uploadDate": f"{added}T00:00:00+00:00",
            "duration": iso_duration(dur),
            "publisher": {"@type": "Organization", "name": BRAND_NAME, "url": SITE_URL},
        }
    else:
        media_ld = {
            "@context": "https://schema.org",
            "@type": "ImageObject",
            "name": title,
            "description": desc,
            "contentUrl": thumb_abs,
            "acquireLicensePage": canonical,
            "creditText": BRAND_NAME,
            "copyrightNotice": f"© {BRAND_NAME}",
            "license": f"{SITE_URL}/#licensing",
        }

    breadcrumb_ld = {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": BRAND_NAME, "item": f"{SITE_URL}/"},
            {"@type": "ListItem", "position": 2, "name": category, "item": cat_url},
            {"@type": "ListItem", "position": 3, "name": title, "item": canonical},
        ],
    }

    faq_ld = {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": [
            {
                "@type": "Question",
                "name": q,
                "acceptedAnswer": {"@type": "Answer", "text": a},
            }
            for q, a in faqs
        ],
    }

    # Media HTML
    if atype == "video" and vid_rel:
        media_html = (
            f'<video controls loop muted playsinline preload="metadata" poster="{html.escape(thumb_rel)}">'
            f'<source src="{html.escape(vid_rel)}" type="video/mp4">'
            f"</video>"
        )
        fs_btn_html = ""
    else:
        onerror = f' onerror="this.onerror=null;this.src=\'{html.escape(thumb_fb_rel)}\';"' if thumb_fb_rel else ""
        media_html = f'<img id="main-preview-img" src="{html.escape(thumb_rel)}" alt="{html.escape(title)}" loading="eager"{onerror}>'
        fs_btn_html = '<button type="button" class="fs-btn" onclick="openFs()">⤢ Fullscreen &amp; 2× Zoom</button>'

    swatches_html = "".join(
        f'<span class="swatch"><span class="swatch-dot" style="background:{html.escape(c)}"></span>{html.escape(c)}</span>'
        for c in palette
    )
    tags_html = "".join(f'<span class="tag">#{html.escape(t)}</span>' for t in tags)
    faqs_html = "".join(
        f'<div class="faq-item"><h3>{html.escape(q)}</h3><p>{html.escape(a)}</p></div>'
        for q, a in faqs
    )

    related_cards = []
    for r in related:
        r_fname = asset_filename(r)
        r_thumb = rel_media_src(r.get("thumbnail", ""))
        r_fb = rel_media_src(r.get("thumbnailFallback", ""))
        r_err = f' onerror="this.onerror=null;this.src=\'{html.escape(r_fb)}\';"' if r_fb else ""
        related_cards.append(
            f'<a class="card" href="{html.escape(r_fname)}">'
            f'<div class="card-thumb">'
            f'<img src="{html.escape(r_thumb)}" alt="{html.escape(r.get("title", ""))}" loading="lazy"{r_err}>'
            f'<span class="card-price">${r.get("price", 19)}</span>'
            f'</div>'
            f'<div class="card-body">'
            f'<div class="card-meta">{html.escape(r.get("badge", ""))}</div>'
            f'<div class="card-title">{html.escape(r.get("title", ""))}</div>'
            f'</div></a>'
        )
    related_html = "\n".join(related_cards)

    specs = [
        ("SKU ID", aid.upper()),
        ("Category", category),
        ("Resolution", res),
        ("File Format", fmt),
        ("Specs", fps or orient),
        ("Aspect Ratio", orient),
    ]
    if dur:
        specs.append(("Duration", dur))
    specs.append(("License", "Lifetime Royalty-Free Commercial"))

    specs_html = "".join(
        f'<div class="spec-item"><div class="spec-label">{html.escape(k)}</div><div class="spec-val">{html.escape(v)}</div></div>'
        for k, v in specs
    )

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>{html.escape(page_title)}</title>
  <meta name="description" content="{html.escape(meta_desc)}">
  <meta name="keywords" content="{html.escape(keywords_str)}">
  <meta name="robots" content="index, follow, max-image-preview:large, max-video-preview:-1">
  <link rel="canonical" href="{html.escape(canonical)}">

  <!-- Open Graph & Pinterest Rich Product Pins -->
  <meta property="og:type" content="product">
  <meta property="og:site_name" content="{html.escape(BRAND_NAME)}">
  <meta property="og:title" content="{html.escape(title)}">
  <meta property="og:description" content="{html.escape(meta_desc)}">
  <meta property="og:url" content="{html.escape(canonical)}">
  <meta property="og:image" content="{html.escape(thumb_abs)}">
  <meta property="product:price:amount" content="{price}">
  <meta property="product:price:currency" content="USD">

  <!-- Twitter Card -->
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{html.escape(title)}">
  <meta name="twitter:description" content="{html.escape(meta_desc)}">
  <meta name="twitter:image" content="{html.escape(thumb_abs)}">

  <style>{SHARED_CSS}</style>

  <script type="application/ld+json">{json.dumps(product_ld, ensure_ascii=False)}</script>
  <script type="application/ld+json">{json.dumps(media_ld, ensure_ascii=False)}</script>
  <script type="application/ld+json">{json.dumps(breadcrumb_ld, ensure_ascii=False)}</script>
  <script type="application/ld+json">{json.dumps(faq_ld, ensure_ascii=False)}</script>
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <a class="brand" href="../index.html"><span class="brand-mark">W</span>{html.escape(BRAND_NAME)}</a>
      <nav class="nav-links" aria-label="Primary">
        <a href="../index.html">Explore All</a>
        <a href="../category/4k-motion-videos.html">4K Motion</a>
        <a href="../category/8k-transparent-pngs.html">8K PNGs</a>
        <a href="../category/commercial-asset-bundles.html">Bundles</a>
        <a href="{MAIN_SITE_URL}" target="_blank" rel="noopener">Studio</a>
      </nav>
    </div>
  </header>

  <main class="container">
    <nav class="breadcrumb" aria-label="Breadcrumb">
      <a href="../index.html">Home</a> <span>/</span>
      <a href="../category/{html.escape(cat_fname)}">{html.escape(category)}</a> <span>/</span>
      <span>{html.escape(title)}</span>
    </nav>

    <div class="hero-grid">
      <div class="media-card">
        <div class="media-stage">
          {media_html}
          {fs_btn_html}
        </div>
        <div class="media-caption">
          <span>Watermarked web preview only • Purchased download is 100% clean</span>
          <span>SKU: {html.escape(aid.upper())}</span>
        </div>
      </div>

      <aside class="info-card">
        <div class="pill-row">
          <span class="pill pill-accent">{html.escape(badge)}</span>
          <span class="pill">{html.escape(category)}</span>
        </div>
        <h1>{html.escape(title)}</h1>
        <p class="desc">{html.escape(desc)}</p>

        <div class="price-box">
          <div class="price-val">${price}</div>
          <div class="license-note">✓ Lifetime Commercial License</div>
        </div>

        <a class="cta-btn" href="{html.escape(polar_url)}" target="_blank" rel="noopener">
          License &amp; Download Clean Master — ${price}
        </a>
        <div class="cta-sub">Instant digital download via Polar.sh • Cards, Apple Pay &amp; Google Pay • Zero subscriptions</div>

        <div class="spec-grid">
          {specs_html}
        </div>

        {"<div class='spec-label' style='margin-bottom:8px'>Color Harmony</div><div class='palette-row'>" + swatches_html + "</div>" if swatches_html else ""}
        {"<div class='spec-label' style='margin-bottom:8px'>Tags</div><div class='tag-row'>" + tags_html + "</div>" if tags_html else ""}
      </aside>
    </div>

    <section class="section">
      <h2>Licensing &amp; Technical FAQ</h2>
      <div class="faq-list">
        {faqs_html}
      </div>
    </section>

    <section class="section">
      <h2>Related Commercial Studio Assets</h2>
      <div class="grid-cards">
        {related_html}
      </div>
    </section>
  </main>

  <footer class="footer">
    <div>© {datetime.now(timezone.utc).year} {html.escape(BRAND_NAME)} — Independent Commercial Stock Library</div>
    <div style="margin-top:8px">
      <a href="../index.html">Storefront</a>
      <a href="../category/commercial-asset-bundles.html">Asset Bundles</a>
      <a href="../category/4k-motion-videos.html">4K Motion Loops</a>
      <a href="{MAIN_SITE_URL}">WorkFlowora Studio</a>
      <a href="mailto:{SUPPORT_EMAIL}">Support</a>
    </div>
  </footer>

  <div id="fs-modal" onclick="closeFs(event)">
    <button id="fs-close" type="button" onclick="closeFs(event)" aria-label="Close">✕</button>
    <img id="fs-img" alt="Fullscreen Preview" onclick="toggleZoom(event)">
  </div>
  <script>
    function openFs() {{
      var img = document.getElementById('main-preview-img');
      if (!img) return;
      document.getElementById('fs-img').src = img.currentSrc || img.src;
      var m = document.getElementById('fs-modal');
      m.classList.remove('zoomed');
      m.classList.add('open');
    }}
    function toggleZoom(e) {{
      e.stopPropagation();
      document.getElementById('fs-modal').classList.toggle('zoomed');
    }}
    function closeFs(e) {{
      if (e && e.target && e.target.id === 'fs-img') return;
      var m = document.getElementById('fs-modal');
      m.classList.remove('open');
      m.classList.remove('zoomed');
    }}
    document.addEventListener('keydown', function(e) {{ if (e.key === 'Escape') closeFs(); }});
  </script>
</body>
</html>
"""


def render_category_page(name: str, slug_file: str, intro: str, items: list, all_categories: list) -> str:
    canonical = f"{SITE_URL}/{CATEGORY_DIR}/{slug_file}"
    page_title = f"{name} — Royalty-Free Commercial Stock | {BRAND_NAME}"
    first_thumb = encode_media_url(items[0].get("thumbnail", "")) if items else f"{SITE_URL}/"

    item_list_ld = {
        "@context": "https://schema.org",
        "@type": "CollectionPage",
        "name": f"{name} — {BRAND_NAME}",
        "description": intro,
        "url": canonical,
        "mainEntity": {
            "@type": "ItemList",
            "numberOfItems": len(items),
            "itemListElement": [
                {
                    "@type": "ListItem",
                    "position": idx + 1,
                    "url": f"{SITE_URL}/{ASSETS_DIR}/{asset_filename(a)}",
                    "name": a.get("title", ""),
                }
                for idx, a in enumerate(items)
            ],
        },
    }

    cards = []
    for a in items:
        af = asset_filename(a)
        th = rel_media_src(a.get("thumbnail", ""))
        fb = rel_media_src(a.get("thumbnailFallback", ""))
        err = f' onerror="this.onerror=null;this.src=\'{html.escape(fb)}\';"' if fb else ""
        cards.append(
            f'<a class="card" href="../{ASSETS_DIR}/{html.escape(af)}">'
            f'<div class="card-thumb">'
            f'<img src="{html.escape(th)}" alt="{html.escape(a.get("title", ""))}" loading="lazy"{err}>'
            f'<span class="card-price">${a.get("price", 19)}</span>'
            f'</div>'
            f'<div class="card-body">'
            f'<div class="card-meta">{html.escape(a.get("badge", ""))}</div>'
            f'<div class="card-title">{html.escape(a.get("title", ""))}</div>'
            f'</div></a>'
        )

    cat_pills = "".join(
        f'<a class="pill{" pill-accent" if c == name else ""}" href="{html.escape(category_filename(c))}">{html.escape(c)}</a>'
        for c in all_categories
    )

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>{html.escape(page_title)}</title>
  <meta name="description" content="{html.escape(intro)}">
  <meta name="robots" content="index, follow, max-image-preview:large">
  <link rel="canonical" href="{html.escape(canonical)}">
  <meta property="og:type" content="website">
  <meta property="og:title" content="{html.escape(page_title)}">
  <meta property="og:description" content="{html.escape(intro)}">
  <meta property="og:url" content="{html.escape(canonical)}">
  <meta property="og:image" content="{html.escape(first_thumb)}">
  <style>{SHARED_CSS}</style>
  <script type="application/ld+json">{json.dumps(item_list_ld, ensure_ascii=False)}</script>
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <a class="brand" href="../index.html"><span class="brand-mark">W</span>{html.escape(BRAND_NAME)}</a>
      <nav class="nav-links" aria-label="Primary">
        <a href="../index.html">Explore All</a>
        <a href="4k-motion-videos.html">4K Motion</a>
        <a href="8k-transparent-pngs.html">8K PNGs</a>
        <a href="commercial-asset-bundles.html">Bundles</a>
        <a href="{MAIN_SITE_URL}" target="_blank" rel="noopener">Studio</a>
      </nav>
    </div>
  </header>

  <main class="container">
    <nav class="breadcrumb" aria-label="Breadcrumb">
      <a href="../index.html">Home</a> <span>/</span> <span>{html.escape(name)}</span>
    </nav>

    <div class="info-card" style="margin-bottom:28px">
      <div class="pill-row">{cat_pills}</div>
      <h1>{html.escape(name)} ({len(items)} Assets)</h1>
      <p class="desc" style="margin-bottom:0">{html.escape(intro)}</p>
    </div>

    <div class="grid-cards">
      {"".join(cards)}
    </div>
  </main>

  <footer class="footer">
    <div>© {datetime.now(timezone.utc).year} {html.escape(BRAND_NAME)} — Royalty-Free 4K Motion Loops, 8K PNGs &amp; Editable EPS Vector Bundles</div>
    <div style="margin-top:8px">
      <a href="../index.html">Home</a>
      <a href="{MAIN_SITE_URL}">WorkFlowora Studio</a>
      <a href="mailto:{SUPPORT_EMAIL}">Contact</a>
    </div>
  </footer>
</body>
</html>
"""


def write_sitemap(urls: list, path: str = "sitemap.xml"):
    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"',
        '        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
    ]
    for u in urls:
        lines.append("  <url>")
        lines.append(f'    <loc>{html.escape(u["loc"])}</loc>')
        lines.append(f'    <lastmod>{u["lastmod"]}</lastmod>')
        lines.append(f'    <changefreq>{u["changefreq"]}</changefreq>')
        lines.append(f'    <priority>{u["priority"]}</priority>')
        if u.get("image"):
            lines.append("    <image:image>")
            lines.append(f'      <image:loc>{html.escape(u["image"])}</image:loc>')
            if u.get("title"):
                lines.append(f'      <image:title>{html.escape(u["title"])}</image:title>')
            lines.append("    </image:image>")
        lines.append("  </url>")
    lines.append("</urlset>")
    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")


def write_robots(path: str = "robots.txt"):
    content = (
        "User-agent: *\n"
        "Allow: /\n\n"
        f"Sitemap: {SITE_URL}/sitemap.xml\n"
    )
    with open(path, "w", encoding="utf-8") as f:
        f.write(content)


def main():
    assets = load_catalog(CATALOG_PATH)
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")

    os.makedirs(ASSETS_DIR, exist_ok=True)
    os.makedirs(CATEGORY_DIR, exist_ok=True)

    # Track active files so stale pages are cleaned up automatically
    active_asset_files = set()
    active_cat_files = set()
    sitemap_urls = [
        {
            "loc": f"{SITE_URL}/",
            "lastmod": today,
            "changefreq": "daily",
            "priority": "1.0",
        }
    ]

    # 1. Generate individual SEO pages for every asset
    for asset in assets:
        fname = asset_filename(asset)
        active_asset_files.add(fname)
        related = get_related_assets(asset, assets, limit=6)
        page_html = render_asset_page(asset, related)
        with open(os.path.join(ASSETS_DIR, fname), "w", encoding="utf-8") as f:
            f.write(page_html)

        sitemap_urls.append({
            "loc": f"{SITE_URL}/{ASSETS_DIR}/{fname}",
            "lastmod": asset.get("addedDate") or today,
            "changefreq": "weekly",
            "priority": "0.85" if asset.get("type") == "bundle" else "0.8",
            "image": encode_media_url(asset.get("thumbnail", "")),
            "title": asset.get("title", ""),
        })

    # 2. Generate Category Hub pages
    categories = sorted(set(a.get("category", "Studio Visuals") for a in assets))
    for cat in categories:
        cat_items = [a for a in assets if a.get("category") == cat]
        cf = category_filename(cat)
        active_cat_files.add(cf)
        intro = (
            f"Browse {len(cat_items)} royalty-free {cat} commercial stock assets on {BRAND_NAME} — "
            f"unwatermarked 4K motion loops, 8K transparent PNGs, and editable EPS vector bundles with instant Polar.sh delivery."
        )
        cat_html = render_category_page(cat, cf, intro, cat_items, categories)
        with open(os.path.join(CATEGORY_DIR, cf), "w", encoding="utf-8") as f:
            f.write(cat_html)
        sitemap_urls.append({
            "loc": f"{SITE_URL}/{CATEGORY_DIR}/{cf}",
            "lastmod": today,
            "changefreq": "weekly",
            "priority": "0.85",
        })

    # 3. Generate Format Hub pages (4K Motion Videos, 8K Transparent PNGs, Commercial Asset Bundles)
    type_hubs = [
        (
            "4K Motion Videos",
            "4k-motion-videos.html",
            "video",
            "Seamless 4K 60fps commercial motion loops and vertical 9:16 Reels/Shorts backgrounds — clean unwatermarked MP4 masters with lifetime royalty-free rights."
        ),
        (
            "8K Transparent PNGs",
            "8k-transparent-pngs.html",
            "image",
            "Ultra-crisp 8K UHD isolated transparent PNG cutouts with clean alpha edges for packaging mockups, YouTube thumbnails, and agency designs."
        ),
        (
            "Commercial Asset Bundles",
            "commercial-asset-bundles.html",
            "bundle",
            "High-value multi-asset commercial bundles featuring 30x–51x editable EPS vectors, bonus 8K JPG masters, and 4K transparent PNG cutout collections."
        ),
    ]
    for hub_name, hub_file, hub_type, hub_intro in type_hubs:
        hub_items = [a for a in assets if a.get("type") == hub_type]
        if not hub_items:
            continue
        active_cat_files.add(hub_file)
        hub_html = render_category_page(hub_name, hub_file, hub_intro, hub_items, categories)
        with open(os.path.join(CATEGORY_DIR, hub_file), "w", encoding="utf-8") as f:
            f.write(hub_html)
        sitemap_urls.append({
            "loc": f"{SITE_URL}/{CATEGORY_DIR}/{hub_file}",
            "lastmod": today,
            "changefreq": "weekly",
            "priority": "0.9",
        })

    # 4. Clean stale HTML files
    for old in glob.glob(os.path.join(ASSETS_DIR, "*.html")):
        if os.path.basename(old) not in active_asset_files:
            os.remove(old)
    for old in glob.glob(os.path.join(CATEGORY_DIR, "*.html")):
        if os.path.basename(old) not in active_cat_files:
            os.remove(old)

    # 5. Write sitemap.xml & robots.txt
    write_sitemap(sitemap_urls, "sitemap.xml")
    write_robots("robots.txt")

    print(
        f"SEO BUILD COMPLETE: {len(active_asset_files)} asset pages + "
        f"{len(active_cat_files)} hub pages + sitemap.xml ({len(sitemap_urls)} URLs) + robots.txt"
    )


if __name__ == "__main__":
    main()

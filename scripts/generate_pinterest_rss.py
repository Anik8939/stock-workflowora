#!/usr/bin/env python3
"""
Workflowora Stock — Pinterest Native RSS 2.0 Auto-Publish Generator
===================================================================
Reads window.STOCK_ASSETS from catalog.js, drips PINS_PER_DAY new items
into pinterest-feed.xml using pinterest-rss-state.json to prevent duplicates,
and produces a strict Pinterest-compliant RSS 2.0 XML feed.

Zero third-party dependencies (Python 3 standard library only).
"""

import json
import os
import re
import sys
import urllib.parse
from datetime import datetime, timezone
from email.utils import format_datetime
from xml.sax.saxutils import escape as xml_escape

SITE_URL = os.environ.get("SITE_URL", "https://stock.workflowora.com").rstrip("/")
CATALOG_PATH = os.environ.get("CATALOG_PATH", "catalog.js")
STATE_PATH = os.environ.get("STATE_PATH", "pinterest-rss-state.json")
FEED_PATH = os.environ.get("FEED_PATH", "pinterest-feed.xml")
PINS_PER_DAY = max(1, int(os.environ.get("PINS_PER_DAY", "2")))
MAX_FEED_ITEMS = max(10, int(os.environ.get("MAX_FEED_ITEMS", "60")))

FEED_TITLE = "Workflowora Stock — 4K Motion Loops, 8K Cutouts & Studio Bundles"
FEED_DESCRIPTION = (
    "Curated 4K 60fps seamless motion graphics, 8K transparent PNG studio cutouts, "
    "and commercial vector bundles with lifetime royalty-free licensing."
)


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
        # Tolerate trailing commas if catalog.js is edited manually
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
            return data
    return {"published": [], "skip_ids": [], "last_run_utc": None}


def save_state(path: str, state: dict) -> None:
    with open(path, "w", encoding="utf-8") as f:
        json.dump(state, f, indent=2, ensure_ascii=False)
        f.write("\n")


def clean_text(text: str) -> str:
    s = str(text or "")
    s = re.sub(r"Delivered as a clean,?\s*unwatermarked[^.]*\.?", "", s, flags=re.I)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def build_pin_title(asset: dict) -> str:
    title = clean_text(asset.get("title", "Workflowora Stock Asset"))
    if len(title) <= 100:
        return title
    cut = title[:97].rsplit(" ", 1)[0].rstrip("—-:, ")
    return f"{cut}..."


def build_pin_description(asset: dict) -> str:
    desc = clean_text(asset.get("description", ""))
    res = clean_text(asset.get("resolution", ""))
    price = asset.get("price")
    price_str = f"${price}" if price is not None else ""
    tags = [t.strip() for t in (asset.get("tags") or []) if isinstance(t, str) and t.strip()]

    hashtags = []
    for t in tags[:4]:
        slug = re.sub(r"[^a-zA-Z0-9]", "", t.title())
        if slug and len(slug) <= 28:
            hashtags.append(f"#{slug}")

    parts = [desc] if desc else []
    meta_bits = []
    if res:
        meta_bits.append(res)
    if price_str:
        meta_bits.append(f"Instant commercial master ({price_str})")
    if meta_bits:
        parts.append(" • ".join(meta_bits) + ".")
    parts.append("Royalty-free commercial license at stock.workflowora.com.")
    if hashtags:
        parts.append(" ".join(hashtags))

    full = " ".join(parts).strip()
    if len(full) <= 490:
        return full
    cut = full[:487].rsplit(" ", 1)[0].rstrip(".,;:- ")
    return f"{cut}..."


def build_image_url(thumbnail: str) -> tuple:
    thumb = str(thumbnail or "").strip()
    if not thumb:
        return "", "image/jpeg"

    if thumb.startswith("http://") or thumb.startswith("https://"):
        parsed = urllib.parse.urlsplit(thumb)
        encoded_path = urllib.parse.quote(parsed.path, safe="/-_.~")
        url = urllib.parse.urlunsplit((parsed.scheme, parsed.netloc, encoded_path, parsed.query, ""))
    else:
        rel = thumb.lstrip("/")
        encoded_path = urllib.parse.quote(rel, safe="/-_.~")
        url = f"{SITE_URL}/{encoded_path}"

    ext = os.path.splitext(thumb.split("?")[0])[1].lower()
    mime = {
        ".png": "image/png",
        ".webp": "image/webp",
        ".gif": "image/gif",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
    }.get(ext, "image/jpeg")
    return url, mime


def is_seasonal_holiday(asset: dict) -> bool:
    hay = f"{asset.get('title', '')} {asset.get('category', '')}".lower()
    return any(k in hay for k in ("christmas", "santa", "new year 2027", "holiday"))


def pick_next_assets(assets: list, published_ids: set, skip_ids: set, count: int) -> list:
    candidates = [
        a for a in assets
        if a.get("id")
        and a["id"] not in published_ids
        and a["id"] not in skip_ids
        and a.get("thumbnail")
    ]
    if not candidates:
        return []

    # Sort evergreen featured assets first; keep dated seasonal holiday items toward the back
    candidates.sort(
        key=lambda a: (
            1 if is_seasonal_holiday(a) else 0,
            0 if a.get("featured") else 1,
            {"bundle": 0, "image": 1, "video": 2}.get(a.get("type", "video"), 3),
            a.get("id", ""),
        )
    )

    # Interleave across asset types & categories for a diverse daily Pinterest board
    chosen = []
    used_types = set()
    used_cats = set()

    for asset in candidates:
        if len(chosen) >= count:
            break
        t = asset.get("type", "")
        c = asset.get("category", "")
        if t not in used_types and c not in used_cats:
            chosen.append(asset)
            used_types.add(t)
            used_cats.add(c)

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
    # Most recently published items first, capped at MAX_FEED_ITEMS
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

        title = build_pin_title(asset)
        desc = build_pin_description(asset)
        # Query param guarantees a unique canonical URL per item for Pinterest deduplication,
        # while #asset= keeps hash deep-linking active too.
        encoded_id = urllib.parse.quote(asset_id, safe="-_.")
        item_link = f"{SITE_URL}/?asset={encoded_id}#asset={encoded_id}"
        img_url, img_mime = build_image_url(asset.get("thumbnail", ""))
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

    now_utc = datetime.now(timezone.utc).replace(microsecond=0)
    next_batch = pick_next_assets(assets, published_ids, skip_ids, PINS_PER_DAY)

    if not next_batch and os.path.exists(FEED_PATH):
        print(f"All {len(published_ids)} eligible catalog assets are already in the Pinterest RSS feed. Waiting for new assets.")
        return 0

    for idx, asset in enumerate(next_batch):
        # Space timestamps by 1 second so ordering is deterministic
        item_dt = now_utc.replace(second=(now_utc.second + idx) % 60)
        published_records.append({
            "id": asset["id"],
            "title": asset.get("title", ""),
            "pubDate_iso": item_dt.isoformat(),
        })
        print(f"Added to Pinterest RSS feed: {asset['id']} — {asset.get('title', '')}")

    state["published"] = published_records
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

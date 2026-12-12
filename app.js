(function () {
  "use strict";

  const config = window.SITE_CONFIG || {};
  const assets = Array.isArray(window.STOCK_ASSETS) ? window.STOCK_ASSETS : [];

  // Fresh v4 storage key so old dark-mode preference never traps the user in dark mode!
  const STORAGE_THEME = "wf_stock_theme_v4";
  const STORAGE_SAVED = "wf_stock_saved_v4";

  let savedIds = [];
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_SAVED) || "[]");
    if (Array.isArray(parsed)) savedIds = parsed;
  } catch (e) {
    savedIds = [];
  }

  // Strictly default to serene Morning Sanctuary ("light") unless user explicitly toggles!
  const savedTheme = localStorage.getItem(STORAGE_THEME);
  const state = {
    query: "",
    type: "all",
    category: "all",
    sort: "featured",
    theme: savedTheme === "dark" ? "dark" : "light"
  };

  // Cache extracted palettes per asset ID
  const paletteCache = {};

  // DOM References
  const gridEl = document.getElementById("assetGrid");
  const countEl = document.getElementById("resultCount");
  const searchInput = document.getElementById("searchInput");
  const miniSearchInput = document.getElementById("miniSearchInput");
  const searchClear = document.getElementById("searchClear");
  const searchBtn = document.getElementById("searchBtn");
  const searchSelect = document.getElementById("searchSelect");
  const suggestionsEl = document.getElementById("searchSuggestions");
  const categorySelect = document.getElementById("categorySelect");
  const sortSelect = document.getElementById("sortSelect");
  const filterTabs = document.querySelectorAll(".filter-tab");
  const navFilterLinks = document.querySelectorAll("[data-nav-type]");
  const quickTagBtns = document.querySelectorAll(".quick-tag");
  const themeToggle = document.getElementById("themeToggle");

  const savedDrawerBtn = document.getElementById("savedDrawerBtn");
  const savedCountBadge = document.getElementById("savedCountBadge");
  const savedDrawer = document.getElementById("savedDrawer");
  const savedDrawerBody = document.getElementById("savedDrawerBody");
  const closeSavedDrawer = document.getElementById("closeSavedDrawer");

  const detailModal = document.getElementById("detailModal");
  const detailContent = document.getElementById("detailModalBody");
  const legalModal = document.getElementById("legalModal");
  const legalContent = document.getElementById("legalModalBody");
  const toastEl = document.getElementById("toast");

  let toastTimer = null;
  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2300);
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatPrice(amount) {
    const sym = config.currencySymbol || "$";
    const num = Number(amount);
    if (Number.isNaN(num)) return sym + "0";
    return Number.isInteger(num) ? `${sym}${num}` : `${sym}${num.toFixed(2)}`;
  }

  function formatTime(sec) {
    if (!sec || Number.isNaN(sec)) return "0:00";
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s < 10 ? "0" : ""}${s}`;
  }

  function makeFallbackSvg(title, badge) {
    const safeTitle = String(title || "Workflowora Asset").slice(0, 42);
    const safeBadge = String(badge || "PREVIEW").slice(0, 18);
    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540">
        <defs>
          <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#e0f2fe"/>
            <stop offset="50%" stop-color="#ecfdf5"/>
            <stop offset="100%" stop-color="#ffedd5"/>
          </linearGradient>
        </defs>
        <rect width="960" height="540" fill="url(#g)"/>
        <text x="50%" y="44%" fill="#0d9488" font-family="sans-serif" font-size="22" font-weight="700" text-anchor="middle">${safeBadge}</text>
        <text x="50%" y="54%" fill="#12211c" font-family="sans-serif" font-size="24" font-weight="700" text-anchor="middle">${safeTitle}</text>
        <text x="50%" y="64%" fill="#5a7068" font-family="sans-serif" font-size="15" text-anchor="middle">Upload watermarked preview to media/ folder</text>
      </svg>
    `.trim();
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  }

  // ---------- AUTO COLOR PALETTE EXTRACTOR (Canvas Sampling) ----------
  function extractPaletteFromImg(imgEl, assetId, onDone) {
    if (paletteCache[assetId]) {
      onDone(paletteCache[assetId]);
      return;
    }
    const fallback = ["#0D9488", "#38BDF8", "#84A98C", "#D4A373", "#264653"];
    try {
      const canvas = document.createElement("canvas");
      const size = 28;
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(imgEl, 0, 0, size, size);
      const data = ctx.getImageData(0, 0, size, size).data;

      const buckets = {};
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
        if (a < 200) continue;
        // Skip near-pure white or near-pure black for richer editorial swatches
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        if (lum > 240 || lum < 18) continue;
        const qr = Math.round(r / 32) * 32;
        const qg = Math.round(g / 32) * 32;
        const qb = Math.round(b / 32) * 32;
        const key = `${Math.min(255, qr)},${Math.min(255, qg)},${Math.min(255, qb)}`;
        buckets[key] = (buckets[key] || 0) + 1;
      }

      const sorted = Object.entries(buckets)
        .sort((a, b) => b[1] - a[1])
        .map(([k]) => k.split(",").map(Number));

      const chosen = [];
      for (const rgb of sorted) {
        if (chosen.length >= 5) break;
        const tooClose = chosen.some(
          (c) => Math.hypot(c[0] - rgb[0], c[1] - rgb[1], c[2] - rgb[2]) < 52
        );
        if (!tooClose) chosen.push(rgb);
      }

      const hexList = chosen.map(
        ([r, g, b]) =>
          "#" + [r, g, b].map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, "0")).join("").toUpperCase()
      );
      const result = hexList.length >= 3 ? hexList : fallback;
      paletteCache[assetId] = result;
      onDone(result);
    } catch (e) {
      paletteCache[assetId] = fallback;
      onDone(fallback);
    }
  }

  function renderPaletteSwatches(container, colors) {
    if (!container) return;
    container.innerHTML = colors
      .map(
        (hex) =>
          `<button class="swatch-dot" type="button" style="background:${hex}" data-copy-hex="${hex}" title="Copy color ${hex}" aria-label="Copy hex color ${hex}"></button>`
      )
      .join("");
    container.querySelectorAll("[data-copy-hex]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const hex = btn.getAttribute("data-copy-hex");
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(hex).then(() => showToast(`Color ${hex} copied!`)).catch(() => showToast(hex));
        } else {
          showToast(`Color: ${hex}`);
        }
      });
    });
  }

  // ---------- THEME ----------
  function applyTheme(theme) {
    state.theme = theme === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", state.theme);
    localStorage.setItem(STORAGE_THEME, state.theme);
    if (themeToggle) {
      themeToggle.title = state.theme === "dark" ? "Switch to Morning Light" : "Switch to Evening Studio";
      themeToggle.innerHTML =
        state.theme === "dark"
          ? `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>`
          : `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;
    }
  }

  // ---------- POLAR CHECKOUT ----------
  async function openPolarCheckout(checkoutUrl) {
    if (!checkoutUrl || checkoutUrl.includes("YOUR_CHECKOUT_LINK")) {
      showToast("Checkout link is not configured yet.");
      return;
    }
    try {
      if (window.Polar && window.Polar.EmbedCheckout && typeof window.Polar.EmbedCheckout.create === "function") {
        await window.Polar.EmbedCheckout.create(checkoutUrl, { theme: state.theme });
        return;
      }
    } catch (err) {
      console.warn("Polar embed fallback:", err);
    }
    window.open(checkoutUrl, "_blank", "noopener,noreferrer");
  }

  // ---------- SAVED LIGHTBOX ----------
  function isSaved(id) { return savedIds.includes(id); }

  function toggleSaved(id) {
    if (isSaved(id)) {
      savedIds = savedIds.filter((x) => x !== id);
      showToast("Removed from Lightbox");
    } else {
      savedIds.push(id);
      showToast("Saved to your Lightbox");
    }
    localStorage.setItem(STORAGE_SAVED, JSON.stringify(savedIds));
    updateSavedBadge();
    renderSavedDrawer();
    renderGrid();
  }

  function updateSavedBadge() {
    const count = savedIds.filter((id) => assets.some((a) => a.id === id)).length;
    if (savedCountBadge) {
      savedCountBadge.textContent = String(count);
      savedCountBadge.classList.toggle("zero", count === 0);
    }
  }

  function renderSavedDrawer() {
    if (!savedDrawerBody) return;
    const savedAssets = assets.filter((a) => savedIds.includes(a.id));
    if (savedAssets.length === 0) {
      savedDrawerBody.innerHTML = `
        <div style="text-align:center; padding: 52px 18px; color: var(--ink-muted);">
          <p style="font-weight:700; color:var(--ink); margin-bottom:6px;">Your Lightbox is empty</p>
          <p style="font-size:0.87rem;">Tap the heart button on any motion loop or AI visual to bookmark it for your project.</p>
        </div>
      `;
      return;
    }

    savedDrawerBody.innerHTML = savedAssets
      .map(
        (item) => `
        <div class="saved-item">
          <img class="saved-thumb" src="${escapeHtml(encodeURI(item.thumbnail))}" alt="${escapeHtml(item.title)}" />
          <div class="saved-meta">
            <strong>${escapeHtml(item.title)}</strong>
            <span>${formatPrice(item.price)} • ${escapeHtml(item.badge || item.type)}</span>
            <div class="saved-item-actions">
              <button class="btn-accent" style="padding:6px 11px; font-size:0.76rem; box-shadow:none;" data-checkout="${escapeHtml(item.polarCheckoutUrl)}">Buy Now</button>
              <button class="btn-soft" style="padding:6px 10px; font-size:0.76rem;" data-open-modal="${escapeHtml(item.id)}">Inspect</button>
              <button class="btn-soft" style="padding:6px 9px; font-size:0.76rem;" data-unsave="${escapeHtml(item.id)}">✕</button>
            </div>
          </div>
        </div>
      `
      )
      .join("");

    savedDrawerBody.querySelectorAll("[data-checkout]").forEach((btn) =>
      btn.addEventListener("click", () => openPolarCheckout(btn.getAttribute("data-checkout")))
    );
    savedDrawerBody.querySelectorAll("[data-open-modal]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const found = assets.find((a) => a.id === btn.getAttribute("data-open-modal"));
        if (found) {
          savedDrawer.classList.remove("open");
          openDetailModal(found);
        }
      })
    );
    savedDrawerBody.querySelectorAll("[data-unsave]").forEach((btn) =>
      btn.addEventListener("click", () => toggleSaved(btn.getAttribute("data-unsave")))
    );
  }

  // ---------- COUNTS & CATEGORIES ----------
  function populateCountsAndCategories() {
    const cats = Array.from(new Set(assets.map((a) => a.category).filter(Boolean))).sort();
    categorySelect.innerHTML = `<option value="all">All Categories</option>`;
    cats.forEach((cat) => {
      const opt = document.createElement("option");
      opt.value = cat;
      opt.textContent = cat;
      categorySelect.appendChild(opt);
    });

    const counts = {
      all: assets.length,
      video: assets.filter((a) => a.type === "video").length,
      image: assets.filter((a) => a.type === "image").length,
      bundle: assets.filter((a) => a.type === "bundle").length
    };
    document.querySelectorAll("[data-tab-count]").forEach((el) => {
      const k = el.getAttribute("data-tab-count");
      el.textContent = String(counts[k] ?? 0);
    });
  }

  function getFilteredAssets() {
    const q = state.query.trim().toLowerCase();
    let list = assets.filter((item) => {
      if (state.type !== "all" && item.type !== state.type) return false;
      if (state.category !== "all" && item.category !== state.category) return false;
      if (q) {
        const hay = [
          item.title,
          item.category,
          item.description,
          item.resolution,
          item.format,
          ...(item.tags || [])
        ]
          .join(" ")
          .toLowerCase();
        return hay.includes(q);
      }
      return true;
    });

    if (state.sort === "price-asc") list.sort((a, b) => Number(a.price) - Number(b.price));
    else if (state.sort === "price-desc") list.sort((a, b) => Number(b.price) - Number(a.price));
    else if (state.sort === "newest") list.sort((a, b) => String(b.addedDate || "").localeCompare(String(a.addedDate || "")));
    else list.sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)));

    return list;
  }

  // ---------- LIVE AUTOCOMPLETE SUGGESTIONS ----------
  function renderSuggestions(query) {
    if (!suggestionsEl) return;
    const q = query.trim().toLowerCase();
    if (!q) {
      suggestionsEl.classList.remove("open");
      return;
    }
    const matches = assets
      .filter((item) => {
        const hay = [item.title, item.category, ...(item.tags || [])].join(" ").toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 5);

    if (matches.length === 0) {
      suggestionsEl.classList.remove("open");
      return;
    }

    suggestionsEl.innerHTML = matches
      .map(
        (m) => `
        <button class="suggestion-item" type="button" data-suggest-id="${escapeHtml(m.id)}">
          <span>${escapeHtml(m.title)}</span>
          <span class="suggestion-meta">${escapeHtml(m.badge || m.type)} • ${formatPrice(m.price)}</span>
        </button>
      `
      )
      .join("");

    suggestionsEl.querySelectorAll("[data-suggest-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const found = assets.find((a) => a.id === btn.getAttribute("data-suggest-id"));
        suggestionsEl.classList.remove("open");
        if (found) openDetailModal(found);
      });
    });

    suggestionsEl.classList.add("open");
  }

  function heartSvg(filled) {
    return filled
      ? `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>`
      : `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>`;
  }

  function shareSvg() {
    return `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>`;
  }

  function copyShareLink(assetId) {
    const url = `${window.location.origin}${window.location.pathname}#asset=${encodeURIComponent(assetId)}`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(() => showToast("Direct asset link copied!")).catch(() => showToast(url));
    } else {
      showToast("Link: " + url);
    }
  }

  // ---------- RENDERERS ----------
  function renderSpotlightCard(item) {
    const isVideo = item.type === "video" && Boolean(item.previewVideo);
    const saved = isSaved(item.id);
    const badgeClass = item.type === "video" ? "badge-video" : item.type === "bundle" ? "badge-bundle" : "badge-image";
    const badgeLabel = item.badge || (item.type === "video" ? "4K VIDEO" : "AI VISUAL");

    return `
      <article class="spotlight-card hover-video-card" data-id="${escapeHtml(item.id)}">
        <div class="spotlight-media scrub-zone" data-open-modal="${escapeHtml(item.id)}" oncontextmenu="return false;">
          <img
            class="media-thumb"
            src="${escapeHtml(encodeURI(item.thumbnail))}"
            data-fallback="${escapeHtml(encodeURI(item.thumbnailFallback || ""))}"
            data-title="${escapeHtml(item.title)}"
            data-badge="${escapeHtml(badgeLabel)}"
            data-asset-id="${escapeHtml(item.id)}"
            alt="${escapeHtml(item.title)}"
            draggable="false"
          />
          ${
            isVideo
              ? `<video class="media-video" muted loop playsinline preload="metadata" disablePictureInPicture controlsList="nodownload"
                  data-src="${escapeHtml(encodeURI(item.previewVideo))}"
                  data-fallback="${escapeHtml(encodeURI(item.previewVideoFallback || ""))}"></video>
                <div class="play-pill">▶ Hover to play &amp; scrub</div>
                <div class="scrub-time-pill">0:00</div>
                <div class="scrub-bar"><div class="scrub-fill"></div></div>`
              : ""
          }
          <div class="media-top-row">
            <span class="badge-type ${badgeClass}">${escapeHtml(badgeLabel)}</span>
            <div class="media-float-actions">
              <button class="float-icon-btn ${saved ? "saved" : ""}" type="button" data-save="${escapeHtml(item.id)}" title="Save to Lightbox">${heartSvg(saved)}</button>
              <button class="float-icon-btn" type="button" data-share="${escapeHtml(item.id)}" title="Copy Direct Link">${shareSvg()}</button>
            </div>
          </div>
        </div>

        <div class="spotlight-body">
          <span class="release-pill">✦ Featured Release • ${escapeHtml(item.category)}</span>
          <h2 class="spotlight-title" data-open-modal="${escapeHtml(item.id)}">${escapeHtml(item.title)}</h2>
          <p class="spotlight-desc">${escapeHtml(item.description)}</p>

          <div class="palette-row">
            <span class="palette-label">Color Harmony:</span>
            <div class="palette-swatches" data-palette-for="${escapeHtml(item.id)}"></div>
          </div>

          <div class="spec-grid-2">
            <div class="spec-cell"><span>Resolution</span><strong>${escapeHtml(item.resolution)}</strong></div>
            <div class="spec-cell"><span>Motion Spec</span><strong>${escapeHtml(item.fps || item.format)}</strong></div>
            <div class="spec-cell"><span>Delivery</span><strong>Clean Master (Zero Watermark)</strong></div>
            <div class="spec-cell"><span>License</span><strong>Lifetime Commercial</strong></div>
          </div>

          <div class="card-footer">
            <div class="price-wrap">
              <span class="price-val">${formatPrice(item.price)}</span>
              <span class="price-note">✓ Royalty-Free License Included</span>
            </div>
            <div class="card-btns">
              <button class="btn-soft" type="button" data-open-modal="${escapeHtml(item.id)}">Studio Inspector</button>
              <button class="btn-accent" type="button" data-checkout="${escapeHtml(item.polarCheckoutUrl)}">Buy &amp; Download</button>
            </div>
          </div>
        </div>
      </article>
    `;
  }

  function renderGridCard(item) {
    const isVideo = item.type === "video" && Boolean(item.previewVideo);
    const saved = isSaved(item.id);
    const badgeClass = item.type === "video" ? "badge-video" : item.type === "bundle" ? "badge-bundle" : "badge-image";
    const badgeLabel = item.badge || (item.type === "video" ? "4K VIDEO" : "AI VISUAL");

    return `
      <article class="asset-card hover-video-card" data-id="${escapeHtml(item.id)}">
        <div class="media-wrap scrub-zone" data-open-modal="${escapeHtml(item.id)}" oncontextmenu="return false;">
          <img
            class="media-thumb"
            src="${escapeHtml(encodeURI(item.thumbnail))}"
            data-fallback="${escapeHtml(encodeURI(item.thumbnailFallback || ""))}"
            data-title="${escapeHtml(item.title)}"
            data-badge="${escapeHtml(badgeLabel)}"
            data-asset-id="${escapeHtml(item.id)}"
            alt="${escapeHtml(item.title)}"
            loading="lazy"
            draggable="false"
          />
          ${
            isVideo
              ? `<video class="media-video" muted loop playsinline preload="none" disablePictureInPicture controlsList="nodownload"
                  data-src="${escapeHtml(encodeURI(item.previewVideo))}"
                  data-fallback="${escapeHtml(encodeURI(item.previewVideoFallback || ""))}"></video>
                <div class="play-pill">▶ Hover to scrub</div>
                <div class="scrub-time-pill">0:00</div>
                <div class="scrub-bar"><div class="scrub-fill"></div></div>`
              : ""
          }
          <div class="media-top-row">
            <span class="badge-type ${badgeClass}">${escapeHtml(badgeLabel)}</span>
            <div class="media-float-actions">
              <button class="float-icon-btn ${saved ? "saved" : ""}" type="button" data-save="${escapeHtml(item.id)}" title="Save to Lightbox">${heartSvg(saved)}</button>
              <button class="float-icon-btn" type="button" data-share="${escapeHtml(item.id)}" title="Copy Direct Link">${shareSvg()}</button>
            </div>
          </div>
        </div>

        <div class="card-body">
          <div class="card-cat">${escapeHtml(item.category)}</div>
          <h3 class="card-title" data-open-modal="${escapeHtml(item.id)}">${escapeHtml(item.title)}</h3>
          <div class="card-meta">${escapeHtml(item.resolution)} • ${escapeHtml(item.fps || item.format)}</div>

          <div class="palette-row" style="margin-top:2px;">
            <div class="palette-swatches" data-palette-for="${escapeHtml(item.id)}"></div>
          </div>

          <div class="card-footer">
            <div class="price-wrap">
              <span class="price-val">${formatPrice(item.price)}</span>
              <span class="price-note">Commercial License</span>
            </div>
            <div class="card-btns">
              <button class="btn-soft" type="button" data-open-modal="${escapeHtml(item.id)}">Inspect</button>
              <button class="btn-accent" type="button" data-checkout="${escapeHtml(item.polarCheckoutUrl)}">Buy Now</button>
            </div>
          </div>
        </div>
      </article>
    `;
  }

  function renderGrid() {
    const filtered = getFilteredAssets();
    countEl.textContent = `${filtered.length} ${filtered.length === 1 ? "asset" : "assets"}`;

    if (filtered.length === 0) {
      gridEl.innerHTML = `
        <div class="empty-state">
          <h3>No matching visuals found</h3>
          <p>Try another search phrase or reset your filters to explore the full studio library.</p>
          <button class="btn-accent" id="resetFiltersBtn" type="button">Show All Assets</button>
        </div>
      `;
      const btn = document.getElementById("resetFiltersBtn");
      if (btn) btn.addEventListener("click", resetAllFilters);
      return;
    }

    gridEl.innerHTML = filtered.length === 1 ? renderSpotlightCard(filtered[0]) : filtered.map(renderGridCard).join("");
    attachCardBehaviors();
  }

  function attachCardBehaviors() {
    // Thumbnail error fallback + Auto-Extract Real Color Harmony Swatches
    gridEl.querySelectorAll(".media-thumb").forEach((img) => {
      const assetId = img.getAttribute("data-asset-id");
      const onLoaded = () => {
        const target = gridEl.querySelector(`[data-palette-for="${assetId}"]`);
        if (target) extractPaletteFromImg(img, assetId, (colors) => renderPaletteSwatches(target, colors));
      };

      if (img.complete && img.naturalWidth > 0) {
        onLoaded();
      } else {
        img.addEventListener("load", onLoaded);
      }

      img.addEventListener("error", () => {
        const fb = img.getAttribute("data-fallback");
        if (fb && !img.dataset.triedFallback) {
          img.dataset.triedFallback = "1";
          img.src = fb;
        } else if (!img.dataset.triedSvg) {
          img.dataset.triedSvg = "1";
          img.src = makeFallbackSvg(img.dataset.title, img.dataset.badge);
        }
      });
    });

    // Interactive Hover Playback + Smooth Mouse-Scrub Timeline
    gridEl.querySelectorAll(".hover-video-card").forEach((card) => {
      const video = card.querySelector(".media-video");
      const scrubZone = card.querySelector(".scrub-zone");
      const scrubFill = card.querySelector(".scrub-fill");
      const timePill = card.querySelector(".scrub-time-pill");
      if (!video || !scrubZone) return;

      video.addEventListener("error", () => {
        const fb = video.getAttribute("data-fallback");
        if (fb && !video.dataset.triedFallback) {
          video.dataset.triedFallback = "1";
          video.src = fb;
          video.load();
        }
      });

      video.addEventListener("timeupdate", () => {
        if (video.duration) {
          if (scrubFill) scrubFill.style.width = `${(video.currentTime / video.duration) * 100}%`;
          if (timePill) timePill.textContent = `${formatTime(video.currentTime)} / ${formatTime(video.duration)}`;
        }
      });

      scrubZone.addEventListener("mouseenter", () => {
        if (!video.src) video.src = video.getAttribute("data-src");
        const p = video.play();
        if (p && typeof p.then === "function") {
          p.then(() => card.classList.add("is-playing")).catch(() => {});
        }
      });

      // Mouse-scrubbing horizontally when holding Shift OR gliding near bottom edge
      scrubZone.addEventListener("mousemove", (e) => {
        if (!video.duration || !card.classList.contains("is-playing")) return;
        const rect = scrubZone.getBoundingClientRect();
        const relY = (e.clientY - rect.top) / rect.height;
        // Glide across bottom 28% of preview frame to scrub timeline interactively
        if (relY > 0.72) {
          const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          video.currentTime = pct * video.duration;
          if (scrubFill) scrubFill.style.width = `${pct * 100}%`;
        }
      });

      scrubZone.addEventListener("mouseleave", () => {
        card.classList.remove("is-playing");
        video.pause();
        video.currentTime = 0;
        if (scrubFill) scrubFill.style.width = "0%";
      });
    });

    gridEl.querySelectorAll("[data-open-modal]").forEach((el) =>
      el.addEventListener("click", () => {
        const asset = assets.find((a) => a.id === el.getAttribute("data-open-modal"));
        if (asset) openDetailModal(asset);
      })
    );

    gridEl.querySelectorAll("[data-save]").forEach((btn) =>
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleSaved(btn.getAttribute("data-save"));
      })
    );

    gridEl.querySelectorAll("[data-share]").forEach((btn) =>
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        copyShareLink(btn.getAttribute("data-share"));
      })
    );

    gridEl.querySelectorAll("[data-checkout]").forEach((btn) =>
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        openPolarCheckout(btn.getAttribute("data-checkout"));
      })
    );
  }

  // ---------- STUDIO INSPECTOR MODAL (WITH 9:16 REELS CROP GUIDE + BG SWITCHER + SPEED) ----------
  function openDetailModal(item) {
    const isVideo = item.type === "video" && Boolean(item.previewVideo);
    const saved = isSaved(item.id);
    if (history.replaceState) {
      history.replaceState(null, "", `#asset=${encodeURIComponent(item.id)}`);
    }

    const mediaHtml = isVideo
      ? `<video id="modalPreviewVideo" src="${escapeHtml(encodeURI(item.previewVideo))}" poster="${escapeHtml(encodeURI(item.thumbnail))}"
          controls autoplay muted loop playsinline disablePictureInPicture controlsList="nodownload" oncontextmenu="return false;"></video>`
      : `<img id="modalPreviewImg" src="${escapeHtml(encodeURI(item.thumbnail))}" alt="${escapeHtml(item.title)}" draggable="false" oncontextmenu="return false;" />`;

    detailContent.innerHTML = `
      <div>
        <div class="modal-media-box stage-dark" id="modalStageBox">
          ${mediaHtml}
          <div class="crop-guide-overlay" id="cropGuideOverlay">
            <div class="crop-frame ratio-9-16" id="cropFrame">
              <span class="crop-frame-label" id="cropFrameLabel">9:16 Reels / Shorts Safe Zone</span>
            </div>
          </div>
        </div>

        <div class="studio-tools-bar">
          <div class="tool-group">
            <span>Framing:</span>
            <button class="tool-chip active" type="button" data-crop="full">16:9 Full</button>
            <button class="tool-chip" type="button" data-crop="9:16">9:16 Reels</button>
            <button class="tool-chip" type="button" data-crop="1:1">1:1 Square</button>
          </div>

          <div class="tool-group">
            <span>Stage:</span>
            <button class="tool-chip active" type="button" data-stage="stage-dark">Cinema</button>
            <button class="tool-chip" type="button" data-stage="stage-light">Daylight</button>
            <button class="tool-chip" type="button" data-stage="stage-grid">Grid</button>
          </div>

          ${
            isVideo
              ? `<div class="tool-group">
                  <span>Speed:</span>
                  <button class="tool-chip" type="button" data-rate="0.5">0.5×</button>
                  <button class="tool-chip active" type="button" data-rate="1">1×</button>
                  <button class="tool-chip" type="button" data-rate="1.5">1.5×</button>
                </div>`
              : ""
          }
        </div>
      </div>

      <div class="modal-info">
        <span class="card-cat">${escapeHtml(item.category)}</span>
        <h2>${escapeHtml(item.title)}</h2>
        <p class="modal-desc">${escapeHtml(item.description)}</p>

        <div class="palette-row" style="margin-bottom: 14px;">
          <span class="palette-label">Palette (click to copy):</span>
          <div class="palette-swatches" id="modalPaletteSwatches"></div>
        </div>

        <div class="spec-list">
          <div class="spec-row"><span class="spec-label">Asset ID</span><span class="spec-val">${escapeHtml(item.id.toUpperCase())}</span></div>
          <div class="spec-row"><span class="spec-label">Resolution</span><span class="spec-val">${escapeHtml(item.resolution)}</span></div>
          <div class="spec-row"><span class="spec-label">Master File</span><span class="spec-val">${escapeHtml(item.format)}</span></div>
          <div class="spec-row"><span class="spec-label">Motion / Spec</span><span class="spec-val">${escapeHtml(item.fps || "Standard")}</span></div>
          <div class="spec-row"><span class="spec-label">License</span><span class="spec-val">${escapeHtml(item.license)}</span></div>
        </div>

        <div class="tag-cloud">
          ${(item.tags || []).map((t) => `<span class="tag-chip">#${escapeHtml(t)}</span>`).join("")}
        </div>

        <div class="modal-cta-row">
          <button class="btn-accent" id="modalBuyBtn" type="button">Buy Clean Master — ${formatPrice(item.price)}</button>
          <button class="btn-soft" id="modalSaveBtn" type="button" title="Save to Lightbox">${heartSvg(saved)}</button>
          <button class="btn-soft" id="modalShareBtn" type="button" title="Copy Direct Link">${shareSvg()}</button>
        </div>
        <div class="modal-secure">Watermarked preview only • Instant clean download via Polar (Cards, Apple Pay, Google Pay)</div>
      </div>
    `;

    // Populate modal color swatches
    const modalSwatches = document.getElementById("modalPaletteSwatches");
    if (paletteCache[item.id]) {
      renderPaletteSwatches(modalSwatches, paletteCache[item.id]);
    } else {
      const tmpImg = new Image();
      tmpImg.onload = () => extractPaletteFromImg(tmpImg, item.id, (c) => renderPaletteSwatches(modalSwatches, c));
      tmpImg.src = encodeURI(item.thumbnail);
    }

    // Framing Safe-Zone Controls (16:9 / 9:16 / 1:1)
    const cropOverlay = document.getElementById("cropGuideOverlay");
    const cropFrame = document.getElementById("cropFrame");
    const cropLabel = document.getElementById("cropFrameLabel");
    detailContent.querySelectorAll("[data-crop]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.getAttribute("data-crop");
        detailContent.querySelectorAll("[data-crop]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        if (mode === "full") {
          cropOverlay.classList.remove("active");
        } else {
          cropOverlay.classList.add("active");
          cropFrame.className = "crop-frame " + (mode === "9:16" ? "ratio-9-16" : "ratio-1-1");
          cropLabel.textContent = mode === "9:16" ? "9:16 Reels / Shorts Safe Zone" : "1:1 Square Feed Safe Zone";
        }
      });
    });

    // Stage Background Switcher (Cinema / Daylight / Grid)
    const stageBox = document.getElementById("modalStageBox");
    detailContent.querySelectorAll("[data-stage]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const st = btn.getAttribute("data-stage");
        detailContent.querySelectorAll("[data-stage]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        stageBox.className = "modal-media-box " + st;
      });
    });

    // Video Speed & Fallback
    const mVid = document.getElementById("modalPreviewVideo");
    if (mVid) {
      if (item.previewVideoFallback) {
        mVid.addEventListener("error", () => {
          if (!mVid.dataset.triedFb) {
            mVid.dataset.triedFb = "1";
            mVid.src = encodeURI(item.previewVideoFallback);
          }
        });
      }
      detailContent.querySelectorAll("[data-rate]").forEach((btn) => {
        btn.addEventListener("click", () => {
          mVid.playbackRate = Number(btn.getAttribute("data-rate"));
          detailContent.querySelectorAll("[data-rate]").forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
        });
      });
    }

    document.getElementById("modalBuyBtn").addEventListener("click", () => openPolarCheckout(item.polarCheckoutUrl));
    document.getElementById("modalSaveBtn").addEventListener("click", () => {
      toggleSaved(item.id);
      document.getElementById("modalSaveBtn").innerHTML = heartSvg(isSaved(item.id));
    });
    document.getElementById("modalShareBtn").addEventListener("click", () => copyShareLink(item.id));

    detailModal.classList.add("open");
    document.body.style.overflow = "hidden";
  }

  function closeDetailModal() {
    detailModal.classList.remove("open");
    detailContent.innerHTML = "";
    document.body.style.overflow = "";
    if (history.replaceState && window.location.hash.startsWith("#asset=")) {
      history.replaceState(null, "", window.location.pathname);
    }
  }

  // ---------- LEGAL MODALS ----------
  const legalDocs = {
    license: () => `
      <h2>Royalty-Free Commercial License</h2>
      <p>Every purchase on <strong>${escapeHtml(config.brandName)}</strong> grants you a worldwide, perpetual, non-exclusive commercial license to use the clean master asset across unlimited projects.</p>
      <h3>Permitted Uses</h3>
      <ul>
        <li>Monetized YouTube channels, documentaries, reels, client commercials, paid ads, apps, and websites.</li>
        <li>Full creative modification including cropping, color grading, compositing, looping, and speed adjustments.</li>
        <li>Zero recurring fees or attribution required.</li>
      </ul>
      <h3>Restrictions</h3>
      <ul>
        <li>You may not resell, redistribute, sublicense, or upload the unmodified standalone file to another stock marketplace or free asset directory.</li>
      </ul>
    `,
    refunds: () => `
      <h2>Terms &amp; Digital Refund Policy</h2>
      <p>All assets on <strong>${escapeHtml(config.brandName)}</strong> are instant-download digital products processed securely via Polar (Merchant of Record).</p>
      <h3>Instant Clean Delivery</h3>
      <p>Immediately upon completing checkout, you receive direct access to download the clean, unwatermarked full-resolution files along with an email receipt.</p>
      <h3>Support &amp; Refunds</h3>
      <p>Because digital files cannot be returned once downloaded, completed orders are generally final. If you experience a corrupted file, duplicate charge, or download issue, email <strong>${escapeHtml(config.supportEmail)}</strong> within 14 days for a prompt replacement or refund.</p>
    `,
    privacy: () => `
      <h2>Privacy Policy</h2>
      <p><strong>${escapeHtml(config.brandName)}</strong> does not collect or store credit card or banking information. All checkout processing, tax/VAT compliance, and private file fulfillment are handled by Polar.sh.</p>
      <h3>Local Preferences</h3>
      <p>Theme preferences and Lightbox bookmarks are stored strictly inside your own browser.</p>
      <h3>Contact</h3>
      <p>For licensing inquiries or custom bulk packs, contact <strong>${escapeHtml(config.supportEmail)}</strong>.</p>
    `
  };

  function openLegalModal(key) {
    if (!legalDocs[key]) return;
    legalContent.innerHTML = legalDocs[key]();
    legalModal.classList.add("open");
    document.body.style.overflow = "hidden";
  }

  function closeLegalModal() {
    legalModal.classList.remove("open");
    document.body.style.overflow = "";
  }

  // ---------- SYNC & EVENTS ----------
  function syncSearchInputs(val, showSuggest = false) {
    state.query = val;
    if (searchInput && searchInput.value !== val) searchInput.value = val;
    if (miniSearchInput && miniSearchInput.value !== val) miniSearchInput.value = val;
    if (searchClear) searchClear.classList.toggle("visible", val.length > 0);
    if (showSuggest) renderSuggestions(val);
    renderGrid();
  }

  function syncTypeUI(newType) {
    state.type = newType;
    if (searchSelect) searchSelect.value = newType;
    filterTabs.forEach((b) => b.classList.toggle("active", b.dataset.type === newType));
    navFilterLinks.forEach((l) => l.classList.toggle("active", l.dataset.navType === newType));
    renderGrid();
  }

  function resetAllFilters() {
    state.category = "all";
    state.sort = "featured";
    categorySelect.value = "all";
    sortSelect.value = "featured";
    syncSearchInputs("", false);
    syncTypeUI("all");
  }

  if (themeToggle) themeToggle.addEventListener("click", () => applyTheme(state.theme === "dark" ? "light" : "dark"));
  if (searchInput) {
    searchInput.addEventListener("input", () => syncSearchInputs(searchInput.value, true));
    searchInput.addEventListener("focus", () => { if (searchInput.value.trim()) renderSuggestions(searchInput.value); });
    searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        if (suggestionsEl) suggestionsEl.classList.remove("open");
        document.getElementById("catalog").scrollIntoView({ behavior: "smooth" });
      }
    });
  }
  if (miniSearchInput) miniSearchInput.addEventListener("input", () => syncSearchInputs(miniSearchInput.value, false));
  if (searchClear) searchClear.addEventListener("click", () => { syncSearchInputs("", false); if (suggestionsEl) suggestionsEl.classList.remove("open"); searchInput.focus(); });
  if (searchBtn) searchBtn.addEventListener("click", () => { if (suggestionsEl) suggestionsEl.classList.remove("open"); document.getElementById("catalog").scrollIntoView({ behavior: "smooth" }); });
  if (searchSelect) searchSelect.addEventListener("change", () => syncTypeUI(searchSelect.value));
  if (categorySelect) categorySelect.addEventListener("change", () => { state.category = categorySelect.value; renderGrid(); });
  if (sortSelect) sortSelect.addEventListener("change", () => { state.sort = sortSelect.value; renderGrid(); });

  document.addEventListener("click", (e) => {
    if (suggestionsEl && !e.target.closest(".search-wrap")) {
      suggestionsEl.classList.remove("open");
    }
  });

  filterTabs.forEach((b) => b.addEventListener("click", () => syncTypeUI(b.dataset.type)));
  navFilterLinks.forEach((l) => {
    l.addEventListener("click", (e) => {
      e.preventDefault();
      syncTypeUI(l.dataset.navType);
      document.getElementById("catalog").scrollIntoView({ behavior: "smooth" });
    });
  });

  quickTagBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      syncSearchInputs(btn.dataset.search || "", false);
      document.getElementById("catalog").scrollIntoView({ behavior: "smooth" });
    });
  });

  if (savedDrawerBtn) savedDrawerBtn.addEventListener("click", () => { renderSavedDrawer(); savedDrawer.classList.add("open"); });
  if (closeSavedDrawer) closeSavedDrawer.addEventListener("click", () => savedDrawer.classList.remove("open"));
  if (savedDrawer) savedDrawer.addEventListener("click", (e) => { if (e.target === savedDrawer) savedDrawer.classList.remove("open"); });

  document.getElementById("closeDetailModal").addEventListener("click", closeDetailModal);
  detailModal.addEventListener("click", (e) => { if (e.target === detailModal) closeDetailModal(); });
  document.getElementById("closeLegalModal").addEventListener("click", closeLegalModal);
  legalModal.addEventListener("click", (e) => { if (e.target === legalModal) closeLegalModal(); });
  document.querySelectorAll("[data-legal]").forEach((btn) => btn.addEventListener("click", () => openLegalModal(btn.dataset.legal)));

  document.addEventListener("keydown", (e) => {
    if (e.key === "/" && document.activeElement.tagName !== "INPUT" && document.activeElement.tagName !== "TEXTAREA") {
      e.preventDefault();
      searchInput.focus();
    } else if (e.key === "Escape") {
      if (detailModal.classList.contains("open")) closeDetailModal();
      if (legalModal.classList.contains("open")) closeLegalModal();
      if (savedDrawer.classList.contains("open")) savedDrawer.classList.remove("open");
      if (suggestionsEl) suggestionsEl.classList.remove("open");
    }
  });

  window.addEventListener("scroll", () => {
    document.body.classList.toggle("scrolled", window.scrollY > 340);
  }, { passive: true });

  const yearEl = document.getElementById("footerYear");
  if (yearEl) yearEl.textContent = new Date().getFullYear();

  const mainLink = document.getElementById("mainSiteLink");
  if (mainLink && config.mainSiteUrl) mainLink.href = config.mainSiteUrl;

  const customMailLink = document.getElementById("customRequestLink");
  if (customMailLink && config.supportEmail) {
    customMailLink.href = `mailto:${config.supportEmail}?subject=${encodeURIComponent("Custom 4K Asset / Bulk Pack Inquiry — Workflowora Stock")}`;
  }

  function checkDeepLink() {
    const hash = window.location.hash || "";
    if (hash.startsWith("#asset=")) {
      const targetId = decodeURIComponent(hash.replace("#asset=", ""));
      const found = assets.find((a) => a.id === targetId);
      if (found) openDetailModal(found);
    }
  }

  // Boot
  applyTheme(state.theme);
  populateCountsAndCategories();
  updateSavedBadge();
  renderGrid();
  checkDeepLink();
})();

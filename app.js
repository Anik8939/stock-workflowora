(function () {
  "use strict";

  const config = window.SITE_CONFIG || {};
  const assets = Array.isArray(window.STOCK_ASSETS) ? window.STOCK_ASSETS : [];

  const STORAGE_THEME = "wf_stock_theme_v3";
  const STORAGE_SAVED = "wf_stock_saved_v3";

  let savedIds = [];
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_SAVED) || "[]");
    if (Array.isArray(parsed)) savedIds = parsed;
  } catch (e) {
    savedIds = [];
  }

  const state = {
    query: "",
    type: "all",
    category: "all",
    sort: "featured",
    theme: localStorage.getItem(STORAGE_THEME) || config.defaultTheme || config.polarTheme || "light",
    heroIndex: 0
  };

  // DOM References
  const gridEl = document.getElementById("assetGrid");
  const countEl = document.getElementById("resultCount");
  const searchInput = document.getElementById("searchInput");
  const miniSearchInput = document.getElementById("miniSearchInput");
  const searchClear = document.getElementById("searchClear");
  const searchGo = document.getElementById("searchGo");
  const searchTypeSelect = document.getElementById("searchTypeSelect");
  const categorySelect = document.getElementById("categorySelect");
  const sortSelect = document.getElementById("sortSelect");
  const filterTabs = document.querySelectorAll(".filter-tab");
  const navFilterLinks = document.querySelectorAll("[data-nav-type]");
  const quickTagBtns = document.querySelectorAll(".quick-tag");
  const themeToggle = document.getElementById("themeToggle");

  // Hero Cinema Elements
  const heroStageEl = document.getElementById("cinemaStage");

  // Saved Drawer Elements
  const savedDrawerBtn = document.getElementById("savedDrawerBtn");
  const savedCountBadge = document.getElementById("savedCountBadge");
  const savedDrawer = document.getElementById("savedDrawer");
  const savedDrawerBody = document.getElementById("savedDrawerBody");
  const closeSavedDrawer = document.getElementById("closeSavedDrawer");

  // Modals & Toast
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
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2400);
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

  function makeFallbackSvg(title, badge) {
    const safeTitle = String(title || "Workflowora Asset").slice(0, 42);
    const safeBadge = String(badge || "PREVIEW").slice(0, 18);
    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540">
        <defs>
          <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#172033"/>
            <stop offset="100%" stop-color="#090c12"/>
          </linearGradient>
        </defs>
        <rect width="960" height="540" fill="url(#g)"/>
        <text x="50%" y="44%" fill="#93c5fd" font-family="sans-serif" font-size="22" font-weight="700" text-anchor="middle">${safeBadge}</text>
        <text x="50%" y="54%" fill="#f8fafc" font-family="sans-serif" font-size="24" font-weight="600" text-anchor="middle">${safeTitle}</text>
        <text x="50%" y="64%" fill="#94a3b8" font-family="sans-serif" font-size="15" text-anchor="middle">Upload watermarked preview to media/ folder</text>
      </svg>
    `.trim();
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  }

  // ---------- THEME ----------
  function applyTheme(theme) {
    state.theme = theme === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", state.theme);
    localStorage.setItem(STORAGE_THEME, state.theme);
    if (themeToggle) {
      themeToggle.title = state.theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode";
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
  function isSaved(id) {
    return savedIds.includes(id);
  }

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
    const validCount = savedIds.filter((id) => assets.some((a) => a.id === id)).length;
    if (savedCountBadge) {
      savedCountBadge.textContent = String(validCount);
      savedCountBadge.classList.toggle("zero", validCount === 0);
    }
  }

  function renderSavedDrawer() {
    if (!savedDrawerBody) return;
    const savedAssets = assets.filter((a) => savedIds.includes(a.id));
    if (savedAssets.length === 0) {
      savedDrawerBody.innerHTML = `
        <div style="text-align:center; padding: 48px 16px; color: var(--ink-muted);">
          <p style="font-weight:700; color:var(--ink); margin-bottom:6px;">Your Lightbox is empty</p>
          <p style="font-size:0.86rem;">Click the heart icon on any motion loop or AI image to bookmark assets for quick licensing.</p>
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
              <button class="btn-accent" style="padding:5px 10px; font-size:0.76rem;" data-checkout="${escapeHtml(item.polarCheckoutUrl)}">Buy Now</button>
              <button class="btn-soft" style="padding:5px 9px; font-size:0.76rem;" data-open-modal="${escapeHtml(item.id)}">Preview</button>
              <button class="btn-soft" style="padding:5px 9px; font-size:0.76rem;" data-unsave="${escapeHtml(item.id)}">✕</button>
            </div>
          </div>
        </div>
      `
      )
      .join("");

    savedDrawerBody.querySelectorAll("[data-checkout]").forEach((btn) => {
      btn.addEventListener("click", () => openPolarCheckout(btn.getAttribute("data-checkout")));
    });
    savedDrawerBody.querySelectorAll("[data-open-modal]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const found = assets.find((a) => a.id === btn.getAttribute("data-open-modal"));
        if (found) {
          savedDrawer.classList.remove("open");
          openDetailModal(found);
        }
      });
    });
    savedDrawerBody.querySelectorAll("[data-unsave]").forEach((btn) => {
      btn.addEventListener("click", () => toggleSaved(btn.getAttribute("data-unsave")));
    });
  }

  // ---------- HERO LIVE CINEMA MONITOR ----------
  function renderHeroStage() {
    if (!heroStageEl || assets.length === 0) return;
    const showcaseList = assets.filter((a) => a.featured).length > 0 ? assets.filter((a) => a.featured) : assets.slice(0, 4);
    const current = showcaseList[state.heroIndex % showcaseList.length];
    const isVideo = current.type === "video" && Boolean(current.previewVideo);

    heroStageEl.innerHTML = `
      <div class="cinema-frame">
        <div class="cinema-chrome">
          <div class="chrome-dots"><span></span><span></span><span></span></div>
          <div class="chrome-meta">
            <span class="rec-dot"></span>
            <span>${escapeHtml(current.badge || "4K MASTER")} • ${escapeHtml(current.resolution)}</span>
          </div>
        </div>

        <div class="cinema-viewport" id="heroViewport" oncontextmenu="return false;">
          ${
            isVideo
              ? `<video
                  id="heroShowcaseVideo"
                  src="${escapeHtml(encodeURI(current.previewVideo))}"
                  poster="${escapeHtml(encodeURI(current.thumbnail))}"
                  autoplay
                  muted
                  loop
                  playsinline
                  disablePictureInPicture
                  controlsList="nodownload"
                ></video>`
              : `<img
                  id="heroShowcaseImg"
                  src="${escapeHtml(encodeURI(current.thumbnail))}"
                  alt="${escapeHtml(current.title)}"
                  draggable="false"
                />`
          }
          <div class="cinema-hud">
            <span class="hud-chip">LIVE PREVIEW</span>
            <span class="hud-chip">${formatPrice(current.price)} LICENSE</span>
          </div>
        </div>

        <div class="cinema-caption">
          <div class="cinema-title-wrap">
            <div class="cinema-label">Featured Studio Release</div>
            <div class="cinema-title">${escapeHtml(current.title)}</div>
          </div>
          <button class="cinema-cta" id="heroBuyBtn" type="button">License ${formatPrice(current.price)}</button>
        </div>
      </div>

      ${
        showcaseList.length > 1
          ? `<div class="cinema-switcher">
              ${showcaseList
                .map(
                  (_, idx) =>
                    `<button class="switch-dot ${idx === state.heroIndex % showcaseList.length ? "active" : ""}" data-hero-idx="${idx}" aria-label="Show featured release ${idx + 1}"></button>`
                )
                .join("")}
            </div>`
          : ""
      }
    `;

    const hv = document.getElementById("heroShowcaseVideo");
    if (hv && current.previewVideoFallback) {
      hv.addEventListener("error", () => {
        if (!hv.dataset.triedFb) {
          hv.dataset.triedFb = "1";
          hv.src = encodeURI(current.previewVideoFallback);
        }
      });
    }

    document.getElementById("heroViewport").addEventListener("click", () => openDetailModal(current));
    document.getElementById("heroBuyBtn").addEventListener("click", () => openPolarCheckout(current.polarCheckoutUrl));

    heroStageEl.querySelectorAll("[data-hero-idx]").forEach((dot) => {
      dot.addEventListener("click", () => {
        state.heroIndex = Number(dot.getAttribute("data-hero-idx"));
        renderHeroStage();
      });
    });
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
      showToast("Link ready: " + url);
    }
  }

  // ---------- CARD TEMPLATES ----------
  function renderSpotlightCard(item) {
    const isVideo = item.type === "video" && Boolean(item.previewVideo);
    const saved = isSaved(item.id);
    const badgeClass = item.type === "video" ? "badge-video" : item.type === "bundle" ? "badge-bundle" : "badge-image";
    const badgeLabel = item.badge || (item.type === "video" ? "4K VIDEO" : "AI IMAGE");

    return `
      <article class="spotlight-card hover-video-card" data-id="${escapeHtml(item.id)}">
        <div class="spotlight-media" data-open-modal="${escapeHtml(item.id)}" oncontextmenu="return false;">
          <img
            class="media-thumb"
            src="${escapeHtml(encodeURI(item.thumbnail))}"
            data-fallback="${escapeHtml(encodeURI(item.thumbnailFallback || ""))}"
            data-title="${escapeHtml(item.title)}"
            data-badge="${escapeHtml(badgeLabel)}"
            alt="${escapeHtml(item.title)}"
            draggable="false"
          />
          ${
            isVideo
              ? `<video class="media-video" muted loop playsinline preload="metadata" disablePictureInPicture controlsList="nodownload"
                  data-src="${escapeHtml(encodeURI(item.previewVideo))}"
                  data-fallback="${escapeHtml(encodeURI(item.previewVideoFallback || ""))}"></video>
                <div class="play-pill">▶ Hover to play 4K loop</div>
                <div class="video-progress-track"><div class="video-progress-fill"></div></div>`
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
          <span class="editorial-tag">★ Studio Release • ${escapeHtml(item.category)}</span>
          <h2 class="spotlight-title" data-open-modal="${escapeHtml(item.id)}">${escapeHtml(item.title)}</h2>
          <p class="spotlight-desc">${escapeHtml(item.description)}</p>

          <div class="spec-grid-2">
            <div class="spec-cell"><span>Resolution</span><strong>${escapeHtml(item.resolution)}</strong></div>
            <div class="spec-cell"><span>Frame Spec</span><strong>${escapeHtml(item.fps || item.format)}</strong></div>
            <div class="spec-cell"><span>Master File</span><strong>Clean (Zero Watermark)</strong></div>
            <div class="spec-cell"><span>Rights</span><strong>Lifetime Commercial</strong></div>
          </div>

          <div class="tag-cloud" style="margin-bottom: 4px;">
            ${(item.tags || []).slice(0, 6).map((t) => `<span class="tag-chip">#${escapeHtml(t)}</span>`).join("")}
          </div>

          <div class="card-footer">
            <div class="price-wrap">
              <span class="price-val">${formatPrice(item.price)}</span>
              <span class="price-note">✓ One-time Commercial License</span>
            </div>
            <div class="card-btns">
              <button class="btn-soft" type="button" data-open-modal="${escapeHtml(item.id)}">Inspect</button>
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
    const badgeLabel = item.badge || (item.type === "video" ? "4K VIDEO" : "AI IMAGE");

    return `
      <article class="asset-card hover-video-card" data-id="${escapeHtml(item.id)}">
        <div class="media-wrap" data-open-modal="${escapeHtml(item.id)}" oncontextmenu="return false;">
          <img
            class="media-thumb"
            src="${escapeHtml(encodeURI(item.thumbnail))}"
            data-fallback="${escapeHtml(encodeURI(item.thumbnailFallback || ""))}"
            data-title="${escapeHtml(item.title)}"
            data-badge="${escapeHtml(badgeLabel)}"
            alt="${escapeHtml(item.title)}"
            loading="lazy"
            draggable="false"
          />
          ${
            isVideo
              ? `<video class="media-video" muted loop playsinline preload="none" disablePictureInPicture controlsList="nodownload"
                  data-src="${escapeHtml(encodeURI(item.previewVideo))}"
                  data-fallback="${escapeHtml(encodeURI(item.previewVideoFallback || ""))}"></video>
                <div class="play-pill">▶ Preview</div>
                <div class="video-progress-track"><div class="video-progress-fill"></div></div>`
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
          <h3>No matching assets found</h3>
          <p>Try a broader keyword or clear your active filters to view all studio releases.</p>
          <button class="btn-accent" id="resetFiltersBtn" type="button">Reset All Filters</button>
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
    gridEl.querySelectorAll(".media-thumb").forEach((img) => {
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

    gridEl.querySelectorAll(".hover-video-card").forEach((card) => {
      const video = card.querySelector(".media-video");
      const progressFill = card.querySelector(".video-progress-fill");
      if (!video) return;

      video.addEventListener("error", () => {
        const fb = video.getAttribute("data-fallback");
        if (fb && !video.dataset.triedFallback) {
          video.dataset.triedFallback = "1";
          video.src = fb;
          video.load();
        }
      });

      video.addEventListener("timeupdate", () => {
        if (progressFill && video.duration) {
          progressFill.style.width = `${(video.currentTime / video.duration) * 100}%`;
        }
      });

      card.addEventListener("mouseenter", () => {
        if (!video.src) video.src = video.getAttribute("data-src");
        const p = video.play();
        if (p && typeof p.then === "function") {
          p.then(() => card.classList.add("is-playing")).catch(() => {});
        }
      });

      card.addEventListener("mouseleave", () => {
        card.classList.remove("is-playing");
        video.pause();
        video.currentTime = 0;
        if (progressFill) progressFill.style.width = "0%";
      });
    });

    gridEl.querySelectorAll("[data-open-modal]").forEach((el) => {
      el.addEventListener("click", () => {
        const asset = assets.find((a) => a.id === el.getAttribute("data-open-modal"));
        if (asset) openDetailModal(asset);
      });
    });

    gridEl.querySelectorAll("[data-save]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleSaved(btn.getAttribute("data-save"));
      });
    });

    gridEl.querySelectorAll("[data-share]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        copyShareLink(btn.getAttribute("data-share"));
      });
    });

    gridEl.querySelectorAll("[data-checkout]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        openPolarCheckout(btn.getAttribute("data-checkout"));
      });
    });
  }

  // ---------- CINEMA DETAIL MODAL ----------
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
        <div class="modal-media-box">${mediaHtml}</div>
        <div class="player-toolbar">
          <span>🔒 Watermarked preview • Purchase unlocks clean master</span>
          ${
            isVideo
              ? `<div class="speed-group">
                  <span>Speed:</span>
                  <button class="speed-btn" type="button" data-rate="0.5">0.5×</button>
                  <button class="speed-btn active" type="button" data-rate="1">1×</button>
                  <button class="speed-btn" type="button" data-rate="1.5">1.5×</button>
                </div>`
              : `<span>Full-Resolution Clean Master</span>`
          }
        </div>
      </div>

      <div class="modal-info">
        <span class="card-cat">${escapeHtml(item.category)}</span>
        <h2>${escapeHtml(item.title)}</h2>
        <p class="modal-desc">${escapeHtml(item.description)}</p>

        <div class="spec-list">
          <div class="spec-row"><span class="spec-label">Asset ID</span><span class="spec-val">${escapeHtml(item.id.toUpperCase())}</span></div>
          <div class="spec-row"><span class="spec-label">Resolution</span><span class="spec-val">${escapeHtml(item.resolution)}</span></div>
          <div class="spec-row"><span class="spec-label">Format</span><span class="spec-val">${escapeHtml(item.format)}</span></div>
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
        <div class="modal-secure">Instant digital delivery • Secured checkout by Polar (Cards, Apple Pay, Google Pay)</div>
      </div>
    `;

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
      <p>Every purchase on <strong>${escapeHtml(config.brandName)}</strong> grants a non-exclusive, worldwide, perpetual royalty-free commercial license for the downloaded master asset.</p>
      <h3>Permitted Uses</h3>
      <ul>
        <li>Unlimited monetized YouTube videos, documentaries, reels, paid social ads, websites, and client commercial projects.</li>
        <li>Full creative modification including cropping, color grading, compositing, looping, and speed ramping.</li>
        <li>Zero ongoing royalties or attribution required.</li>
      </ul>
      <h3>Restrictions</h3>
      <ul>
        <li>You may not resell, redistribute, sublicense, or upload the unmodified standalone file to another stock marketplace or free asset directory.</li>
      </ul>
    `,
    refunds: () => `
      <h2>Terms &amp; Digital Refund Policy</h2>
      <p>All assets on <strong>${escapeHtml(config.brandName)}</strong> are instant-download digital products processed via Polar (Merchant of Record).</p>
      <h3>Instant Clean Delivery</h3>
      <p>Right after checkout completes, Polar provides an instant secure download link for the unwatermarked full-resolution files along with a receipt email.</p>
      <h3>Support &amp; Refunds</h3>
      <p>Due to the irrevocable nature of digital downloads, completed orders are generally final. If you encounter a corrupted file, duplicate charge, or download error, contact <strong>${escapeHtml(config.supportEmail)}</strong> within 14 days for an immediate replacement or refund.</p>
    `,
    privacy: () => `
      <h2>Privacy Policy</h2>
      <p><strong>${escapeHtml(config.brandName)}</strong> does not collect or store credit card details. All billing, sales tax/VAT, and secure download fulfillment are handled directly by Polar.sh.</p>
      <h3>Local Preferences</h3>
      <p>Your theme selection and Lightbox bookmarks are saved locally inside your browser only.</p>
      <h3>Contact</h3>
      <p>Questions or custom licensing requests: <strong>${escapeHtml(config.supportEmail)}</strong></p>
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
  function syncSearchInputs(val) {
    state.query = val;
    if (searchInput && searchInput.value !== val) searchInput.value = val;
    if (miniSearchInput && miniSearchInput.value !== val) miniSearchInput.value = val;
    if (searchClear) searchClear.classList.toggle("visible", val.length > 0);
    renderGrid();
  }

  function syncTypeUI(newType) {
    state.type = newType;
    if (searchTypeSelect) searchTypeSelect.value = newType;
    filterTabs.forEach((b) => b.classList.toggle("active", b.dataset.type === newType));
    navFilterLinks.forEach((l) => l.classList.toggle("active", l.dataset.navType === newType));
    renderGrid();
  }

  function resetAllFilters() {
    state.category = "all";
    state.sort = "featured";
    categorySelect.value = "all";
    sortSelect.value = "featured";
    syncSearchInputs("");
    syncTypeUI("all");
  }

  if (themeToggle) themeToggle.addEventListener("click", () => applyTheme(state.theme === "dark" ? "light" : "dark"));
  if (searchInput) searchInput.addEventListener("input", () => syncSearchInputs(searchInput.value));
  if (miniSearchInput) miniSearchInput.addEventListener("input", () => syncSearchInputs(miniSearchInput.value));
  if (searchClear) searchClear.addEventListener("click", () => { syncSearchInputs(""); searchInput.focus(); });
  if (searchGo) searchGo.addEventListener("click", () => document.getElementById("catalog").scrollIntoView({ behavior: "smooth" }));
  if (searchInput) {
    searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") document.getElementById("catalog").scrollIntoView({ behavior: "smooth" });
    });
  }
  if (searchTypeSelect) searchTypeSelect.addEventListener("change", () => syncTypeUI(searchTypeSelect.value));
  if (categorySelect) categorySelect.addEventListener("change", () => { state.category = categorySelect.value; renderGrid(); });
  if (sortSelect) sortSelect.addEventListener("change", () => { state.sort = sortSelect.value; renderGrid(); });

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
      syncSearchInputs(btn.dataset.search || "");
      document.getElementById("catalog").scrollIntoView({ behavior: "smooth" });
    });
  });

  // Saved Drawer Controls
  if (savedDrawerBtn) savedDrawerBtn.addEventListener("click", () => { renderSavedDrawer(); savedDrawer.classList.add("open"); });
  if (closeSavedDrawer) closeSavedDrawer.addEventListener("click", () => savedDrawer.classList.remove("open"));
  if (savedDrawer) savedDrawer.addEventListener("click", (e) => { if (e.target === savedDrawer) savedDrawer.classList.remove("open"); });

  // Modal Controls
  document.getElementById("closeDetailModal").addEventListener("click", closeDetailModal);
  detailModal.addEventListener("click", (e) => { if (e.target === detailModal) closeDetailModal(); });
  document.getElementById("closeLegalModal").addEventListener("click", closeLegalModal);
  legalModal.addEventListener("click", (e) => { if (e.target === legalModal) closeLegalModal(); });
  document.querySelectorAll("[data-legal]").forEach((btn) => btn.addEventListener("click", () => openLegalModal(btn.dataset.legal)));

  // Keyboard shortcuts: "/" focuses search, "Escape" closes modals/drawer
  document.addEventListener("keydown", (e) => {
    if (e.key === "/" && document.activeElement.tagName !== "INPUT" && document.activeElement.tagName !== "TEXTAREA") {
      e.preventDefault();
      searchInput.focus();
    } else if (e.key === "Escape") {
      if (detailModal.classList.contains("open")) closeDetailModal();
      if (legalModal.classList.contains("open")) closeLegalModal();
      if (savedDrawer.classList.contains("open")) savedDrawer.classList.remove("open");
    }
  });

  // Scroll behavior: compact search bar in header
  window.addEventListener("scroll", () => {
    document.body.classList.toggle("scrolled", window.scrollY > 360);
  }, { passive: true });

  // Dynamic Links & Support Email
  const yearEl = document.getElementById("footerYear");
  if (yearEl) yearEl.textContent = new Date().getFullYear();

  const mainLink = document.getElementById("mainSiteLink");
  if (mainLink && config.mainSiteUrl) mainLink.href = config.mainSiteUrl;

  const customMailLink = document.getElementById("customRequestLink");
  if (customMailLink && config.supportEmail) {
    customMailLink.href = `mailto:${config.supportEmail}?subject=${encodeURIComponent("Custom 4K Asset / Bulk Pack Inquiry — Workflowora Stock")}`;
  }

  // Deep-link auto open (#asset=wf-vid-001)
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
  renderHeroStage();
  renderGrid();
  checkDeepLink();
})();

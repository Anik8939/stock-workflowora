(function () {
  "use strict";

  const config = window.SITE_CONFIG || {};
  const assets = Array.isArray(window.STOCK_ASSETS) ? window.STOCK_ASSETS : [];

  const state = {
    query: "",
    type: "all",
    category: "all",
    sort: "featured",
    theme: localStorage.getItem("wf_stock_theme") || config.defaultTheme || "light"
  };

  // DOM Elements
  const gridEl = document.getElementById("assetGrid");
  const countEl = document.getElementById("resultCount");
  const searchInput = document.getElementById("searchInput");
  const searchClear = document.getElementById("searchClear");
  const searchSubmitBtn = document.getElementById("searchSubmitBtn");
  const searchTypeSelect = document.getElementById("searchTypeSelect");
  const categorySelect = document.getElementById("categorySelect");
  const sortSelect = document.getElementById("sortSelect");
  const filterTabs = document.querySelectorAll(".filter-tab");
  const navFilterLinks = document.querySelectorAll("[data-nav-type]");
  const ribbonCards = document.querySelectorAll(".ribbon-card");
  const quickTagBtns = document.querySelectorAll(".quick-tag");
  const themeToggle = document.getElementById("themeToggle");

  const detailModal = document.getElementById("detailModal");
  const detailContent = document.getElementById("detailModalBody");
  const legalModal = document.getElementById("legalModal");
  const legalContent = document.getElementById("legalModalBody");

  // ---------- THEME HANDLING ----------
  function applyTheme(theme) {
    state.theme = theme === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", state.theme);
    localStorage.setItem("wf_stock_theme", state.theme);
    if (themeToggle) {
      themeToggle.setAttribute("aria-label", state.theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode");
      themeToggle.innerHTML =
        state.theme === "dark"
          ? `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>`
          : `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;
    }
  }

  if (themeToggle) {
    themeToggle.addEventListener("click", () => {
      applyTheme(state.theme === "dark" ? "light" : "dark");
    });
  }

  // ---------- HELPERS ----------
  function makeFallbackSvg(title, badge) {
    const safeTitle = String(title || "Workflowora Asset").slice(0, 42);
    const safeBadge = String(badge || "PREVIEW").slice(0, 18);
    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540">
        <defs>
          <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#1e293b"/>
            <stop offset="100%" stop-color="#0f172a"/>
          </linearGradient>
        </defs>
        <rect width="960" height="540" fill="url(#g)"/>
        <text x="50%" y="44%" fill="#93c5fd" font-family="sans-serif" font-size="22" font-weight="700" text-anchor="middle">${safeBadge}</text>
        <text x="50%" y="54%" fill="#f8fafc" font-family="sans-serif" font-size="24" font-weight="600" text-anchor="middle">${safeTitle}</text>
        <text x="50%" y="64%" fill="#94a3b8" font-family="sans-serif" font-size="16" text-anchor="middle">Upload watermarked preview to media/ folder</text>
      </svg>
    `.trim();
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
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

  async function openPolarCheckout(checkoutUrl) {
    if (!checkoutUrl || checkoutUrl.includes("YOUR_CHECKOUT_LINK")) {
      alert("Checkout link is not configured yet.");
      return;
    }
    try {
      if (window.Polar && window.Polar.EmbedCheckout && typeof window.Polar.EmbedCheckout.create === "function") {
        await window.Polar.EmbedCheckout.create(checkoutUrl, {
          theme: state.theme
        });
        return;
      }
    } catch (err) {
      console.warn("Polar embed fallback to hosted checkout:", err);
    }
    window.open(checkoutUrl, "_blank", "noopener,noreferrer");
  }

  function populateCategories() {
    const cats = Array.from(new Set(assets.map((a) => a.category).filter(Boolean))).sort();
    categorySelect.innerHTML = `<option value="all">All Categories</option>`;
    cats.forEach((cat) => {
      const opt = document.createElement("option");
      opt.value = cat;
      opt.textContent = cat;
      categorySelect.appendChild(opt);
    });
  }

  function getFilteredAssets() {
    const q = state.query.trim().toLowerCase();
    let list = assets.filter((item) => {
      if (state.type !== "all" && item.type !== state.type) return false;
      if (state.category !== "all" && item.category !== state.category) return false;
      if (q) {
        const haystack = [
          item.title,
          item.category,
          item.description,
          item.resolution,
          item.format,
          ...(item.tags || [])
        ]
          .join(" ")
          .toLowerCase();
        return haystack.includes(q);
      }
      return true;
    });

    if (state.sort === "price-asc") {
      list.sort((a, b) => Number(a.price) - Number(b.price));
    } else if (state.sort === "price-desc") {
      list.sort((a, b) => Number(b.price) - Number(a.price));
    } else if (state.sort === "newest") {
      list.sort((a, b) => String(b.addedDate || "").localeCompare(String(a.addedDate || "")));
    } else {
      list.sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)));
    }
    return list;
  }

  // ---------- RENDERERS ----------
  function renderSpotlightCard(item) {
    const isVideo = item.type === "video" && Boolean(item.previewVideo);
    const badgeClass =
      item.type === "video" ? "badge-video" : item.type === "bundle" ? "badge-bundle" : "badge-image";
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
              ? `<video
                  class="media-video"
                  muted
                  loop
                  playsinline
                  preload="metadata"
                  disablePictureInPicture
                  controlsList="nodownload"
                  data-src="${escapeHtml(encodeURI(item.previewVideo))}"
                  data-fallback="${escapeHtml(encodeURI(item.previewVideoFallback || ""))}"
                ></video>
                <div class="play-indicator">▶ Hover to play 4K preview</div>`
              : ""
          }
          <div class="media-badges">
            <span class="badge-type ${badgeClass}">${escapeHtml(badgeLabel)}</span>
          </div>
        </div>

        <div class="spotlight-info">
          <span class="spotlight-pill">★ Featured Studio Release • ${escapeHtml(item.category)}</span>
          <h2 class="spotlight-title" data-open-modal="${escapeHtml(item.id)}">${escapeHtml(item.title)}</h2>
          <p class="spotlight-desc">${escapeHtml(item.description)}</p>

          <div class="spotlight-specs">
            <div class="sp-spec"><span>Resolution</span><strong>${escapeHtml(item.resolution)}</strong></div>
            <div class="sp-spec"><span>Format</span><strong>${escapeHtml(item.fps || item.format)}</strong></div>
            <div class="sp-spec"><span>Delivery</span><strong>Clean Master (No Watermark)</strong></div>
            <div class="sp-spec"><span>License</span><strong>Royalty-Free Commercial</strong></div>
          </div>

          <div class="tag-cloud" style="margin-bottom: 4px;">
            ${(item.tags || []).slice(0, 6).map((t) => `<span class="tag-chip">#${escapeHtml(t)}</span>`).join("")}
          </div>

          <div class="spotlight-footer">
            <div class="price-block">
              <span class="price-amount">${formatPrice(item.price)}</span>
              <span class="price-sub">✓ Instant Commercial License</span>
            </div>
            <div class="card-actions">
              <button class="btn-secondary" data-open-modal="${escapeHtml(item.id)}">Full Preview</button>
              <button class="btn-buy" data-checkout="${escapeHtml(item.polarCheckoutUrl)}">Buy &amp; Download</button>
            </div>
          </div>
        </div>
      </article>
    `;
  }

  function renderGridCard(item) {
    const isVideo = item.type === "video" && Boolean(item.previewVideo);
    const badgeClass =
      item.type === "video" ? "badge-video" : item.type === "bundle" ? "badge-bundle" : "badge-image";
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
              ? `<video
                  class="media-video"
                  muted
                  loop
                  playsinline
                  preload="none"
                  disablePictureInPicture
                  controlsList="nodownload"
                  data-src="${escapeHtml(encodeURI(item.previewVideo))}"
                  data-fallback="${escapeHtml(encodeURI(item.previewVideoFallback || ""))}"
                ></video>
                <div class="play-indicator">▶ Preview</div>`
              : ""
          }
          <div class="media-badges">
            <span class="badge-type ${badgeClass}">${escapeHtml(badgeLabel)}</span>
          </div>
        </div>

        <div class="card-body">
          <div class="card-cat">${escapeHtml(item.category)}</div>
          <h3 class="card-title" data-open-modal="${escapeHtml(item.id)}">${escapeHtml(item.title)}</h3>
          <div class="card-meta">${escapeHtml(item.resolution)} • ${escapeHtml(item.fps || item.format)}</div>

          <div class="card-footer">
            <div class="price-block">
              <span class="price-amount">${formatPrice(item.price)}</span>
              <span class="price-sub">Commercial License</span>
            </div>
            <div class="card-actions">
              <button class="btn-secondary" data-open-modal="${escapeHtml(item.id)}">Preview</button>
              <button class="btn-buy" data-checkout="${escapeHtml(item.polarCheckoutUrl)}">Buy Now</button>
            </div>
          </div>
        </div>
      </article>
    `;
  }

  function renderGrid() {
    const filtered = getFilteredAssets();
    countEl.textContent = `${filtered.length} ${filtered.length === 1 ? "asset" : "assets"} available`;

    if (filtered.length === 0) {
      gridEl.innerHTML = `
        <div class="empty-state" style="grid-column: 1 / -1;">
          <h3>No matching assets found</h3>
          <p>Try a different keyword or reset your filters to explore all available releases.</p>
          <button class="btn-buy" id="resetFiltersBtn">Show All Assets</button>
        </div>
      `;
      const resetBtn = document.getElementById("resetFiltersBtn");
      if (resetBtn) resetBtn.addEventListener("click", resetAllFilters);
      return;
    }

    // When 1 item matches, showcase it in full-width editorial spotlight so there's zero empty void.
    // As soon as 2+ assets are in the catalog, show crisp studio multi-column cards!
    if (filtered.length === 1) {
      gridEl.innerHTML = renderSpotlightCard(filtered[0]);
    } else {
      gridEl.innerHTML = filtered.map(renderGridCard).join("");
    }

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
      if (!video) return;

      video.addEventListener("error", () => {
        const fb = video.getAttribute("data-fallback");
        if (fb && !video.dataset.triedFallback) {
          video.dataset.triedFallback = "1";
          video.src = fb;
          video.load();
        }
      });

      card.addEventListener("mouseenter", () => {
        if (!video.src) {
          video.src = video.getAttribute("data-src");
        }
        const playPromise = video.play();
        if (playPromise && typeof playPromise.then === "function") {
          playPromise.then(() => card.classList.add("is-playing")).catch(() => {});
        }
      });

      card.addEventListener("mouseleave", () => {
        card.classList.remove("is-playing");
        video.pause();
        video.currentTime = 0;
      });
    });

    gridEl.querySelectorAll("[data-open-modal]").forEach((el) => {
      el.addEventListener("click", () => {
        const id = el.getAttribute("data-open-modal");
        const asset = assets.find((a) => a.id === id);
        if (asset) openDetailModal(asset);
      });
    });

    gridEl.querySelectorAll("[data-checkout]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        openPolarCheckout(btn.getAttribute("data-checkout"));
      });
    });
  }

  // ---------- MODALS ----------
  function openDetailModal(item) {
    const isVideo = item.type === "video" && Boolean(item.previewVideo);
    const mediaHtml = isVideo
      ? `<video
          id="modalPreviewVideo"
          src="${escapeHtml(encodeURI(item.previewVideo))}"
          poster="${escapeHtml(encodeURI(item.thumbnail))}"
          controls
          autoplay
          muted
          loop
          playsinline
          disablePictureInPicture
          controlsList="nodownload"
          oncontextmenu="return false;"
        ></video>`
      : `<img
          id="modalPreviewImg"
          src="${escapeHtml(encodeURI(item.thumbnail))}"
          alt="${escapeHtml(item.title)}"
          draggable="false"
          oncontextmenu="return false;"
        />`;

    detailContent.innerHTML = `
      <div>
        <div class="modal-media-box">${mediaHtml}</div>
        <div class="modal-wm-note">
          <span>🔒</span>
          <span>Watermarked web preview only. Your purchase unlocks the clean, full-resolution master file instantly.</span>
        </div>
      </div>

      <div class="modal-info">
        <span class="card-cat">${escapeHtml(item.category)}</span>
        <h2>${escapeHtml(item.title)}</h2>
        <p class="modal-desc">${escapeHtml(item.description)}</p>

        <div class="spec-list">
          <div class="spec-row"><span class="spec-label">Resolution</span><span class="spec-val">${escapeHtml(item.resolution)}</span></div>
          <div class="spec-row"><span class="spec-label">Delivered Format</span><span class="spec-val">${escapeHtml(item.format)}</span></div>
          <div class="spec-row"><span class="spec-label">Specs</span><span class="spec-val">${escapeHtml(item.fps || "Standard")}</span></div>
          <div class="spec-row"><span class="spec-label">License</span><span class="spec-val">${escapeHtml(item.license)}</span></div>
          <div class="spec-row"><span class="spec-label">Delivery</span><span class="spec-val">Instant Secure Download</span></div>
        </div>

        <div class="tag-cloud">
          ${(item.tags || []).map((t) => `<span class="tag-chip">#${escapeHtml(t)}</span>`).join("")}
        </div>

        <button class="btn-buy modal-cta" id="modalBuyBtn">
          Buy &amp; Download Clean File — ${formatPrice(item.price)}
        </button>
        <div class="modal-secure-note">Secured checkout by Polar • Cards, Apple Pay &amp; Google Pay</div>
      </div>
    `;

    const mVid = document.getElementById("modalPreviewVideo");
    if (mVid && item.previewVideoFallback) {
      mVid.addEventListener("error", () => {
        if (!mVid.dataset.triedFb) {
          mVid.dataset.triedFb = "1";
          mVid.src = encodeURI(item.previewVideoFallback);
        }
      });
    }
    const mImg = document.getElementById("modalPreviewImg");
    if (mImg) {
      mImg.addEventListener("error", () => {
        if (item.thumbnailFallback && !mImg.dataset.triedFb) {
          mImg.dataset.triedFb = "1";
          mImg.src = encodeURI(item.thumbnailFallback);
        } else if (!mImg.dataset.triedSvg) {
          mImg.dataset.triedSvg = "1";
          mImg.src = makeFallbackSvg(item.title, item.badge);
        }
      });
    }

    document.getElementById("modalBuyBtn").addEventListener("click", () => {
      openPolarCheckout(item.polarCheckoutUrl);
    });

    detailModal.classList.add("open");
    document.body.style.overflow = "hidden";
  }

  function closeDetailModal() {
    detailModal.classList.remove("open");
    detailContent.innerHTML = "";
    document.body.style.overflow = "";
  }

  const legalDocs = {
    license: () => `
      <h2>Royalty-Free Commercial License</h2>
      <p>Every purchase on <strong>${escapeHtml(config.brandName)}</strong> grants you a non-exclusive, worldwide, perpetual royalty-free commercial license to use the downloaded clean asset.</p>
      <h3>What You Can Do</h3>
      <ul>
        <li>Use in unlimited YouTube videos, social media reels, ads, websites, presentations, and client commercial projects.</li>
        <li>Edit, crop, color-grade, composite, and loop the asset to fit your creative project.</li>
        <li>Monetize videos and campaigns containing the asset without recurring royalties.</li>
      </ul>
      <h3>What You Cannot Do</h3>
      <ul>
        <li>Resell, redistribute, sublicense, or upload the raw standalone asset to another stock marketplace or free asset library.</li>
        <li>Claim exclusive copyright ownership over the unmodified standalone file.</li>
      </ul>
    `,
    refunds: () => `
      <h2>Terms &amp; Digital Refund Policy</h2>
      <p>All products sold on <strong>${escapeHtml(config.brandName)}</strong> are instant-download digital creative assets processed securely via Polar (Merchant of Record).</p>
      <h3>Instant Delivery</h3>
      <p>Immediately after checkout completes, you receive direct access to download the clean, unwatermarked full-resolution files and a receipt email with your customer portal link.</p>
      <h3>Refunds &amp; Support</h3>
      <p>Because digital files cannot be returned once downloaded, sales are generally final. However, if you experience a corrupted file, duplicate charge, or technical download issue, contact us within 14 days at <strong>${escapeHtml(config.supportEmail)}</strong> and we will promptly replace the file or issue a refund.</p>
    `,
    privacy: () => `
      <h2>Privacy Policy</h2>
      <p><strong>${escapeHtml(config.brandName)}</strong> respects your privacy. This storefront is hosted statically and does not store your credit card or banking information.</p>
      <h3>Payments &amp; Receipts</h3>
      <p>All payment processing, sales tax/VAT handling, and secure digital file delivery are handled by Polar.sh. Please refer to Polar's privacy terms during checkout.</p>
      <h3>Contact</h3>
      <p>For licensing questions, custom bulk packs, or download support, email us at <strong>${escapeHtml(config.supportEmail)}</strong>.</p>
    `
  };

  function openLegalModal(docKey) {
    if (!legalDocs[docKey]) return;
    legalContent.innerHTML = legalDocs[docKey]();
    legalModal.classList.add("open");
    document.body.style.overflow = "hidden";
  }

  function closeLegalModal() {
    legalModal.classList.remove("open");
    document.body.style.overflow = "";
  }

  // ---------- FILTER SYNC ----------
  function syncTypeUI(newType) {
    state.type = newType;
    searchTypeSelect.value = newType;
    filterTabs.forEach((btn) => btn.classList.toggle("active", btn.dataset.type === newType));
    navFilterLinks.forEach((link) => link.classList.toggle("active", link.dataset.navType === newType));
    ribbonCards.forEach((card) => card.classList.toggle("active", card.dataset.ribbonType === newType));
    renderGrid();
  }

  function resetAllFilters() {
    state.query = "";
    state.type = "all";
    state.category = "all";
    state.sort = "featured";
    searchInput.value = "";
    searchClear.classList.remove("visible");
    categorySelect.value = "all";
    sortSelect.value = "featured";
    syncTypeUI("all");
  }

  // Event Listeners
  searchInput.addEventListener("input", () => {
    state.query = searchInput.value;
    searchClear.classList.toggle("visible", state.query.length > 0);
    renderGrid();
  });

  if (searchSubmitBtn) {
    searchSubmitBtn.addEventListener("click", () => {
      state.query = searchInput.value;
      renderGrid();
      document.getElementById("catalog").scrollIntoView({ behavior: "smooth" });
    });
  }

  searchInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      document.getElementById("catalog").scrollIntoView({ behavior: "smooth" });
    }
  });

  searchClear.addEventListener("click", () => {
    searchInput.value = "";
    state.query = "";
    searchClear.classList.remove("visible");
    renderGrid();
    searchInput.focus();
  });

  searchTypeSelect.addEventListener("change", () => syncTypeUI(searchTypeSelect.value));
  categorySelect.addEventListener("change", () => {
    state.category = categorySelect.value;
    renderGrid();
  });
  sortSelect.addEventListener("change", () => {
    state.sort = sortSelect.value;
    renderGrid();
  });

  filterTabs.forEach((btn) => btn.addEventListener("click", () => syncTypeUI(btn.dataset.type)));

  ribbonCards.forEach((card) => {
    card.addEventListener("click", () => {
      syncTypeUI(card.dataset.ribbonType);
      document.getElementById("catalog").scrollIntoView({ behavior: "smooth" });
    });
  });

  navFilterLinks.forEach((link) => {
    link.addEventListener("click", (e) => {
      e.preventDefault();
      syncTypeUI(link.dataset.navType);
      document.getElementById("catalog").scrollIntoView({ behavior: "smooth" });
    });
  });

  quickTagBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const term = btn.dataset.search || "";
      searchInput.value = term;
      state.query = term;
      searchClear.classList.toggle("visible", term.length > 0);
      renderGrid();
      document.getElementById("catalog").scrollIntoView({ behavior: "smooth" });
    });
  });

  document.getElementById("closeDetailModal").addEventListener("click", closeDetailModal);
  detailModal.addEventListener("click", (e) => { if (e.target === detailModal) closeDetailModal(); });
  document.getElementById("closeLegalModal").addEventListener("click", closeLegalModal);
  legalModal.addEventListener("click", (e) => { if (e.target === legalModal) closeLegalModal(); });
  document.querySelectorAll("[data-legal]").forEach((btn) => {
    btn.addEventListener("click", () => openLegalModal(btn.dataset.legal));
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (detailModal.classList.contains("open")) closeDetailModal();
      if (legalModal.classList.contains("open")) closeLegalModal();
    }
  });

  const yearEl = document.getElementById("footerYear");
  if (yearEl) yearEl.textContent = new Date().getFullYear();

  const mainLink = document.getElementById("mainSiteLink");
  if (mainLink && config.mainSiteUrl) mainLink.href = config.mainSiteUrl;

  applyTheme(state.theme);
  populateCategories();
  renderGrid();
})();

(function () {
  "use strict";

  const config = window.SITE_CONFIG || {};
  const assets = Array.isArray(window.STOCK_ASSETS) ? window.STOCK_ASSETS : [];

  const state = {
    query: "",
    type: "all",
    category: "all",
    sort: "featured"
  };

  // DOM Elements
  const gridEl = document.getElementById("assetGrid");
  const countEl = document.getElementById("resultCount");
  const searchInput = document.getElementById("searchInput");
  const searchClear = document.getElementById("searchClear");
  const searchTypeSelect = document.getElementById("searchTypeSelect");
  const categorySelect = document.getElementById("categorySelect");
  const sortSelect = document.getElementById("sortSelect");
  const filterTabs = document.querySelectorAll(".filter-tab");
  const navFilterLinks = document.querySelectorAll("[data-nav-type]");
  const quickTagBtns = document.querySelectorAll(".quick-tag");

  // Modal Elements
  const detailModal = document.getElementById("detailModal");
  const detailContent = document.getElementById("detailModalBody");
  const legalModal = document.getElementById("legalModal");
  const legalContent = document.getElementById("legalModalBody");

  // Build dynamic SVG placeholder if user hasn't uploaded media file yet
  function makeFallbackSvg(title, badge) {
    const safeTitle = String(title || "Workflowora Asset").slice(0, 42);
    const safeBadge = String(badge || "PREVIEW").slice(0, 18);
    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540">
        <defs>
          <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#172036"/>
            <stop offset="100%" stop-color="#0d111b"/>
          </linearGradient>
        </defs>
        <rect width="960" height="540" fill="url(#g)"/>
        <text x="50%" y="44%" fill="#93c5fd" font-family="sans-serif" font-size="22" font-weight="700" text-anchor="middle">${safeBadge}</text>
        <text x="50%" y="54%" fill="#e2e8f0" font-family="sans-serif" font-size="24" font-weight="600" text-anchor="middle">${safeTitle}</text>
        <text x="50%" y="64%" fill="#64748b" font-family="sans-serif" font-size="16" text-anchor="middle">Upload watermarked preview to media/ folder</text>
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

  // Open Polar Embedded Checkout Overlay (with graceful redirect fallback)
  async function openPolarCheckout(checkoutUrl) {
    if (!checkoutUrl || checkoutUrl.includes("YOUR_CHECKOUT_LINK")) {
      alert("Checkout link is not configured yet.");
      return;
    }
    try {
      if (window.Polar && window.Polar.EmbedCheckout && typeof window.Polar.EmbedCheckout.create === "function") {
        await window.Polar.EmbedCheckout.create(checkoutUrl, {
          theme: config.polarTheme || "dark"
        });
        return;
      }
    } catch (err) {
      console.warn("Polar embed fallback to hosted checkout:", err);
    }
    window.open(checkoutUrl, "_blank", "noopener,noreferrer");
  }

  // Populate Category Dropdown from catalog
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

  // Filter & Sort Assets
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

  // Render Grid
  function renderGrid() {
    const filtered = getFilteredAssets();
    countEl.textContent = `${filtered.length} ${filtered.length === 1 ? "asset" : "assets"} available`;

    if (filtered.length === 0) {
      gridEl.innerHTML = `
        <div class="empty-state" style="grid-column: 1 / -1;">
          <h3>No matching assets found</h3>
          <p>Try a different keyword or clear your active filters to browse the full catalog.</p>
          <button class="btn-buy" id="resetFiltersBtn">Reset Filters</button>
        </div>
      `;
      const resetBtn = document.getElementById("resetFiltersBtn");
      if (resetBtn) {
        resetBtn.addEventListener("click", resetAllFilters);
      }
      return;
    }

    gridEl.innerHTML = filtered
      .map((item) => {
        const isVideo = item.type === "video" && Boolean(item.previewVideo);
        const badgeClass =
          item.type === "video"
            ? "badge-video"
            : item.type === "bundle"
            ? "badge-bundle"
            : "badge-image";
        const badgeLabel = item.badge || (item.type === "video" ? "4K VIDEO" : "AI IMAGE");

        return `
          <article class="asset-card" data-id="${escapeHtml(item.id)}">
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
                    <div class="play-indicator">▶ Hover to preview</div>`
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
      })
      .join("");

    attachCardBehaviors();
  }

  function attachCardBehaviors() {
    // Image smart fallback (primary -> secondary filename -> clean SVG placeholder)
    gridEl.querySelectorAll(".media-thumb").forEach((img) => {
      img.addEventListener("error", function handleImgError() {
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

    // Hover-to-play watermarked video preview
    gridEl.querySelectorAll(".asset-card").forEach((card) => {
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
          playPromise
            .then(() => card.classList.add("is-playing"))
            .catch(() => {});
        }
      });

      card.addEventListener("mouseleave", () => {
        card.classList.remove("is-playing");
        video.pause();
        video.currentTime = 0;
      });
    });

    // Open Detail Modal
    gridEl.querySelectorAll("[data-open-modal]").forEach((el) => {
      el.addEventListener("click", () => {
        const id = el.getAttribute("data-open-modal");
        const asset = assets.find((a) => a.id === id);
        if (asset) openDetailModal(asset);
      });
    });

    // Direct Buy Button -> Polar Embedded Checkout
    gridEl.querySelectorAll("[data-checkout]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        openPolarCheckout(btn.getAttribute("data-checkout"));
      });
    });
  }

  // Open Asset Detail Modal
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
          <span>Watermarked web preview only. Your purchase unlocks the clean, full-resolution original file instantly.</span>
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

    // Handle fallback inside modal too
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

  // Legal / Policy Modals (Important for Buyer Trust & Polar Review)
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

  function syncTypeUI(newType) {
    state.type = newType;
    searchTypeSelect.value = newType;
    filterTabs.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.type === newType);
    });
    navFilterLinks.forEach((link) => {
      link.classList.toggle("active", link.dataset.navType === newType);
    });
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

  filterTabs.forEach((btn) => {
    btn.addEventListener("click", () => syncTypeUI(btn.dataset.type));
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

  // Modal Close Controls
  document.getElementById("closeDetailModal").addEventListener("click", closeDetailModal);
  detailModal.addEventListener("click", (e) => {
    if (e.target === detailModal) closeDetailModal();
  });

  document.getElementById("closeLegalModal").addEventListener("click", closeLegalModal);
  legalModal.addEventListener("click", (e) => {
    if (e.target === legalModal) closeLegalModal();
  });

  document.querySelectorAll("[data-legal]").forEach((btn) => {
    btn.addEventListener("click", () => openLegalModal(btn.dataset.legal));
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (detailModal.classList.contains("open")) closeDetailModal();
      if (legalModal.classList.contains("open")) closeLegalModal();
    }
  });

  // Init Support Email & Footer Year
  const yearEl = document.getElementById("footerYear");
  if (yearEl) yearEl.textContent = new Date().getFullYear();

  const mainLink = document.getElementById("mainSiteLink");
  if (mainLink && config.mainSiteUrl) mainLink.href = config.mainSiteUrl;

  populateCategories();
  renderGrid();
})();

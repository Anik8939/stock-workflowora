(function () {
  "use strict";

  const config = window.SITE_CONFIG || {};
  const assets = Array.isArray(window.STOCK_ASSETS) ? window.STOCK_ASSETS : [];

  const STORAGE_SAVED = "wf_stock_saved_v5";
  const STORAGE_MOOD = "wf_stock_mood_v5";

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
    mood: localStorage.getItem(STORAGE_MOOD) || config.defaultAtmosphere || "dawn"
  };

  const paletteCache = {};

  // =========================================================================
  // 1. LIVING 60FPS WEBGL GOLDEN-HOUR & SILK-LIGHT HERO SHADER
  //    (Falls back seamlessly to smooth CSS gradient if WebGL unavailable)
  // =========================================================================
  const MOODS = {
    dawn: {
      // Serene Golden Sunrise + Botanical Jade + Warm Champagne Silk
      c1: [0.06, 0.28, 0.24],
      c2: [0.14, 0.47, 0.42],
      c3: [0.85, 0.65, 0.38],
      c4: [0.97, 0.86, 0.70]
    },
    mist: {
      // Tranquil Coastal Sky + Soft Alpine Turquoise + Morning Ivory
      c1: [0.08, 0.25, 0.36],
      c2: [0.16, 0.52, 0.58],
      c3: [0.56, 0.80, 0.84],
      c4: [0.94, 0.96, 0.94]
    },
    atelier: {
      // Luxury Velvet Obsidian-Emerald + Burnished Gold Caustics
      c1: [0.04, 0.08, 0.07],
      c2: [0.07, 0.24, 0.20],
      c3: [0.58, 0.42, 0.20],
      c4: [0.90, 0.76, 0.50]
    }
  };

  let targetColors = MOODS[state.mood] || MOODS.dawn;
  let currentColors = {
    c1: [...targetColors.c1],
    c2: [...targetColors.c2],
    c3: [...targetColors.c3],
    c4: [...targetColors.c4]
  };

  function initHeroWebGL() {
    const canvas = document.getElementById("heroCanvas");
    if (!canvas) return;

    const gl = canvas.getContext("webgl", { alpha: false, antialias: false, powerPreference: "low-power" });
    if (!gl) {
      canvas.style.background =
        "radial-gradient(ellipse 80% 80% at 20% 15%, #e7c992, transparent 58%), linear-gradient(135deg, #0d4a3e 0%, #1b6b5c 55%, #b88940 100%)";
      return;
    }

    const vsSrc = `
      attribute vec2 aPos;
      void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
    `;

    const fsSrc = `
      precision mediump float;
      uniform vec2 uRes;
      uniform float uTime;
      uniform vec2 uMouse;
      uniform vec3 uC1;
      uniform vec3 uC2;
      uniform vec3 uC3;
      uniform vec3 uC4;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float amp = 0.5;
        mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
        for (int i = 0; i < 4; i++) {
          v += amp * noise(p);
          p = rot * p * 2.02;
          amp *= 0.5;
        }
        return v;
      }

      void main() {
        vec2 uv = gl_FragCoord.xy / uRes.xy;
        vec2 p = (gl_FragCoord.xy - 0.5 * uRes.xy) / min(uRes.x, uRes.y);

        float t = uTime * 0.14;
        vec2 mouseShift = (uMouse - 0.5) * 0.22;

        // Silky domain-warped liquid light field
        vec2 q = vec2(
          fbm(p * 1.45 + vec2(t * 0.6, t * 0.35) + mouseShift),
          fbm(p * 1.45 + vec2(4.2 - t * 0.4, 1.8 + t * 0.5))
        );

        vec2 r = vec2(
          fbm(p * 1.6 + 2.4 * q + vec2(1.7, 9.2) + 0.22 * t),
          fbm(p * 1.6 + 2.4 * q + vec2(8.3, 2.8) - 0.18 * t)
        );

        float f = fbm(p * 1.35 + 2.1 * r);

        // Smooth sunlit horizon progression
        vec3 col = mix(uC1, uC2, smoothstep(0.18, 0.68, f));
        col = mix(col, uC3, smoothstep(0.35, 0.85, length(q) * 0.85 + uv.x * 0.25));
        float sunBeam = smoothstep(0.56, 0.96, f * 0.65 + r.x * 0.45 + (1.0 - uv.y) * 0.18);
        col = mix(col, uC4, sunBeam * 0.82);

        // Subtle organic film grain eliminates banding on 4K displays
        float grain = (hash(gl_FragCoord.xy + fract(uTime) * 100.0) - 0.5) * 0.022;
        col += grain;

        gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
      }
    `;

    function compile(type, src) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    }

    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fsSrc));
    gl.linkProgram(prog);
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "aPos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const uRes = gl.getUniformLocation(prog, "uRes");
    const uTime = gl.getUniformLocation(prog, "uTime");
    const uMouse = gl.getUniformLocation(prog, "uMouse");
    const uC1 = gl.getUniformLocation(prog, "uC1");
    const uC2 = gl.getUniformLocation(prog, "uC2");
    const uC3 = gl.getUniformLocation(prog, "uC3");
    const uC4 = gl.getUniformLocation(prog, "uC4");

    let mouseX = 0.5, mouseY = 0.5, curMX = 0.5, curMY = 0.5;
    window.addEventListener("mousemove", (e) => {
      mouseX = e.clientX / window.innerWidth;
      mouseY = 1.0 - e.clientY / window.innerHeight;
    }, { passive: true });

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const rect = canvas.parentElement.getBoundingClientRect();
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      gl.viewport(0, 0, canvas.width, canvas.height);
    }
    resize();
    window.addEventListener("resize", resize);

    let start = performance.now();
    const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    function lerpVec(cur, tgt, k) {
      for (let i = 0; i < 3; i++) cur[i] += (tgt[i] - cur[i]) * k;
    }

    function frame(now) {
      // Smoothly transition atmosphere colors when user clicks Dawn / Mist / Atelier
      lerpVec(currentColors.c1, targetColors.c1, 0.045);
      lerpVec(currentColors.c2, targetColors.c2, 0.045);
      lerpVec(currentColors.c3, targetColors.c3, 0.045);
      lerpVec(currentColors.c4, targetColors.c4, 0.045);
      curMX += (mouseX - curMX) * 0.03;
      curMY += (mouseY - curMY) * 0.03;

      const elapsed = reduceMotion ? 2.4 : (now - start) / 1000;
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, elapsed);
      gl.uniform2f(uMouse, curMX, curMY);
      gl.uniform3fv(uC1, currentColors.c1);
      gl.uniform3fv(uC2, currentColors.c2);
      gl.uniform3fv(uC3, currentColors.c3);
      gl.uniform3fv(uC4, currentColors.c4);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      if (!reduceMotion) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  function setMood(moodKey) {
    if (!MOODS[moodKey]) return;
    state.mood = moodKey;
    targetColors = MOODS[moodKey];
    localStorage.setItem(STORAGE_MOOD, moodKey);
    document.querySelectorAll("[data-mood]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-mood") === moodKey);
    });
  }

  // =========================================================================
  // 2. DOM ELEMENTS & UTILITIES
  // =========================================================================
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
  const bentoTiles = document.querySelectorAll(".bento-tile");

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
            <stop offset="0%" stop-color="#f3efe7"/>
            <stop offset="100%" stop-color="#e5ded0"/>
          </linearGradient>
        </defs>
        <rect width="960" height="540" fill="url(#g)"/>
        <text x="50%" y="44%" fill="#0d4a3e" font-family="sans-serif" font-size="22" font-weight="700" text-anchor="middle">${safeBadge}</text>
        <text x="50%" y="54%" fill="#141311" font-family="sans-serif" font-size="24" font-weight="700" text-anchor="middle">${safeTitle}</text>
      </svg>
    `.trim();
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  }

  // ---------- AUTO COLOR HARMONY EXTRACTOR ----------
  function extractPaletteFromImg(imgEl, assetId, onDone) {
    if (paletteCache[assetId]) {
      onDone(paletteCache[assetId]);
      return;
    }
    const fallback = ["#0D4A3E", "#C89B54", "#84A98C", "#D4A373", "#3B3832"];
    try {
      const c = document.createElement("canvas");
      const sz = 28;
      c.width = sz;
      c.height = sz;
      const ctx = c.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(imgEl, 0, 0, sz, sz);
      const data = ctx.getImageData(0, 0, sz, sz).data;
      const buckets = {};
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
        if (a < 200) continue;
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        if (lum > 238 || lum < 20) continue;
        const k = `${Math.min(255, Math.round(r / 32) * 32)},${Math.min(255, Math.round(g / 32) * 32)},${Math.min(255, Math.round(b / 32) * 32)}`;
        buckets[k] = (buckets[k] || 0) + 1;
      }
      const sorted = Object.entries(buckets).sort((a, b) => b[1] - a[1]).map(([k]) => k.split(",").map(Number));
      const chosen = [];
      for (const rgb of sorted) {
        if (chosen.length >= 5) break;
        if (!chosen.some((c0) => Math.hypot(c0[0] - rgb[0], c0[1] - rgb[1], c0[2] - rgb[2]) < 52)) {
          chosen.push(rgb);
        }
      }
      const hexList = chosen.map(([r, g, b]) => "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase());
      const res = hexList.length >= 3 ? hexList : fallback;
      paletteCache[assetId] = res;
      onDone(res);
    } catch (e) {
      paletteCache[assetId] = fallback;
      onDone(fallback);
    }
  }

  function renderPaletteSwatches(container, colors) {
    if (!container) return;
    container.innerHTML = colors
      .map((hex) => `<button class="swatch-dot" type="button" style="background:${hex}" data-copy-hex="${hex}" title="Copy ${hex}" aria-label="Copy hex ${hex}"></button>`)
      .join("");
    container.querySelectorAll("[data-copy-hex]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const hex = btn.getAttribute("data-copy-hex");
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(hex).then(() => showToast(`Copied ${hex}`)).catch(() => showToast(hex));
        } else {
          showToast(hex);
        }
      });
    });
  }

  // ---------- POLAR CHECKOUT ----------
  async function openPolarCheckout(checkoutUrl) {
    if (!checkoutUrl || checkoutUrl.includes("YOUR_CHECKOUT_LINK")) {
      showToast("Checkout link is not configured yet.");
      return;
    }
    try {
      if (window.Polar && window.Polar.EmbedCheckout && typeof window.Polar.EmbedCheckout.create === "function") {
        await window.Polar.EmbedCheckout.create(checkoutUrl, { theme: "light" });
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
        <div style="text-align:center; padding: 56px 18px; color: var(--ink-muted);">
          <p style="font-weight:700; color:var(--ink); margin-bottom:6px;">Your Lightbox is empty</p>
          <p style="font-size:0.87rem;">Bookmark favorite motion loops and AI visuals here for fast commercial licensing.</p>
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
              <button class="btn-primary btn-primary-sm" data-checkout="${escapeHtml(item.polarCheckoutUrl)}">Buy</button>
              <button class="btn-outline" style="padding:6px 11px; font-size:0.76rem;" data-open-modal="${escapeHtml(item.id)}">Inspect</button>
              <button class="btn-outline" style="padding:6px 10px; font-size:0.76rem;" data-unsave="${escapeHtml(item.id)}">✕</button>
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
        if (found) { savedDrawer.classList.remove("open"); openDetailModal(found); }
      })
    );
    savedDrawerBody.querySelectorAll("[data-unsave]").forEach((btn) =>
      btn.addEventListener("click", () => toggleSaved(btn.getAttribute("data-unsave")))
    );
  }

  // ---------- COUNTS & FILTERING ----------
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
      el.textContent = String(counts[el.getAttribute("data-tab-count")] ?? 0);
    });
  }

  function getFilteredAssets() {
    const q = state.query.trim().toLowerCase();
    let list = assets.filter((item) => {
      if (state.type !== "all" && item.type !== state.type) return false;
      if (state.category !== "all" && item.category !== state.category) return false;
      if (q) {
        const hay = [item.title, item.category, item.description, item.resolution, item.format, ...(item.tags || [])].join(" ").toLowerCase();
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

  function renderSuggestions(query) {
    if (!suggestionsEl) return;
    const q = query.trim().toLowerCase();
    if (!q) { suggestionsEl.classList.remove("open"); return; }
    const matches = assets.filter((item) => [item.title, item.category, ...(item.tags || [])].join(" ").toLowerCase().includes(q)).slice(0, 5);
    if (matches.length === 0) { suggestionsEl.classList.remove("open"); return; }

    suggestionsEl.innerHTML = matches
      .map(
        (m) => `
        <button class="suggestion-item" type="button" data-suggest-id="${escapeHtml(m.id)}">
          <img class="suggestion-thumb" src="${escapeHtml(encodeURI(m.thumbnail))}" alt="" />
          <span class="suggestion-text">
            <strong>${escapeHtml(m.title)}</strong>
            <span>${escapeHtml(m.category)} • ${escapeHtml(m.resolution)}</span>
          </span>
          <span class="suggestion-price">${formatPrice(m.price)}</span>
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
      showToast(url);
    }
  }

  // ---------- GALLERY RENDERERS ----------
  function renderMonographCard(item) {
    const isVideo = item.type === "video" && Boolean(item.previewVideo);
    const saved = isSaved(item.id);
    const badgeLabel = item.badge || (item.type === "video" ? "4K MOTION" : "STUDIO VISUAL");

    return `
      <article class="monograph-card hover-video-card" data-id="${escapeHtml(item.id)}">
        <div class="monograph-media scrub-zone" data-open-modal="${escapeHtml(item.id)}" oncontextmenu="return false;">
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
            <span class="badge-type">${escapeHtml(badgeLabel)}</span>
            <div class="media-float-actions">
              <button class="float-icon-btn ${saved ? "saved" : ""}" type="button" data-save="${escapeHtml(item.id)}" title="Save to Lightbox">${heartSvg(saved)}</button>
              <button class="float-icon-btn" type="button" data-share="${escapeHtml(item.id)}" title="Copy Direct Link">${shareSvg()}</button>
            </div>
          </div>
        </div>

        <div class="monograph-body">
          <div class="monograph-kicker"><span class="kicker-line"></span><span>${escapeHtml(item.category)}</span></div>
          <h2 class="monograph-title" data-open-modal="${escapeHtml(item.id)}">${escapeHtml(item.title)}</h2>
          <p class="monograph-desc">${escapeHtml(item.description)}</p>

          <div class="palette-row">
            <span class="palette-label">Color Harmony</span>
            <div class="palette-swatches" data-palette-for="${escapeHtml(item.id)}"></div>
          </div>

          <div class="spec-table">
            <div class="spec-cell"><span>Resolution</span><strong>${escapeHtml(item.resolution)}</strong></div>
            <div class="spec-cell"><span>Motion Spec</span><strong>${escapeHtml(item.fps || item.format)}</strong></div>
            <div class="spec-cell"><span>Master Delivery</span><strong>Clean (Zero Watermark)</strong></div>
            <div class="spec-cell"><span>Rights</span><strong>Lifetime Commercial</strong></div>
          </div>

          <div class="cta-row">
            <div class="price-wrap">
              <span class="price-val">${formatPrice(item.price)}</span>
              <span class="price-sub">Royalty-Free License Included</span>
            </div>
            <div class="cta-buttons">
              <button class="btn-outline" type="button" data-open-modal="${escapeHtml(item.id)}">Studio Inspector</button>
              <button class="btn-primary" type="button" data-checkout="${escapeHtml(item.polarCheckoutUrl)}">License &amp; Download</button>
            </div>
          </div>
        </div>
      </article>
    `;
  }

  function renderGridCard(item) {
    const isVideo = item.type === "video" && Boolean(item.previewVideo);
    const saved = isSaved(item.id);
    const badgeLabel = item.badge || (item.type === "video" ? "4K MOTION" : "STUDIO VISUAL");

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
                <div class="play-pill">▶ Hover</div>
                <div class="scrub-time-pill">0:00</div>
                <div class="scrub-bar"><div class="scrub-fill"></div></div>`
              : ""
          }
          <div class="media-top-row">
            <span class="badge-type">${escapeHtml(badgeLabel)}</span>
            <div class="media-float-actions">
              <button class="float-icon-btn ${saved ? "saved" : ""}" type="button" data-save="${escapeHtml(item.id)}" title="Save to Lightbox">${heartSvg(saved)}</button>
              <button class="float-icon-btn" type="button" data-share="${escapeHtml(item.id)}" title="Copy Direct Link">${shareSvg()}</button>
            </div>
          </div>
        </div>

        <div class="card-caption">
          <div class="card-caption-left">
            <h3 class="card-title" data-open-modal="${escapeHtml(item.id)}">${escapeHtml(item.title)}</h3>
            <div class="card-meta">${escapeHtml(item.category)} • ${escapeHtml(item.resolution)}</div>
          </div>
          <div class="card-caption-right">
            <span class="price-val" style="font-size:1.12rem;">${formatPrice(item.price)}</span>
            <button class="btn-primary btn-primary-sm" type="button" data-checkout="${escapeHtml(item.polarCheckoutUrl)}">Buy</button>
          </div>
        </div>
      </article>
    `;
  }

  function renderGrid() {
    const filtered = getFilteredAssets();
    countEl.textContent = `${filtered.length} ${filtered.length === 1 ? "release" : "releases"}`;

    if (filtered.length === 0) {
      gridEl.innerHTML = `
        <div class="empty-state">
          <h3>New works arriving in this collection soon</h3>
          <p>No assets match your current filter yet. Reset filters to view all published studio masters.</p>
          <button class="btn-primary" id="resetFiltersBtn" type="button">Explore All Releases</button>
        </div>
      `;
      const btn = document.getElementById("resetFiltersBtn");
      if (btn) btn.addEventListener("click", resetAllFilters);
      return;
    }

    gridEl.innerHTML = filtered.length === 1 ? renderMonographCard(filtered[0]) : filtered.map(renderGridCard).join("");
    attachCardBehaviors();
  }

  function attachCardBehaviors() {
    gridEl.querySelectorAll(".media-thumb").forEach((img) => {
      const assetId = img.getAttribute("data-asset-id");
      const onLoaded = () => {
        const target = gridEl.querySelector(`[data-palette-for="${assetId}"]`);
        if (target) extractPaletteFromImg(img, assetId, (colors) => renderPaletteSwatches(target, colors));
      };
      if (img.complete && img.naturalWidth > 0) onLoaded();
      else img.addEventListener("load", onLoaded);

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
        if (p && typeof p.then === "function") p.then(() => card.classList.add("is-playing")).catch(() => {});
      });

      scrubZone.addEventListener("mousemove", (e) => {
        if (!video.duration || !card.classList.contains("is-playing")) return;
        const rect = scrubZone.getBoundingClientRect();
        if ((e.clientY - rect.top) / rect.height > 0.72) {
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
      btn.addEventListener("click", (e) => { e.stopPropagation(); toggleSaved(btn.getAttribute("data-save")); })
    );
    gridEl.querySelectorAll("[data-share]").forEach((btn) =>
      btn.addEventListener("click", (e) => { e.stopPropagation(); copyShareLink(btn.getAttribute("data-share")); })
    );
    gridEl.querySelectorAll("[data-checkout]").forEach((btn) =>
      btn.addEventListener("click", (e) => { e.stopPropagation(); openPolarCheckout(btn.getAttribute("data-checkout")); })
    );
  }

  // ---------- STUDIO INSPECTOR MODAL (CROP TESTER + FRAME STEP + STAGE + PALETTE) ----------
  function openDetailModal(item) {
    const isVideo = item.type === "video" && Boolean(item.previewVideo);
    const saved = isSaved(item.id);
    if (history.replaceState) history.replaceState(null, "", `#asset=${encodeURIComponent(item.id)}`);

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
            <button class="tool-chip active" type="button" data-crop="full">16:9</button>
            <button class="tool-chip" type="button" data-crop="9:16">9:16 Reels</button>
            <button class="tool-chip" type="button" data-crop="1:1">1:1</button>
          </div>
          <div class="tool-group">
            <span>Stage:</span>
            <button class="tool-chip active" type="button" data-stage="stage-dark">Obsidian</button>
            <button class="tool-chip" type="button" data-stage="stage-light">Ivory</button>
            <button class="tool-chip" type="button" data-stage="stage-grid">Grid</button>
          </div>
          ${
            isVideo
              ? `<div class="tool-group">
                  <span>Speed:</span>
                  <button class="tool-chip" type="button" data-rate="0.5">0.5×</button>
                  <button class="tool-chip active" type="button" data-rate="1">1×</button>
                  <button class="tool-chip" type="button" data-rate="1.5">1.5×</button>
                  <button class="tool-chip" type="button" id="stepBackBtn" title="Step back 1 frame">−1f</button>
                  <button class="tool-chip" type="button" id="stepFwdBtn" title="Step forward 1 frame">+1f</button>
                </div>`
              : ""
          }
        </div>
      </div>

      <div class="modal-info">
        <div class="monograph-kicker"><span class="kicker-line"></span><span>${escapeHtml(item.category)}</span></div>
        <h2>${escapeHtml(item.title)}</h2>
        <p class="modal-desc">${escapeHtml(item.description)}</p>

        <div class="palette-row" style="margin-bottom: 16px;">
          <span class="palette-label">Color Harmony</span>
          <div class="palette-swatches" id="modalPaletteSwatches"></div>
        </div>

        <div class="spec-list">
          <div class="spec-row"><span class="spec-label">Asset ID</span><span class="spec-val">${escapeHtml(item.id.toUpperCase())}</span></div>
          <div class="spec-row"><span class="spec-label">Resolution</span><span class="spec-val">${escapeHtml(item.resolution)}</span></div>
          <div class="spec-row"><span class="spec-label">Master File</span><span class="spec-val">${escapeHtml(item.format)}</span></div>
          <div class="spec-row"><span class="spec-label">Specs</span><span class="spec-val">${escapeHtml(item.fps || "Standard")}</span></div>
          <div class="spec-row"><span class="spec-label">License</span><span class="spec-val">${escapeHtml(item.license)}</span></div>
        </div>

        <div class="tag-cloud">
          ${(item.tags || []).map((t) => `<span class="tag-chip">#${escapeHtml(t)}</span>`).join("")}
        </div>

        <div class="modal-cta-row">
          <button class="btn-primary" id="modalBuyBtn" type="button">License Clean Master — ${formatPrice(item.price)}</button>
          <button class="btn-outline" id="modalSaveBtn" style="padding:0 15px;" type="button" title="Save to Lightbox">${heartSvg(saved)}</button>
          <button class="btn-outline" id="modalShareBtn" style="padding:0 15px;" type="button" title="Copy Direct Link">${shareSvg()}</button>
        </div>
        <div class="modal-secure">Watermarked preview only • Instant clean delivery via Polar (Cards, Apple Pay, Google Pay)</div>
      </div>
    `;

    const modalSwatches = document.getElementById("modalPaletteSwatches");
    if (paletteCache[item.id]) {
      renderPaletteSwatches(modalSwatches, paletteCache[item.id]);
    } else {
      const tmp = new Image();
      tmp.onload = () => extractPaletteFromImg(tmp, item.id, (c) => renderPaletteSwatches(modalSwatches, c));
      tmp.src = encodeURI(item.thumbnail);
    }

    const cropOverlay = document.getElementById("cropGuideOverlay");
    const cropFrame = document.getElementById("cropFrame");
    const cropLabel = document.getElementById("cropFrameLabel");
    detailContent.querySelectorAll("[data-crop]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.getAttribute("data-crop");
        detailContent.querySelectorAll("[data-crop]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        if (mode === "full") cropOverlay.classList.remove("active");
        else {
          cropOverlay.classList.add("active");
          cropFrame.className = "crop-frame " + (mode === "9:16" ? "ratio-9-16" : "ratio-1-1");
          cropLabel.textContent = mode === "9:16" ? "9:16 Reels / Shorts Safe Zone" : "1:1 Square Feed Safe Zone";
        }
      });
    });

    const stageBox = document.getElementById("modalStageBox");
    detailContent.querySelectorAll("[data-stage]").forEach((btn) => {
      btn.addEventListener("click", () => {
        detailContent.querySelectorAll("[data-stage]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        stageBox.className = "modal-media-box " + btn.getAttribute("data-stage");
      });
    });

    const mVid = document.getElementById("modalPreviewVideo");
    if (mVid) {
      if (item.previewVideoFallback) {
        mVid.addEventListener("error", () => {
          if (!mVid.dataset.triedFb) { mVid.dataset.triedFb = "1"; mVid.src = encodeURI(item.previewVideoFallback); }
        });
      }
      detailContent.querySelectorAll("[data-rate]").forEach((btn) => {
        btn.addEventListener("click", () => {
          mVid.playbackRate = Number(btn.getAttribute("data-rate"));
          detailContent.querySelectorAll("[data-rate]").forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
        });
      });
      const backBtn = document.getElementById("stepBackBtn");
      const fwdBtn = document.getElementById("stepFwdBtn");
      if (backBtn) backBtn.addEventListener("click", () => { mVid.pause(); mVid.currentTime = Math.max(0, mVid.currentTime - 1 / 30); });
      if (fwdBtn) fwdBtn.addEventListener("click", () => { mVid.pause(); mVid.currentTime = Math.min(mVid.duration || 999, mVid.currentTime + 1 / 30); });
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
      <p>Every purchase on <strong>${escapeHtml(config.brandName)}</strong> grants a worldwide, perpetual, non-exclusive commercial license to use the clean master asset across unlimited projects.</p>
      <h3>Permitted Uses</h3>
      <ul>
        <li>Monetized YouTube channels, documentaries, reels, client commercials, paid social ads, apps, and websites.</li>
        <li>Full creative modification including cropping, color grading, compositing, looping, and speed adjustments.</li>
        <li>Zero ongoing royalties or attribution required.</li>
      </ul>
      <h3>Restrictions</h3>
      <ul>
        <li>You may not resell, redistribute, sublicense, or upload the unmodified standalone file to another stock marketplace or free asset library.</li>
      </ul>
    `,
    refunds: () => `
      <h2>Terms &amp; Digital Refund Policy</h2>
      <p>All assets on <strong>${escapeHtml(config.brandName)}</strong> are instant-download digital products processed securely via Polar (Merchant of Record).</p>
      <h3>Instant Delivery</h3>
      <p>Right after checkout completes, you receive immediate access to download the clean, unwatermarked full-resolution files plus an email receipt.</p>
      <h3>Support &amp; Refunds</h3>
      <p>Because digital files cannot be returned once downloaded, completed orders are generally final. If you experience a corrupted file, duplicate charge, or download issue, email <strong>${escapeHtml(config.supportEmail)}</strong> within 14 days for an immediate replacement or refund.</p>
    `,
    privacy: () => `
      <h2>Privacy Policy</h2>
      <p><strong>${escapeHtml(config.brandName)}</strong> does not collect or store credit card details. All billing, sales tax/VAT compliance, and private file fulfillment are handled by Polar.sh.</p>
      <h3>Local Preferences</h3>
      <p>Hero atmosphere preferences and Lightbox bookmarks are stored strictly inside your own browser.</p>
      <h3>Contact</h3>
      <p>Licensing inquiries or custom bulk packs: <strong>${escapeHtml(config.supportEmail)}</strong></p>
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
    bentoTiles.forEach((t) => t.classList.toggle("active", t.dataset.bentoType === newType && !t.dataset.bentoSearch));
    renderGrid();
  }

  function resetAllFilters() {
    state.category = "all";
    state.sort = "featured";
    categorySelect.value = "all";
    sortSelect.value = "featured";
    bentoTiles.forEach((t) => t.classList.remove("active"));
    syncSearchInputs("", false);
    syncTypeUI("all");
  }

  document.querySelectorAll("[data-mood]").forEach((btn) => {
    btn.addEventListener("click", () => setMood(btn.getAttribute("data-mood")));
  });

  bentoTiles.forEach((tile) => {
    tile.addEventListener("click", () => {
      const bType = tile.getAttribute("data-bento-type") || "all";
      const bSearch = tile.getAttribute("data-bento-search") || "";
      bentoTiles.forEach((t) => t.classList.remove("active"));
      tile.classList.add("active");
      syncSearchInputs(bSearch, false);
      syncTypeUI(bType);
      document.getElementById("catalog").scrollIntoView({ behavior: "smooth" });
    });
  });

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
    if (suggestionsEl && !e.target.closest(".search-wrap")) suggestionsEl.classList.remove("open");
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
    document.body.classList.toggle("scrolled", window.scrollY > 120);
  }, { passive: true });

  const yearEl = document.getElementById("footerYear");
  if (yearEl) yearEl.textContent = new Date().getFullYear();

  const mainLink = document.getElementById("mainSiteLink");
  if (mainLink && config.mainSiteUrl) mainLink.href = config.mainSiteUrl;

  const studioEmail = config.supportEmail || "stock@workflowora.com";
  const studioEmailEl = document.getElementById("studioDirectEmail");
  const copyStudioEmailBtn = document.getElementById("copyStudioEmailBtn");
  const footerCopyEmailBtn = document.getElementById("footerCopyEmailBtn");

  if (studioEmailEl) studioEmailEl.textContent = studioEmail;
  if (footerCopyEmailBtn) footerCopyEmailBtn.textContent = studioEmail;

  const copyStudioEmailLabel = document.getElementById("copyStudioEmailLabel");

  function copyStudioEmail(btnEl) {
    const done = () => {
      showToast(`Email copied: ${studioEmail}`);
      if (btnEl && btnEl === copyStudioEmailBtn) {
        btnEl.classList.add("copied");
        if (copyStudioEmailLabel) copyStudioEmailLabel.textContent = "Copied ✓";
        setTimeout(() => {
          btnEl.classList.remove("copied");
          if (copyStudioEmailLabel) copyStudioEmailLabel.textContent = "Copy";
        }, 2000);
      }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(studioEmail).then(done).catch(() => showToast(studioEmail));
    } else {
      const ta = document.createElement("textarea");
      ta.value = studioEmail;
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); } catch (e) {}
      document.body.removeChild(ta);
      done();
    }
  }

  if (copyStudioEmailBtn) copyStudioEmailBtn.addEventListener("click", () => copyStudioEmail(copyStudioEmailBtn));
  if (footerCopyEmailBtn) footerCopyEmailBtn.addEventListener("click", () => copyStudioEmail(footerCopyEmailBtn));

  function checkDeepLink() {
    const hash = window.location.hash || "";
    if (hash.startsWith("#asset=")) {
      const targetId = decodeURIComponent(hash.replace("#asset=", ""));
      const found = assets.find((a) => a.id === targetId);
      if (found) openDetailModal(found);
    }
  }

  // Boot
  setMood(state.mood);
  initHeroWebGL();
  populateCountsAndCategories();
  updateSavedBadge();
  renderGrid();
  checkDeepLink();
})();

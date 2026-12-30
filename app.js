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

  const urlParams = new URLSearchParams(window.location.search || "");
  const queryPerPage = Number(urlParams.get("per_page"));
  const ITEMS_PER_PAGE =
    Number.isFinite(queryPerPage) && queryPerPage >= 1 && queryPerPage <= 500
      ? Math.floor(queryPerPage)
      : Math.max(1, Number(config.itemsPerPage) || 60);
  const initialPage = Math.max(1, Math.floor(Number(urlParams.get("page")) || 1));

  const state = {
    query: "",
    type: "all",
    category: "all",
    sort: "featured",
    page: initialPage,
    mood: localStorage.getItem(STORAGE_MOOD) || config.defaultAtmosphere || "dawn",
    expandedId: null
  };

  const paletteCache = {};
  const durationCache = {};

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

    // On phones/tablets or coarse-pointer touch screens, skip live WebGL noise entirely
    // and use our silky 60fps zero-grain CSS aurora gradient (no "zir zir" shimmer or GPU heat).
    const isMobileOrTouch =
      window.innerWidth <= 900 ||
      (window.matchMedia && window.matchMedia("(hover: none) and (pointer: coarse)").matches);
    if (isMobileOrTouch) {
      canvas.style.display = "none";
      const heroEl = canvas.parentElement;
      if (heroEl) heroEl.classList.add("hero-css-aurora");
      return;
    }

    const gl = canvas.getContext("webgl", { alpha: false, antialias: false, powerPreference: "low-power" });
    if (!gl) {
      canvas.style.display = "none";
      const heroEl = canvas.parentElement;
      if (heroEl) heroEl.classList.add("hero-css-aurora");
      return;
    }

    // Use highp float where supported so shader math stays silky smooth with zero precision banding
    const highFmt = gl.getShaderPrecisionFormat && gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
    const fragPrec = highFmt && highFmt.precision > 0 ? "highp" : "mediump";

    const vsSrc = `
      attribute vec2 aPos;
      void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
    `;

    const fsSrc = `
      precision ${fragPrec} float;
      uniform vec2 uRes;
      uniform float uTime;
      uniform vec2 uMouse;
      uniform vec3 uC1;
      uniform vec3 uC2;
      uniform vec3 uC3;
      uniform vec3 uC4;

      // Overflow-safe hash (no sin() / 43758.5453 artifacts on any GPU)
      float hash(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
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

        // Static micro-dither (prevents 8-bit banding with zero flickering static noise)
        float grain = (hash(gl_FragCoord.xy) - 0.5) * 0.006;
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

    let lastCanvasW = 0;
    function resize(force) {
      const rect = canvas.parentElement.getBoundingClientRect();
      const isMobile = window.innerWidth <= 768;
      if (!force && isMobile && Math.abs(rect.width - lastCanvasW) < 2) return;
      lastCanvasW = rect.width;
      const dpr = isMobile ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      gl.viewport(0, 0, canvas.width, canvas.height);
    }
    resize(true);
    window.addEventListener("resize", () => resize(false));
    window.addEventListener("orientationchange", () => setTimeout(() => resize(true), 120));

    let start = performance.now();
    const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    function lerpVec(cur, tgt, k) {
      for (let i = 0; i < 3; i++) cur[i] += (tgt[i] - cur[i]) * k;
    }

    let lastDraw = 0;
    function frame(now) {
      if (!reduceMotion) requestAnimationFrame(frame);
      // Pause WebGL shader when tab is hidden or hero is scrolled out of view to prevent compositor glitches
      const heroLimit = canvas.parentElement ? canvas.parentElement.offsetHeight + 120 : 720;
      if (document.hidden || (window.scrollY || window.pageYOffset || 0) > heroLimit) return;
      // Smooth ~30fps cap keeps low-GPU browsers cool and prevents fixed-navbar layer bugs
      if (now - lastDraw < 32) return;
      lastDraw = now;

      // Smoothly transition atmosphere colors when user clicks Dawn / Mist / Atelier
      lerpVec(currentColors.c1, targetColors.c1, 0.06);
      lerpVec(currentColors.c2, targetColors.c2, 0.06);
      lerpVec(currentColors.c3, targetColors.c3, 0.06);
      lerpVec(currentColors.c4, targetColors.c4, 0.06);
      curMX += (mouseX - curMX) * 0.04;
      curMY += (mouseY - curMY) * 0.04;

      const elapsed = reduceMotion ? 2.4 : (now - start) / 1000;
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, elapsed);
      gl.uniform2f(uMouse, curMX, curMY);
      gl.uniform3fv(uC1, currentColors.c1);
      gl.uniform3fv(uC2, currentColors.c2);
      gl.uniform3fv(uC3, currentColors.c3);
      gl.uniform3fv(uC4, currentColors.c4);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    requestAnimationFrame(frame);
  }

  function setMood(moodKey) {
    if (!MOODS[moodKey]) return;
    state.mood = moodKey;
    targetColors = MOODS[moodKey];
    localStorage.setItem(STORAGE_MOOD, moodKey);
    const heroEl = document.querySelector(".hero");
    if (heroEl) heroEl.setAttribute("data-mood", moodKey);
    document.querySelectorAll("button[data-mood]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-mood") === moodKey);
    });
  }

  // =========================================================================
  // 2. DOM ELEMENTS & UTILITIES
  // =========================================================================
  const gridEl = document.getElementById("assetGrid");
  const paginationEl = document.getElementById("catalogPagination");
  const countEl = document.getElementById("resultCount");
  const searchInput = document.getElementById("searchInput");
  const miniSearchInput = document.getElementById("miniSearchInput");
  const mobileMenuSearchInput = document.getElementById("mobileMenuSearchInput");
  const mobileMenuBtn = document.getElementById("mobileMenuBtn");
  const mobileSearchBtn = document.getElementById("mobileSearchBtn");
  const mobileNavMenu = document.getElementById("mobileNavMenu");
  const mobileNavBackdrop = document.getElementById("mobileNavBackdrop");
  const mobileNavLinks = document.querySelectorAll("[data-mobile-nav-type]");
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

  // ---------- SMART RELEVANCE SEARCH ENGINE (ZERO BOILERPLATE FALSE POSITIVES) ----------
  function escapeRegex(str) {
    return String(str || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function stripSearchBoilerplate(text) {
    return String(text || "")
      .replace(/delivered as a clean,?\s*unwatermarked[^.]*\.?/gi, " ")
      .replace(/\b(no\s+)?(un)?watermark(ed|s)?\b/gi, " ");
  }

  function scoreAssetMatch(item, rawQuery) {
    const q = String(rawQuery || "").trim().toLowerCase();
    if (!q) return 1;

    const tokens = q.split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return 1;

    const title = String(item.title || "").toLowerCase();
    const category = String(item.category || "").toLowerCase();
    const tags = (item.tags || []).map((t) => String(t || "").toLowerCase());
    const tagsStr = tags.join(" ");
    const desc = stripSearchBoilerplate(item.description).toLowerCase();
    const fmt = stripSearchBoilerplate(item.format).toLowerCase();
    const res = stripSearchBoilerplate(item.resolution).toLowerCase();
    const meta = [item.id || "", item.type || "", res, fmt].join(" ").toLowerCase();

    let totalScore = 0;
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      const esc = escapeRegex(tok);
      const wordExact = new RegExp(`(^|[^a-z0-9])${esc}($|[^a-z0-9])`);
      const wordStart = new RegExp(`(^|[^a-z0-9])${esc}`);
      let tokScore = 0;

      if (wordExact.test(title)) tokScore = Math.max(tokScore, 100);
      else if (wordStart.test(title)) tokScore = Math.max(tokScore, 85);
      else if (tok.length >= 4 && title.includes(tok)) tokScore = Math.max(tokScore, 65);

      if (tags.some((t) => t === tok)) tokScore = Math.max(tokScore, 90);
      else if (wordExact.test(tagsStr)) tokScore = Math.max(tokScore, 75);
      else if (wordStart.test(tagsStr)) tokScore = Math.max(tokScore, 60);
      else if (tok.length >= 4 && tagsStr.includes(tok)) tokScore = Math.max(tokScore, 45);

      if (wordStart.test(category)) tokScore = Math.max(tokScore, 50);

      if (wordExact.test(desc)) tokScore = Math.max(tokScore, 35);
      else if (wordStart.test(desc)) tokScore = Math.max(tokScore, 25);

      if (wordExact.test(meta)) tokScore = Math.max(tokScore, 20);
      else if (wordStart.test(meta)) tokScore = Math.max(tokScore, 15);

      if (tokScore === 0) return 0; // All search words must match
      totalScore += tokScore;
    }

    if (tokens.length > 1) {
      if (title.includes(q)) totalScore += 80;
      else if (tagsStr.includes(q)) totalScore += 40;
    }
    return totalScore;
  }

  function getFilteredAssets() {
    const q = state.query.trim();
    const scored = [];
    for (let i = 0; i < assets.length; i++) {
      const item = assets[i];
      if (state.type !== "all" && item.type !== state.type) continue;
      if (state.category !== "all" && item.category !== state.category) continue;
      const sc = q ? scoreAssetMatch(item, q) : 1;
      if (sc > 0) scored.push({ item, score: sc });
    }

    if (state.sort === "price-asc") {
      scored.sort((a, b) => Number(a.item.price) - Number(b.item.price) || b.score - a.score);
    } else if (state.sort === "price-desc") {
      scored.sort((a, b) => Number(b.item.price) - Number(a.item.price) || b.score - a.score);
    } else if (state.sort === "newest") {
      scored.sort((a, b) => String(b.item.addedDate || "").localeCompare(String(a.item.addedDate || "")) || b.score - a.score);
    } else if (q) {
      scored.sort((a, b) => b.score - a.score || Number(Boolean(b.item.featured)) - Number(Boolean(a.item.featured)));
    } else {
      scored.sort((a, b) => Number(Boolean(b.item.featured)) - Number(Boolean(a.item.featured)));
    }

    return scored.map((entry) => entry.item);
  }

  function renderSuggestions(query) {
    if (!suggestionsEl) return;
    const q = String(query || "").trim();
    if (!q) { suggestionsEl.classList.remove("open"); return; }

    const allMatches = assets
      .filter((item) => state.type === "all" || item.type === state.type)
      .map((item) => ({ item, score: scoreAssetMatch(item, q) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || Number(Boolean(b.item.featured)) - Number(Boolean(a.item.featured)));

    if (allMatches.length === 0) { suggestionsEl.classList.remove("open"); return; }
    const topMatches = allMatches.slice(0, 5).map((x) => x.item);

    const footerHtml =
      allMatches.length > 5
        ? `<button class="suggestion-view-all" type="button" id="suggestViewAllBtn">View all ${allMatches.length} results for &ldquo;${escapeHtml(q)}&rdquo; →</button>`
        : "";

    suggestionsEl.innerHTML =
      topMatches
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
        .join("") + footerHtml;

    suggestionsEl.querySelectorAll("[data-suggest-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const found = assets.find((a) => a.id === btn.getAttribute("data-suggest-id"));
        suggestionsEl.classList.remove("open");
        if (found) openDetailModal(found);
      });
    });

    const viewAllBtn = document.getElementById("suggestViewAllBtn");
    if (viewAllBtn) {
      viewAllBtn.addEventListener("click", () => runHeroSearch());
    }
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

  // ---------- FPS & METADATA HELPERS (60 FPS NATIVE) ----------
  function parseFpsNumber(item) {
    if (!item || item.type !== "video") return 60;
    const raw = String(item.fps || "");
    const m = raw.match(/(\d+(?:\.\d+)?)\s*fps/i);
    if (m) return Number(m[1]);
    return 60;
  }

  function formatDurationMMSS(sec) {
    if (!sec || Number.isNaN(sec) || !Number.isFinite(sec)) return "";
    const total = Math.round(sec);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m < 10 ? "0" : ""}${m}:${s < 10 ? "0" : ""}${s}`;
  }

  function getResolutionShort(item) {
    const res = String(item.resolution || "");
    if (/8k|7680|6000/i.test(res)) return "8K";
    if (/4k|3840|2160/i.test(res)) return "4K";
    if (/1080|hd/i.test(res)) return "HD";
    return item.type === "video" ? "4K" : "HI-RES";
  }

  function getGridColumnCount() {
    if (!gridEl) return 4;
    const style = window.getComputedStyle(gridEl);
    const cols = style.gridTemplateColumns.split(" ").filter(Boolean).length;
    return Math.max(1, cols);
  }

  // ---------- COMPACT STOCK TILE RENDERER (ADOBE STOCK-STYLE SMALL CARDS) ----------
  function renderCompactTile(item) {
    const isVideo = item.type === "video" && Boolean(item.previewVideo);
    const saved = isSaved(item.id);
    const isExpanded = state.expandedId === item.id;
    const fpsNum = parseFpsNumber(item);
    const resShort = getResolutionShort(item);
    const cachedDur = durationCache[item.id] || "";

    const mediaIconSvg = isVideo
      ? `<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M17 10.5V7a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3.5l4 4v-11l-4 4z"/></svg>`
      : item.type === "bundle"
      ? `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/></svg>`
      : `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>`;

    const specBadgeContent = isVideo
      ? `${mediaIconSvg} <span class="tile-dur tile-extra" data-dur-for="${escapeHtml(item.id)}">${escapeHtml(cachedDur)}</span> <span class="tile-spec-tag">${escapeHtml(resShort)}</span> <span class="tile-spec-tag tile-extra">${fpsNum}FPS</span>`
      : item.type === "bundle"
      ? `${mediaIconSvg} <span>BUNDLE</span> <span class="tile-spec-tag tile-extra">${escapeHtml(resShort)}</span>`
      : `${mediaIconSvg} <span class="tile-spec-tag">${escapeHtml(resShort)}</span> <span class="tile-extra">AI</span>`;

    return `
      <article class="stock-tile hover-video-card ${isExpanded ? "is-expanded" : ""}" data-id="${escapeHtml(item.id)}" data-toggle-expand="${escapeHtml(item.id)}">
        <div class="tile-media scrub-zone" oncontextmenu="return false;">
          <img
            class="media-thumb"
            src="${escapeHtml(encodeURI(item.thumbnail))}"
            data-fallback="${escapeHtml(encodeURI(item.thumbnailFallback || ""))}"
            data-title="${escapeHtml(item.title)}"
            data-badge="${escapeHtml(item.badge || resShort)}"
            data-asset-id="${escapeHtml(item.id)}"
            alt="${escapeHtml(item.title)}"
            loading="lazy"
            draggable="false"
          />
          ${
            isVideo
              ? `<video class="media-video" muted loop playsinline preload="metadata" disablePictureInPicture controlsList="nodownload"
                  data-src="${escapeHtml(encodeURI(item.previewVideo))}"
                  data-fallback="${escapeHtml(encodeURI(item.previewVideoFallback || ""))}"
                  data-asset-id="${escapeHtml(item.id)}"></video>
                <div class="scrub-bar"><div class="scrub-fill"></div></div>`
              : ""
          }

          <div class="tile-top-actions ${saved ? "has-saved" : ""}">
            <button class="float-icon-btn ${saved ? "saved" : ""}" type="button" data-save="${escapeHtml(item.id)}" title="Save to Lightbox">${heartSvg(saved)}</button>
            <button class="float-icon-btn tile-share-btn" type="button" data-share="${escapeHtml(item.id)}" title="Copy Direct Link">${shareSvg()}</button>
          </div>

          <div class="tile-bottom-bar">
            <span class="tile-spec-pill">${specBadgeContent}</span>
            <span class="tile-price-pill">${formatPrice(item.price)}</span>
          </div>
        </div>

        <div class="tile-caption">
          <h3 class="tile-title" title="${escapeHtml(item.title)}">${escapeHtml(item.title)}</h3>
          <span class="tile-cat">${escapeHtml(item.category.split("&")[0].trim())}</span>
        </div>
      </article>
    `;
  }

  // ---------- INLINE EXPANDABLE CINEMA PANEL (CLICK SMALL CARD -> BIG PRO THEATER) ----------
  function renderCinemaExpandPanel(item, idx, total) {
    const isVideo = item.type === "video" && Boolean(item.previewVideo);
    const saved = isSaved(item.id);
    const fpsNum = parseFpsNumber(item);
    const durText = isVideo ? (durationCache[item.id] || "Seamless Loop") : "Still Master";
    const fileTypeShort = String(item.format || "MP4 / MOV").split("(")[0].trim();

    const mediaHtml = isVideo
      ? `<video id="expandPreviewVideo" src="${escapeHtml(encodeURI(item.previewVideo))}" poster="${escapeHtml(encodeURI(item.thumbnail))}"
          controls autoplay muted loop playsinline disablePictureInPicture controlsList="nodownload" oncontextmenu="return false;"></video>`
      : `<img id="expandPreviewImg" src="${escapeHtml(encodeURI(item.thumbnail))}" alt="${escapeHtml(item.title)}" draggable="false" oncontextmenu="return false;" />`;

    return `
      <section class="cinema-expand-panel" id="cinemaExpandPanel" aria-label="Expanded Asset Preview">
        <div class="expand-topbar">
          <div class="expand-breadcrumb">
            <strong>${String(idx + 1).padStart(2, "0")} / ${String(total).padStart(2, "0")}</strong>
            <span>•</span>
            <span>${escapeHtml(item.id.toUpperCase())}</span>
            <span>•</span>
            <span>${escapeHtml(item.category)}</span>
          </div>
          <div class="expand-nav-controls">
            <button class="expand-nav-btn" type="button" id="expandPrevBtn" title="Previous asset (←)" ${total <= 1 ? "disabled" : ""}>‹</button>
            <button class="expand-nav-btn" type="button" id="expandNextBtn" title="Next asset (→)" ${total <= 1 ? "disabled" : ""}>›</button>
            <button class="expand-nav-btn" type="button" id="expandCloseBtn" title="Close preview (Esc)">✕</button>
          </div>
        </div>

        <div class="expand-body">
          <div>
            <div class="expand-stage-box stage-dark" id="expandStageBox">
              ${mediaHtml}
              <div class="crop-guide-overlay" id="expandCropOverlay">
                <div class="crop-frame ratio-9-16" id="expandCropFrame">
                  <span class="crop-frame-label" id="expandCropLabel">9:16 Reels / Shorts Safe Zone</span>
                </div>
              </div>
            </div>

            <div class="expand-tools-bar">
              <div class="expand-tool-group">
                <span>Framing:</span>
                <button class="expand-chip active" type="button" data-ecrop="full">16:9</button>
                <button class="expand-chip" type="button" data-ecrop="9:16">9:16 Reels</button>
                <button class="expand-chip" type="button" data-ecrop="1:1">1:1</button>
              </div>
              <div class="expand-tool-group">
                <span>Stage:</span>
                <button class="expand-chip active" type="button" data-estage="stage-dark">Obsidian</button>
                <button class="expand-chip" type="button" data-estage="stage-light">Ivory</button>
                <button class="expand-chip" type="button" data-estage="stage-grid">Grid</button>
              </div>
              ${
                isVideo
                  ? `<div class="expand-tool-group">
                      <span>Speed:</span>
                      <button class="expand-chip" type="button" data-erate="0.5">0.5×</button>
                      <button class="expand-chip active" type="button" data-erate="1">1×</button>
                      <button class="expand-chip" type="button" data-erate="1.5">1.5×</button>
                      <button class="expand-chip" type="button" id="expandStepBack" title="Step back 1 frame (${fpsNum}fps)">−1f</button>
                      <button class="expand-chip" type="button" id="expandStepFwd" title="Step forward 1 frame (${fpsNum}fps)">+1f</button>
                    </div>`
                  : ""
              }
            </div>
          </div>

          <div class="expand-info">
            <h2 class="expand-title">${escapeHtml(item.title)}</h2>
            <p class="expand-desc">${escapeHtml(item.description)}</p>

            <div class="pro-spec-matrix">
              <div class="spec-metric"><span>Dimensions</span><strong>${escapeHtml(item.resolution)}</strong></div>
              <div class="spec-metric"><span>File Type</span><strong>${escapeHtml(fileTypeShort)}</strong></div>
              <div class="spec-metric"><span>Frame Rate</span><strong class="spec-highlight">${isVideo ? `${fpsNum} FPS` : "Still"}</strong></div>
              <div class="spec-metric"><span>Duration</span><strong id="expandDurVal">${escapeHtml(durText)}</strong></div>
              <div class="spec-metric"><span>Category</span><strong>${escapeHtml(item.category)}</strong></div>
              <div class="spec-metric"><span>License Type</span><strong>Commercial</strong></div>
            </div>

            <div class="palette-row">
              <span class="palette-label">Color Harmony</span>
              <div class="palette-swatches" id="expandPaletteSwatches"></div>
            </div>

            <div class="expand-tags">
              ${(item.tags || []).slice(0, 8).map((t) => `<button class="expand-tag-chip" type="button" data-filter-tag="${escapeHtml(t)}">#${escapeHtml(t)}</button>`).join("")}
            </div>

            <div class="expand-cta-box">
              <div class="expand-price-row">
                <span class="expand-price-val">${formatPrice(item.price)}</span>
                <span class="expand-price-sub">✓ Lifetime Royalty-Free Clean Master</span>
              </div>
              <div class="expand-actions-row">
                <button class="btn-expand-buy" id="expandBuyBtn" type="button">License &amp; Download Clean Master</button>
                <button class="btn-expand-icon ${saved ? "saved" : ""}" id="expandSaveBtn" type="button" title="Save to Lightbox">${heartSvg(saved)}</button>
                <button class="btn-expand-icon" id="expandShareBtn" type="button" title="Copy Direct Link">${shareSvg()}</button>
              </div>
              <div class="expand-wm-note">Watermarked preview only • Instant clean delivery via Polar (Cards, Apple Pay, Google Pay)</div>
            </div>
          </div>
        </div>
      </section>
    `;
  }

  function syncActiveSearchBar(filteredCount) {
    const barEl = document.getElementById("activeSearchBar");
    if (!barEl) return;
    const q = state.query.trim();
    if (!q) {
      barEl.classList.remove("visible");
      barEl.innerHTML = "";
      return;
    }
    barEl.innerHTML = `
      <div class="active-search-info">
        <span class="active-search-dot" aria-hidden="true"></span>
        <span>Showing <strong>${filteredCount}</strong> matching ${filteredCount === 1 ? "asset" : "assets"} for <strong>&ldquo;${escapeHtml(q)}&rdquo;</strong></span>
      </div>
      <button class="active-search-clear" type="button" id="activeSearchClearBtn">Clear search ✕</button>
    `;
    barEl.classList.add("visible");
    const clrBtn = document.getElementById("activeSearchClearBtn");
    if (clrBtn) {
      clrBtn.addEventListener("click", () => {
        syncSearchInputs("", false);
      });
    }
  }

  function buildPageNumbers(currentPage, totalPages) {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const pages = [1];
    if (currentPage > 3) pages.push("...");
    const start = Math.max(2, currentPage - 1);
    const end = Math.min(totalPages - 1, currentPage + 1);
    for (let p = start; p <= end; p++) pages.push(p);
    if (currentPage < totalPages - 2) pages.push("...");
    pages.push(totalPages);
    return pages;
  }

  function syncPageUrl() {
    if (!history.replaceState) return;
    try {
      const params = new URLSearchParams(window.location.search || "");
      if (state.page > 1) params.set("page", String(state.page));
      else params.delete("page");
      const qs = params.toString();
      const nextUrl = `${window.location.pathname}${qs ? "?" + qs : ""}${window.location.hash || ""}`;
      history.replaceState(null, "", nextUrl);
    } catch (e) {}
  }

  function goToPage(targetPage, shouldScroll = true) {
    const filtered = getFilteredAssets();
    const totalPages = Math.max(1, Math.ceil(filtered.length / ITEMS_PER_PAGE));
    const clamped = Math.min(Math.max(1, Number(targetPage) || 1), totalPages);
    if (clamped === state.page && !shouldScroll) return;
    state.page = clamped;
    state.expandedId = null;
    if (history.replaceState && window.location.hash.startsWith("#asset=")) {
      history.replaceState(null, "", window.location.pathname + (window.location.search || ""));
    }
    syncPageUrl();
    renderGrid(false);
    if (shouldScroll) {
      const catEl = document.getElementById("catalog");
      if (catEl) catEl.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function renderPagination(totalItems, currentPage, totalPages, startIdx, endIdx) {
    if (!paginationEl) return;
    if (totalPages <= 1) {
      paginationEl.classList.remove("visible");
      paginationEl.innerHTML = "";
      return;
    }

    const nums = buildPageNumbers(currentPage, totalPages);
    const numButtonsHtml = nums
      .map((p) =>
        p === "..."
          ? `<span class="page-ellipsis" aria-hidden="true">…</span>`
          : `<button class="page-btn ${p === currentPage ? "active" : ""}" type="button" data-page="${p}" ${
              p === currentPage ? 'aria-current="page"' : ""
            }>${p}</button>`
      )
      .join("");

    const jumpHtml =
      totalPages > 5
        ? `
          <form class="pagination-jump" id="pageJumpForm" novalidate>
            <label class="pagination-jump-label" for="pageJumpInput">Go to page</label>
            <div class="pagination-jump-box">
              <input
                id="pageJumpInput"
                class="pagination-jump-input"
                type="number"
                inputmode="numeric"
                pattern="[0-9]*"
                min="1"
                max="${totalPages}"
                placeholder="${currentPage}"
                aria-label="Jump to page number (1 to ${totalPages})"
              />
              <span class="pagination-jump-total">/ ${totalPages}</span>
            </div>
            <button class="page-btn page-btn-go" type="submit">Go</button>
          </form>
        `
        : "";

    paginationEl.innerHTML = `
      <div class="pagination-meta">
        Showing <strong>${startIdx + 1}–${endIdx}</strong> of <strong>${totalItems}</strong> assets • Page <strong>${currentPage}</strong> of <strong>${totalPages}</strong>
      </div>
      <div class="pagination-controls">
        <button class="page-btn page-btn-nav" type="button" data-page="${currentPage - 1}" ${currentPage <= 1 ? "disabled" : ""} aria-label="Previous page">← Prev</button>
        ${numButtonsHtml}
        <button class="page-btn page-btn-nav" type="button" data-page="${currentPage + 1}" ${currentPage >= totalPages ? "disabled" : ""} aria-label="Next page">Next →</button>
      </div>
      ${jumpHtml}
    `;
    paginationEl.classList.add("visible");

    paginationEl.querySelectorAll("[data-page]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (btn.disabled) return;
        const p = Number(btn.getAttribute("data-page"));
        if (p && p !== state.page) goToPage(p, true);
      });
    });

    const jumpForm = document.getElementById("pageJumpForm");
    const jumpInput = document.getElementById("pageJumpInput");
    if (jumpForm && jumpInput) {
      jumpForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const raw = parseInt(String(jumpInput.value || "").trim(), 10);
        if (Number.isNaN(raw)) {
          showToast(`Enter a page number (1–${totalPages})`);
          jumpInput.focus();
          return;
        }
        const target = Math.min(Math.max(1, raw), totalPages);
        if (target === state.page) {
          jumpInput.value = "";
          jumpInput.blur();
          showToast(`Already on Page ${target}`);
          return;
        }
        goToPage(target, true);
      });
    }
  }

  function renderGrid(scrollToExpand = false) {
    const filtered = getFilteredAssets();
    syncActiveSearchBar(filtered.length);

    if (filtered.length === 0) {
      state.expandedId = null;
      state.page = 1;
      countEl.textContent = "0 releases";
      renderPagination(0, 1, 1, 0, 0);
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

    const totalPages = Math.max(1, Math.ceil(filtered.length / ITEMS_PER_PAGE));

    // If an asset is expanded, automatically keep state.page aligned to the page containing it
    const globalExpandedIdx = state.expandedId ? filtered.findIndex((a) => a.id === state.expandedId) : -1;
    if (state.expandedId && globalExpandedIdx === -1) {
      state.expandedId = null;
    } else if (globalExpandedIdx >= 0) {
      state.page = Math.floor(globalExpandedIdx / ITEMS_PER_PAGE) + 1;
    }

    state.page = Math.min(Math.max(1, state.page), totalPages);
    const startIdx = (state.page - 1) * ITEMS_PER_PAGE;
    const endIdx = Math.min(filtered.length, startIdx + ITEMS_PER_PAGE);
    const pageItems = filtered.slice(startIdx, endIdx);

    countEl.textContent =
      totalPages > 1
        ? `${startIdx + 1}–${endIdx} of ${filtered.length} releases`
        : `${filtered.length} ${filtered.length === 1 ? "release" : "releases"}`;

    const pageExpandedIdx = globalExpandedIdx >= 0 ? globalExpandedIdx - startIdx : -1;
    const cols = getGridColumnCount();
    const insertAfterIndex =
      pageExpandedIdx >= 0
        ? Math.min(pageItems.length - 1, Math.floor(pageExpandedIdx / cols) * cols + cols - 1)
        : -1;

    let htmlOut = "";
    pageItems.forEach((item, idx) => {
      htmlOut += renderCompactTile(item);
      if (idx === insertAfterIndex) {
        htmlOut += renderCinemaExpandPanel(filtered[globalExpandedIdx], globalExpandedIdx, filtered.length);
      }
    });

    gridEl.innerHTML = htmlOut;
    renderPagination(filtered.length, state.page, totalPages, startIdx, endIdx);
    attachCardBehaviors(pageItems);

    if (globalExpandedIdx >= 0) {
      attachExpandPanelBehaviors(filtered[globalExpandedIdx], filtered, globalExpandedIdx);
      if (scrollToExpand) {
        const panel = document.getElementById("cinemaExpandPanel");
        if (panel) {
          requestAnimationFrame(() => panel.scrollIntoView({ behavior: "smooth", block: window.innerWidth <= 900 ? "start" : "nearest" }));
        }
      }
    }
  }

  function attachCardBehaviors(filteredList) {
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
      const scrubZone = card.querySelector(".scrub-zone");
      const scrubFill = card.querySelector(".scrub-fill");
      if (!video || !scrubZone) return;

      const assetId = video.getAttribute("data-asset-id");

      video.addEventListener("error", () => {
        const fb = video.getAttribute("data-fallback");
        if (fb && !video.dataset.triedFallback) {
          video.dataset.triedFallback = "1";
          video.src = fb;
          video.load();
        }
      });

      video.addEventListener("loadedmetadata", () => {
        if (video.duration && assetId) {
          const fmt = formatDurationMMSS(video.duration);
          durationCache[assetId] = fmt;
          const durEl = card.querySelector(`[data-dur-for="${assetId}"]`);
          if (durEl) durEl.textContent = fmt;
        }
      });

      video.addEventListener("timeupdate", () => {
        if (video.duration && scrubFill) {
          scrubFill.style.width = `${(video.currentTime / video.duration) * 100}%`;
        }
      });

      const isTouchOnly = window.matchMedia && window.matchMedia("(hover: none), (pointer: coarse)").matches;
      if (!isTouchOnly) {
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
      }
    });

    // Click any compact tile -> toggle big inline Cinema Expand Panel!
    gridEl.querySelectorAll("[data-toggle-expand]").forEach((tile) => {
      tile.addEventListener("click", () => {
        const id = tile.getAttribute("data-toggle-expand");
        if (state.expandedId === id) {
          closeExpandedPanel();
        } else {
          openExpandedAsset(id, true);
        }
      });
    });

    gridEl.querySelectorAll("[data-save]").forEach((btn) =>
      btn.addEventListener("click", (e) => { e.stopPropagation(); toggleSaved(btn.getAttribute("data-save")); })
    );
    gridEl.querySelectorAll("[data-share]").forEach((btn) =>
      btn.addEventListener("click", (e) => { e.stopPropagation(); copyShareLink(btn.getAttribute("data-share")); })
    );
  }

  function attachExpandPanelBehaviors(item, filteredList, idx) {
    const panel = document.getElementById("cinemaExpandPanel");
    if (!panel) return;

    // Auto-extract color harmony swatches
    const swatchHost = document.getElementById("expandPaletteSwatches");
    if (paletteCache[item.id]) {
      renderPaletteSwatches(swatchHost, paletteCache[item.id]);
    } else {
      const tmp = new Image();
      tmp.onload = () => extractPaletteFromImg(tmp, item.id, (c) => renderPaletteSwatches(swatchHost, c));
      tmp.src = encodeURI(item.thumbnail);
    }

    // Navigation: Prev / Next / Close
    const prevBtn = document.getElementById("expandPrevBtn");
    const nextBtn = document.getElementById("expandNextBtn");
    const closeBtn = document.getElementById("expandCloseBtn");

    if (prevBtn) {
      prevBtn.addEventListener("click", () => {
        const prevIdx = (idx - 1 + filteredList.length) % filteredList.length;
        openExpandedAsset(filteredList[prevIdx].id, false);
      });
    }
    if (nextBtn) {
      nextBtn.addEventListener("click", () => {
        const nextIdx = (idx + 1) % filteredList.length;
        openExpandedAsset(filteredList[nextIdx].id, false);
      });
    }
    if (closeBtn) closeBtn.addEventListener("click", closeExpandedPanel);

    // 9:16 Reels / 1:1 Framing Safe-Zone Overlay
    const cropOverlay = document.getElementById("expandCropOverlay");
    const cropFrame = document.getElementById("expandCropFrame");
    const cropLabel = document.getElementById("expandCropLabel");
    panel.querySelectorAll("[data-ecrop]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.getAttribute("data-ecrop");
        panel.querySelectorAll("[data-ecrop]").forEach((b) => b.classList.remove("active"));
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

    // Stage Switcher (Obsidian / Ivory / Grid)
    const stageBox = document.getElementById("expandStageBox");
    panel.querySelectorAll("[data-estage]").forEach((btn) => {
      btn.addEventListener("click", () => {
        panel.querySelectorAll("[data-estage]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        stageBox.className = "expand-stage-box " + btn.getAttribute("data-estage");
      });
    });

    // Video Speed, Exact 60 FPS Frame Stepping & Live Duration Detection
    const eVid = document.getElementById("expandPreviewVideo");
    const fpsNum = parseFpsNumber(item);
    if (eVid) {
      if (item.previewVideoFallback) {
        eVid.addEventListener("error", () => {
          if (!eVid.dataset.triedFb) { eVid.dataset.triedFb = "1"; eVid.src = encodeURI(item.previewVideoFallback); }
        });
      }
      eVid.addEventListener("loadedmetadata", () => {
        if (eVid.duration) {
          const fmt = formatDurationMMSS(eVid.duration);
          durationCache[item.id] = fmt;
          const durMetric = document.getElementById("expandDurVal");
          if (durMetric) durMetric.textContent = fmt;
          const tileDur = gridEl.querySelector(`[data-dur-for="${item.id}"]`);
          if (tileDur) tileDur.textContent = fmt;
        }
      });
      panel.querySelectorAll("[data-erate]").forEach((btn) => {
        btn.addEventListener("click", () => {
          eVid.playbackRate = Number(btn.getAttribute("data-erate"));
          panel.querySelectorAll("[data-erate]").forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
        });
      });
      const stepSec = 1 / fpsNum;
      const backBtn = document.getElementById("expandStepBack");
      const fwdBtn = document.getElementById("expandStepFwd");
      if (backBtn) backBtn.addEventListener("click", () => { eVid.pause(); eVid.currentTime = Math.max(0, eVid.currentTime - stepSec); });
      if (fwdBtn) fwdBtn.addEventListener("click", () => { eVid.pause(); eVid.currentTime = Math.min(eVid.duration || 999, eVid.currentTime + stepSec); });
    }

    // Clickable tags filter the gallery
    panel.querySelectorAll("[data-filter-tag]").forEach((btn) => {
      btn.addEventListener("click", () => {
        syncSearchInputs(btn.getAttribute("data-filter-tag"), false);
      });
    });

    // Checkout, Save, Share
    document.getElementById("expandBuyBtn").addEventListener("click", () => openPolarCheckout(item.polarCheckoutUrl));
    document.getElementById("expandSaveBtn").addEventListener("click", () => toggleSaved(item.id));
    document.getElementById("expandShareBtn").addEventListener("click", () => copyShareLink(item.id));
  }

  function openExpandedAsset(assetId, shouldScroll = true) {
    const prevPage = state.page;
    state.expandedId = assetId;
    const filtered = getFilteredAssets();
    const idx = filtered.findIndex((a) => a.id === assetId);
    if (idx >= 0) {
      state.page = Math.floor(idx / ITEMS_PER_PAGE) + 1;
    }
    const pageChanged = state.page !== prevPage;
    if (history.replaceState) {
      const params = new URLSearchParams(window.location.search || "");
      if (state.page > 1) params.set("page", String(state.page));
      else params.delete("page");
      const qs = params.toString();
      history.replaceState(null, "", `${window.location.pathname}${qs ? "?" + qs : ""}#asset=${encodeURIComponent(assetId)}`);
    }
    renderGrid(shouldScroll || pageChanged);
  }

  function closeExpandedPanel() {
    state.expandedId = null;
    if (history.replaceState && window.location.hash.startsWith("#asset=")) {
      history.replaceState(null, "", window.location.pathname + (window.location.search || ""));
    }
    renderGrid(false);
  }

  // Keep openDetailModal alias so Saved Drawer, Autocomplete & Deep-Link seamlessly open the big inline expand panel
  function openDetailModal(item) {
    if (!item) return;
    // If asset is hidden by current filter, reset filters so user always sees it
    const filtered = getFilteredAssets();
    if (!filtered.some((a) => a.id === item.id)) {
      state.type = "all";
      state.category = "all";
      state.query = "";
      if (searchInput) searchInput.value = "";
      if (miniSearchInput) miniSearchInput.value = "";
      if (mobileMenuSearchInput) mobileMenuSearchInput.value = "";
      if (categorySelect) categorySelect.value = "all";
      if (searchSelect) searchSelect.value = "all";
      filterTabs.forEach((b) => b.classList.toggle("active", b.dataset.type === "all"));
      navFilterLinks.forEach((l) => l.classList.toggle("active", l.dataset.navType === "all"));
    }
    openExpandedAsset(item.id, true);
  }

  function closeDetailModal() {
    closeExpandedPanel();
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
    state.page = 1;
    syncPageUrl();
    if (searchInput && searchInput.value !== val) searchInput.value = val;
    if (miniSearchInput && miniSearchInput.value !== val) miniSearchInput.value = val;
    if (mobileMenuSearchInput && mobileMenuSearchInput.value !== val) mobileMenuSearchInput.value = val;
    if (searchClear) searchClear.classList.toggle("visible", val.length > 0);
    if (showSuggest) renderSuggestions(val);
    renderGrid();
  }

  function syncTypeUI(newType) {
    state.type = newType;
    state.page = 1;
    syncPageUrl();
    if (searchSelect) searchSelect.value = newType;
    filterTabs.forEach((b) => b.classList.toggle("active", b.dataset.type === newType));
    navFilterLinks.forEach((l) => l.classList.toggle("active", l.dataset.navType === newType));
    mobileNavLinks.forEach((l) => l.classList.toggle("active", l.dataset.mobileNavType === newType));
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

  function runHeroSearch() {
    if (suggestionsEl) suggestionsEl.classList.remove("open");
    if (searchSelect && state.type !== searchSelect.value) {
      state.type = searchSelect.value;
      filterTabs.forEach((b) => b.classList.toggle("active", b.dataset.type === state.type));
      navFilterLinks.forEach((l) => l.classList.toggle("active", l.dataset.navType === state.type));
      mobileNavLinks.forEach((l) => l.classList.toggle("active", l.dataset.mobileNavType === state.type));
    }
    const val = searchInput ? searchInput.value : state.query;
    // Reset stale category filter if the new search query yields 0 inside that category
    if (val.trim() && state.category !== "all") {
      const catHits = assets.some((a) => (state.type === "all" || a.type === state.type) && a.category === state.category && scoreAssetMatch(a, val) > 0);
      if (!catHits) {
        state.category = "all";
        if (categorySelect) categorySelect.value = "all";
      }
    }
    state.expandedId = null;
    syncSearchInputs(val, false);
    const catEl = document.getElementById("catalog");
    if (catEl) catEl.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  if (searchInput) {
    searchInput.addEventListener("input", () => syncSearchInputs(searchInput.value, true));
    searchInput.addEventListener("focus", () => { if (searchInput.value.trim()) renderSuggestions(searchInput.value); });
    searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        runHeroSearch();
      }
    });
  }
  if (miniSearchInput) {
    miniSearchInput.addEventListener("input", () => syncSearchInputs(miniSearchInput.value, false));
    miniSearchInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        syncSearchInputs(miniSearchInput.value, false);
        const catEl = document.getElementById("catalog");
        if (catEl) catEl.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
  }
  if (searchClear) searchClear.addEventListener("click", () => { syncSearchInputs("", false); if (suggestionsEl) suggestionsEl.classList.remove("open"); searchInput.focus(); });
  if (searchBtn) searchBtn.addEventListener("click", runHeroSearch);
  if (searchSelect) searchSelect.addEventListener("change", () => syncTypeUI(searchSelect.value));
  if (categorySelect) categorySelect.addEventListener("change", () => { state.category = categorySelect.value; state.page = 1; syncPageUrl(); renderGrid(); });
  if (sortSelect) sortSelect.addEventListener("change", () => { state.sort = sortSelect.value; state.page = 1; syncPageUrl(); renderGrid(); });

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
    const typing = document.activeElement && (document.activeElement.tagName === "INPUT" || document.activeElement.tagName === "TEXTAREA");
    if (e.key === "/" && !typing) {
      e.preventDefault();
      searchInput.focus();
    } else if (e.key === "Escape") {
      if (mobileNavMenu && mobileNavMenu.classList.contains("open")) closeMobileMenu();
      else if (legalModal.classList.contains("open")) closeLegalModal();
      else if (savedDrawer.classList.contains("open")) savedDrawer.classList.remove("open");
      else if (state.expandedId) closeExpandedPanel();
      if (suggestionsEl) suggestionsEl.classList.remove("open");
    } else if (!typing && state.expandedId && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
      const filtered = getFilteredAssets();
      const curIdx = filtered.findIndex((a) => a.id === state.expandedId);
      if (curIdx >= 0 && filtered.length > 1) {
        e.preventDefault();
        const nextIdx = e.key === "ArrowRight"
          ? (curIdx + 1) % filtered.length
          : (curIdx - 1 + filtered.length) % filtered.length;
        openExpandedAsset(filtered[nextIdx].id, false);
      }
    }
  });

  // Reposition inline expand panel cleanly on viewport resize if grid column count changes
  function closeMobileMenu() {
    if (!mobileNavMenu) return;
    mobileNavMenu.classList.remove("open");
    if (mobileNavBackdrop) mobileNavBackdrop.classList.remove("open");
    if (mobileMenuBtn) mobileMenuBtn.setAttribute("aria-expanded", "false");
    if (!legalModal.classList.contains("open")) document.body.style.overflow = "";
  }

  function toggleMobileMenu() {
    if (!mobileNavMenu) return;
    const isOpen = mobileNavMenu.classList.toggle("open");
    if (mobileNavBackdrop) mobileNavBackdrop.classList.toggle("open", isOpen);
    if (mobileMenuBtn) mobileMenuBtn.setAttribute("aria-expanded", isOpen ? "true" : "false");
  }

  if (mobileMenuBtn) mobileMenuBtn.addEventListener("click", toggleMobileMenu);
  if (mobileNavBackdrop) mobileNavBackdrop.addEventListener("click", closeMobileMenu);

  mobileNavLinks.forEach((link) => {
    link.addEventListener("click", (e) => {
      e.preventDefault();
      syncTypeUI(link.dataset.mobileNavType || "all");
      closeMobileMenu();
      const catEl = document.getElementById("catalog");
      if (catEl) catEl.scrollIntoView({ behavior: "smooth" });
    });
  });

  document.querySelectorAll("[data-mobile-nav-scroll]").forEach((link) => {
    link.addEventListener("click", (e) => {
      e.preventDefault();
      closeMobileMenu();
      const target = document.getElementById(link.dataset.mobileNavScroll);
      if (target) target.scrollIntoView({ behavior: "smooth" });
    });
  });

  if (mobileMenuSearchInput) {
    mobileMenuSearchInput.addEventListener("input", () => syncSearchInputs(mobileMenuSearchInput.value, false));
    mobileMenuSearchInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        closeMobileMenu();
        const catEl = document.getElementById("catalog");
        if (catEl) catEl.scrollIntoView({ behavior: "smooth" });
      }
    });
  }

  if (mobileSearchBtn) {
    mobileSearchBtn.addEventListener("click", () => {
      closeMobileMenu();
      if (searchInput) {
        window.scrollTo({ top: 0, behavior: "smooth" });
        setTimeout(() => searchInput.focus({ preventScroll: true }), 320);
      }
    });
  }

  let lastGridCols = getGridColumnCount();
  window.addEventListener("resize", () => {
    if (window.innerWidth > 900 && mobileNavMenu && mobileNavMenu.classList.contains("open")) {
      closeMobileMenu();
    }
    const nowCols = getGridColumnCount();
    if (nowCols !== lastGridCols) {
      lastGridCols = nowCols;
      if (state.expandedId) renderGrid(false);
    }
  });

  let wasScrolled = false;
  function syncScrollNavbar() {
    const y = window.scrollY || window.pageYOffset || 0;
    const isNowScrolled = y > 120;
    document.body.classList.toggle("scrolled", isNowScrolled);
    if (wasScrolled && !isNowScrolled) {
      const nav = document.querySelector(".navbar");
      if (nav) {
        // Force a clean compositor repaint when transitioning from frosted scrolled bar back to hero top
        nav.style.transform = "translate3d(0,0,0)";
      }
    }
    wasScrolled = isNowScrolled;
  }
  window.addEventListener("scroll", syncScrollNavbar, { passive: true });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) syncScrollNavbar();
  });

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
    let targetId = "";
    if (hash.startsWith("#asset=")) {
      targetId = decodeURIComponent(hash.replace("#asset=", ""));
    } else {
      const qAsset = new URLSearchParams(window.location.search || "").get("asset");
      if (qAsset) targetId = qAsset.trim();
    }
    if (targetId) {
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

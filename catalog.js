/**
 * WORKFLOWORA STOCK — ASSET CATALOG & SITE SETTINGS
 * =================================================
 * Notun asset add korar niyom:
 * 1. Watermarked preview file gulo GitHub er `media/` folder e upload koro.
 * 2. Polar.sh e clean original file diye product + Checkout Link banao.
 * 3. Niche `STOCK_ASSETS` array er vitor ekta notun object copy-paste kore save dao!
 */

window.SITE_CONFIG = {
  web3formsKey: "951c0bb5-b8d5-49a7-a28f-7bbc017b3b32",
  brandName: "Workflowora Stock",
  tagline: "Curated 4K Motion Loops & High-Res AI Visuals",
  mainSiteUrl: "https://www.workflowora.com",
  supportEmail: "stock@workflowora.com", // <-- Tomar real support email bosao
  currencySymbol: "$",
  polarTheme: "dark" // "dark" or "light"
};

window.STOCK_ASSETS = [
  {
    id: "wf-vid-001",
    title: "Renewable Energy Heat Pump — 4K Motion Graphic Loop",
    type: "video", // "video" | "image" | "bundle"
    category: "Technology & Energy",
    price: 19, // <-- Polar.sh e tumi jei price set korecho seta ekhane bosao
    badge: "4K MOTION",
    resolution: "3840 × 2160 (4K UHD)",
    format: "MP4 / MOV (Clean, No Watermark)",
    fps: "60 FPS • Seamless Loop",
    license: "Royalty-Free Commercial License",
    description:
      "Clean isometric 3D-style animation illustrating an underground geothermal heat pump system supplying renewable heating and cooling to a modern home. Ideal for explainer videos, sustainability presentations, YouTube documentaries, and client commercials.",
    // Primary path (exact Colab filename) + short fallback path (if renamed)
    thumbnail:
      "media/Isometric animation of geothermal heat pump system under house showing renewable energy_THUMBNAIL.jpg",
    thumbnailFallback: "media/geothermal-heat-pump_THUMBNAIL.jpg",
    previewVideo:
      "media/Isometric animation of geothermal heat pump system under house showing renewable energy_PREVIEW.mp4",
    previewVideoFallback: "media/geothermal-heat-pump_PREVIEW.mp4",
    polarCheckoutUrl:
      "https://buy.polar.sh/polar_cl_1iLGgiZUX2IEhKs1TlOserHnvhfQM58iJiCZL2SF08t",
    tags: [
      "geothermal",
      "heat pump",
      "renewable energy",
      "isometric",
      "green energy",
      "sustainability",
      "4k animation",
      "infographic",
      "architecture",
      "motion loop"
    ],
    featured: true,
    addedDate: "2026-12-13"
  }

  /* =====================================================================
   * NOTUN ASSET ADD KORAR TEMPLATE (Comment muche copy-paste koro):
   * =====================================================================
  ,{
    id: "wf-img-002",
    title: "Minimalist Architectural Workspace — 8K AI Stock Image",
    type: "image", // "video" | "image" | "bundle"
    category: "Business & Workspace",
    price: 9,
    badge: "HIGH-RES AI",
    resolution: "6000 × 4000 px (300 DPI)",
    format: "JPG / PNG (Clean, No Watermark)",
    fps: "Still Image",
    license: "Royalty-Free Commercial License",
    description:
      "Ultra-sharp architectural desk scene crafted for SaaS hero banners, blog headers, and editorial campaigns.",
    thumbnail: "media/your-image_PREVIEW.jpg",
    previewVideo: "",
    polarCheckoutUrl: "https://buy.polar.sh/YOUR_CHECKOUT_LINK_HERE",
    tags: ["workspace", "minimalist", "saas", "background", "ai image"],
    featured: false,
    addedDate: "2026-12-14"
  }
  */
];

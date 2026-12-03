// Configuration & Constants
const API_BASE_URL = window.MenuGo_CONFIG
  ? window.MenuGo_CONFIG.API_URL
  : "/api";
const NO_IMAGE_LABEL = "Aucune image disponible";
const ORDER_DELETE_ICON_SRC = "../../assets/images/icone/supprimer.webp";

// DOM Elements
const categoriesEl = document.getElementById("categories");
const productsEl = document.getElementById("products");
const appEl = document.querySelector(".app");
const menuSkeletonEl = document.getElementById("menu-skeleton");
const menuErrorEl = document.getElementById("menu-error");
const menuErrorIconEl = document.getElementById("menu-error-icon");
const menuErrorTitleEl = document.getElementById("menu-error-title");
const menuErrorMessageEl = document.getElementById("menu-error-message");
const menuErrorRetryEl = document.getElementById("menu-error-retry");
const whatsappEl = document.getElementById("whatsapp");
const bottomNavEl = document.querySelector(".bottom-nav");
const homeNavEl = document.getElementById("home-nav");
const cartNavEl = document.getElementById("cart-nav");
const cartBadgeEl = document.getElementById("cart-badge");
const favoritesNavEl = document.getElementById("favorites-nav");
const cartToastEl = document.getElementById("cart-toast");
const cartToastMsgEl = document.getElementById("cart-toast-msg");
const productDetailEl = document.getElementById("product-detail");
const productDetailScrollEl = document.querySelector(".product-detail__scroll");
const detailBackEl = document.getElementById("detail-back");
const detailImageEl = document.getElementById("detail-image");
const detailImagePlaceholderEl = document.getElementById(
  "detail-image-placeholder",
);
const detailMediaEl = document.querySelector(".detail-media");
const detailTitleEl = document.getElementById("detail-title");
const detailPriceEl = document.getElementById("detail-price");
const detailDescriptionEl = document.getElementById("detail-description");
const detailSizeGroupEl = document.getElementById("detail-size-group");
const sizeOptionsEl = document.getElementById("size-options");
const similarProductsEl = document.getElementById("similar-products");
const similarSeeAllEl = document.getElementById("similar-see-all");
const quantityMinusEl = document.getElementById("quantity-minus");
const quantityPlusEl = document.getElementById("quantity-plus");
const quantityValueEl = document.getElementById("quantity-value");
const detailAddEl = document.getElementById("detail-add");
const detailOrderEl = document.getElementById("detail-order");
const orderPageEl = document.getElementById("order-page");
const orderBackEl = document.getElementById("order-back");
const orderListEl = document.getElementById("order-list");
const orderTotalEl = document.getElementById("order-total");
const orderSubmitEl = document.getElementById("order-submit");

// State
let categories = [{ id: "all", name: "Tout" }];
let products = [];
let whatsappNumber = null;
let activeCategory = "all";
let selectedProduct = null;
let selectedVariant = null;
let quantity = 1;
let orderItems = [];
let toastTimeout = null;
let orderPreviousView = "menu";
let favoriteIds = loadFavoriteIds();
let detailEnterTimer = null;
let menuEnterPlayed = false;
let menuEnterTimer = null;
let savedMenuScrollY = 0;
let menuLoading = false;
let menuUiBound = false;
let loadedRestaurantId = null;

// String & Sanitization Helpers
function getTrimmedDescription(value) {
  return value == null ? "" : String(value).trim();
}

function hasVisibleDescription(value) {
  return getTrimmedDescription(value).length > 0;
}

function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function normalizeWhatsapp(value) {
  if (!value || typeof value !== "string") {
    return whatsappNumber;
  }
  // Format international exigé par wa.me : un numéro malien enregistré sans
  // indicatif (8 chiffres) ouvrait un numéro invalide. Voir whatsapp-number.js.
  if (window.AfricaMenuWhatsApp) {
    return window.AfricaMenuWhatsApp.toInternationalDigits(value) || whatsappNumber;
  }
  let digits = value.trim().replace(/[^\d]/g, "").replace(/^00/, "");
  if (digits.length === 8) {
    digits = "223" + digits;
  }
  return digits || whatsappNumber;
}

function openExternalUrl(url) {
  const link = document.createElement("a");
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

function normalizeImageUrl(imageUrl, fallbackUrl = "") {
  if (!imageUrl || typeof imageUrl !== "string") {
    return fallbackUrl;
  }

  const uploadsBase = window.MenuGo_CONFIG?.UPLOADS_URL || "/uploads";
  const base = String(uploadsBase || "/uploads").replace(/\/+$/, "");
  const raw = imageUrl.trim();

  if (!raw || /^(javascript|data|vbscript):/i.test(raw)) {
    return fallbackUrl;
  }

  if (window.MenuGo_DomSafe?.sanitizeImageSrc) {
    const safe = window.MenuGo_DomSafe.sanitizeImageSrc(raw, base);
    return safe || fallbackUrl;
  }

  return fallbackUrl;
}

const MENU_IMAGE_VARIANTS = [128, 400, 800];

function extractUploadPath(uploadUrl) {
  if (!uploadUrl || typeof uploadUrl !== "string") {
    return "";
  }
  const raw = uploadUrl.trim().split("?")[0];
  const idx = raw.indexOf("/uploads/");
  if (idx === -1) {
    return "";
  }
  return raw.slice(idx);
}

function buildVariantUploadPath(uploadUrl, width) {
  const uploadPath = extractUploadPath(uploadUrl);
  if (!uploadPath || !/\.webp$/i.test(uploadPath) || /-\d+w\.webp$/i.test(uploadPath)) {
    return "";
  }
  return uploadPath.replace(/\.webp$/i, `-${width}w.webp`);
}

function buildResponsiveImageAttrs(uploadUrl, options = {}) {
  const fullSrc = normalizeImageUrl(uploadUrl, "");
  if (!fullSrc) {
    return { src: "", srcset: "", sizes: "" };
  }

  const sizes = options.sizes || "(max-width: 430px) 48vw, 195px";
  const primaryWidth = options.primaryWidth || 400;
  const maxVariant = options.maxVariant || 800;
  const srcsetParts = [];

  MENU_IMAGE_VARIANTS.forEach((width) => {
    if (width > maxVariant) return;
    const variantPath = buildVariantUploadPath(uploadUrl, width);
    const variantSrc = normalizeImageUrl(variantPath, "");
    if (variantSrc) {
      srcsetParts.push(`${variantSrc} ${width}w`);
    }
  });

  srcsetParts.push(`${fullSrc} 1200w`);

  const preferredWidth = options.preferredSrcWidth || primaryWidth;
  const preferredPath = buildVariantUploadPath(uploadUrl, preferredWidth);
  const preferredSrc = normalizeImageUrl(preferredPath, "");

  return {
    src: preferredSrc || fullSrc,
    srcset: srcsetParts.join(", "),
    sizes,
  };
}

function buildResponsiveImgHtml(className, uploadUrl, alt, options = {}) {
  const attrs = buildResponsiveImageAttrs(uploadUrl, options);
  if (!attrs.src) {
    return "";
  }

  const loadingAttr = options.fetchpriority
    ? 'fetchpriority="high"'
    : `loading="${options.loading || "lazy"}"`;
  const srcsetAttr = attrs.srcset
    ? ` srcset="${escapeHtml(attrs.srcset)}" sizes="${escapeHtml(attrs.sizes)}"`
    : "";

  return `<img class="${className}" src="${escapeHtml(attrs.src)}"${srcsetAttr} alt="${alt}" ${loadingAttr} decoding="async" onerror="if(this.dataset.fallback){this.src=this.dataset.fallback;this.removeAttribute('srcset');this.removeAttribute('sizes');this.onerror=null;}" data-fallback="${escapeHtml(normalizeImageUrl(uploadUrl, ""))}" />`;
}

function applyResponsiveImageToElement(imgEl, uploadUrl, options = {}) {
  if (!imgEl) return;
  const attrs = buildResponsiveImageAttrs(uploadUrl, options);
  if (!attrs.src) return;

  const fallbackSrc = normalizeImageUrl(uploadUrl, "");
  imgEl.src = attrs.src;
  if (fallbackSrc && fallbackSrc !== attrs.src) {
    imgEl.dataset.fallback = fallbackSrc;
    imgEl.onerror = function onVariantImageError() {
      if (this.dataset.fallback) {
        this.src = this.dataset.fallback;
        this.removeAttribute("srcset");
        this.removeAttribute("sizes");
        this.onerror = null;
      }
    };
  }
  if (attrs.srcset) {
    imgEl.srcset = attrs.srcset;
    imgEl.sizes = attrs.sizes;
  } else {
    imgEl.removeAttribute("srcset");
    imgEl.removeAttribute("sizes");
  }
}

// Formatting Helpers
function formatQuantity(value) {
  return String(value).padStart(2, "0");
}

function parsePrice(price) {
  if (typeof price === "number") {
    return Number.isFinite(price) ? price : 0;
  }
  const numericValue = Number(price);
  if (Number.isFinite(numericValue)) {
    return numericValue;
  }
  const normalized = String(price || "")
    .replace(/[^\d,.-]/g, "")
    .replace(/[\s\u00a0\u202f\u2009]/g, "")
    .replace(",", ".");
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

function getOrderLineTotal(item) {
  return parsePrice(item?.price) * (Number(item?.quantity) || 0);
}

function formatPrice(value) {
  return `${value.toLocaleString("fr-FR")} CFA`;
}

function formatApiPrice(price) {
  const value = Number(price);
  return Number.isFinite(value)
    ? `${Math.round(value).toLocaleString("fr-FR")} CFA`
    : "0 CFA";
}

// Scroll Management
function getMenuScrollY() {
  return (
    window.pageYOffset ||
    document.documentElement.scrollTop ||
    document.body.scrollTop ||
    0
  );
}

function saveMenuScrollPosition() {
  savedMenuScrollY = getMenuScrollY();
}

function restoreMenuScrollPosition() {
  const y = savedMenuScrollY;
  requestAnimationFrame(() => {
    try {
      window.scrollTo({ top: y, left: 0, behavior: "instant" });
    } catch {
      window.scrollTo(0, y);
    }
  });
}

// Favorites State
function loadFavoriteIds() {
  try {
    return JSON.parse(localStorage.getItem("MenuGo_favorites")) || [];
  } catch {
    return [];
  }
}

function saveFavoriteIds() {
  localStorage.setItem("MenuGo_favorites", JSON.stringify(favoriteIds));
}

function isFavorite(productId) {
  return favoriteIds.includes(productId);
}

function getFavoriteIconClass(productId) {
  return isFavorite(productId) ? "fa-solid" : "fa-regular";
}

function updateFavoriteButton(button, productId) {
  const icon = button.querySelector("i");
  const favorite = isFavorite(productId);

  button.classList.toggle("is-favorite", favorite);
  button.setAttribute("aria-pressed", String(favorite));
  if (icon) {
    icon.className = `${getFavoriteIconClass(productId)} fa-heart`;
  }
}

function toggleFavorite(productId, button) {
  if (isFavorite(productId)) {
    favoriteIds = favoriteIds.filter((id) => id !== productId);
  } else {
    favoriteIds.push(productId);
  }

  saveFavoriteIds();
  updateFavoriteButton(button, productId);
  button.classList.remove("is-bouncing");
  void button.offsetWidth;
  button.classList.add("is-bouncing");
}

// Navigation & Theme
function setActiveNav(activeItem) {
  [homeNavEl, favoritesNavEl, cartNavEl].forEach((item) => {
    if (!item) return;
    const isActive = item === activeItem;
    item.classList.toggle("active", isActive);
    if (isActive) {
      item.setAttribute("aria-current", "page");
    } else {
      item.removeAttribute("aria-current");
    }
  });
}

function isValidThemeColor(value) {
  return typeof value === "string" && /^#[0-9A-Fa-f]{6}$/.test(value.trim());
}

function hexToRgb(hexColor) {
  const normalized = hexColor.replace("#", "");
  return {
    r: parseInt(normalized.slice(0, 2), 16),
    g: parseInt(normalized.slice(2, 4), 16),
    b: parseInt(normalized.slice(4, 6), 16),
  };
}

function applyThemeColor(value) {
  if (!isValidThemeColor(value)) return;

  const color = value.trim();
  const { r, g, b } = hexToRgb(color);
  const rootStyle = document.documentElement.style;

  rootStyle.setProperty("--primary", color);
  rootStyle.setProperty("--primary-soft", `${color}1f`);
  rootStyle.setProperty("--primary-shadow", `rgba(${r}, ${g}, ${b}, 0.28)`);
}

// Meta & SEO Updates
function setMetaTag(name, content) {
  if (!name) return;
  let meta = document.head.querySelector(`meta[name="${name}"]`);
  if (!meta) {
    meta = document.createElement("meta");
    meta.setAttribute("name", name);
    document.head.appendChild(meta);
  }
  meta.setAttribute("content", content || "");
}

function setMetaProperty(property, content) {
  if (!property) return;
  let meta = document.head.querySelector(`meta[property="${property}"]`);
  if (!meta) {
    meta = document.createElement("meta");
    meta.setAttribute("property", property);
    document.head.appendChild(meta);
  }
  meta.setAttribute("content", content || "");
}

function setLinkCanonical(url) {
  let link = document.head.querySelector('link[rel="canonical"]');
  if (!link) {
    link = document.createElement("link");
    link.setAttribute("rel", "canonical");
    document.head.appendChild(link);
  }
  link.setAttribute("href", url || window.location.href);
}

function hashIdentityString(value) {
  const raw = String(value || "");
  let hash = 0;
  for (let i = 0; i < raw.length; i += 1) {
    hash = (hash << 5) - hash + raw.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash).toString(36);
}

function getPwaRestaurantKey(restaurant) {
  if (!restaurant) {
    return null;
  }
  if (restaurant.slug) {
    return String(restaurant.slug).trim();
  }
  if (restaurant.id != null) {
    return String(restaurant.id);
  }
  return null;
}

function getPwaIdentityVersion(restaurant) {
  return hashIdentityString(
    [
      restaurant?.id,
      restaurant?.logo_url || "",
      restaurant?.name || "",
      restaurant?.theme_color || "",
    ].join("|"),
  );
}

function setOrCreateHeadLink(rel, attrs) {
  const selectorParts = [`link[rel="${rel}"]`];
  if (attrs.id) {
    selectorParts[0] = `#${attrs.id}`;
  } else if (attrs.sizes) {
    selectorParts.push(`[sizes="${attrs.sizes}"]`);
  }
  let link = document.head.querySelector(selectorParts.join(""));
  if (!link) {
    link = document.createElement("link");
    link.rel = rel;
    document.head.appendChild(link);
  }
  Object.keys(attrs).forEach((key) => {
    if (key === "href") {
      link.setAttribute("href", attrs.href);
    } else if (key === "type") {
      link.type = attrs.type;
    } else if (key === "sizes") {
      link.sizes = attrs.sizes;
    } else if (key === "id") {
      link.id = attrs.id;
    }
  });
  link.setAttribute("data-restaurant-pwa", "1");
  return link;
}

function updatePwaIdentity(restaurant) {
  if (!restaurant) {
    return;
  }

  const restaurantKey = getPwaRestaurantKey(restaurant);
  if (!restaurantKey) {
    return;
  }

  const version = getPwaIdentityVersion(restaurant);
  const apiBase = String(window.MenuGo_CONFIG?.API_URL || "/api").replace(
    /\/$/,
    "",
  );
  const iconBase = `${apiBase}/menu/${encodeURIComponent(restaurantKey)}/icons`;
  const manifestUrl = `${apiBase}/menu/${encodeURIComponent(restaurantKey)}/manifest.webmanifest?v=${version}`;

  setOrCreateHeadLink("manifest", {
    id: "pwa-manifest",
    href: manifestUrl,
  });

  setOrCreateHeadLink("icon", {
    id: "pwa-favicon",
    href: `${iconBase}/32.png?v=${version}`,
    type: "image/png",
    sizes: "32x32",
  });

  setOrCreateHeadLink("apple-touch-icon", {
    id: "pwa-apple-touch-icon",
    href: `${iconBase}/180.png?v=${version}`,
    sizes: "180x180",
  });

  const themeColor = isValidThemeColor(restaurant.theme_color)
    ? restaurant.theme_color.trim()
    : "#ffffff";
  setMetaTag("theme-color", themeColor);
}

function updateSeoTags(restaurant) {
  const restaurantName = restaurant?.name || "AfricaMenu";
  const description = getTrimmedDescription(
    restaurant?.description ||
      "Découvrez le menu de ce restaurant sur AfricaMenu.",
  );
  const currentUrl = `${window.location.origin}${window.location.pathname}`;

  document.title = `${restaurantName} | AfricaMenu`;
  setMetaTag("description", description);
  setMetaProperty("og:title", `${restaurantName} | AfricaMenu`);
  setMetaProperty("og:description", description);
  setMetaProperty("og:url", currentUrl);
  setMetaProperty("og:type", "website");
  setMetaProperty("twitter:card", "summary_large_image");
  setLinkCanonical(currentUrl);

  if (restaurant?.banner_url) {
    const imageUrl = normalizeImageUrl(
      String(restaurant.banner_url).trim(),
      "",
    );
    if (imageUrl) {
      setMetaProperty("og:image", imageUrl);
    }
  }

  updatePwaIdentity(restaurant);
}

// Cart Storage & State Syncing
function getRestaurantIdFromUrl() {
  const searchParams = new URLSearchParams(window.location.search);
  const idFromUrl = searchParams.get("id");
  if (idFromUrl) return idFromUrl;

  const path = String(window.location.pathname || "").trim();
  if (path.length) {
    const segments = path.split("/").filter(Boolean);
    if (
      segments.length >= 2 &&
      (segments[0] === "menu" || segments[0] === "restaurant")
    ) {
      return decodeURIComponent(segments[1]);
    }
    if (segments.length === 1 && segments[0] !== "mon-menu.html") {
      return decodeURIComponent(segments[0]);
    }
  }

  try {
    const storedRestaurant = JSON.parse(
      localStorage.getItem("MenuGo_restaurant") || "null",
    );
    return storedRestaurant?.id ? String(storedRestaurant.id) : null;
  } catch {
    return null;
  }
}

function getCartStorageKey() {
  const restaurantId = loadedRestaurantId || getRestaurantIdFromUrl();
  return restaurantId ? `MenuGo_cart_${restaurantId}` : null;
}

function isPublicMenuPath(pathname) {
  const path = String(pathname || "").replace(/\/+$/, "") || "/";
  const segments = path.split("/").filter(Boolean);

  if (!segments.length) {
    return false;
  }

  if (segments[0] === "menu" || segments[0] === "restaurant") {
    return segments.length >= 2;
  }

  if (segments[0] === "frontend" && segments[2] === "mon-menu.html") {
    return true;
  }

  return segments.length === 1 && segments[0] !== "index.html";
}

function canonicalizePublicMenuUrl(restaurant) {
  const pub = window.MenuGo_PublicMenuUrl;
  if (!pub || !restaurant) {
    return;
  }

  const canonicalPath = pub.buildPublicMenuPath(restaurant);
  if (!canonicalPath || !isPublicMenuPath(window.location.pathname)) {
    return;
  }

  const currentPath =
    String(window.location.pathname || "").replace(/\/+$/, "") || "/";
  if (currentPath === canonicalPath) {
    return;
  }

  const nextUrl =
    canonicalPath + window.location.search + window.location.hash;
  window.history.replaceState(null, "", nextUrl);
}

function getCartTotalItems() {
  return orderItems.reduce(
    (total, item) => total + (Number(item.quantity) || 0),
    0,
  );
}

function saveCartToStorage() {
  const storageKey = getCartStorageKey();
  if (!storageKey) return;

  try {
    if (!orderItems.length) {
      localStorage.removeItem(storageKey);
      return;
    }

    const payload = orderItems.map((item) => ({
      key: item.key,
      label: item.label,
      price: item.price,
      quantity: item.quantity,
      productId: item.product ? item.product.id : null,
    }));

    localStorage.setItem(storageKey, JSON.stringify(payload));
  } catch {
    /* ignore quota / private mode */
  }
}

function restoreCartFromStorage() {
  const storageKey = getCartStorageKey();
  if (!storageKey || !products.length) return;

  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return;

    const stored = JSON.parse(raw);
    if (!Array.isArray(stored)) return;

    orderItems = stored
      .map((entry) => {
        if (!entry || !entry.key) return null;

        const product = products.find(
          (item) =>
            item.id === entry.productId ||
            String(item.id) === String(entry.productId),
        );
        if (!product) return null;

        return {
          key: entry.key,
          label: entry.label || product.name,
          price: entry.price || product.price,
          quantity: Math.max(0, Number(entry.quantity) || 0),
          product,
        };
      })
      .filter((item) => item && item.quantity > 0);
  } catch {
    orderItems = [];
  }
}

function animateCartBadge() {
  if (!cartBadgeEl) return;
  cartBadgeEl.classList.remove("cart-badge--pop");
  void cartBadgeEl.offsetWidth;
  cartBadgeEl.classList.add("cart-badge--pop");
}

function updateCartBadge(options) {
  if (!cartBadgeEl) return;

  const count = getCartTotalItems();
  const shouldAnimate = Boolean(options?.animate);
  const badgeText = count > 99 ? "99+" : String(count);

  if (count <= 0) {
    cartBadgeEl.hidden = true;
    cartBadgeEl.textContent = "0";
    cartNavEl?.setAttribute("aria-label", "Panier");
    return;
  }

  cartBadgeEl.hidden = false;
  cartBadgeEl.textContent = badgeText;
  cartNavEl?.setAttribute(
    "aria-label",
    `Panier, ${count} article${count > 1 ? "s" : ""}`,
  );

  if (shouldAnimate) {
    animateCartBadge();
  }
}

function syncCartState(options) {
  saveCartToStorage();
  updateCartBadge(options);
}

// Media & Product Helpers
function productHasImage(product) {
  return Boolean(
    product && product.image && String(product.image).trim().length > 0,
  );
}

function getDetailImageUrl(product, variant) {
  if (variant?.image && String(variant.image).trim()) {
    return String(variant.image).trim();
  }
  if (productHasImage(product)) {
    return product.detailImage || product.image;
  }
  return "";
}

function markDetailMediaReady(isReady) {
  detailMediaEl?.classList.toggle("is-ready", isReady);
}

function resetDetailMedia() {
  detailMediaEl?.classList.remove("is-ready");
}

function updateDetailMedia(product, variant) {
  if (!detailImageEl || !detailImagePlaceholderEl) return;

  window.DEBUG_IMAGE_TRACE = window.DEBUG_IMAGE_TRACE || [];
  const traceEntry = {
    timestamp: Date.now(),
    stack: new Error().stack,
    productId: product?.id,
    productName: product?.name,
    productImage: product?.image,
    variantId: variant?.id,
    variantImage: variant?.image,
    imageUrl: getDetailImageUrl(product, variant),
    before: {
      src: detailImageEl.getAttribute("src"),
      hidden: detailImageEl.hidden,
      display: window.getComputedStyle(detailImageEl).display,
    },
  };

  resetDetailMedia();

  const imageUrl = getDetailImageUrl(product, variant);
  const altText = variant
    ? `${product.name} - ${variant.name}`
    : product.alt || product.name;

  if (imageUrl) {
    detailImageEl.hidden = false;

    detailImageEl.onload = () => {
      if (!productDetailEl.hidden) {
        markDetailMediaReady(true);
      }
    };
    detailImageEl.onerror = () => resetDetailMedia();

    applyResponsiveImageToElement(detailImageEl, imageUrl, {
      sizes: "(max-width: 430px) 100vw, 430px",
      primaryWidth: 800,
      maxVariant: 800,
    });

    detailImageEl.alt = altText;
    detailImagePlaceholderEl.hidden = true;

    if (
      !productDetailEl.hidden &&
      detailImageEl.complete &&
      detailImageEl.naturalWidth
    ) {
      markDetailMediaReady(true);
    }
  } else {
    detailImageEl.onload = null;
    detailImageEl.onerror = null;

    detailImageEl.hidden = true;

    detailImageEl.removeAttribute("src");

    detailImageEl.alt = "";
    detailImagePlaceholderEl.hidden = false;
    markDetailMediaReady(true);
  }

  traceEntry.after = {
    src: detailImageEl.getAttribute("src"),
    hidden: detailImageEl.hidden,
    display: window.getComputedStyle(detailImageEl).display,
  };
  window.DEBUG_IMAGE_TRACE.push(traceEntry);
}

// Restaurant API Application
function applyRestaurantData(restaurant) {
  const heroBannerFrame = document.getElementById("hero-banner-frame");
  const heroCoverEl = document.getElementById("hero-cover");
  const restaurantNameEl = document.getElementById("restaurant-name");
  const restaurantDescriptionEl = document.getElementById(
    "restaurant-description",
  );
  const restaurantLogoEl = document.getElementById("restaurant-logo");
  const restaurantLogoWrap = document.getElementById("restaurant-logo-wrap");

  if (!restaurant) return;

  if (restaurant.id != null) {
    loadedRestaurantId = String(restaurant.id);
  }

  if (restaurant.name && restaurantNameEl) {
    restaurantNameEl.textContent = restaurant.name;
    updateSeoTags(restaurant);
  }

  if (restaurantDescriptionEl) {
    const desc = getTrimmedDescription(restaurant.description);
    if (desc) {
      restaurantDescriptionEl.textContent = desc;
      restaurantDescriptionEl.removeAttribute("hidden");
    } else {
      restaurantDescriptionEl.textContent = "";
      restaurantDescriptionEl.hidden = true;
    }
  }

  if (heroCoverEl && heroBannerFrame) {
    const bUrl = restaurant.banner_url
      ? String(restaurant.banner_url).trim()
      : "";
    if (bUrl) {
      heroCoverEl.hidden = false;
      applyResponsiveImageToElement(heroCoverEl, bUrl, {
        sizes: "430px",
        primaryWidth: 400,
        preferredSrcWidth: 400,
        maxVariant: 800,
      });
      heroCoverEl.alt = `Bannière ${restaurant.name || "du restaurant"}`;
      heroBannerFrame.classList.remove("is-empty");
    } else {
      heroCoverEl.hidden = true;
      heroCoverEl.removeAttribute("src");
      heroCoverEl.alt = "";
      heroBannerFrame.classList.add("is-empty");
    }
  }

  if (restaurantLogoEl && restaurantLogoWrap) {
    const logoUrl = restaurant.logo_url
      ? String(restaurant.logo_url).trim()
      : "";
    if (logoUrl) {
      restaurantLogoEl.hidden = false;
      applyResponsiveImageToElement(restaurantLogoEl, logoUrl, {
        sizes: "86px",
        primaryWidth: 128,
        maxVariant: 128,
      });
      restaurantLogoEl.alt = `Logo ${restaurant.name || "du restaurant"}`;
      restaurantLogoWrap.classList.remove("is-empty");
    } else {
      restaurantLogoEl.hidden = true;
      restaurantLogoEl.removeAttribute("src");
      restaurantLogoEl.alt = "";
      restaurantLogoWrap.classList.add("is-empty");
    }
  }

  applyThemeColor(restaurant.theme_color);

  whatsappNumber = normalizeWhatsapp(restaurant.whatsapp);
  if (whatsappEl) {
    if (whatsappNumber) {
      whatsappEl.href = `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(
        "Bonjour, je souhaite commander",
      )}`;
      whatsappEl.setAttribute("aria-label", "Commander sur WhatsApp");
      // Note: Visibility is managed by show/hide detail/order functions
      // but we ensure it's not hidden by the 'hidden' attribute from HTML once data is here.
      whatsappEl.hidden = false;
    } else {
      whatsappEl.hidden = true;
      whatsappEl.removeAttribute("href");
    }
  }

  // Update other WhatsApp related buttons
  if (detailOrderEl) {
    detailOrderEl.hidden = !whatsappNumber;
  }
  if (orderSubmitEl) {
    orderSubmitEl.hidden = !whatsappNumber;
  }
}

function mapPublicMenuData(data) {
  const apiCategories = Array.isArray(data.categories) ? data.categories : [];

  categories = [{ id: "all", name: "Tout" }].concat(
    apiCategories.map((category) => ({
      id: String(category.id),
      name: category.name,
    })),
  );

  products = apiCategories.flatMap((category) => {
    const categoryProducts = Array.isArray(category.products)
      ? category.products
      : [];

    return categoryProducts.map((product) => {
      const rawImage = product.image ? String(product.image).trim() : "";
      const image = rawImage ? normalizeImageUrl(rawImage, "") : "";

      return {
        id: product.id,
        categoryId: String(category.id),
        name: product.name,
        meta: getTrimmedDescription(product.description),
        price: formatApiPrice(product.price),
        imageRaw: rawImage,
        image,
        detailImage: image,
        alt: product.name,
        hasSizes:
          product.has_sizes === true ||
          product.has_sizes === 1 ||
          product.has_sizes === "1",
        variants: Array.isArray(product.variants) ? product.variants : [],
      };
    });
  });
}

function createMenuLoadError(kind, status, message) {
  const err = new Error(message);
  err.menuLoadKind = kind;
  err.menuLoadStatus = status;
  return err;
}

function resolveMenuErrorPresentation(error) {
  const kind =
    error && error.menuLoadKind ? error.menuLoadKind : "unavailable";
  const message =
    error && error.message
      ? error.message
      : "Impossible de charger le menu pour le moment.";

  const presets = {
    missing_id: { title: "Lien incomplet", icon: "fa-link-slash" },
    not_found: { title: "Menu introuvable", icon: "fa-store-slash" },
    suspended: { title: "Menu indisponible", icon: "fa-ban" },
    maintenance: { title: "Maintenance", icon: "fa-screwdriver-wrench" },
    network: { title: "Hors connexion", icon: "fa-wifi" },
    server: { title: "Service indisponible", icon: "fa-server" },
    invalid_response: {
      title: "Erreur de chargement",
      icon: "fa-circle-exclamation",
    },
    unavailable: {
      title: "Erreur de chargement",
      icon: "fa-circle-exclamation",
    },
  };

  const preset = presets[kind] || presets.unavailable;
  return {
    title: preset.title,
    message: message,
    icon: preset.icon,
  };
}

async function loadPublicMenu() {
  const restaurantId = getRestaurantIdFromUrl();
  if (!restaurantId) {
    throw createMenuLoadError(
      "missing_id",
      null,
      "Ce lien ne contient pas de restaurant. Scannez le QR code du restaurant ou vérifiez l’adresse.",
    );
  }

  const apiUrl = window.MenuGo_CONFIG?.API_URL || "/api";
  let response = null;
  let body =
    window.__MENU_BOOTSTRAP__ && window.__MENU_BOOTSTRAP__.restaurant
      ? window.__MENU_BOOTSTRAP__
      : null;

  if (!body && window.__MENU_BOOTSTRAP_PROMISE__) {
    try {
      body = await window.__MENU_BOOTSTRAP_PROMISE__;
    } catch (bootstrapError) {
      body = null;
    }
  }

  if (!body) {
    try {
      response = await fetch(
        `${apiUrl}/menu/${encodeURIComponent(restaurantId)}`,
      );
    } catch (fetchError) {
      throw createMenuLoadError(
        "network",
        null,
        "Connexion impossible. Vérifiez votre réseau mobile ou Wi‑Fi, puis réessayez.",
      );
    }
  }

  const contentType = response ? response.headers.get("content-type") || "" : "application/json";

  if (!body && contentType.includes("application/json")) {
    try {
      body = await response.json();
    } catch (parseError) {
      body = null;
    }
  }

  if (response && !response.ok) {
    const serverMessage =
      body && body.message ? String(body.message).trim() : "";

    if (response.status === 404) {
      throw createMenuLoadError(
        "not_found",
        404,
        serverMessage || "Ce menu n’existe pas ou n’est plus disponible.",
      );
    }

    if (response.status === 403) {
      throw createMenuLoadError(
        "suspended",
        403,
        serverMessage || "Ce menu est temporairement indisponible.",
      );
    }

    if (response.status === 503 && body && body.maintenance) {
      throw createMenuLoadError(
        "maintenance",
        503,
        serverMessage ||
          "La plateforme est en maintenance. Réessayez dans quelques minutes.",
      );
    }

    if (response.status >= 500) {
      throw createMenuLoadError(
        "server",
        response.status,
        serverMessage ||
          "Le service est momentanément indisponible. Réessayez bientôt.",
      );
    }

    throw createMenuLoadError(
      "unavailable",
      response.status,
      serverMessage || "Impossible d’afficher ce menu pour le moment.",
    );
  }

  if (!body || !body.restaurant) {
    throw createMenuLoadError(
      "invalid_response",
      null,
      "Réponse serveur invalide. Réessayez ou contactez le restaurant.",
    );
  }

  window.__MENU_BOOTSTRAP__ = null;
  window.__MENU_BOOTSTRAP_PROMISE__ = null;

  canonicalizePublicMenuUrl(body.restaurant);
  applyRestaurantData(body.restaurant);
  mapPublicMenuData(body);
}

function initMenuAnalyticsDeferred() {
  const host = (window.location.hostname || "").toLowerCase();
  if (
    window.__AFRICA_ANALYTICS_LOADED ||
    host === "localhost" ||
    host === "127.0.0.1" ||
    host.endsWith(".local") ||
    host.indexOf("192.168.") === 0
  ) {
    return;
  }

  window.__AFRICA_ANALYTICS_LOADED = true;
  window.dataLayer = window.dataLayer || [];

  function gtag() {
    window.dataLayer.push(arguments);
  }

  window.gtag = gtag;
  gtag("js", new Date());
  gtag("config", "G-N40SHP116G");

  const script = document.createElement("script");
  script.async = true;
  script.src = "https://www.googletagmanager.com/gtag/js?id=G-N40SHP116G";
  script.onerror = () => {
    window.__AFRICA_ANALYTICS_LOADED = false;
  };
  document.head.appendChild(script);
}

function loadFontAwesomeDeferred() {
  if (window.__MENU_FA_LOADED) return;
  window.__MENU_FA_LOADED = true;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href =
    "https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css";
  link.referrerPolicy = "no-referrer";
  link.media = "print";
  link.onload = () => {
    link.media = "all";
  };
  document.head.appendChild(link);
}

function scheduleMenuAnalyticsDeferred() {
  if (window.__MENU_ANALYTICS_SCHEDULED) return;
  window.__MENU_ANALYTICS_SCHEDULED = true;

  window.addEventListener(
    "load",
    () => {
      window.setTimeout(initMenuAnalyticsDeferred, 8000);
    },
    { once: true },
  );
}

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function showMenuSkeleton() {
  if (!menuSkeletonEl || !appEl || window.__MENU_SHELL_READY__) return;
  menuSkeletonEl.hidden = false;
  menuSkeletonEl.setAttribute("aria-busy", "true");
  appEl.classList.add("menu-enter-pending");
  appEl.classList.remove("is-menu-error");
}

function hideMenuSkeleton() {
  if (!menuSkeletonEl) return;
  menuSkeletonEl.hidden = true;
  menuSkeletonEl.removeAttribute("aria-busy");
}

function showMenuError(error) {
  if (!menuErrorEl || !appEl) return;

  const copy = resolveMenuErrorPresentation(error);
  if (menuErrorTitleEl) menuErrorTitleEl.textContent = copy.title;
  if (menuErrorMessageEl) menuErrorMessageEl.textContent = copy.message;
  if (menuErrorIconEl) {
    menuErrorIconEl.className = "fa-solid " + copy.icon;
  }

  menuErrorEl.hidden = false;
  appEl.classList.add("is-menu-error");
  appEl.classList.remove("menu-enter-pending");
  appEl.classList.remove("is-menu-opening");
}

function hideMenuError() {
  if (!menuErrorEl || !appEl) return;
  menuErrorEl.hidden = true;
  appEl.classList.remove("is-menu-error");
}

function playMenuEnterAnimation() {
  if (menuEnterPlayed || !appEl) return;

  menuEnterPlayed = true;
  window.clearTimeout(menuEnterTimer);
  appEl.classList.remove("is-menu-opening");

  if (prefersReducedMotion()) {
    appEl.classList.remove("menu-enter-pending");
    return;
  }

  const categoryBaseDelay = 280;
  const staggerMs = 50;
  const productsGap = 80;
  const whatsappGap = 80;

  const pills = categoriesEl.querySelectorAll(".category-pill");
  const cards = productsEl.querySelectorAll(".product-card");

  pills.forEach((pill, index) => {
    pill.style.setProperty(
      "--menu-enter-delay",
      `${categoryBaseDelay + index * staggerMs}ms`,
    );
  });

  const productsBaseDelay =
    categoryBaseDelay + pills.length * staggerMs + productsGap;
  cards.forEach((card, index) => {
    card.style.setProperty(
      "--menu-enter-delay",
      `${productsBaseDelay + index * staggerMs}ms`,
    );
  });

  const whatsappDelay =
    productsBaseDelay + cards.length * staggerMs + whatsappGap;
  if (whatsappEl) {
    whatsappEl.style.setProperty("--menu-enter-delay", `${whatsappDelay}ms`);
  }

  appEl.classList.remove("menu-enter-pending");

  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      appEl.classList.add("is-menu-opening");
      menuEnterTimer = window.setTimeout(() => {
        appEl.classList.remove("is-menu-opening");
      }, whatsappDelay + 380);
    });
  });
}

// Rendering UI Components
function createCategoryButton(category) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "category-pill";
  button.dataset.categoryId = String(category.id);
  button.textContent = category.name;

  if (category.id === activeCategory) {
    button.classList.add("active");
  }

  button.addEventListener("click", () => {
    setActiveNav(homeNavEl);
    showProducts(String(category.id));
    button.scrollIntoView({
      behavior: "smooth",
      inline: "center",
      block: "nearest",
    });
  });

  return button;
}

function renderCategories() {
  if (!categoriesEl) return;
  categoriesEl.innerHTML = "";
  categories.forEach((category) => {
    categoriesEl.appendChild(createCategoryButton(category));
  });
}

function setActiveCategory(categoryId) {
  activeCategory = categoryId;
  document.querySelectorAll(".category-pill").forEach((button) => {
    button.classList.toggle(
      "active",
      button.dataset.categoryId === String(categoryId),
    );
  });
}

function createProductsCategoryTitle(categoryName) {
  const title = document.createElement("h3");
  title.className = "products-category-title";
  title.textContent = categoryName;
  return title;
}

function createProductCard(product) {
  const card = document.createElement("article");
  card.className = "product-card";

  if (!hasVisibleDescription(product.meta)) {
    card.classList.add("product-card--no-meta");
  }
  if (!productHasImage(product)) {
    card.classList.add("product-card--no-image");
  }

  const productName = escapeHtml(product.name);
  const productMeta = escapeHtml(product.meta);
  const productPrice = escapeHtml(product.price);
  const productAlt = escapeHtml(product.alt);
  const favorite = isFavorite(product.id);

  const metaBlock = hasVisibleDescription(product.meta)
    ? `<p class="product-card__meta">${productMeta}</p>`
    : "";

  const heartBtn = `
    <button
      class="product-card__heart ${favorite ? "is-favorite" : ""}"
      type="button"
      aria-label="Ajouter ${productName} aux favoris"
      aria-pressed="${favorite}"
    >
      <i class="${getFavoriteIconClass(product.id)} fa-heart" aria-hidden="true"></i>
    </button>`;

  const mediaBlock = productHasImage(product)
    ? `
    <div class="product-card__media">
      ${buildResponsiveImgHtml("product-card__image", product.imageRaw || product.image, productAlt, {
        sizes: "(max-width: 430px) 48vw, 195px",
        primaryWidth: 400,
        preferredSrcWidth: 400,
        maxVariant: 800,
      })}
      ${heartBtn}
    </div>`
    : `
    <div class="product-card__media product-card__media--empty">
      <div class="product-card__placeholder" role="img" aria-label="${escapeHtml(NO_IMAGE_LABEL)}">${escapeHtml(NO_IMAGE_LABEL)}</div>
      ${heartBtn}
    </div>`;

  card.innerHTML = `
    ${mediaBlock}
    <div class="product-card__body">
      <h3 class="product-card__name">${productName}</h3>
      <p class="product-card__price">${productPrice}</p>
      ${metaBlock}
    </div>
  `;

  card.addEventListener("click", () => showProductDetail(product));
  card
    .querySelector(".product-card__heart")
    ?.addEventListener("click", (event) => {
      event.stopPropagation();
      toggleFavorite(product.id, event.currentTarget);
    });

  return card;
}

function createSimilarProductCard(product) {
  const card = document.createElement("button");
  card.type = "button";
  card.className = "similar-card";

  const productName = escapeHtml(product.name);
  const productPrice = escapeHtml(product.price);
  const productAlt = escapeHtml(product.alt);
  const favorite = isFavorite(product.id);

  const imageBlock = productHasImage(product)
    ? buildResponsiveImgHtml("similar-card__image", product.imageRaw || product.image, productAlt, {
        sizes: "140px",
        primaryWidth: 400,
        preferredSrcWidth: 400,
        maxVariant: 400,
      })
    : `<div class="similar-card__placeholder" role="img" aria-label="${escapeHtml(NO_IMAGE_LABEL)}"><span>${escapeHtml(NO_IMAGE_LABEL)}</span></div>`;

  if (!productHasImage(product)) {
    card.classList.add("similar-card--no-image");
  }

  card.innerHTML = `
    <span
      class="similar-card__heart ${favorite ? "is-favorite" : ""}"
      role="button"
      tabindex="0"
      aria-label="Ajouter ${productName} aux favoris"
      aria-pressed="${favorite}"
    >
      <i class="${getFavoriteIconClass(product.id)} fa-heart" aria-hidden="true"></i>
    </span>
    ${imageBlock}
    <span class="similar-card__price">${productPrice}</span>
    <span class="similar-card__name">${productName}</span>
  `;

  card.addEventListener("click", () => showProductDetail(product));
  card
    .querySelector(".similar-card__heart")
    ?.addEventListener("click", (event) => {
      event.stopPropagation();
      toggleFavorite(product.id, event.currentTarget);
    });

  return card;
}

function showProducts(categoryId) {
  if (!productsEl) return;
  setActiveCategory(categoryId);
  productsEl.innerHTML = "";

  if (categoryId === "all") {
    let hasProducts = false;

    categories
      .filter((cat) => cat.id !== "all")
      .forEach((category) => {
        const categoryProducts = products.filter(
          (product) => String(product.categoryId) === String(category.id),
        );

        if (!categoryProducts.length) return;

        hasProducts = true;
        productsEl.appendChild(createProductsCategoryTitle(category.name));
        categoryProducts.forEach((product) => {
          productsEl.appendChild(createProductCard(product));
        });
      });

    if (!hasProducts) {
      const empty = document.createElement("p");
      empty.className = "menu-empty";
      empty.textContent = "Aucun plat disponible pour le moment.";
      productsEl.appendChild(empty);
    }
    return;
  }

  const visibleProducts = products.filter(
    (product) => String(product.categoryId) === String(categoryId),
  );

  if (!visibleProducts.length) {
    const empty = document.createElement("p");
    empty.className = "menu-empty";
    empty.textContent = "Aucun plat disponible dans cette catégorie.";
    productsEl.appendChild(empty);
    return;
  }

  visibleProducts.forEach((product) => {
    productsEl.appendChild(createProductCard(product));
  });
}

function showFavoriteProducts() {
  if (!productsEl) return;
  activeCategory = "";
  productsEl.innerHTML = "";
  document.querySelectorAll(".category-pill").forEach((button) => {
    button.classList.remove("active");
  });
  setActiveNav(favoritesNavEl);

  const favoriteProducts = products.filter((product) => isFavorite(product.id));

  if (!favoriteProducts.length) {
    const empty = document.createElement("p");
    empty.className = "menu-empty";
    empty.textContent = "Aucun plat favori pour le moment.";
    productsEl.appendChild(empty);
    return;
  }

  favoriteProducts.forEach((product) => {
    productsEl.appendChild(createProductCard(product));
  });
}

function renderSimilarProducts(currentProduct) {
  if (!similarProductsEl) return;
  similarProductsEl.innerHTML = "";

  const section = similarProductsEl.closest(".similar-section");
  const titleEl = document.getElementById("similar-title");
  const catId =
    currentProduct.categoryId != null ? String(currentProduct.categoryId) : "";

  const peers = products.filter(
    (product) =>
      product.id !== currentProduct.id && String(product.categoryId) === catId,
  );

  if (!peers.length) {
    if (section) section.hidden = true;
    if (similarSeeAllEl) similarSeeAllEl.hidden = true;
    return;
  }

  if (section) section.hidden = false;
  if (similarSeeAllEl) similarSeeAllEl.hidden = peers.length < 2;
  if (titleEl) titleEl.textContent = "Produits similaires";

  peers.forEach((product) => {
    similarProductsEl.appendChild(createSimilarProductCard(product));
  });
}

// Product Detail & Variants
function normalizeVariant(variant, index, product) {
  const fallbackNames = ["Petit", "Moyen", "Grand"];
  const name = variant?.name
    ? String(variant.name)
    : fallbackNames[index] || `Option ${index + 1}`;
  const value = variant?.price != null ? variant.price : product.price;
  const image =
    variant?.image && String(variant.image).trim()
      ? normalizeImageUrl(variant.image, "")
      : productHasImage(product)
        ? product.detailImage || product.image
        : "";

  return {
    id: variant?.id != null ? String(variant.id) : name.toLowerCase(),
    name,
    price: formatPrice(parsePrice(value)),
    image,
  };
}

function getProductVariants(product) {
  if (!product?.hasSizes) return [];
  if (Array.isArray(product.variants) && product.variants.length) {
    return product.variants.map((variant, index) =>
      normalizeVariant(variant, index, product),
    );
  }
  return [];
}

function setSelectedVariant(variant) {
  selectedVariant = variant;
  if (detailPriceEl) {
    detailPriceEl.textContent = variant ? variant.price : selectedProduct.price;
  }
  updateDetailMedia(selectedProduct, variant);

  document.querySelectorAll(".size-option").forEach((button) => {
    button.classList.toggle(
      "active",
      Boolean(variant && button.dataset.variantId === variant.id),
    );
  });
}

function renderProductVariants(product) {
  if (!sizeOptionsEl || !detailSizeGroupEl) return;

  const variants = getProductVariants(product);
  sizeOptionsEl.innerHTML = "";
  detailSizeGroupEl.hidden = !variants.length;

  if (!variants.length) {
    selectedVariant = null;
    detailPriceEl.textContent = product.price;
    updateDetailMedia(product, null);
    return;
  }

  variants.forEach((variant, index) => {
    const button = document.createElement("button");
    button.className = "size-option";
    button.type = "button";
    button.dataset.variantId = variant.id;

    const nameSpan = document.createElement("span");
    nameSpan.textContent = variant.name;

    const priceSmall = document.createElement("small");
    priceSmall.textContent = variant.price;

    button.appendChild(nameSpan);
    button.appendChild(priceSmall);

    button.addEventListener("click", () => setSelectedVariant(variant));
    sizeOptionsEl.appendChild(button);

    if (index === 0) {
      setSelectedVariant(variant);
    }
  });
}

function updateQuantity(value) {
  quantity = Math.max(1, parseInt(value, 10) || 1);
  if (quantityValueEl) {
    quantityValueEl.textContent = formatQuantity(quantity);
  }
}

// Product Overlay Animations
function prepareDetailImageLayout(callback) {
  const finish = () => {
    markDetailMediaReady(true);
    requestAnimationFrame(callback);
  };

  if (
    !detailImageEl ||
    detailImageEl.hidden ||
    (detailImageEl.complete && detailImageEl.naturalWidth)
  ) {
    finish();
    return;
  }

  const onReady = () => finish();
  detailImageEl.addEventListener("load", onReady, { once: true });
  window.setTimeout(() => {
    detailImageEl.removeEventListener("load", onReady);
    finish();
  }, 150);
}

function finishProductDetailEnterAnimation() {
  productDetailEl?.classList.remove("is-opening");
}

function playProductDetailEnterAnimation() {
  if (!productDetailEl) return;
  window.clearTimeout(detailEnterTimer);

  if (prefersReducedMotion()) {
    finishProductDetailEnterAnimation();
    return;
  }

  void productDetailEl.offsetWidth;
  productDetailEl.classList.add("is-opening");
  detailEnterTimer = window.setTimeout(finishProductDetailEnterAnimation, 460);
}

function beginProductDetailEnterAnimation() {
  if (!productDetailEl) return;
  productDetailEl.classList.add("is-layout-prep");

  prepareDetailImageLayout(() => {
    productDetailEl.classList.remove("is-layout-prep");
    playProductDetailEnterAnimation();
  });
}

function showProductDetail(product) {
  if (!productDetailEl) return;

  window.clearTimeout(detailEnterTimer);
  productDetailEl.classList.remove("is-opening", "is-layout-prep");

  if (productDetailEl.hidden) {
    saveMenuScrollPosition();
  }

  selectedProduct = product;
  detailTitleEl.textContent = product.name;
  detailPriceEl.textContent = product.price;

  if (hasVisibleDescription(product.meta)) {
    detailDescriptionEl.textContent = getTrimmedDescription(product.meta);
    detailDescriptionEl.removeAttribute("hidden");
  } else {
    detailDescriptionEl.textContent = "";
    detailDescriptionEl.hidden = true;
  }

  renderProductVariants(product);
  updateQuantity(1);
  renderSimilarProducts(product);

  productDetailEl.hidden = false;
  if (whatsappEl) whatsappEl.hidden = true;
  if (bottomNavEl) bottomNavEl.hidden = true;

  if (productDetailScrollEl) {
    productDetailScrollEl.scrollTop = 0;
  }

  beginProductDetailEnterAnimation();
}

function dismissProductDetailOverlay(restoreScroll) {
  if (!productDetailEl) return;
  window.clearTimeout(detailEnterTimer);
  productDetailEl.classList.remove("is-opening", "is-layout-prep");
  productDetailEl.hidden = true;

  if (restoreScroll) {
    restoreMenuScrollPosition();
  }
}

function hideProductDetail() {
  dismissProductDetailOverlay(true);
  if (whatsappEl && whatsappNumber) whatsappEl.hidden = false;
  if (bottomNavEl) bottomNavEl.hidden = false;
}

// Toast Notifications
function showCartToast(productName) {
  if (!cartToastEl) return;

  window.clearTimeout(toastTimeout);

  if (cartToastMsgEl) {
    cartToastMsgEl.textContent = `${productName || "Produit"} ajouté au panier`;
  }

  cartToastEl.classList.remove("is-leaving");
  cartToastEl.hidden = false;

  requestAnimationFrame(() => {
    cartToastEl.classList.add("is-visible");
  });

  toastTimeout = window.setTimeout(() => {
    cartToastEl.classList.remove("is-visible");
    cartToastEl.classList.add("is-leaving");

    toastTimeout = window.setTimeout(() => {
      cartToastEl.classList.remove("is-leaving");
      cartToastEl.hidden = true;
    }, 260);
  }, 2400);
}

// Order Management
function getSelectedOrderLine() {
  const variantSuffix = selectedVariant ? ` (${selectedVariant.name})` : "";
  const variantKey = selectedVariant ? selectedVariant.id : "default";
  const price = selectedVariant ? selectedVariant.price : selectedProduct.price;

  return {
    key: `${selectedProduct.id}:${variantKey}`,
    product: selectedProduct,
    label: `${selectedProduct.name}${variantSuffix}`,
    price,
    quantity,
  };
}

function addSelectedProductToOrder(options) {
  if (!selectedProduct) return;

  const shouldReplaceQuantity = Boolean(options?.replaceQuantity);
  const line = getSelectedOrderLine();
  const existingItem = orderItems.find((item) => item.key === line.key);
  const previousTotal = getCartTotalItems();

  if (existingItem) {
    existingItem.quantity = shouldReplaceQuantity
      ? quantity
      : existingItem.quantity + quantity;
  } else {
    orderItems.push(line);
  }

  const addedItems = getCartTotalItems() - previousTotal;
  syncCartState({ animate: addedItems > 0 });
}

function calculateOrderTotal() {
  return orderItems.reduce((total, item) => total + getOrderLineTotal(item), 0);
}

function updateOrderItemQuantity(itemKey, nextQuantity) {
  const currentItem = orderItems.find((item) => item.key === itemKey);
  const previousQuantity = currentItem ? currentItem.quantity : 0;

  orderItems = orderItems
    .map((item) => {
      if (item.key !== itemKey) return item;
      return { ...item, quantity: Math.max(0, nextQuantity) };
    })
    .filter((item) => item.quantity > 0);

  renderOrder();
  syncCartState({ animate: nextQuantity > previousQuantity });
}

function createOrderItem(item) {
  const row = document.createElement("div");
  row.className = "order-item";
  const itemLabel = escapeHtml(item.label);
  const itemLinePrice = escapeHtml(formatPrice(getOrderLineTotal(item)));

  row.innerHTML = `
    <span class="order-item__name">${item.quantity} x ${itemLabel}</span>
    <span class="order-item__controls">
      <button class="order-qty-btn" type="button" data-action="plus" aria-label="Ajouter ${itemLabel}">
        <i class="fa-solid fa-plus" aria-hidden="true"></i>
      </button>
      <button class="order-qty-btn" type="button" data-action="minus" aria-label="Retirer ${itemLabel}">
        <i class="fa-solid fa-minus" aria-hidden="true"></i>
      </button>
    </span>
    <span class="order-item__price">${itemLinePrice}</span>
    <button class="order-remove-btn" type="button" data-action="remove" aria-label="Supprimer ${itemLabel}">
      <img src="${ORDER_DELETE_ICON_SRC}" alt="" width="18" height="18" decoding="async" />
    </button>
  `;

  row.querySelector('[data-action="plus"]')?.addEventListener("click", () => {
    updateOrderItemQuantity(item.key, item.quantity + 1);
  });

  row.querySelector('[data-action="minus"]')?.addEventListener("click", () => {
    updateOrderItemQuantity(item.key, item.quantity - 1);
  });

  row.querySelector('[data-action="remove"]')?.addEventListener("click", () => {
    updateOrderItemQuantity(item.key, 0);
  });

  return row;
}

function renderOrder() {
  if (!orderListEl || !orderTotalEl) return;

  orderListEl.innerHTML = "";

  if (!orderItems.length) {
    const empty = document.createElement("p");
    empty.className = "order-empty";
    empty.textContent = "Votre commande est vide.";
    orderListEl.appendChild(empty);
  } else {
    orderItems.forEach((item) => {
      orderListEl.appendChild(createOrderItem(item));
    });
  }

  orderTotalEl.textContent = formatPrice(calculateOrderTotal());
}

function showOrderPage() {
  if (!orderPageEl) return;

  if (productDetailEl?.hidden && orderPageEl.hidden) {
    saveMenuScrollPosition();
  }

  orderPreviousView = productDetailEl?.hidden ? "menu" : "detail";
  dismissProductDetailOverlay(false);

  orderPageEl.hidden = false;
  if (whatsappEl) whatsappEl.hidden = true;
  if (bottomNavEl) bottomNavEl.hidden = false;

  setActiveNav(cartNavEl);
  renderOrder();
}

function hideOrderPage(targetView) {
  if (!orderPageEl) return;
  orderPageEl.hidden = true;

  if (targetView === "detail" && productDetailEl) {
    productDetailEl.hidden = false;
    if (whatsappEl) whatsappEl.hidden = true;
    if (bottomNavEl) bottomNavEl.hidden = true;
    setActiveNav(homeNavEl);
    return;
  }

  dismissProductDetailOverlay(false);
  if (whatsappEl && whatsappNumber) whatsappEl.hidden = false;
  if (bottomNavEl) bottomNavEl.hidden = false;

  setActiveNav(homeNavEl);
  restoreMenuScrollPosition();
}

// WhatsApp Integration
function getWhatsappGreeting() {
  const hour = new Date().getHours();
  return hour >= 18 || hour < 6 ? "Bonsoir" : "Bonjour";
}

function createOrderWhatsappMessage() {
  const lines = orderItems.map(
    (item) =>
      `- ${item.quantity} x ${item.label} : ${formatPrice(getOrderLineTotal(item))}`,
  );

  return [
    `${getWhatsappGreeting()}, je souhaite commander :`,
    ...lines,
    `Total : ${formatPrice(calculateOrderTotal())}`,
  ].join("\n");
}

function openWhatsapp(productName) {
  const message = productName
    ? `Bonjour, je souhaite commander : ${productName}`
    : "Bonjour, je souhaite passer une commande.";
  const url = `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(message)}`;
  openExternalUrl(url);
}

// Event Listeners Initialization
function setupEventListeners() {
  if (menuUiBound) return;
  menuUiBound = true;

  whatsappEl?.addEventListener("click", (event) => {
    event.preventDefault();
    showOrderPage();
  });

  detailBackEl?.addEventListener("click", hideProductDetail);

  homeNavEl?.addEventListener("click", (event) => {
    event.preventDefault();
    if (orderPageEl) orderPageEl.hidden = true;
    dismissProductDetailOverlay(true);
    if (whatsappEl && whatsappNumber) whatsappEl.hidden = false;
    if (bottomNavEl) bottomNavEl.hidden = false;
    setActiveNav(homeNavEl);
    showProducts("all");
  });

  quantityMinusEl?.addEventListener("click", () =>
    updateQuantity(quantity - 1),
  );
  quantityPlusEl?.addEventListener("click", () => updateQuantity(quantity + 1));

  detailOrderEl?.addEventListener("click", () => {
    addSelectedProductToOrder({ replaceQuantity: true });
    showOrderPage();
  });

  detailAddEl?.addEventListener("click", () => {
    addSelectedProductToOrder();
    if (selectedProduct) {
      showCartToast(selectedProduct.name);
    }
  });

  orderBackEl?.addEventListener("click", () => {
    hideOrderPage(orderPreviousView);
  });

  cartNavEl?.addEventListener("click", (event) => {
    event.preventDefault();
    showOrderPage();
  });

  favoritesNavEl?.addEventListener("click", (event) => {
    event.preventDefault();
    if (orderPageEl) orderPageEl.hidden = true;
    dismissProductDetailOverlay(true);
    if (whatsappEl && whatsappNumber) whatsappEl.hidden = false;
    if (bottomNavEl) bottomNavEl.hidden = false;
    showFavoriteProducts();
  });

  orderSubmitEl?.addEventListener("click", () => {
    if (!orderItems.length) return;
    const url = `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(
      createOrderWhatsappMessage(),
    )}`;
    openExternalUrl(url);
  });

  if (similarSeeAllEl && similarProductsEl) {
    similarSeeAllEl.addEventListener("click", () => {
      similarProductsEl.scrollTo({
        left: similarProductsEl.scrollWidth,
        behavior: "smooth",
      });
    });
  }
}

// Application Initialization
async function initializeMenu() {
  if (menuLoading) return;
  menuLoading = true;

  if (menuErrorRetryEl) menuErrorRetryEl.disabled = true;
  hideMenuError();
  showMenuSkeleton();

  try {
    await loadPublicMenu();
    restoreCartFromStorage();
    updateCartBadge();
    renderCategories();
    showProducts("all");
    hideMenuSkeleton();
    hideMenuError();
    menuEnterPlayed = false;
    playMenuEnterAnimation();
    setupEventListeners();
  } catch (error) {
    console.warn("Impossible de charger le menu public :", error.message);
    hideMenuSkeleton();
    showMenuError(error);
    setupEventListeners();
  } finally {
    menuLoading = false;
    if (menuErrorRetryEl) menuErrorRetryEl.disabled = false;
  }
}

menuErrorRetryEl?.addEventListener("click", () => {
  initializeMenu();
});

loadFontAwesomeDeferred();
scheduleMenuAnalyticsDeferred();
initializeMenu();

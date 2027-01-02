(() => {
  "use strict";

  const REMOTE_CONFIG_URL =
    "https://raw.githubusercontent.com/adsen3614-sudo/manubarbershopapp/main/config.json";
  const LOCAL_CONFIG_URL = "./config.json";
  const STORAGE_KEY = "manubarbershop_config_v1";
  const BOOKINGS_STORAGE_KEY = "manubarbershop_bookings_v1";
  const BCV_RATE_STORAGE_KEY = "manubarbershop_bcv_rate_v1";
  const BCV_CACHE_MAX_AGE_MS = 6 * 60 * 60 * 1000;
  const barberMode = { active: false, pin: "" };
  const syncDiagnostics = {
    config: { source: "—", time: null },
    adminConfig: { source: "—", time: null },
    promos: { source: "—", time: null },
    ads: { source: "—", time: null },
  };
  const DEFAULT_WHATSAPP = "584163596609";

  // Configuración de disponibilidad de horario:
  // Cambia `blockMorning` a `false` cuando vuelvas a atender en la mañana.
  const SCHEDULE_BLOCK_CONFIG = {
    blockMorning: true,
    minAvailableTime: "15:30",
  };

  function timeToMinutes(timeStr) {
    const normalized = normalizeSlot(timeStr);
    const match = normalized.match(/^(\d{2}):(\d{2})$/);
    if (!match) return null;
    return Number(match[1]) * 60 + Number(match[2]);
  }

  function isSlotBlockedBySchedule(slot, dayStr) {
    const blocks = state.adminScheduleBlocks || {};
    const targetDay = dayStr || (typeof state.selectedDay === "string" ? state.selectedDay : state.selectedDay?.day) || "";
    const todayStr = typeof getTodayLocalDateStr === "function" ? getTodayLocalDateStr() : new Date().toISOString().slice(0, 10);
    if (blocks.closedTodayDate && blocks.closedTodayDate === todayStr && (!targetDay || targetDay === todayStr)) {
      return true;
    }

    const slotMinutes = timeToMinutes(slot);
    if (slotMinutes === null) return false;

    const blockMorning = blocks.blockMorning !== undefined ? Boolean(blocks.blockMorning) : Boolean(SCHEDULE_BLOCK_CONFIG.blockMorning);
    if (blockMorning) {
      const minMinutes = timeToMinutes(SCHEDULE_BLOCK_CONFIG.minAvailableTime);
      if (minMinutes !== null && slotMinutes < minMinutes) return true;
    }
    if (blocks.blockAfternoon && slotMinutes >= 15 * 60 && slotMinutes <= 19 * 60) {
      return true;
    }
    if (blocks.blockExtension && slotMinutes > 19 * 60) {
      return true;
    }
    return false;
  }

  const state = {
    config: null,
    selectedBarber: null,
    selectedService: null,
    cutsCount: 1,
    selectedDay: null,
    selectedSlot: null,
    currentStep: 1,
    bcvRate: null,
    bcvRateUpdatedAt: null,
    loyalty: {
      cutsCount: 0,
      freeCutsEarned: 0,
      isFreeCut: false,
      wonFreeCut: false,
      wheelSpun: false,
      loaded: false,
      phone: "",
    },
  };

  // Referencias DOM
  const els = {
    screenIntro: document.getElementById("screen-intro"),
    screenHome: document.getElementById("screen-home"),
    screenBooking: document.getElementById("screen-booking"),

    introTitle: document.getElementById("intro-title"),
    introSubtitle: document.getElementById("intro-subtitle"),

    homeBrandName: document.getElementById("home-brand-name"),
    homeBrandSubtitle: document.getElementById("home-brand-subtitle"),
    selectedBarberPhoto: document.getElementById("selected-barber-photo"),
    selectedBarberFallback: document.getElementById("selected-barber-fallback"),
    selectedBarberName: document.getElementById("selected-barber-name"),
    barberSelector: document.getElementById("barber-selector"),
    btnSocialTiktok: document.getElementById("btn-social-tiktok"),
    btnSocialInstagram: document.getElementById("btn-social-instagram"),
    btnSocialFacebook: document.getElementById("btn-social-facebook"),
    btnStartBooking: document.getElementById("btn-start-booking"),
    btnOpenWorks: document.getElementById("btn-open-works"),
    btnWhatsappHelp: document.getElementById("btn-whatsapp-help"),
    liveStatusBar: document.getElementById("live-status-bar"),
    liveStatusBadge: document.getElementById("live-status-badge"),
    liveStatusDetail: document.getElementById("live-status-detail"),

    btnBack: document.getElementById("btn-back"),
    stepIndicatorText: document.getElementById("step-indicator-text"),
    progressFill: document.getElementById("progress-fill"),

    steps: {
      1: document.getElementById("step-1"),
      2: document.getElementById("step-2"),
      3: document.getElementById("step-3"),
      4: document.getElementById("step-4"),
    },

    servicesList: document.getElementById("services-list"),
    cutsQtyMinus: document.getElementById("cuts-qty-minus"),
    cutsQtyValue: document.getElementById("cuts-qty-value"),
    cutsQtyPlus: document.getElementById("cuts-qty-plus"),
    cutsQtyHint: document.getElementById("cuts-qty-hint"),
    btnStep1Next: document.getElementById("btn-step-1-next"),

    daysGrid: document.getElementById("days-grid"),
    slotsGrid: document.getElementById("slots-grid"),
    btnStep2Next: document.getElementById("btn-step-2-next"),

    summaryBarber: document.getElementById("summary-barber"),
    summaryService: document.getElementById("summary-service"),
    summaryDuration: document.getElementById("summary-duration"),
    summaryDatetime: document.getElementById("summary-datetime"),
    summaryPrice: document.getElementById("summary-price"),
    clientForm: document.getElementById("client-form"),
    clientName: document.getElementById("client-name"),
    clientPhone: document.getElementById("client-phone"),
    companionNameGroup: document.getElementById("companion-name-group"),
    companionName: document.getElementById("companion-name"),
    referralEnabled: document.getElementById("referral-enabled"),
    promoEligibilityMsg: document.getElementById("promo-eligibility-msg"),
    referralDiscountBadge: document.getElementById("referral-discount-badge"),
    referralNameGroup: document.getElementById("referral-name-group"),
    referralName: document.getElementById("referral-name"),
    clientNotes: document.getElementById("client-notes"),
    btnStep3Confirm: document.getElementById("btn-step-3-confirm"),

    confirmDetails: document.getElementById("confirm-details"),
    pagoMovilDetails: document.getElementById("pago-movil-details"),
    btnCopyPagoMovil: document.getElementById("btn-copy-pago-movil"),
    pagoMovilPaidFields: document.getElementById("pago-movil-paid-fields"),
    pagoMovilRef: document.getElementById("pago-movil-ref"),
    pagoMovilCaptureInput: document.getElementById("pago-movil-capture-input"),
    btnPagoMovilCapture: document.getElementById("btn-pago-movil-capture"),
    pagoMovilCapturePreview: document.getElementById("pago-movil-capture-preview"),
    pagoMovilCaptureThumb: document.getElementById("pago-movil-capture-thumb"),
    pagoMovilCaptureName: document.getElementById("pago-movil-capture-name"),
    btnPagoMovilCaptureRemove: document.getElementById("btn-pago-movil-capture-remove"),
    pagoMovilNativeShareWrap: document.getElementById("pago-movil-native-share-wrap"),
    pagoMovilShareNative: document.getElementById("pago-movil-share-native"),
    reminderSummaryText: document.getElementById("reminder-summary-text"),
    btnCopyReminder: document.getElementById("btn-copy-reminder"),
    btnSendWhatsapp: document.getElementById("btn-send-whatsapp"),
    btnNewBooking: document.getElementById("btn-new-booking"),

    loyaltyCardBox: document.getElementById("loyalty-card-box"),
    loyaltyCardStatus: document.getElementById("loyalty-card-status"),
    loyaltyStampsGrid: document.getElementById("loyalty-stamps-grid"),
    loyaltyWheelBox: document.getElementById("loyalty-wheel-box"),
    loyaltyWheelCanvas: document.getElementById("loyalty-wheel-canvas"),
    btnSpinWheel: document.getElementById("btn-spin-wheel"),
    loyaltyWheelResult: document.getElementById("loyalty-wheel-result"),
    btnWheelWhatsapp: document.getElementById("btn-wheel-whatsapp"),
    loyaltyPromoModal: document.getElementById("loyalty-promo-modal"),
    loyaltyModalBadge: document.getElementById("loyalty-modal-badge"),
    loyaltyModalTitle: document.getElementById("loyalty-modal-title"),
    loyaltyModalSubtitle: document.getElementById("loyalty-modal-subtitle"),
    loyaltyModalNav: document.getElementById("loyalty-modal-nav"),
    loyaltyModalPrev: document.getElementById("loyalty-modal-prev"),
    loyaltyModalDots: document.getElementById("loyalty-modal-dots"),
    loyaltyModalNext: document.getElementById("loyalty-modal-next"),
    loyaltyModalClose: document.getElementById("loyalty-modal-close"),
    worksModal: document.getElementById("works-modal"),
    worksModalTitle: document.getElementById("works-modal-title"),
    worksModalSubtitle: document.getElementById("works-modal-subtitle"),
    worksModalClose: document.getElementById("works-modal-close"),
    worksTabWorks: document.getElementById("works-tab-works"),
    worksTabStyles: document.getElementById("works-tab-styles"),
    btnOpenCutStyles: document.getElementById("btn-open-cut-styles"),
    worksGrid: document.getElementById("works-grid"),
    worksEmpty: document.getElementById("works-empty"),
    worksLightbox: document.getElementById("works-lightbox"),
    worksLightboxClose: document.getElementById("works-lightbox-close"),
    worksLightboxImg: document.getElementById("works-lightbox-img"),
    worksLightboxTitle: document.getElementById("works-lightbox-title"),
    worksLightboxNote: document.getElementById("works-lightbox-note"),
    worksLightboxOrder: document.getElementById("works-lightbox-order"),
    worksLightboxBook: document.getElementById("works-lightbox-book"),
    worksLightboxShare: document.getElementById("works-lightbox-share"),
    btnShareCutPhoto: document.getElementById("btn-share-cut-photo"),
  };

  // --- Carga de configuración (GitHub -> Local -> localStorage) ---
  async function fetchJsonNoCache(url) {
    const separator = url.includes("?") ? "&" : "?";
    const response = await fetch(`${url}${separator}t=${Date.now()}`, {
      cache: "no-store",
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} al cargar ${url}`);
    }
    return response.json();
  }

  async function loadConfig() {
    try {
      const remoteConfig = await fetchJsonNoCache(REMOTE_CONFIG_URL);
      saveConfigToCache(remoteConfig);
      syncDiagnostics.config = { source: "remoto (GitHub)", time: new Date() };
      return remoteConfig;
    } catch (remoteErr) {
      console.warn("No se pudo cargar config.json remoto, intentando local:", remoteErr);
    }

    try {
      const localConfig = await fetchJsonNoCache(LOCAL_CONFIG_URL);
      saveConfigToCache(localConfig);
      syncDiagnostics.config = { source: "respaldo local (config.json)", time: new Date() };
      return localConfig;
    } catch (localErr) {
      console.warn("No se pudo cargar config.json local, intentando caché:", localErr);
    }

    const cached = getConfigFromCache();
    if (cached) {
      syncDiagnostics.config = { source: "caché local", time: new Date() };
      return cached;
    }

    throw new Error("No se encontró ninguna configuración disponible.");
  }

  function saveConfigToCache(config) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch (err) {
      console.warn("No se pudo guardar en localStorage:", err);
    }
  }

  function getConfigFromCache() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  // --- Utilidades ---
  function getWhatsappNumber() {
    const configured = state.config?.business?.whatsappNumber || "";
    const digits = String(configured).replace(/\D/g, "");
    return digits || DEFAULT_WHATSAPP;
  }

  let bcvFetchPromise = null;
  let bcvBonosRefreshHook = null;
  let bcvFinanzasRefreshHook = null;

  function notifyBcvRateUpdated() {
    try {
      if (state.config && els.servicesList) renderServices();
    } catch (_) {}
    try {
      if (state.config && els.summaryPrice) updateSummary();
    } catch (_) {}
    try {
      if (state.config && els.pagoMovilDetails) renderPagoMovilDetails();
    } catch (_) {}
    try {
      if (typeof bcvBonosRefreshHook === "function") bcvBonosRefreshHook();
    } catch (_) {}
    try {
      if (typeof bcvFinanzasRefreshHook === "function") bcvFinanzasRefreshHook();
    } catch (_) {}
  }

  function applyRemoteBcvRate(rate, updatedAt) {
    const numericRate = Number(rate);
    if (!Number.isFinite(numericRate) || numericRate <= 0) return null;
    state.bcvRate = numericRate;
    state.bcvRateUpdatedAt = updatedAt || new Date().toISOString();
    saveBcvRateToCache(state.bcvRate, state.bcvRateUpdatedAt);
    notifyBcvRateUpdated();
    return state.bcvRate;
  }

  function saveBcvRateToCache(rate, updatedAt) {
    if (!Number.isFinite(Number(rate)) || Number(rate) <= 0) return;
    try {
      localStorage.setItem(
        BCV_RATE_STORAGE_KEY,
        JSON.stringify({
          rate: Number(rate),
          updatedAt: updatedAt || new Date().toISOString(),
        })
      );
    } catch (err) {
      console.warn("No se pudo guardar la tasa BCV en localStorage:", err);
    }
  }

  function loadBcvRateFromCache() {
    try {
      const raw = localStorage.getItem(BCV_RATE_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && Number(parsed.rate) > 0) {
        state.bcvRate = Number(parsed.rate);
        state.bcvRateUpdatedAt = parsed.updatedAt || null;
      }
    } catch {
      // Ignorar caché corrupta
    }
  }

  async function fetchLiveBcvRate(force = false) {
    if (!force && bcvFetchPromise) {
      return bcvFetchPromise;
    }

    bcvFetchPromise = (async () => {
      const endpoint = state.config?.bookings?.endpointUrl?.trim();
      if (endpoint) {
        try {
          const sep = endpoint.includes("?") ? "&" : "?";
          const res = await fetch(`${endpoint}${sep}t=${Date.now()}`, { redirect: "follow" });
          if (res.ok) {
            const data = await res.json();
            if (data && Number(data.bcvRate) > 0) {
              console.info("[BCV] Tasa obtenida desde Apps Script:", Number(data.bcvRate));
              return applyRemoteBcvRate(data.bcvRate, data.bcvRateUpdatedAt);
            }
          }
        } catch (err) {
          console.warn("[BCV] No se pudo obtener tasa desde Apps Script:", err);
        }
      }

      try {
        const res = await fetch("https://ve.dolarapi.com/v1/dolares/oficial");
        if (res.ok) {
          const json = await res.json();
          const rate = Number(json && (json.promedio || json.venta || json.compra));
          if (Number.isFinite(rate) && rate > 0) {
            console.info("[BCV] Tasa obtenida desde ve.dolarapi.com:", rate);
            return applyRemoteBcvRate(rate, json.fechaActualizacion);
          }
        }
      } catch (err) {
        console.warn("[BCV] No se pudo obtener tasa desde ve.dolarapi.com:", err);
      }

      try {
        const res = await fetch("https://pydolarve.org/api/v1/dollar?page=bcv");
        if (res.ok) {
          const json = await res.json();
          const rate = Number(json && json.monitors && json.monitors.usd && json.monitors.usd.price);
          if (Number.isFinite(rate) && rate > 0) {
            console.info("[BCV] Tasa obtenida desde pydolarve.org:", rate);
            return applyRemoteBcvRate(rate, new Date().toISOString());
          }
        }
      } catch (err) {
        console.warn("[BCV] No se pudo obtener tasa desde pydolarve.org:", err);
      }

      return getEffectiveBcvRate();
    })();

    try {
      return await bcvFetchPromise;
    } finally {
      bcvFetchPromise = null;
    }
  }

  async function ensureLiveBcvRate() {
    const updatedMs = state.bcvRateUpdatedAt ? Date.parse(state.bcvRateUpdatedAt) : NaN;
    const isFresh =
      Number.isFinite(Number(state.bcvRate)) &&
      Number(state.bcvRate) > 0 &&
      Number.isFinite(updatedMs) &&
      Date.now() - updatedMs < BCV_CACHE_MAX_AGE_MS;
    if (isFresh) return Number(state.bcvRate);
    return fetchLiveBcvRate();
  }

  function getEffectiveBcvRate() {
    const cachedRate = Number(state.bcvRate);
    const fallback = Number(state.config?.business?.currency?.bcvRateFallback);
    if (Number.isFinite(cachedRate) && cachedRate > 0) {
      const cachedMs = state.bcvRateUpdatedAt ? Date.parse(state.bcvRateUpdatedAt) : NaN;
      const fallbackMs = state.config?.business?.currency?.rateUpdatedAt
        ? Date.parse(state.config.business.currency.rateUpdatedAt)
        : NaN;
      if (
        Number.isFinite(fallback) &&
        fallback > 0 &&
        Number.isFinite(fallbackMs) &&
        (!Number.isFinite(cachedMs) || fallbackMs > cachedMs)
      ) {
        return fallback;
      }
      return cachedRate;
    }
    return Number.isFinite(fallback) && fallback > 0 ? fallback : null;
  }

  function convertUsdToBs(amountUsd, customRate) {
    const rate = Number(customRate) > 0 ? Number(customRate) : getEffectiveBcvRate();
    const numericUsd = Number(amountUsd);
    if (!rate || !Number.isFinite(numericUsd)) return null;
    return Number((numericUsd * rate).toFixed(2));
  }

  function formatBsAmount(bsValue) {
    const numericBs = Number(bsValue);
    if (!Number.isFinite(numericBs)) return "";
    return `Bs. ${numericBs.toLocaleString("es-VE", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }

  function initSocialLinks() {
    const social = state.config?.social || {};
    if (els.btnSocialTiktok && social.tiktok) {
      els.btnSocialTiktok.href = social.tiktok;
    }
    if (els.btnSocialInstagram && social.instagram) {
      els.btnSocialInstagram.href = social.instagram;
    }
    if (els.btnSocialFacebook) {
      const fbUrl = String(social.facebook || "").trim();
      if (fbUrl) {
        els.btnSocialFacebook.href = fbUrl;
        els.btnSocialFacebook.classList.remove("is-disabled");
        els.btnSocialFacebook.removeAttribute("aria-disabled");
      } else {
        els.btnSocialFacebook.href = "#";
        els.btnSocialFacebook.classList.add("is-disabled");
        els.btnSocialFacebook.setAttribute("aria-disabled", "true");
        els.btnSocialFacebook.addEventListener("click", (e) => {
          if (!String(state.config?.social?.facebook || "").trim()) {
            e.preventDefault();
            alert("Enlace de Facebook disponible próximamente.");
          }
        });
      }
    }
  }

  function formatBs(amountUsd, customRate) {
    const bsValue = convertUsdToBs(amountUsd, customRate);
    if (bsValue === null) return "";
    return formatBsAmount(bsValue);
  }

  function formatPrice(amount) {
    const symbol = state.config?.business?.currency?.symbol || "$";
    const code = state.config?.business?.currency?.code || "";
    const numeric = Number(amount);
    const valueText = Number.isFinite(numeric) ? numeric : amount;
    const usdText = code ? `${symbol}${valueText} ${code}` : `${symbol}${valueText}`;
    const bsText = formatBs(amount);
    return bsText ? `${usdText} (${bsText})` : usdText;
  }

  function showScreen(screenEl) {
    [els.screenIntro, els.screenHome, els.screenBooking].forEach((el) => {
      el.classList.remove("active");
    });
    screenEl.classList.add("active");
  }

  window.__manuHandleBack = function () {
    const openModal = document.querySelector(".modal.active, .modal.open, .modal-backdrop.active");
    if (openModal) {
      const closeBtn = openModal.querySelector("[data-close-modal], .modal-close, .close-btn");
      if (closeBtn) {
        closeBtn.click();
        return true;
      }
      openModal.classList.remove("active", "open");
      return true;
    }
    if (els.screenBooking && els.screenBooking.classList.contains("active")) {
      if (state.currentStep > 1) {
        goToStep(state.currentStep - 1);
      } else {
        showScreen(els.screenHome);
      }
      return true;
    }
    return false;
  };

  function goToStep(stepNumber) {
    state.currentStep = stepNumber;
    Object.values(els.steps).forEach((stepEl) => stepEl.classList.remove("active"));
    if (els.steps[stepNumber]) {
      els.steps[stepNumber].classList.add("active");
    }
    els.stepIndicatorText.textContent = `Paso ${stepNumber} de 4`;
    els.progressFill.style.width = `${(stepNumber / 4) * 100}%`;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // --- Apertura directa de WhatsApp ---
  function openWhatsApp(phone, message) {
    const cleanPhone = String(phone || DEFAULT_WHATSAPP).replace(/\D/g, "") || DEFAULT_WHATSAPP;
    const encoded = encodeURIComponent(message || "");
    const webUrl = `https://wa.me/${cleanPhone}?text=${encoded}`;

    const opened = window.open(webUrl, "_blank", "noopener,noreferrer");
    if (!opened) {
      window.location.href = webUrl;
    }
  }

  const SEASONAL_THEMES = {
    navidad: ["❄", "✨", "🎄", "⭐"],
    "findeaño": ["✨", "🎆", "🥂", "⭐"],
    reyes: ["👑", "⭐", "✨", "🎁"],
    sanvalentin: ["❤", "💖", "✨", "🌹"],
    carnaval: ["🎭", "🎉", "✨", "🎊"],
    semanasanta: ["🕊", "✨", "🌿", "⭐"],
    diadelasmadres: ["💐", "🌸", "❤", "✨"],
    diadelpadre: ["👔", "💈", "⭐", "✨"],
    verano: ["☀", "🌴", "✨", "🌊"],
    halloween: ["🎃", "🦇", "🕸", "✨"],
    aniversario: ["💈", "🎉", "⭐", "✂"],
  };

  function applySeasonalTheme() {
    const body = document.body;
    const container = document.getElementById("seasonal-decor");
    if (!body) return;

    Array.from(body.classList).forEach((cls) => {
      if (cls.startsWith("theme-")) body.classList.remove(cls);
    });
    if (container) container.innerHTML = "";

    const cfg = state.config?.seasonalTheme;
    if (!cfg || cfg.enabled === false) return;

    const themeKey = String(cfg.theme || "").trim().toLowerCase();
    if (!themeKey || themeKey === "none" || !Object.prototype.hasOwnProperty.call(SEASONAL_THEMES, themeKey)) {
      return;
    }

    body.classList.add(`theme-${themeKey}`);
    if (!container) return;

    const symbols = SEASONAL_THEMES[themeKey];
    const count = 14;
    const frag = document.createDocumentFragment();
    for (let i = 0; i < count; i++) {
      const span = document.createElement("span");
      span.className = "seasonal-particle";
      span.textContent = symbols[i % symbols.length];
      span.style.left = `${(i * 7.2 + (i % 3) * 2) % 96}%`;
      span.style.fontSize = `${13 + (i % 4) * 4}px`;
      span.style.animationDuration = `${8 + (i % 5) * 2.2}s`;
      span.style.animationDelay = `${-((i * 1.3) % 9)}s`;
      span.style.setProperty("--p-opacity", String(0.35 + (i % 3) * 0.14));
      span.style.setProperty("--p-drift", `${(i % 2 === 0 ? 1 : -1) * (12 + (i % 4) * 6)}px`);
      frag.appendChild(span);
    }
    container.appendChild(frag);
  }

  function applyLiveStatus() {
    if (!els.liveStatusBar) return;
    const status = state.config?.liveStatus;
    const notice = state.config?.business?.scheduleNotice || "";
    if ((!status || status.enabled === false) && !notice) {
      els.liveStatusBar.hidden = true;
      return;
    }

    const now = new Date();
    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    const override = state.adminLiveStatusOverride || "auto";
    const autoClosed = nowMinutes > 20 * 60 + 30 || nowMinutes < 6 * 60;
    const isClosed = override === "closed" ? true : override === "open" ? false : autoClosed;
    const isAfternoon = nowMinutes >= 15 * 60 + 30 && nowMinutes <= 20 * 60 + 30;
    const isMorningOpen = nowMinutes >= 6 * 60 && nowMinutes <= 12 * 60;

    const tone = isClosed ? "closed" : "open";
    els.liveStatusBar.classList.remove("tone-open", "tone-break", "tone-closed");
    els.liveStatusBar.classList.add(`tone-${tone}`);

    if (els.liveStatusBadge) {
      if (isClosed) {
        els.liveStatusBadge.textContent = "Cerrado";
      } else if (isAfternoon) {
        els.liveStatusBadge.textContent = "Turno tarde · Abierto";
      } else if (isMorningOpen) {
        els.liveStatusBadge.textContent = "Abierto";
      } else {
        els.liveStatusBadge.textContent = status.badgeText || "Abierto";
      }
    }
    if (els.liveStatusDetail) {
      const notice = state.config?.business?.scheduleNotice || "";
      const detail = notice || status.detailText || status.scheduleNote || "";
      els.liveStatusDetail.textContent = detail;
      els.liveStatusDetail.hidden = !detail;
    }
    els.liveStatusBar.hidden = false;
  }

  // --- Renderizado de Tema y Negocio ---
  function applyThemeAndBusiness() {
    applySeasonalTheme();
    applyLiveStatus();
    if (els.referralDiscountBadge) {
      els.referralDiscountBadge.textContent = `-$${getReferralDiscountUsd().toFixed(2)} USD`;
    }
    const { business = {}, theme = {} } = state.config;

    if (theme.gradientTop) {
      document.documentElement.style.setProperty("--gradient-top", theme.gradientTop);
    }
    if (theme.gradientBottom) {
      document.documentElement.style.setProperty("--gradient-bottom", theme.gradientBottom);
    }

    const introTitle = theme.introTitle || business.name || "MANUBARBERSHOP";
    const subtitle = business.subtitle || "Estilo, precisión y actitud";

    els.introTitle.textContent = introTitle;
    els.introSubtitle.textContent = subtitle;
    els.homeBrandName.textContent = business.name || "ManuBarbershop";
    els.homeBrandSubtitle.textContent = subtitle;
  }

  // --- Renderizado de Barberos ---
  function renderBarbers() {
    const barbers = (state.config?.barbers || []).filter((b) => b.active !== false);
    els.barberSelector.innerHTML = "";

    if (barbers.length === 0) {
      els.selectedBarberName.textContent = "BARBERO";
      return;
    }

    if (!state.selectedBarber || !barbers.some((b) => b.id === state.selectedBarber.id)) {
      state.selectedBarber = barbers[0];
    }

    barbers.forEach((barber) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "barber-chip";
      if (state.selectedBarber && state.selectedBarber.id === barber.id) {
        chip.classList.add("active");
      }
      chip.textContent = barber.name;
      chip.addEventListener("click", () => {
        state.selectedBarber = barber;
        renderBarbers();
      });
      els.barberSelector.appendChild(chip);
    });

    updateSelectedBarberView();
  }

  function updateSelectedBarberView() {
    const barber = state.selectedBarber;
    if (!barber) return;

    els.selectedBarberName.textContent = barber.displayLabel || barber.name.toUpperCase();
    const initial = (barber.name || "M").trim().charAt(0).toUpperCase();
    els.selectedBarberFallback.textContent = initial;

    if (barber.photo) {
      els.selectedBarberPhoto.style.display = "block";
      els.selectedBarberFallback.style.display = "none";
      els.selectedBarberPhoto.src = barber.photo;
      els.selectedBarberPhoto.alt = barber.name;
      els.selectedBarberPhoto.onerror = () => {
        els.selectedBarberPhoto.style.display = "none";
        els.selectedBarberFallback.style.display = "flex";
      };
    } else {
      els.selectedBarberPhoto.style.display = "none";
      els.selectedBarberFallback.style.display = "flex";
    }
  }

  // --- Paso 1: Servicios ---
  function renderServices() {
    const services = state.config?.services || [];
    els.servicesList.innerHTML = "";

    services.forEach((service) => {
      const card = document.createElement("article");
      card.className = "service-card";
      if (state.selectedService && state.selectedService.id === service.id) {
        card.classList.add("selected");
      }

      const mediaHtml = buildServiceMediaHtml(service);

      card.innerHTML = `
        <div class="service-top">
          <div>
            <h3 class="service-name">${escapeHtml(service.name)}</h3>
            <div class="service-duration">${escapeHtml(service.duration || "")}</div>
          </div>
          <div class="service-price">${escapeHtml(formatPrice(service.price))}</div>
        </div>
        ${service.description ? `<p class="service-desc">${escapeHtml(service.description)}</p>` : ""}
        ${mediaHtml}
      `;

      card.addEventListener("click", () => {
        state.selectedService = service;
        els.btnStep1Next.disabled = false;
        renderServices();
      });

      const videoEl = card.querySelector("video");
      if (videoEl) {
        videoEl.addEventListener("error", () => {
          const wrap = videoEl.closest(".service-video-wrap");
          if (wrap) wrap.remove();
        });
      }

      els.servicesList.appendChild(card);
    });

    els.btnStep1Next.disabled = !state.selectedService;
  }

  function buildServiceMediaHtml(service) {
    if (service.video) {
      return `
        <div class="service-media service-video-wrap">
          <video src="${escapeHtml(service.video)}" autoplay loop muted playsinline preload="metadata"></video>
        </div>
      `;
    }
    if (service.image) {
      return `
        <div class="service-media">
          <img src="${escapeHtml(service.image)}" alt="${escapeHtml(service.name)}" loading="lazy" />
        </div>
      `;
    }
    return "";
  }

  // --- Control de disponibilidad (remoto + caché local) ---
  function normalizeText(value) {
    return String(value ?? "")
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  }

  function normalizeSlot(slot) {
    const raw = String(slot ?? "").trim();
    if (!raw) return "";

    const ampmMatch = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(a\.?\s*m\.?|p\.?\s*m\.?|am|pm)$/i);
    if (ampmMatch) {
      let h = Number(ampmMatch[1]);
      const m = ampmMatch[2];
      const isPm = /p/i.test(ampmMatch[3]);
      if (isPm && h < 12) h += 12;
      if (!isPm && h === 12) h = 0;
      return `${String(h).padStart(2, "0")}:${m}`;
    }

    const timeMatch = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
    if (timeMatch) {
      const h = String(Number(timeMatch[1])).padStart(2, "0");
      const m = timeMatch[2];
      return `${h}:${m}`;
    }

    const isoMatch = raw.match(/T(\d{2}):(\d{2})/);
    if (isoMatch) {
      return `${isoMatch[1]}:${isoMatch[2]}`;
    }

    const embeddedTimeMatch = raw.match(/\b(\d{1,2}):(\d{2}):\d{2}\b/);
    if (embeddedTimeMatch) {
      const h = String(Number(embeddedTimeMatch[1])).padStart(2, "0");
      const m = embeddedTimeMatch[2];
      return `${h}:${m}`;
    }

    return raw;
  }

  function getLocalBookings() {
    try {
      const raw = localStorage.getItem(BOOKINGS_STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  function saveLocalBooking(booking) {
    try {
      const list = getLocalBookings();
      list.push({
        ...booking,
        slot: normalizeSlot(booking.slot),
      });
      localStorage.setItem(BOOKINGS_STORAGE_KEY, JSON.stringify(list));
    } catch (err) {
      console.warn("No se pudo guardar la reserva localmente:", err);
    }
  }

  async function fetchBookedSlots(barberId, dayName) {
    const normBarber = normalizeText(barberId);
    const normDay = normalizeText(dayName);

    const localOccupied = getLocalBookings()
      .filter(
        (b) =>
          normalizeText(b.barberId) === normBarber &&
          normalizeText(b.day) === normDay
      )
      .map((b) => normalizeSlot(b.slot))
      .filter(Boolean);

    const endpoint = state.config?.bookings?.endpointUrl?.trim();
    if (!endpoint) {
      return { occupiedSet: new Set(localOccupied), remoteError: null };
    }

    try {
      const sep = endpoint.includes("?") ? "&" : "?";
      const url = `${endpoint}${sep}barberId=${encodeURIComponent(barberId)}&day=${encodeURIComponent(dayName)}&t=${Date.now()}`;
      const res = await fetch(url, { redirect: "follow" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data && data.ok === false) {
        throw new Error(data.error || data.message || "Error en el servidor de reservas");
      }
      if (data && Number(data.bcvRate) > 0) {
        applyRemoteBcvRate(data.bcvRate, data.bcvRateUpdatedAt);
      }
      const rawItems = Array.isArray(data)
        ? data
        : data.bookings || data.slots || data.bookedSlots || data.data || [];
      const items = rawItems.map((b) => (typeof b === "string" ? { slot: b } : b || {}));
      const remoteOccupied = items
        .filter((b) => {
          const itemBarber = b.barberId || b.barber || "";
          const itemDay = b.day || b.dia || "";
          return (
            (!itemBarber || normalizeText(itemBarber) === normBarber) &&
            (!itemDay || normalizeText(itemDay) === normDay)
          );
        })
        .map((b) => normalizeSlot(b.slot || b.hora || b.time))
        .filter(Boolean);
      const remoteSet = new Set(remoteOccupied);
      const bookingBySlot = new Map();
      items.forEach((b) => {
        const itemBarber = b.barberId || b.barber || "";
        const itemDay = b.day || b.dia || "";
        if (
          (!itemBarber || normalizeText(itemBarber) === normBarber) &&
          (!itemDay || normalizeText(itemDay) === normDay)
        ) {
          const normSlot = normalizeSlot(b.slot || b.hora || b.time);
          if (normSlot && !bookingBySlot.has(normSlot)) {
            bookingBySlot.set(normSlot, {
              barberId: itemBarber || barberId,
              serviceId: b.serviceId || "",
              day: itemDay || dayName,
              slot: normSlot,
              clientName: b.clientName || "",
              clientPhone: b.clientPhone || "",
              createdAt: b.createdAt || "",
            });
          }
        }
      });
      try {
        const synced = getLocalBookings().filter(
          (b) =>
            !(
              normalizeText(b.barberId) === normBarber &&
              normalizeText(b.day) === normDay &&
              !remoteSet.has(normalizeSlot(b.slot))
            )
        );
        localStorage.setItem(BOOKINGS_STORAGE_KEY, JSON.stringify(synced));
      } catch (syncErr) {
        console.warn("No se pudo sincronizar caché local:", syncErr);
      }
      return { occupiedSet: remoteSet, bookingBySlot, remoteError: null };
    } catch (err) {
      console.warn("No se pudo consultar disponibilidad remota, usando caché local:", err);
      return {
        occupiedSet: new Set(localOccupied),
        bookingBySlot: new Map(),
        remoteError: err?.message || "No se pudo verificar la disponibilidad en el servidor.",
      };
    }
  }

  async function registerBooking(booking) {
    const slots = Array.isArray(booking.slots) && booking.slots.length
      ? booking.slots.map(normalizeSlot)
      : [normalizeSlot(booking.slot)];

    const normalizedBooking = {
      ...booking,
      slot: slots[0],
      slots,
      Capture_Verificado: booking.Capture_Verificado ?? "",
    };

    const saveAllLocal = () => {
      slots.forEach((s) => saveLocalBooking({ ...normalizedBooking, slot: s }));
    };

    const endpoint = state.config?.bookings?.endpointUrl?.trim();
    if (!endpoint) {
      saveAllLocal();
      if (barberMode.active) {
        setTimeout(() => pollBarberNotificationsIncremental(false), 500);
      }
      return { ok: true };
    }

    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(normalizedBooking),
        redirect: "follow",
      });

      let data = null;
      try {
        data = await res.json();
      } catch {
        data = null;
      }

      if (data && (data.ok === false || data.conflict)) {
        return {
          ok: false,
          conflict: true,
          message:
            data.message ||
            "Ese horario ya fue reservado. Por favor elige otra hora disponible.",
        };
      }

      saveAllLocal();
      if (barberMode.active) {
        setTimeout(() => pollBarberNotificationsIncremental(false), 500);
      }
      return { ok: true };
    } catch (err) {
      console.warn("No se pudo registrar la reserva en el servidor remoto:", err);
      saveAllLocal();
      if (barberMode.active) {
        setTimeout(() => pollBarberNotificationsIncremental(false), 500);
      }
      return { ok: true };
    }
  }

  // --- Paso 2: Día y Hora (Fechas reales en America/Caracas) ---
  function getCaracasNowInfo() {
    const now = new Date();
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Caracas",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(now);
    const map = {};
    parts.forEach((p) => {
      if (p.type !== "literal") map[p.type] = p.value;
    });
    const hour = Number(map.hour) === 24 ? 0 : Number(map.hour);
    const minute = Number(map.minute);
    return {
      dateStr: `${map.year}-${map.month}-${map.day}`,
      minutes: hour * 60 + minute,
    };
  }

  function buildUpcomingDates() {
    const daysConfig = state.config?.schedule?.days || [];
    const daysAhead = Math.min(30, Math.max(1, Number(state.config?.schedule?.bookingDaysAhead) || 14));
    const { dateStr: todayStr } = getCaracasNowInfo();
    const [y, m, d] = todayStr.split("-").map(Number);
    const baseUtc = Date.UTC(y, m - 1, d, 12, 0, 0);

    const weekdayNames = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
    const weekdayShort = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
    const monthShort = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

    const result = [];
    for (let i = 0; i < daysAhead; i++) {
      const dt = new Date(baseUtc + i * 86400000);
      const yr = dt.getUTCFullYear();
      const mo = dt.getUTCMonth();
      const da = dt.getUTCDate();
      const dow = dt.getUTCDay();
      const dateStr = `${yr}-${String(mo + 1).padStart(2, "0")}-${String(da).padStart(2, "0")}`;
      const dayName = weekdayNames[dow];
      const cfg = daysConfig.find((item) => normalizeText(item.day) === normalizeText(dayName)) || {};
      const shortLabel = i === 0
        ? `Hoy · ${weekdayShort[dow]} ${da}`
        : `${weekdayShort[dow]} ${da} ${monthShort[mo]}`;
      const displayLabel = `${dayName} ${String(da).padStart(2, "0")}/${String(mo + 1).padStart(2, "0")}/${yr}`;

      result.push({
        day: dateStr,
        dayName,
        shortLabel,
        displayLabel,
        isToday: i === 0,
        open: cfg.open || "09:00",
        close: cfg.close || "20:30",
        enabled: cfg.enabled !== false,
      });
    }
    return result;
  }

  function renderDays() {
    const dates = buildUpcomingDates();
    els.daysGrid.innerHTML = "";

    dates.forEach((dayObj) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "choice-pill date-pill";
      btn.textContent = dayObj.shortLabel;
      btn.title = dayObj.displayLabel;
      btn.disabled = dayObj.enabled === false;

      if (state.selectedDay && state.selectedDay.day === dayObj.day) {
        btn.classList.add("selected");
      }

      btn.addEventListener("click", () => {
        state.selectedDay = dayObj;
        state.selectedSlot = null;
        els.btnStep2Next.disabled = true;
        renderDays();
        renderSlots(dayObj);
      });

      els.daysGrid.appendChild(btn);
    });
  }

  function getCutsCount() {
    return Math.max(1, Number(state.cutsCount) || 1);
  }

  function parseDurationMinutes(durationStr) {
    const match = String(durationStr || "").match(/(\d+)/);
    return match ? Number(match[1]) : 30;
  }

  function getSlotIntervalMinutes() {
    return Number(state.config?.schedule?.slotIntervalMinutes) || 30;
  }

  function getTotalDurationMinutes() {
    return parseDurationMinutes(state.selectedService?.duration) * getCutsCount();
  }

  function getRequiredBlocksCount() {
    const cuts = getCutsCount();
    if (cuts <= 1) return 1;
    const interval = getSlotIntervalMinutes();
    return Math.max(1, Math.ceil(getTotalDurationMinutes() / interval));
  }

  function getConsecutiveSlots(startSlot, blocksCount) {
    const startMin = timeToMinutes(startSlot);
    if (startMin === null) return [];
    const interval = getSlotIntervalMinutes();
    const result = [];
    for (let i = 0; i < blocksCount; i++) {
      const totalMin = startMin + i * interval;
      const h = Math.floor(totalMin / 60);
      const m = totalMin % 60;
      result.push(`${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
    }
    return result;
  }

  function updateCutsQtyUI() {
    const cuts = getCutsCount();
    if (els.cutsQtyValue) els.cutsQtyValue.textContent = String(cuts);
    if (els.cutsQtyMinus) els.cutsQtyMinus.disabled = cuts <= 1;
    if (els.cutsQtyPlus) els.cutsQtyPlus.disabled = cuts >= 6;
    if (els.cutsQtyHint) {
      const blocks = getRequiredBlocksCount();
      const totalMin = getTotalDurationMinutes();
      els.cutsQtyHint.textContent =
        cuts === 1
          ? "1 persona · 1 bloque"
          : `${cuts} personas · ${totalMin} min (${blocks} bloques de ${getSlotIntervalMinutes()} min)`;
    }
    if (els.companionNameGroup) {
      els.companionNameGroup.hidden = cuts <= 1;
    }
  }

  let renderSlotsRequestId = 0;

  async function renderSlots(dayObj) {
    const requestId = ++renderSlotsRequestId;
    els.slotsGrid.innerHTML = "";
    if (!dayObj || dayObj.enabled === false) {
      return;
    }

    const interval = getSlotIntervalMinutes();
    const baseSlots = generateTimeSlots(dayObj.open || "09:00", dayObj.close || "19:00", interval);
    const extraForDay = (state.adminExtraSlots || [])
      .filter((item) => item && item.day === dayObj.day && item.slot)
      .map((item) => normalizeSlot(item.slot));
    const extraSlotSet = new Set(extraForDay);
    const slotSet = new Set(baseSlots.map((s) => normalizeSlot(s)));
    extraForDay.forEach((s) => slotSet.add(s));
    const slots = Array.from(slotSet).sort((a, b) => (timeToMinutes(a) ?? 0) - (timeToMinutes(b) ?? 0));
    const closeMinutes = timeToMinutes(dayObj.close || "19:00");
    const blocksNeeded = getRequiredBlocksCount();
    const barberId = state.selectedBarber?.id || "manu";
    const { occupiedSet, bookingBySlot, remoteError } = await fetchBookedSlots(barberId, dayObj.day);

    if (requestId !== renderSlotsRequestId) {
      return;
    }

    if (remoteError) {
      const warn = document.createElement("div");
      warn.style.cssText =
        "grid-column: 1 / -1; padding: 10px 12px; border-radius: 10px; background: rgba(239,68,68,0.15); border: 1px solid rgba(239,68,68,0.45); color: #fecaca; font-size: 0.85rem; margin-bottom: 6px;";
      warn.textContent =
        "No se pudo verificar la disponibilidad en línea. Por favor recarga o intenta de nuevo antes de confirmar.";
      els.slotsGrid.appendChild(warn);
    }

    const nowCaracas = dayObj.isToday ? getCaracasNowInfo() : null;
    let availableSlotsCount = 0;

    slots.forEach((slot) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "choice-pill";
      const normalizedSlot = normalizeSlot(slot);
      const startMin = timeToMinutes(normalizedSlot);
      const requiredSlots = getConsecutiveSlots(normalizedSlot, blocksNeeded);
      const isExtraSlot = extraSlotSet.has(normalizedSlot);
      const exceedsClose =
        !isExtraSlot &&
        closeMinutes !== null &&
        startMin !== null &&
        startMin + blocksNeeded * interval > closeMinutes;
      const isPastToday =
        Boolean(nowCaracas) &&
        startMin !== null &&
        startMin <= nowCaracas.minutes;
      const hasOccupiedBlock = requiredSlots.some(
        (s) => occupiedSet.has(s) || isSlotBlockedBySchedule(s, dayObj.day)
      );
      const isOccupied = exceedsClose || isPastToday || hasOccupiedBlock;
      if (!isOccupied) availableSlotsCount += 1;
      const bookedInfo = bookingBySlot ? bookingBySlot.get(normalizedSlot) : null;
      const isBarberClickable = Boolean(barberMode.active && bookedInfo && !isPastToday);

      btn.textContent = isPastToday
        ? `${slot} (Pasada)`
        : isBarberClickable
        ? `${slot} — ${bookedInfo.clientName || "Cliente"}`
        : isOccupied
        ? `${slot} (Ocupado)`
        : slot;
      btn.disabled = isOccupied && !isBarberClickable;
      if (isOccupied) {
        btn.classList.add("occupied");
        if (state.selectedSlot === slot) {
          state.selectedSlot = null;
          els.btnStep2Next.disabled = true;
        }
      }

      if (state.selectedSlot === slot && !isOccupied) {
        btn.classList.add("selected");
      }

      btn.addEventListener("click", () => {
        if (isBarberClickable) {
          openBarberRescheduleModal(bookedInfo, dayObj);
          return;
        }
        state.selectedSlot = slot;
        els.btnStep2Next.disabled = false;
        els.slotsGrid.querySelectorAll(".choice-pill").forEach((pill) => {
          pill.classList.toggle("selected", pill === btn);
        });
      });

      els.slotsGrid.appendChild(btn);
    });

    updateWaitlistBoxVisibility(dayObj, availableSlotsCount === 0 && !remoteError);
  }

  function generateTimeSlots(openStr, closeStr, intervalMinutes) {
    const [openH, openM] = openStr.split(":").map(Number);
    const [closeH, closeM] = closeStr.split(":").map(Number);
    let current = openH * 60 + openM;
    const end = closeH * 60 + closeM;
    const result = [];

    while (current < end) {
      const h = Math.floor(current / 60);
      const m = current % 60;
      result.push(`${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
      current += intervalMinutes;
    }
    return result;
  }

  function getLoyaltyPromoConfig() {
    const promo = state.config?.loyaltyPromo || {};
    return {
      enabled: Boolean(promo.enabled),
      showPopupOnOpen: Boolean(promo.showPopupOnOpen),
      requiredCuts: Number(promo.requiredCuts) > 0 ? Number(promo.requiredCuts) : 4,
      popupTitle: promo.popupTitle || "¡Tarjeta VIP ManuBarbershop!",
      popupSubtitle: promo.popupSubtitle || "Acumula 4 cortes y tu 5to corte te sale GRATIS.",
      popupBadge: promo.popupBadge || "PROMOCIÓN ACTIVA",
      popupButtonText: promo.popupButtonText || "¡Quiero aprovecharla!",
    };
  }

  function normalizeVePhone(phone) {
    let digits = String(phone || "").replace(/\D/g, "");
    if (digits.startsWith("584") && digits.length === 12) {
      digits = "0" + digits.slice(2);
    }
    return digits;
  }

  function isLoyaltyFreeCutActive() {
    return (
      getLoyaltyPromoConfig().enabled &&
      Boolean(state.loyalty?.wonFreeCut) &&
      !state.loyalty?.hasDoubtfulPayment &&
      hasPagoMovilCapture()
    );
  }

  function getWheelSlices() {
    const opts = Array.isArray(state.config?.loyaltyPromo?.wheelOptions)
      ? state.config.loyaltyPromo.wheelOptions
      : [
          { id: "lose", label: "No te ganaste el corte" },
          { id: "free", label: "Corte gratis" },
          { id: "plus3", label: "Suma 3 cortes para el gratis" },
        ];
    const base = opts.slice(0, 3);
    while (base.length < 3) {
      base.push({ id: "lose", label: "No te ganaste el corte" });
    }
    return [base[0], base[1], base[2], base[0], base[1], base[2]];
  }

  function drawLoyaltyWheel() {
    const canvas = els.loyaltyWheelCanvas;
    if (!canvas || !canvas.getContext) return;
    const ctx = canvas.getContext("2d");
    const slices = getWheelSlices();
    const count = slices.length;
    const arc = (Math.PI * 2) / count;
    const cx = canvas.width / 2;
    const cy = canvas.height / 2;
    const radius = cx - 4;
    const colors = ["#111827", "#ea580c", "#b45309"];

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    slices.forEach((slice, i) => {
      const start = i * arc - Math.PI / 2;
      const end = start + arc;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, radius, start, end);
      ctx.closePath();
      ctx.fillStyle = colors[i % colors.length];
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.22)";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(start + arc / 2);
      ctx.textAlign = "right";
      ctx.fillStyle = "#f8fafc";
      ctx.font = "bold 10px Inter, sans-serif";
      const shortLabel =
        slice.id === "free"
          ? "Corte gratis"
          : slice.id === "plus3"
          ? "+3 cortes"
          : "Sigue intentando";
      ctx.fillText(shortLabel, radius - 12, 4);
      ctx.restore();
    });
  }

  let wheelRotationDeg = 0;

  const VIP_SPIN_STORAGE_KEY = "manubarbershop_vip_spin_pending_v1";
  const VIP_PRIZE_STORAGE_KEY = "manubarbershop_vip_prize_pending_v1";

  function loadVipPrizeMap() {
    try {
      const raw = localStorage.getItem(VIP_PRIZE_STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  function getVipPrizePending(phone) {
    const normalized = normalizeVePhone(phone);
    if (normalized.length !== 11) return null;
    return loadVipPrizeMap()[normalized] || null;
  }

  function setVipPrizePending(phone, prizeObj) {
    const normalized = normalizeVePhone(phone);
    if (normalized.length !== 11) return;
    try {
      const map = loadVipPrizeMap();
      if (prizeObj) {
        map[normalized] = prizeObj;
      } else {
        delete map[normalized];
      }
      localStorage.setItem(VIP_PRIZE_STORAGE_KEY, JSON.stringify(map));
    } catch {
      // ignore storage errors
    }
  }

  function loadVipSpinMap() {
    try {
      const raw = localStorage.getItem(VIP_SPIN_STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  function isVipSpinPending(phone) {
    const normalized = normalizeVePhone(phone);
    if (normalized.length !== 11) return false;
    return Boolean(loadVipSpinMap()[normalized]);
  }

  function setVipSpinPending(phone, pending) {
    const normalized = normalizeVePhone(phone);
    if (normalized.length !== 11) return;
    try {
      const map = loadVipSpinMap();
      if (pending) {
        map[normalized] = true;
      } else {
        delete map[normalized];
      }
      localStorage.setItem(VIP_SPIN_STORAGE_KEY, JSON.stringify(map));
    } catch {
      // ignore storage errors
    }
  }

  async function spinLoyaltyWheel() {
    const phone = state.loyalty?.phone || normalizeVePhone(els.clientPhone?.value || "");
    const canSpin = Boolean(state.loyalty?.isFreeCut) || isVipSpinPending(phone);
    if (state.loyalty?.wheelSpun || getVipPrizePending(phone) || !canSpin) return;
    if (state.loyalty) {
      state.loyalty.isFreeCut = true;
      state.loyalty.phone = phone;
    }
    const slices = getWheelSlices();
    const targetIndex = Math.floor(Math.random() * slices.length);
    const chosen = slices[targetIndex];

    state.loyalty.wheelSpun = true;
    if (els.btnSpinWheel) els.btnSpinWheel.disabled = true;

    const sliceDeg = 360 / slices.length;
    const targetAngle = 360 - (targetIndex * sliceDeg + sliceDeg / 2);
    wheelRotationDeg += 360 * 5 + ((targetAngle - (wheelRotationDeg % 360) + 360) % 360);
    if (els.loyaltyWheelCanvas) {
      els.loyaltyWheelCanvas.style.transform = `rotate(${wheelRotationDeg}deg)`;
    }

    const endpointUrl = state.config?.bookings?.endpointUrl;
    const promo = getLoyaltyPromoConfig();
    if (endpointUrl && state.loyalty?.phone) {
      try {
        const spinRes = await fetch(endpointUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            action: "spinWheel",
            phone: state.loyalty.phone,
            outcome: chosen.id,
            requiredCuts: promo.requiredCuts,
          }),
          redirect: "follow",
        });
        const spinData = await spinRes.json().catch(() => null);
        if (spinData && spinData.ok === false && spinData.blockedByDoubtful) {
          state.loyalty.wheelSpun = false;
          state.loyalty.hasDoubtfulPayment = true;
          if (els.loyaltyWheelResult) {
            els.loyaltyWheelResult.textContent = `⚠️ ${spinData.message}`;
            els.loyaltyWheelResult.hidden = false;
          }
          renderLoyaltyCard(false);
          updateSummary();
          return;
        }
      } catch (err) {
        console.warn("[Ruleta VIP] No se pudo sincronizar el giro:", err);
      }
    }

    setTimeout(() => {
      setVipSpinPending(state.loyalty?.phone, false);
      if (chosen.id === "free") {
        setVipPrizePending(state.loyalty?.phone, {
          prize: chosen.id,
          label: chosen.label,
          date: new Date().toISOString(),
          status: "pendiente_canje",
        });
        state.loyalty.wonFreeCut = true;
        state.loyalty.isFreeCut = true;
        if (els.loyaltyWheelResult) {
          els.loyaltyWheelResult.textContent = "🎉 ¡Felicidades! Ganaste un Corte gratis (Sujeto a verificación del pago).";
          els.loyaltyWheelResult.hidden = false;
        }
        if (els.btnWheelWhatsapp) els.btnWheelWhatsapp.hidden = false;
      } else if (chosen.id === "plus3") {
        setVipPrizePending(state.loyalty?.phone, null);
        state.loyalty.cutsCount = Math.min(3, promo.requiredCuts);
        state.loyalty.isFreeCut = false;
        state.loyalty.wheelSpun = false;
        if (els.btnWheelWhatsapp) els.btnWheelWhatsapp.hidden = true;
        if (els.loyaltyWheelResult) {
          els.loyaltyWheelResult.textContent = "⭐ ¡Genial! Sumaste 3 cortes para tu próximo premio.";
          els.loyaltyWheelResult.hidden = false;
        }
      } else {
        setVipPrizePending(state.loyalty?.phone, null);
        state.loyalty.cutsCount = 0;
        state.loyalty.isFreeCut = false;
        state.loyalty.wheelSpun = false;
        if (els.btnWheelWhatsapp) els.btnWheelWhatsapp.hidden = true;
        if (els.loyaltyWheelResult) {
          els.loyaltyWheelResult.textContent = "Sigue intentando en tu próxima visita. ¡Tu ciclo se reinició a 0/4!";
          els.loyaltyWheelResult.hidden = false;
        }
      }
      renderLoyaltyCard(false);
      updateSummary();
    }, 4300);
  }

  function getReferralDiscountUsd() {
    const raw = Number(state.config?.referrals?.discountUsd);
    return Number.isFinite(raw) && raw >= 0 ? raw : 1;
  }

  function hasPagoMovilCapture() {
    return Boolean(
      paymentState.captureFile || paymentState.captureCompressed || paymentState.captureUrl
    );
  }

  function updatePromoEligibilityUi() {
    const hasCapture = hasPagoMovilCapture();
    if (els.promoEligibilityMsg) {
      els.promoEligibilityMsg.textContent = hasCapture
        ? "Capture adjunto: promos habilitadas (sujetas a verificación del comprobante)."
        : "Sin capture de Pago Móvil no aplican promos (ruleta ni referidos).";
      els.promoEligibilityMsg.classList.toggle("is-eligible", hasCapture);
    }
    if (els.referralEnabled) {
      els.referralEnabled.disabled = !hasCapture;
      if (!hasCapture && els.referralEnabled.checked) {
        els.referralEnabled.checked = false;
        if (els.referralNameGroup) els.referralNameGroup.hidden = true;
      }
    }
    if (els.btnSpinWheel) {
      els.btnSpinWheel.disabled = Boolean(state.loyalty?.wheelSpun);
    }
  }

  function isReferralActive() {
    return Boolean(els.referralEnabled?.checked && hasPagoMovilCapture() && !state.loyalty?.hasDoubtfulPayment);
  }

  function getSelectedExtras() {
    const chips = document.querySelectorAll("#booking-extras-list .extra-chip.is-selected");
    return Array.from(chips).map((chip) => ({
      id: chip.dataset.extraId || "",
      name: chip.dataset.extraName || chip.textContent.trim(),
      price: Number(chip.dataset.extraPrice) || 0,
    }));
  }

  function getExtrasTotalUsd() {
    return getSelectedExtras().reduce((sum, item) => sum + item.price, 0);
  }

  function getEffectiveServicePrice() {
    const unitPrice = Number(state.selectedService?.price || 0);
    const cuts = getCutsCount();
    let total = isLoyaltyFreeCutActive()
      ? Math.max(0, unitPrice * (cuts - 1))
      : unitPrice * cuts;
    total += getExtrasTotalUsd();
    if (isReferralActive()) {
      total = Math.max(0, total - getReferralDiscountUsd());
    }
    return total;
  }

  function renderLoyaltyCard(loading = false) {
    if (!els.loyaltyCardBox || !els.loyaltyStampsGrid || !els.loyaltyCardStatus) return;
    const promo = getLoyaltyPromoConfig();
    const normalized = normalizeVePhone(els.clientPhone?.value || "");

    if (!promo.enabled || normalized.length !== 11) {
      els.loyaltyCardBox.hidden = true;
      return;
    }

    els.loyaltyCardBox.hidden = false;
    const req = promo.requiredCuts;
    const pendingSpin = isVipSpinPending(normalized);
    const pendingPrize = getVipPrizePending(normalized);
    const cuts = (pendingSpin || pendingPrize) ? req : Math.min(Number(state.loyalty.cutsCount) || 0, req);
    const isFree = Boolean(state.loyalty.isFreeCut) || pendingSpin || Boolean(pendingPrize);
    if (cuts >= req && !state.loyalty?.wheelSpun && !pendingPrize) {
      setVipSpinPending(normalized, true);
    }

    if (loading) {
      els.loyaltyCardStatus.textContent = "Consultando...";
    } else if (state.loyalty?.hasDoubtfulPayment) {
      els.loyaltyCardStatus.textContent = "⚠️ Pago marcado como dudoso: promos bloqueadas hasta verificar con el barbero.";
    } else if (state.loyalty?.wonFreeCut || pendingPrize?.prize === "free") {
      els.loyaltyCardStatus.textContent = "🎉 ¡Corte gratis ganado! (Sujeto a verificación del pago)";
    } else if (isFree) {
      els.loyaltyCardStatus.textContent = "¡Ruleta VIP desbloqueada! (Sujeto a verificación del pago)";
    } else {
      els.loyaltyCardStatus.textContent = `${cuts} de ${req} cortes`;
    }

    const stamps = [];
    for (let i = 1; i <= req; i++) {
      const filled = i <= cuts;
      stamps.push(
        `<div class="loyalty-stamp ${filled ? "is-filled" : ""}">${filled ? "✓" : i}</div>`
      );
    }
    stamps.push(
      `<div class="loyalty-stamp is-free ${isFree || state.loyalty?.wonFreeCut ? "is-free-ready" : ""}">RULETA</div>`
    );
    els.loyaltyStampsGrid.innerHTML = stamps.join("");

    if (els.loyaltyWheelBox) {
      const showWheel = !loading && (isFree || pendingSpin || Boolean(pendingPrize) || state.loyalty?.wheelSpun);
      els.loyaltyWheelBox.hidden = !showWheel;
      if (els.btnWheelWhatsapp) {
        els.btnWheelWhatsapp.hidden = !(Boolean(state.loyalty?.wonFreeCut) || pendingPrize?.prize === "free");
      }
      if (showWheel) {
        drawLoyaltyWheel();
        if (els.btnSpinWheel) {
          els.btnSpinWheel.disabled = Boolean(state.loyalty?.wheelSpun) || Boolean(pendingPrize) || Boolean(state.loyalty?.hasDoubtfulPayment);
        }
      }
    }
  }

  async function fetchLoyaltyStatus(phone) {
    const promo = getLoyaltyPromoConfig();
    const normalized = normalizeVePhone(phone);
    if (!promo.enabled || normalized.length !== 11) {
      state.loyalty = { cutsCount: 0, freeCutsEarned: 0, isFreeCut: false, loaded: false, phone: "" };
      renderLoyaltyCard(false);
      updateSummary();
      return;
    }

    const endpointUrl = state.config?.bookings?.endpointUrl;
    if (!endpointUrl) return;

    renderLoyaltyCard(true);
    try {
      const url = `${endpointUrl}?action=loyalty&phone=${encodeURIComponent(normalized)}&requiredCuts=${promo.requiredCuts}&t=${Date.now()}`;
      const res = await fetch(url, { cache: "no-store" });
      const data = await res.json();
      if (data && data.ok) {
        const remoteCuts = Number(data.cutsCount) || 0;
        const remoteIsFree = Boolean(data.isFreeCut);
        const hadPending = isVipSpinPending(normalized) || (state.loyalty?.phone === normalized && state.loyalty?.cutsCount >= promo.requiredCuts);
        const keepPending = hadPending && remoteCuts === 0 && !remoteIsFree;
        state.loyalty = {
          cutsCount: keepPending ? promo.requiredCuts : remoteCuts,
          freeCutsEarned: Number(data.freeCutsEarned) || 0,
          isFreeCut: Boolean(data.hasDoubtfulPayment) ? false : (keepPending ? true : remoteIsFree),
          hasDoubtfulPayment: Boolean(data.hasDoubtfulPayment),
          wonFreeCut: Boolean(data.hasDoubtfulPayment) ? false : (state.loyalty?.phone === normalized ? Boolean(state.loyalty?.wonFreeCut) : false),
          wheelSpun: state.loyalty?.phone === normalized ? Boolean(state.loyalty?.wheelSpun) : false,
          loaded: true,
          phone: normalized,
        };
      }
    } catch (err) {
      console.warn("[Fidelización] No se pudo consultar progreso:", err);
    }
    renderLoyaltyCard(false);
    updateSummary();
    fetchAndRenderClientBonoBanner(normalized);
  }

  let loyaltyRotateTimer = null;

  function stopLoyaltyNoticeRotation() {
    if (loyaltyRotateTimer) {
      clearInterval(loyaltyRotateTimer);
      loyaltyRotateTimer = null;
    }
  }

  function initLoyaltyPromoModal() {
    if (!els.loyaltyPromoModal) return;
    stopLoyaltyNoticeRotation();

    const promo = getLoyaltyPromoConfig();
    const rawPromo = state.config?.loyaltyPromo || {};
    const popupOv = state.adminPopupNoticesOverride || null;
    const isPopupEnabled =
      popupOv && typeof popupOv.enabled === "boolean"
        ? popupOv.enabled
        : promo.enabled && promo.showPopupOnOpen;
    if (!isPopupEnabled) {
      els.loyaltyPromoModal.hidden = true;
      return;
    }

    const rawList = popupOv && Array.isArray(popupOv.notices)
      ? popupOv.notices
      : Array.isArray(rawPromo.notices)
      ? rawPromo.notices
      : Array.isArray(rawPromo.slides)
      ? rawPromo.slides
      : [];

    const notices = rawList.length
      ? rawList
          .filter((item) => item && item.active !== false && item.deleted !== true && (item.title || item.subtitle || item.badge))
          .map((item) => ({
            id: item.id || "",
            badge: item.badge || promo.popupBadge,
            title: item.title || promo.popupTitle,
            subtitle: item.subtitle || promo.popupSubtitle,
            buttonText: item.buttonText || promo.popupButtonText,
            linkUrl: String(item.linkUrl || "").trim(),
            durationSeconds: Number(item.durationSeconds) || 0,
          }))
      : popupOv && Array.isArray(popupOv.notices)
      ? []
      : [
          {
            badge: promo.popupBadge,
            title: promo.popupTitle,
            subtitle: promo.popupSubtitle,
            buttonText: promo.popupButtonText,
            linkUrl: "",
            durationSeconds: 0,
          },
        ];

    if (!notices.length) {
      els.loyaltyPromoModal.hidden = true;
      return;
    }

    let currentIndex = 0;

    let linkEl = document.getElementById("loyalty-modal-link-btn");
    if (!linkEl && els.loyaltyModalClose && els.loyaltyModalClose.parentElement) {
      linkEl = document.createElement("a");
      linkEl.id = "loyalty-modal-link-btn";
      linkEl.className = "loyalty-modal-link-btn";
      linkEl.target = "_blank";
      linkEl.rel = "noopener noreferrer";
      linkEl.hidden = true;
      els.loyaltyModalClose.parentElement.insertBefore(linkEl, els.loyaltyModalClose);
    }

    const renderNotice = (idx) => {
      currentIndex = (idx + notices.length) % notices.length;
      const item = notices[currentIndex];
      if (els.loyaltyModalBadge) els.loyaltyModalBadge.textContent = item.badge;
      if (els.loyaltyModalTitle) els.loyaltyModalTitle.textContent = item.title;
      if (els.loyaltyModalSubtitle) els.loyaltyModalSubtitle.textContent = item.subtitle;
      if (els.loyaltyModalClose) els.loyaltyModalClose.textContent = item.buttonText;
      if (linkEl) {
        if (item.linkUrl && (/^https?:\/\//i.test(item.linkUrl) || /^tel:/i.test(item.linkUrl) || /^mailto:/i.test(item.linkUrl))) {
          linkEl.href = item.linkUrl;
          linkEl.textContent = "Ver enlace";
          linkEl.hidden = false;
        } else {
          linkEl.hidden = true;
        }
      }
      if (els.loyaltyModalDots) {
        els.loyaltyModalDots.querySelectorAll(".loyalty-modal-dot").forEach((dot, i) => {
          dot.classList.toggle("is-active", i === currentIndex);
          dot.setAttribute("aria-selected", i === currentIndex ? "true" : "false");
        });
      }
    };

    const allowSwitch = rawPromo.allowSwitchNotices !== false;
    if (els.loyaltyModalNav) {
      els.loyaltyModalNav.hidden = notices.length <= 1 || !allowSwitch;
    }

    if (els.loyaltyModalDots) {
      els.loyaltyModalDots.innerHTML = "";
      if (notices.length > 1 && allowSwitch) {
        notices.forEach((_, i) => {
          const dot = document.createElement("button");
          dot.type = "button";
          dot.className = "loyalty-modal-dot";
          dot.setAttribute("role", "tab");
          dot.setAttribute("aria-label", `Aviso ${i + 1}`);
          dot.addEventListener("click", () => renderNotice(i));
          els.loyaltyModalDots.appendChild(dot);
        });
      }
    }

    if (els.loyaltyModalPrev) {
      els.loyaltyModalPrev.onclick = () => renderNotice(currentIndex - 1);
    }
    if (els.loyaltyModalNext) {
      els.loyaltyModalNext.onclick = () => renderNotice(currentIndex + 1);
    }

    renderNotice(0);
    els.loyaltyPromoModal.hidden = false;

    const customDur = notices[0]?.durationSeconds > 0 ? notices[0].durationSeconds * 1000 : 0;
    const rotateMs = customDur || Number(rawPromo.rotateIntervalMs) || 0;
    if (notices.length > 1 && rotateMs >= 2000) {
      loyaltyRotateTimer = setInterval(() => {
        if (els.loyaltyPromoModal.hidden) {
          stopLoyaltyNoticeRotation();
          return;
        }
        renderNotice(currentIndex + 1);
      }, rotateMs);
    }
  }

  // --- Paso 3: Resumen y Datos del Cliente ---
  function updateSummary() {
    const cuts = getCutsCount();
    const blocksNeeded = getRequiredBlocksCount();
    const interval = getSlotIntervalMinutes();
    const requiredSlots =
      state.selectedSlot ? getConsecutiveSlots(state.selectedSlot, blocksNeeded) : [];

    els.summaryBarber.textContent = state.selectedBarber ? state.selectedBarber.name : "—";
    if (!state.selectedService) {
      els.summaryService.textContent = "—";
      els.summaryDuration.textContent = "—";
    } else if (cuts > 1) {
      els.summaryService.textContent = `${state.selectedService.name} (x${cuts} cortes)`;
      els.summaryDuration.textContent = `${getTotalDurationMinutes()} min (${blocksNeeded} bloques de ${interval} min)`;
    } else {
      els.summaryService.textContent = state.selectedService.name;
      els.summaryDuration.textContent = state.selectedService.duration || "—";
    }

    els.summaryDatetime.textContent =
      state.selectedDay && state.selectedSlot
        ? blocksNeeded > 1
          ? `${state.selectedDay.day} · ${requiredSlots.join(", ")}`
          : `${state.selectedDay.day} · ${state.selectedSlot}`
        : "—";

    if (!state.selectedService) {
      els.summaryPrice.textContent = "—";
    } else if (isLoyaltyFreeCutActive() && cuts === 1) {
      els.summaryPrice.textContent = "$0 USD (Bs. 0,00) · 5to corte GRATIS";
    } else {
      const notes = [];
      if (isLoyaltyFreeCutActive() && cuts > 1) notes.push("1 corte GRATIS por Tarjeta VIP");
      if (isReferralActive()) notes.push(`-$${getReferralDiscountUsd().toFixed(2)} por referido`);
      const suffix = notes.length ? ` (${notes.join(" · ")})` : "";
      els.summaryPrice.textContent = `${formatPrice(getEffectiveServicePrice())}${suffix}`;
    }
  }

  function buildBookingMessage(captureAttachedInShare = true) {
    const name = els.clientName.value.trim();
    const phone = els.clientPhone.value.trim();
    const companion = els.companionName?.value.trim() || "";
    const notes = els.clientNotes.value.trim();
    const cuts = getCutsCount();
    const blocksNeeded = getRequiredBlocksCount();
    const requiredSlots =
      state.selectedSlot ? getConsecutiveSlots(state.selectedSlot, blocksNeeded) : [];
    const effectivePrice = getEffectiveServicePrice();
    const durationText =
      cuts > 1
        ? `${getTotalDurationMinutes()} min (${blocksNeeded} bloques de ${getSlotIntervalMinutes()} min)`
        : state.selectedService?.duration || "";
    const slotsText =
      blocksNeeded > 1 ? requiredSlots.join(", ") : state.selectedSlot || "";

    const lines = [
      "Hola ManuBarbershop, quiero confirmar mi cita:",
      `• Barbero: ${state.selectedBarber?.name || "Manu"}`,
      `• Servicio: ${state.selectedService?.name || ""}${cuts > 1 ? ` (x${cuts} cortes)` : ""} (${formatPrice(effectivePrice)})`,
      `• Duración: ${durationText}`,
      `• Día y hora: ${state.selectedDay?.day || ""} · ${slotsText}`,
      `• Cliente: ${name}`,
      `• Teléfono: ${phone}`,
    ];

    if (cuts > 1 && companion) {
      lines.push(`• Acompañante(s): ${companion}`);
    }

    const selectedExtras = getSelectedExtras();
    if (selectedExtras.length) {
      lines.push(
        `• Extras: ${selectedExtras.map((e) => `${e.name} (+$${e.price})`).join(", ")}`
      );
    }

    const hasCapture = hasPagoMovilCapture();

    if (hasCapture && isLoyaltyFreeCutActive()) {
      lines.push("🎁 ¡Aplica 5to corte GRATIS (Tarjeta VIP)!");
    } else if (getLoyaltyPromoConfig().enabled && state.loyalty?.loaded) {
      const req = getLoyaltyPromoConfig().requiredCuts;
      lines.push(`⭐ Tarjeta VIP: ${state.loyalty.cutsCount}/${req} cortes acumulados`);
    }

    const referralName = els.referralName?.value.trim() || "";
    if (hasCapture && isReferralActive()) {
      lines.push(
        `🤝 Descuento referido: -$${getReferralDiscountUsd().toFixed(2)} USD (Recomendado por: ${referralName})`
      );
    }

    if (hasCapture) {
      lines.push("• Promociones (ruleta / referidos): Habilitadas (sujetas a verificación del comprobante).");
    } else {
      lines.push("• Promociones (ruleta / referidos): NO aplican por falta de capture de Pago Móvil.");
    }

    if (notes) {
      lines.push(`• Nota: ${notes}`);
    }

    // Nota: wa.me solo admite texto (?text=...) y no permite adjuntar archivos binarios desde el navegador.
    // Por eso incluimos la URL pública absoluta para que WhatsApp genere la vista previa de la foto.
    if (selectedCutStyle?.publicUrl) {
      lines.push(`• Foto de referencia (${getGallerySectionLabel(selectedCutStyle.section)}): ${selectedCutStyle.publicUrl}`);
    }

    if (hasCapture) {
      const usdAmount = getPagoMovilEffectiveUsd();
      const bsText = formatBs(usdAmount) || "—";
      const rate = getEffectiveBcvRate();
      const ref = (els.pagoMovilRef?.value || paymentState.reference || "").trim();
      lines.push("• Estado de pago: Ya pagué");
      lines.push(
        `• Monto pagado: $${usdAmount.toFixed(2)} USD / ${bsText}${rate ? ` (Tasa BCV: ${rate.toFixed(2)} Bs./USD)` : ""}`
      );
      if (ref) {
        lines.push(`• Referencia: ${ref}`);
      }
      if (paymentState.captureUrl) {
        lines.push(`• Capture: ${paymentState.captureUrl}`);
      } else if (captureAttachedInShare) {
        lines.push("• Capture: Adjunto en este chat.");
      } else {
        lines.push("• Capture: Pendiente por enviar en este chat (adjuntar manual).");
      }
    } else {
      lines.push("• Estado de pago: No ha pagado");
    }

    return lines.join("\n");
  }

  function getPagoMovilConfig() {
    const pm = state.config?.pagoMovil || {};
    const hasCustomBank = Boolean(String(pm.bank || "").trim());
    return {
      bank: String(pm.bank || "0172").trim(),
      bankName: hasCustomBank ? String(pm.bankName || "").trim() : String(pm.bankName || "Bancamiga").trim(),
      phone: String(pm.phone || "04245007489").trim(),
      id: String(pm.id || "24141681").trim(),
    };
  }

  function getPagoMovilEffectiveUsd() {
    if (state.selectedService) {
      return getEffectiveServicePrice();
    }
    return Number(state.config?.services?.[0]?.price || 5);
  }

  function getPagoMovilExactBsNumeric(usdAmount) {
    const bsValue = convertUsdToBs(usdAmount);
    return bsValue === null ? "" : bsValue.toFixed(2);
  }

  function getPagoMovilCleanId(rawId) {
    return String(rawId || "").replace(/[^0-9A-Za-z]/g, "");
  }

  function renderPagoMovilDetails() {
    if (!els.pagoMovilDetails) return;
    const pm = getPagoMovilConfig();
    const usdAmount = getPagoMovilEffectiveUsd();
    const bsText = formatBs(usdAmount) || "—";
    const exactBsCopy = getPagoMovilExactBsNumeric(usdAmount);
    const cleanId = getPagoMovilCleanId(pm.id);
    const bankDisplay = `${pm.bank}${pm.bankName ? ` (${pm.bankName})` : ""}`;

    const rows = [
      { label: "Banco", value: bankDisplay, copyValue: pm.bank },
      { label: "Cédula / RIF", value: cleanId, copyValue: cleanId },
      { label: "Teléfono", value: pm.phone, copyValue: pm.phone },
      { label: "Monto exacto (BCV)", value: bsText, copyValue: exactBsCopy || bsText },
    ];

    els.pagoMovilDetails.innerHTML = rows
      .map(
        (row) => `
        <div class="pago-movil-row">
          <div class="pago-movil-row-info">
            <span class="pago-movil-row-label">${escapeHtml(row.label)}</span>
            <span class="pago-movil-row-value">${escapeHtml(row.value)}</span>
          </div>
          <button
            type="button"
            class="btn btn-secondary pago-movil-row-copy-btn"
            data-copy-value="${escapeHtml(row.copyValue)}"
          >Copiar</button>
        </div>`
      )
      .join("");
  }

  const paymentState = {
    reference: "",
    captureFile: null,
    captureCompressed: null,
    captureUrl: "",
  };

  function compressCaptureImage(file, maxDim = 1024, quality = 0.75) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("No se pudo leer la imagen."));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("Formato de imagen inválido."));
        img.onload = () => {
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            if (width >= height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, width, height);
          const dataUrl = canvas.toDataURL("image/jpeg", quality);
          const base64 = dataUrl.split(",")[1] || "";
          resolve({
            dataUrl,
            base64,
            mimeType: "image/jpeg",
            fileName: (file.name || "capture").replace(/\.[^.]+$/, "") + ".jpg",
          });
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  /*
   * Código de referencia para Google Apps Script (doPost) para guardar el capture en Google Drive:
   *
   * if (data.action === "uploadCapture" && data.base64) {
   *   var folderName = "ManuBarbershop_Captures";
   *   var folders = DriveApp.getFoldersByName(folderName);
   *   var folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(folderName);
   *   var bytes = Utilities.base64Decode(data.base64);
   *   var blob = Utilities.newBlob(bytes, data.mimeType || "image/jpeg", data.fileName || "capture.jpg");
   *   var file = folder.createFile(blob);
   *   file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
   *   return ContentService.createTextOutput(JSON.stringify({ ok: true, url: file.getUrl() }))
   *     .setMimeType(ContentService.MimeType.JSON);
   * }
   */
  async function uploadCaptureToGas(compressed) {
    const endpoint = state.config?.bookings?.endpointUrl?.trim();
    if (!endpoint || !compressed?.base64) return "";
    try {
      const amountUsd = getPagoMovilEffectiveUsd();
      const bcvRate = getEffectiveBcvRate() || 0;
      const amountBs = convertUsdToBs(amountUsd, bcvRate) || 0;
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "uploadCapture",
          fileName: compressed.fileName,
          mimeType: compressed.mimeType,
          base64: compressed.base64,
          clientName: els.clientName?.value.trim() || "",
          clientPhone: els.clientPhone?.value.trim() || "",
          paymentRef: (els.pagoMovilRef?.value || paymentState.reference || "").trim(),
          day: state.selectedDay?.day || "",
          slot: state.selectedSlot || "",
          serviceId: state.selectedService?.id || "",
          serviceName: state.selectedService?.name || "",
          amountUsd,
          bcvRate,
          amountBs,
        }),
      });
      if (!res.ok) return "";
      const data = await res.json();
      if (barberMode.active) {
        setTimeout(() => pollBarberNotificationsIncremental(false), 500);
      }
      return data?.ok && data?.url ? String(data.url) : "";
    } catch (err) {
      console.warn("No se pudo subir el capture a Google Apps Script:", err);
      return "";
    }
  }

  function buildPagoMovilWhatsappMessage() {
    const name = els.clientName?.value.trim() || "";
    const serviceName = state.selectedService?.name || "";
    const cuts = getCutsCount();
    const usdAmount = getPagoMovilEffectiveUsd();
    const bsText = formatBs(usdAmount) || "—";
    const rate = getEffectiveBcvRate();

    const lines = ["Hola ManuBarbershop, ya realicé el Pago Móvil:"];
    if (name) lines.push(`Cliente: ${name}`);
    if (serviceName) {
      lines.push(`Servicio: ${serviceName}${cuts > 1 ? ` (x${cuts} cortes)` : ""}`);
    }
    lines.push(
      `Monto: $${usdAmount.toFixed(2)} USD / ${bsText}${rate ? ` (Tasa BCV: ${rate.toFixed(2)} Bs./USD)` : ""}`
    );
    lines.push("Referencia: ");
    lines.push("Adjunto capture del Pago Móvil.");
    return lines.join("\n");
  }

  async function copyTextWithFallback(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (err) {
        console.warn("navigator.clipboard.writeText falló, usando respaldo:", err);
      }
    }

    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "-9999px";
    textarea.style.left = "-9999px";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();

    let copied = false;
    try {
      copied = document.execCommand("copy");
    } catch (err) {
      console.warn("Respaldo execCommand('copy') falló:", err);
    } finally {
      document.body.removeChild(textarea);
    }
    return copied;
  }

  function showCopyFeedback(button, defaultLabel) {
    if (!button) return;
    if (button._copyTimer) {
      clearTimeout(button._copyTimer);
    }
    button.textContent = "¡Copiado!";
    button.classList.add("is-copied");
    button._copyTimer = setTimeout(() => {
      button.textContent = defaultLabel;
      button.classList.remove("is-copied");
      button._copyTimer = null;
    }, 2000);
  }

  function renderConfirmation() {
    const name = els.clientName.value.trim();
    const phone = els.clientPhone.value.trim();
    const companion = els.companionName?.value.trim() || "";
    const notes = els.clientNotes.value.trim();
    const cuts = getCutsCount();
    const blocksNeeded = getRequiredBlocksCount();
    const requiredSlots =
      state.selectedSlot ? getConsecutiveSlots(state.selectedSlot, blocksNeeded) : [];
    const slotsText =
      blocksNeeded > 1 ? requiredSlots.join(", ") : state.selectedSlot || "";

    const referralName = els.referralName?.value.trim() || "";
    const effectivePrice = getEffectiveServicePrice();
    els.confirmDetails.innerHTML = `
      <div><strong>Barbero:</strong> ${escapeHtml(state.selectedBarber?.name || "")}</div>
      <div><strong>Servicio:</strong> ${escapeHtml(state.selectedService?.name || "")}${cuts > 1 ? ` (x${cuts} cortes)` : ""} (${escapeHtml(formatPrice(effectivePrice))})${isLoyaltyFreeCutActive() ? " · <strong>5to corte GRATIS</strong>" : ""}</div>
      <div><strong>Día y hora:</strong> ${escapeHtml(state.selectedDay?.day || "")} · ${escapeHtml(slotsText)}</div>
      <div><strong>Cliente:</strong> ${escapeHtml(name)} (${escapeHtml(phone)})</div>
      ${cuts > 1 && companion ? `<div><strong>Acompañante(s):</strong> ${escapeHtml(companion)}</div>` : ""}
      ${isReferralActive() ? `<div><strong>Referido (-$${getReferralDiscountUsd().toFixed(2)} USD):</strong> ${escapeHtml(referralName)}</div>` : ""}
      ${notes ? `<div><strong>Nota:</strong> ${escapeHtml(notes)}</div>` : ""}
    `;

    renderPagoMovilDetails();

    if (els.reminderSummaryText) {
      els.reminderSummaryText.textContent =
        `Cita: ${state.selectedDay?.day || ""} · ${slotsText} (${state.selectedService?.name || ""}${cuts > 1 ? ` x${cuts}` : ""}). Llega 5 min antes o avisa con anticipación si necesitas cambiarla.`;
    }
  }

  function buildReminderText() {
    const cuts = getCutsCount();
    const blocksNeeded = getRequiredBlocksCount();
    const requiredSlots =
      state.selectedSlot ? getConsecutiveSlots(state.selectedSlot, blocksNeeded) : [];
    const slotsText =
      blocksNeeded > 1 ? requiredSlots.join(", ") : state.selectedSlot || "";
    return [
      "💈 Recordatorio de cita — ManuBarbershop",
      `📅 Día y hora: ${state.selectedDay?.day || ""} · ${slotsText}`,
      `✂️ Servicio: ${state.selectedService?.name || ""}${cuts > 1 ? ` (x${cuts} cortes)` : ""}`,
      "🏠 Servicio a domicilio: por favor ten listo un espacio cómodo e iluminado para tu corte. Si necesitas reprogramar o cancelar, avisa con anticipación.",
    ].join("\n");
  }

  const APP_RATING_STORAGE_KEY = "manubarbershop_app_rating_v1";
  const PHOTO_VOTES_STORAGE_KEY = "manubarbershop_photo_votes_v1";
  const PHOTO_COUNTS_STORAGE_KEY = "manubarbershop_photo_counts_v1";

  function loadAppRatingSummaryLocal() {
    try {
      const raw = localStorage.getItem(APP_RATING_STORAGE_KEY);
      return raw ? JSON.parse(raw) : { goldTotal: 0, redTotal: 0 };
    } catch {
      return { goldTotal: 0, redTotal: 0 };
    }
  }

  function updateAppRatingBadge(summary) {
    const goldEl = document.getElementById("app-rating-gold-val");
    const redEl = document.getElementById("app-rating-red-val");
    if (goldEl) {
      goldEl.textContent = String(Number(summary?.goldTotal) || 0);
    }
    if (redEl) {
      redEl.textContent = String(Number(summary?.redTotal) || 0);
    }
  }

  async function fetchAppRatingSummary() {
    updateAppRatingBadge(loadAppRatingSummaryLocal());
    const endpoint = state.config?.bookings?.endpointUrl?.trim();
    if (!endpoint) return;
    try {
      const res = await fetch(`${endpoint}?action=appRatings&t=${Date.now()}`, { cache: "no-store" });
      const data = await res.json();
      if (data && data.ok) {
        const summary = {
          goldTotal: Number(data.goldTotal) || 0,
          redTotal: Number(data.redTotal) || 0,
        };
        localStorage.setItem(APP_RATING_STORAGE_KEY, JSON.stringify(summary));
        updateAppRatingBadge(summary);
      }
    } catch (err) {
      console.warn("[Calificaciones] Usando resumen local:", err);
    }
  }

  function getLocalPhotoVotes() {
    try {
      const raw = localStorage.getItem(PHOTO_VOTES_STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  function getLocalPhotoCounts() {
    try {
      const raw = localStorage.getItem(PHOTO_COUNTS_STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  let remotePhotoCounts = getLocalPhotoCounts();

  async function fetchPhotoRatings() {
    const endpoint = state.config?.bookings?.endpointUrl?.trim();
    if (!endpoint) return;
    try {
      const res = await fetch(`${endpoint}?action=photoRatings&t=${Date.now()}`, { cache: "no-store" });
      const data = await res.json();
      if (data && data.ok && data.photos) {
        remotePhotoCounts = data.photos;
        localStorage.setItem(PHOTO_COUNTS_STORAGE_KEY, JSON.stringify(remotePhotoCounts));
      }
    } catch (err) {
      console.warn("[FotosLikes] Usando conteo local:", err);
    }
  }

  function initAppRatingModule() {
    const badge = document.getElementById("app-rating-badge");
    const modal = document.getElementById("app-rating-modal");
    const closeBtn = document.getElementById("app-rating-close");
    const starsWrap = document.getElementById("rating-gold-stars");
    const redBtn = document.getElementById("rating-red-btn");
    const commentEl = document.getElementById("app-rating-comment");
    const submitBtn = document.getElementById("btn-submit-app-rating");
    const feedbackEl = document.getElementById("app-rating-feedback");
    const waBtn = document.getElementById("btn-app-rating-whatsapp");
    if (!badge || !modal) return;

    let selectedType = "gold";
    let selectedStars = 5;
    let lastSubmitted = null;

    const syncPickerUI = () => {
      if (starsWrap) {
        starsWrap.querySelectorAll(".star-pick").forEach((btn) => {
          const val = Number(btn.dataset.stars) || 0;
          btn.classList.toggle("is-selected", selectedType === "gold" && val <= selectedStars);
        });
      }
      if (redBtn) {
        redBtn.classList.toggle("is-selected", selectedType === "red");
      }
    };

    badge.addEventListener("click", () => {
      if (feedbackEl) feedbackEl.hidden = true;
      if (waBtn) waBtn.hidden = true;
      modal.hidden = false;
      syncPickerUI();
    });

    if (closeBtn) {
      closeBtn.addEventListener("click", () => {
        modal.hidden = true;
      });
    }
    modal.addEventListener("click", (e) => {
      if (e.target === modal) modal.hidden = true;
    });

    if (starsWrap) {
      starsWrap.querySelectorAll(".star-pick").forEach((btn) => {
        btn.addEventListener("click", () => {
          selectedType = "gold";
          selectedStars = Number(btn.dataset.stars) || 5;
          syncPickerUI();
        });
      });
    }

    if (redBtn) {
      redBtn.addEventListener("click", () => {
        selectedType = "red";
        syncPickerUI();
      });
    }

    if (submitBtn) {
      submitBtn.addEventListener("click", async () => {
        const comment = commentEl?.value.trim() || "";
        submitBtn.disabled = true;
        const endpoint = state.config?.bookings?.endpointUrl?.trim();
        let updatedSummary = null;

        if (endpoint) {
          try {
            const res = await fetch(endpoint, {
              method: "POST",
              headers: { "Content-Type": "text/plain;charset=utf-8" },
              body: JSON.stringify({
                action: "rateApp",
                type: selectedType,
                stars: selectedType === "gold" ? selectedStars : 1,
                comment,
              }),
              redirect: "follow",
            });
            const data = await res.json();
            if (data && data.ok) {
              updatedSummary = {
                goldTotal: Number(data.goldTotal) || 0,
                redTotal: Number(data.redTotal) || 0,
              };
            }
          } catch (err) {
            console.warn("[Calificaciones] Error enviando al servidor:", err);
          }
        }

        if (!updatedSummary) {
          const cur = loadAppRatingSummaryLocal();
          if (selectedType === "red") {
            updatedSummary = { ...cur, redTotal: (cur.redTotal || 0) + 1 };
          } else {
            updatedSummary = { ...cur, goldTotal: (cur.goldTotal || 0) + selectedStars };
          }
        }

        localStorage.setItem(APP_RATING_STORAGE_KEY, JSON.stringify(updatedSummary));
        updateAppRatingBadge(updatedSummary);
        lastSubmitted = { type: selectedType, stars: selectedStars, comment };

        if (feedbackEl) {
          feedbackEl.textContent =
            selectedType === "red"
              ? "Gracias por tu sinceridad. Tu calificación fue registrada."
              : `¡Gracias! Registramos tus ${selectedStars} estrellas doradas.`;
          feedbackEl.hidden = false;
        }
        if (waBtn) waBtn.hidden = false;
        if (commentEl) commentEl.value = "";
        submitBtn.disabled = false;
        setTimeout(() => {
          modal.hidden = true;
        }, 1600);
      });
    }

    if (waBtn) {
      waBtn.addEventListener("click", (e) => {
        e.preventDefault();
        if (!lastSubmitted) return;
        const lines = [
          "⭐ Calificación de ManuBarbershop App:",
          lastSubmitted.type === "red"
            ? "• Calificación: 🔴 Estrella roja (No me gustó)"
            : `• Calificación: ${"⭐".repeat(lastSubmitted.stars)} (${lastSubmitted.stars}/5 estrellas doradas)`,
          ...(lastSubmitted.comment ? [`• Comentario: ${lastSubmitted.comment}`] : []),
        ];
        openWhatsApp(getWhatsappNumber(), lines.join("\n"));
      });
    }
  }

  let currentGallerySection = "completedWorks";
  let currentLightboxItem = null;
  let selectedCutStyle = null;

  const PUBLIC_ASSET_BASE_URL = "https://manubarbershopapp.vercel.app";

  function getPublicAssetUrl(relativePath) {
    const clean = String(relativePath || "").trim().replace(/^\/+/, "");
    if (!clean) return "";
    if (/^https?:\/\//i.test(clean)) return clean;
    const base = PUBLIC_ASSET_BASE_URL.replace(/\/+$/, "");
    return `${base}/${clean}`;
  }

  function supportsFileShare() {
    return typeof navigator !== "undefined" && typeof navigator.share === "function" && typeof navigator.canShare === "function";
  }

  async function shareCutPhoto(imageUrl, text, fallbackItem, fallbackSection) {
    if (!supportsFileShare() || !imageUrl) {
      if (fallbackItem) openCutOrderWhatsApp(fallbackItem, fallbackSection);
      return;
    }
    try {
      const response = await fetch(imageUrl);
      const blob = await response.blob();
      const ext = (blob.type && blob.type.split("/")[1]) || "jpeg";
      const file = new File([blob], `corte-manubarbershop.${ext}`, { type: blob.type || "image/jpeg" });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], text });
        return;
      }
    } catch (err) {
      if (err && err.name === "AbortError") return;
      console.warn("[Share] No se pudo compartir archivo, usando wa.me:", err);
    }
    if (fallbackItem) {
      openCutOrderWhatsApp(fallbackItem, fallbackSection);
    } else {
      openWhatsApp(getWhatsappNumber(), text);
    }
  }

  function getGallerySectionLabel(section) {
    return section === "cutStyles" ? "Tipos de cortes" : "Trabajos realizados";
  }

  function buildCutWhatsappMessage(item, section) {
    const sectionLabel = getGallerySectionLabel(section);
    const cutName = item?.title || item?.id || "Corte de referencia";
    // wa.me no permite adjuntar binarios automáticamente desde navegador; enviamos URL pública para vista previa.
    const fileRef = getPublicAssetUrl(item?.image);
    const lines = [
      `Hola ManuBarbershop, quiero este corte:`,
      `• Estilo: ${cutName}`,
      `• Sección: ${sectionLabel}`,
    ];
    if (fileRef) {
      lines.push(`• Foto: ${fileRef}`);
    }
    return lines.join("\n");
  }

  function openCutOrderWhatsApp(item, section) {
    if (!item) return;
    openWhatsApp(getWhatsappNumber(), buildCutWhatsappMessage(item, section));
  }

  function bookWithCutStyle(item, section) {
    if (!item) return;
    const sectionLabel = getGallerySectionLabel(section);
    const cutName = item?.title || item?.id || "Corte de referencia";
    selectedCutStyle = {
      title: cutName,
      section,
      image: item.image,
      publicUrl: getPublicAssetUrl(item.image),
    };
    if (els.btnShareCutPhoto) {
      els.btnShareCutPhoto.hidden = !(supportsFileShare() && selectedCutStyle.publicUrl);
    }
    if (els.clientNotes) {
      const prefix = `Estilo deseado (${sectionLabel}): ${cutName}`;
      const existing = els.clientNotes.value.trim();
      els.clientNotes.value = existing && !existing.includes(cutName) ? `${prefix} | ${existing}` : prefix;
    }
    if (els.worksLightbox) els.worksLightbox.hidden = true;
    if (els.worksModal) els.worksModal.hidden = true;
    if (els.btnStartBooking) els.btnStartBooking.click();
  }

  let currentGalleryFilter = "all";

  function renderGallery(section = currentGallerySection) {
    if (!els.worksGrid || !els.worksEmpty) return;
    currentGallerySection = section === "cutStyles" ? "cutStyles" : "completedWorks";
    const isStyles = currentGallerySection === "cutStyles";

    if (els.worksModalTitle) {
      els.worksModalTitle.textContent = isStyles ? "Tipos de cortes" : "Trabajos realizados";
    }
    if (els.worksModalSubtitle) {
      els.worksModalSubtitle.textContent = isStyles
        ? "Estilos de referencia para elegir tu próximo corte en ManuBarbershop."
        : "Cortes, fades y acabados recientes en ManuBarbershop.";
    }
    if (els.worksTabWorks) {
      els.worksTabWorks.classList.toggle("is-active", !isStyles);
      els.worksTabWorks.setAttribute("aria-selected", String(!isStyles));
    }
    if (els.worksTabStyles) {
      els.worksTabStyles.classList.toggle("is-active", isStyles);
      els.worksTabStyles.setAttribute("aria-selected", String(isStyles));
    }

    const rawList = isStyles ? state.config?.cutStyles : state.config?.completedWorks;
    const works = Array.isArray(rawList) ? rawList : [];
    const filterTerm = currentGalleryFilter === "all" ? "" : currentGalleryFilter.toLowerCase();
    const validWorks = works.filter((w) => {
      if (!w || !w.image) return false;
      if (!filterTerm) return true;
      const haystack = `${w.title || ""} ${w.note || ""} ${w.image || ""}`.toLowerCase();
      if (filterTerm === "clásico") {
        return haystack.includes("clasico") || haystack.includes("clásico") || haystack.includes("classic");
      }
      return haystack.includes(filterTerm);
    });
    els.worksGrid.innerHTML = "";

    if (!validWorks.length) {
      els.worksEmpty.textContent = isStyles
        ? "Aún no hay estilos de referencia cargados en Tipos de cortes."
        : "Aún no hay fotos cargadas en la galería. Pronto subiremos nuevos trabajos.";
      els.worksEmpty.hidden = false;
      return;
    }

    els.worksEmpty.hidden = true;
    validWorks.forEach((work) => {
      const hasBeforeAfter =
        !isStyles &&
        Boolean(String(work.beforeImage || "").trim()) &&
        Boolean(String(work.afterImage || "").trim());

      const wrap = document.createElement("div");
      wrap.className = "work-card-wrap";

      const openLightboxForWork = () => {
        if (!els.worksLightbox) return;
        currentLightboxItem = { item: work, section: currentGallerySection };
        const baBox = document.getElementById("works-lightbox-ba");
        const baBefore = document.getElementById("works-lightbox-before");
        const baAfter = document.getElementById("works-lightbox-after");
        const baClip = document.getElementById("works-lightbox-before-wrap");
        const baDiv = document.getElementById("works-lightbox-divider");
        const baRange = document.getElementById("works-lightbox-range");

        if (hasBeforeAfter && baBox && baBefore && baAfter && baRange) {
          if (els.worksLightboxImg) els.worksLightboxImg.hidden = true;
          baBefore.src = work.beforeImage;
          baAfter.src = work.afterImage;
          const setPos = (val) => {
            const pct = Math.max(0, Math.min(100, Number(val) || 50));
            if (baClip) baClip.style.clipPath = `inset(0 ${100 - pct}% 0 0)`;
            if (baDiv) baDiv.style.left = `${pct}%`;
          };
          baRange.value = "50";
          setPos(50);
          baRange.oninput = () => setPos(baRange.value);
          baBox.hidden = false;
        } else {
          if (baBox) baBox.hidden = true;
          if (els.worksLightboxImg) {
            els.worksLightboxImg.hidden = false;
            els.worksLightboxImg.src = work.image;
            els.worksLightboxImg.alt = work.title || getGallerySectionLabel(currentGallerySection);
          }
        }
        if (els.worksLightboxTitle) {
          els.worksLightboxTitle.textContent = work.title || getGallerySectionLabel(currentGallerySection);
        }
        if (els.worksLightboxNote) els.worksLightboxNote.textContent = work.note || "";
        if (els.worksLightboxShare) els.worksLightboxShare.hidden = !supportsFileShare();
        els.worksLightbox.hidden = false;
      };

      const meta = document.createElement("div");
      meta.className = "work-card-meta";
      if (work.title) {
        const title = document.createElement("span");
        title.className = "work-card-title";
        title.textContent = work.title;
        meta.appendChild(title);
      }
      if (work.note) {
        const note = document.createElement("span");
        note.className = "work-card-note";
        note.textContent = work.note;
        meta.appendChild(note);
      }

      let card;
      if (hasBeforeAfter) {
        card = document.createElement("div");
        card.className = "work-card";

        const baWrap = document.createElement("div");
        baWrap.className = "ba-compare-wrap";

        const afterImg = document.createElement("img");
        afterImg.className = "ba-img ba-img-after";
        afterImg.src = work.afterImage;
        afterImg.alt = `${work.title || "Trabajo"} - Después`;
        afterImg.loading = "lazy";

        const beforeClip = document.createElement("div");
        beforeClip.className = "ba-before-clip";

        const beforeImg = document.createElement("img");
        beforeImg.className = "ba-img ba-img-before";
        beforeImg.src = work.beforeImage;
        beforeImg.alt = `${work.title || "Trabajo"} - Antes`;
        beforeImg.loading = "lazy";
        beforeClip.appendChild(beforeImg);

        const badgeBefore = document.createElement("span");
        badgeBefore.className = "ba-badge ba-badge-before";
        badgeBefore.textContent = "Antes";
        const badgeAfter = document.createElement("span");
        badgeAfter.className = "ba-badge ba-badge-after";
        badgeAfter.textContent = "Después";

        const divider = document.createElement("div");
        divider.className = "ba-divider";
        divider.style.left = "50%";
        divider.innerHTML = '<span class="ba-handle">↔</span>';

        const range = document.createElement("input");
        range.type = "range";
        range.min = "0";
        range.max = "100";
        range.value = "50";
        range.className = "ba-range";
        range.setAttribute("aria-label", `Comparar antes y después de ${work.title || "corte"}`);
        range.addEventListener("input", (e) => {
          e.stopPropagation();
          const pct = Math.max(0, Math.min(100, Number(range.value) || 50));
          beforeClip.style.clipPath = `inset(0 ${100 - pct}% 0 0)`;
          divider.style.left = `${pct}%`;
        });
        range.addEventListener("click", (e) => e.stopPropagation());

        afterImg.addEventListener("error", () => {
          wrap.remove();
          if (!els.worksGrid.children.length) els.worksEmpty.hidden = false;
        });

        baWrap.appendChild(afterImg);
        baWrap.appendChild(beforeClip);
        baWrap.appendChild(badgeBefore);
        baWrap.appendChild(badgeAfter);
        baWrap.appendChild(divider);
        baWrap.appendChild(range);

        const hint = document.createElement("span");
        hint.className = "ba-card-hint";
        hint.textContent = "↔ Antes / Después · tocar aquí para ampliar";
        meta.appendChild(hint);

        const metaBtn = document.createElement("button");
        metaBtn.type = "button";
        metaBtn.className = "ba-card-meta-btn";
        metaBtn.appendChild(meta);
        metaBtn.addEventListener("click", openLightboxForWork);

        card.appendChild(baWrap);
        card.appendChild(metaBtn);
      } else {
        card = document.createElement("button");
        card.type = "button";
        card.className = "work-card";

        const img = document.createElement("img");
        img.className = "work-card-img";
        img.src = work.image;
        img.alt = work.title || getGallerySectionLabel(currentGallerySection);
        img.loading = "lazy";
        img.addEventListener("error", () => {
          wrap.remove();
          if (!els.worksGrid.children.length) {
            els.worksEmpty.hidden = false;
          }
        });

        card.appendChild(img);
        if (meta.children.length) card.appendChild(meta);
        card.addEventListener("click", openLightboxForWork);
      }

      const photoKey = work.image;
      const counts = remotePhotoCounts[photoKey] || { gold: 0, red: 0 };
      const localVotes = getLocalPhotoVotes();
      const alreadyVoted = Boolean(localVotes[photoKey]);

      const bar = document.createElement("div");
      bar.className = "work-rating-bar";

      const goldBtn = document.createElement("button");
      goldBtn.type = "button";
      goldBtn.className = "work-rate-btn is-gold";
      goldBtn.disabled = alreadyVoted;
      goldBtn.innerHTML = `⭐ <span>${counts.gold || 0}</span>`;

      const redBtn = document.createElement("button");
      redBtn.type = "button";
      redBtn.className = "work-rate-btn is-red";
      redBtn.disabled = alreadyVoted;
      redBtn.innerHTML = `🔴 <span>${counts.red || 0}</span>`;

      const handlePhotoVote = async (voteType) => {
        const votes = getLocalPhotoVotes();
        if (votes[photoKey]) return;
        votes[photoKey] = voteType;
        localStorage.setItem(PHOTO_VOTES_STORAGE_KEY, JSON.stringify(votes));
        goldBtn.disabled = true;
        redBtn.disabled = true;

        const cur = remotePhotoCounts[photoKey] || { gold: 0, red: 0 };
        const optimistic = {
          gold: cur.gold + (voteType === "gold" ? 1 : 0),
          red: cur.red + (voteType === "red" ? 1 : 0),
        };
        remotePhotoCounts[photoKey] = optimistic;
        localStorage.setItem(PHOTO_COUNTS_STORAGE_KEY, JSON.stringify(remotePhotoCounts));
        goldBtn.querySelector("span").textContent = String(optimistic.gold);
        redBtn.querySelector("span").textContent = String(optimistic.red);

        const endpoint = state.config?.bookings?.endpointUrl?.trim();
        if (endpoint) {
          try {
            const res = await fetch(endpoint, {
              method: "POST",
              headers: { "Content-Type": "text/plain;charset=utf-8" },
              body: JSON.stringify({ action: "ratePhoto", photoKey, type: voteType }),
              redirect: "follow",
            });
            const data = await res.json();
            if (data && data.ok) {
              remotePhotoCounts[photoKey] = { gold: Number(data.gold) || 0, red: Number(data.red) || 0 };
              localStorage.setItem(PHOTO_COUNTS_STORAGE_KEY, JSON.stringify(remotePhotoCounts));
              goldBtn.querySelector("span").textContent = String(remotePhotoCounts[photoKey].gold);
              redBtn.querySelector("span").textContent = String(remotePhotoCounts[photoKey].red);
            }
          } catch (err) {
            console.warn("[FotosLikes] Error enviando voto:", err);
          }
        }
      };

      goldBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        handlePhotoVote("gold");
      });
      redBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        handlePhotoVote("red");
      });

      const actions = document.createElement("div");
      actions.className = "work-card-actions";

      const orderBtn = document.createElement("button");
      orderBtn.type = "button";
      orderBtn.className = "work-action-btn";
      orderBtn.textContent = "Quiero este corte";
      orderBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        openCutOrderWhatsApp(work, currentGallerySection);
      });

      const bookBtn = document.createElement("button");
      bookBtn.type = "button";
      bookBtn.className = "work-action-btn is-secondary";
      bookBtn.textContent = "Agendar con este corte";
      bookBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        bookWithCutStyle(work, currentGallerySection);
      });

      actions.appendChild(orderBtn);
      actions.appendChild(bookBtn);

      bar.appendChild(goldBtn);
      bar.appendChild(redBtn);
      wrap.appendChild(card);
      wrap.appendChild(bar);
      wrap.appendChild(actions);
      els.worksGrid.appendChild(wrap);
    });
  }

  function renderCompletedWorks() {
    renderGallery("completedWorks");
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  // --- Eventos ---
  function bindEvents() {
    els.btnStartBooking.addEventListener("click", () => {
      renderServices();
      fetchLiveBcvRate();
      showScreen(els.screenBooking);
      goToStep(1);
    });

    els.btnWhatsappHelp.addEventListener("click", (e) => {
      e.preventDefault();
      const helpMsg =
        state.config?.business?.helpMessage ||
        "Hola ManuBarbershop, necesito ayuda con mi reserva o tengo una consulta.";
      openWhatsApp(getWhatsappNumber(), helpMsg);
    });

    els.btnBack.addEventListener("click", () => {
      if (state.currentStep > 1) {
        goToStep(state.currentStep - 1);
      } else {
        showScreen(els.screenHome);
      }
    });

    els.btnStep1Next.addEventListener("click", () => {
      if (!state.selectedService) return;
      renderDays();
      if (state.selectedDay) {
        renderSlots(state.selectedDay);
      } else {
        els.slotsGrid.innerHTML = "";
      }
      goToStep(2);
    });

    els.btnStep2Next.addEventListener("click", () => {
      if (!state.selectedDay || !state.selectedSlot) return;
      updateSummary();
      goToStep(3);
    });

    els.btnStep3Confirm.addEventListener("click", async () => {
      const name = els.clientName.value.trim();
      const phone = els.clientPhone.value.trim();
      const referralName = els.referralName?.value.trim() || "";

      if (!name || !phone || (isReferralActive() && !referralName)) {
        els.clientForm.reportValidity();
        return;
      }

      const barberId = state.selectedBarber?.id || "manu";
      const dayName = state.selectedDay?.day || "";
      const slot = normalizeSlot(state.selectedSlot || "");
      const cuts = getCutsCount();
      const blocksNeeded = getRequiredBlocksCount();
      const requiredSlots = getConsecutiveSlots(slot, blocksNeeded);
      const companion = els.companionName?.value.trim() || "";

      if (requiredSlots.some((s) => isSlotBlockedBySchedule(s))) {
        alert(
          `Ese horario no está disponible. Por favor elige un horario a partir de las ${SCHEDULE_BLOCK_CONFIG.minAvailableTime}.`
        );
        state.selectedSlot = null;
        els.btnStep2Next.disabled = true;
        await renderSlots(state.selectedDay);
        goToStep(2);
        return;
      }

      els.btnStep3Confirm.disabled = true;
      try {
        const { occupiedSet, remoteError } = await fetchBookedSlots(barberId, dayName);

        if (remoteError) {
          alert(
            "No se pudo verificar la disponibilidad en el servidor. Intenta nuevamente en unos segundos."
          );
          await renderSlots(state.selectedDay);
          goToStep(2);
          return;
        }

        if (requiredSlots.some((s) => occupiedSet.has(s))) {
          alert("Uno o más bloques de ese horario ya fueron reservados. Por favor elige otra hora disponible.");
          state.selectedSlot = null;
          els.btnStep2Next.disabled = true;
          await renderSlots(state.selectedDay);
          goToStep(2);
          return;
        }

        const result = await registerBooking({
          barberId,
          serviceId: state.selectedService?.id || "",
          day: dayName,
          slot,
          slots: requiredSlots,
          cutsCount: cuts,
          companionName: companion,
          referralName: isReferralActive() ? referralName : "",
          clientName: companion ? `${name} (+ ${companion})` : name,
          clientPhone: phone,
          createdAt: new Date().toISOString(),
        });

        if (result && result.ok === false) {
          alert(result.message || "Ese horario ya fue reservado. Por favor elige otra hora disponible.");
          state.selectedSlot = null;
          els.btnStep2Next.disabled = true;
          await renderSlots(state.selectedDay);
          goToStep(2);
          return;
        }

        saveLastCutRecord({
          serviceId: state.selectedService?.id || "",
          serviceName: state.selectedService?.name || "",
          extrasIds: getSelectedExtras().map((x) => x.id),
          cutStyle: selectedCutStyle ? { title: selectedCutStyle.title, section: selectedCutStyle.section, image: selectedCutStyle.image } : null,
          clientName: name,
          clientPhone: phone,
          day: dayName,
        });
        recordStylePassportOnBooking({
          phone,
          clientName: name,
          lastStyle: selectedCutStyle?.title || state.selectedService?.name || "",
          lastDate: dayName,
        });

        renderConfirmation();
        goToStep(4);
      } finally {
        els.btnStep3Confirm.disabled = false;
      }
    });

    if (els.pagoMovilDetails) {
      els.pagoMovilDetails.addEventListener("click", async (e) => {
        const btn = e.target.closest(".pago-movil-row-copy-btn");
        if (!btn) return;
        e.preventDefault();
        e.stopPropagation();
        const value = btn.getAttribute("data-copy-value") || "";
        if (!value) return;
        const ok = await copyTextWithFallback(value);
        if (ok) {
          showCopyFeedback(btn, "Copiar");
        }
      });
    }

    if (els.btnCopyPagoMovil) {
      els.btnCopyPagoMovil.addEventListener("click", async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const pm = getPagoMovilConfig();
        const cleanId = getPagoMovilCleanId(pm.id);
        const bsText = formatBs(getPagoMovilEffectiveUsd());
        const lines = [
          `Banco: ${pm.bank}${pm.bankName ? ` (${pm.bankName})` : ""}`,
          `Cédula/RIF: ${cleanId}`,
          `Teléfono: ${pm.phone}`,
          ...(bsText ? [`Monto: ${bsText}`] : []),
        ];
        const ok = await copyTextWithFallback(lines.join("\n"));
        if (ok) {
          showCopyFeedback(els.btnCopyPagoMovil, "Copiar todo");
        }
      });
    }

    if (els.pagoMovilRef) {
      els.pagoMovilRef.addEventListener("input", () => {
        paymentState.reference = els.pagoMovilRef.value.trim();
      });
    }

    if (els.btnPagoMovilCapture && els.pagoMovilCaptureInput) {
      els.btnPagoMovilCapture.addEventListener("click", () => {
        els.pagoMovilCaptureInput.click();
      });
      els.pagoMovilCaptureInput.addEventListener("change", async () => {
        const file = els.pagoMovilCaptureInput.files?.[0];
        if (!file) return;
        try {
          const compressed = await compressCaptureImage(file, 1024, 0.75);
          paymentState.captureFile = file;
          paymentState.captureCompressed = compressed;
          paymentState.captureUrl = "";
          if (els.pagoMovilCaptureThumb) els.pagoMovilCaptureThumb.src = compressed.dataUrl;
          if (els.pagoMovilCaptureName) els.pagoMovilCaptureName.textContent = compressed.fileName;
          if (els.pagoMovilCapturePreview) els.pagoMovilCapturePreview.hidden = false;
          if (els.pagoMovilNativeShareWrap) {
            const canNativeShare =
              typeof navigator.canShare === "function" &&
              navigator.canShare({ files: [file] });
            els.pagoMovilNativeShareWrap.hidden = !canNativeShare;
          }
          updatePromoEligibilityUi();
          renderLoyaltyCard(false);
          updateSummary();
        } catch (err) {
          console.warn("Error al procesar capture:", err);
        }
      });
    }

    if (els.btnPagoMovilCaptureRemove) {
      els.btnPagoMovilCaptureRemove.addEventListener("click", () => {
        const hadRemoteUrl = Boolean(paymentState.captureUrl);
        paymentState.captureFile = null;
        paymentState.captureCompressed = null;
        paymentState.captureUrl = "";
        if (els.pagoMovilCaptureInput) els.pagoMovilCaptureInput.value = "";
        if (els.pagoMovilCaptureThumb) els.pagoMovilCaptureThumb.src = "";
        if (els.pagoMovilCapturePreview) els.pagoMovilCapturePreview.hidden = true;
        if (els.pagoMovilNativeShareWrap) els.pagoMovilNativeShareWrap.hidden = true;
        if (els.pagoMovilShareNative) els.pagoMovilShareNative.checked = false;
        if (els.referralEnabled) els.referralEnabled.checked = false;
        if (els.referralNameGroup) els.referralNameGroup.hidden = true;
        if (state.loyalty) {
          state.loyalty.wheelSpun = false;
          state.loyalty.wonFreeCut = false;
        }
        if (els.loyaltyWheelResult) els.loyaltyWheelResult.hidden = true;
        if (els.btnWheelWhatsapp) els.btnWheelWhatsapp.hidden = true;
        updatePromoEligibilityUi();
        renderLoyaltyCard(false);
        updateSummary();
        const endpoint = state.config?.bookings?.endpointUrl?.trim();
        if (hadRemoteUrl && endpoint && state.selectedDay?.day && state.selectedSlot) {
          fetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({
              action: "removeCapture",
              day: state.selectedDay.day,
              slot: state.selectedSlot,
            }),
          }).catch(() => {});
        }
      });
    }

    const extrasListEl = document.getElementById("booking-extras-list");
    if (extrasListEl) {
      extrasListEl.addEventListener("click", (e) => {
        const chip = e.target.closest(".extra-chip");
        if (!chip) return;
        chip.classList.toggle("is-selected");
        updateSummary();
      });
    }

    const btnAddCalendar = document.getElementById("btn-add-calendar");
    if (btnAddCalendar) {
      btnAddCalendar.addEventListener("click", () => {
        const dateKey = state.selectedDay?.day || state.selectedDay?.dateKey || "";
        const slotStr = state.selectedSlot || "09:00";
        const [y, m, d] = dateKey.split("-").map(Number);
        const match = slotStr.match(/(\d{1,2}):(\d{2})/);
        let hh = match ? Number(match[1]) : 9;
        const mm = match ? Number(match[2]) : 0;
        if (/PM/i.test(slotStr) && hh < 12) hh += 12;
        if (/AM/i.test(slotStr) && hh === 12) hh = 0;

        const pad = (n) => String(n).padStart(2, "0");
        const start = y && m && d
          ? `${y}${pad(m)}${pad(d)}T${pad(hh)}${pad(mm)}00`
          : "";
        const endDate = y && m && d
          ? new Date(y, m - 1, d, hh, mm + (getTotalDurationMinutes() || 30))
          : new Date();
        const end = `${endDate.getFullYear()}${pad(endDate.getMonth() + 1)}${pad(endDate.getDate())}T${pad(endDate.getHours())}${pad(endDate.getMinutes())}00`;

        const summary = `Cita ManuBarbershop - ${state.selectedService?.name || "Corte"}`;
        const desc = `Barbero: ${state.selectedBarber?.name || "Manu"}`;
        const ics = [
          "BEGIN:VCALENDAR",
          "VERSION:2.0",
          "PRODID:-//ManuBarbershop//Reserva//ES",
          "BEGIN:VEVENT",
          `DTSTART:${start || end}`,
          `DTEND:${end}`,
          `SUMMARY:${summary}`,
          `DESCRIPTION:${desc}`,
          "END:VEVENT",
          "END:VCALENDAR",
        ].join("\r\n");

        const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "cita-manubarbershop.ics";
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      });
    }

    const btnRescheduleWa = document.getElementById("btn-reschedule-wa");
    if (btnRescheduleWa) {
      btnRescheduleWa.addEventListener("click", () => {
        const name = els.clientName?.value.trim() || "Cliente";
        const day = state.selectedDay?.day || "";
        const slot = state.selectedSlot || "";
        const msg = `Hola ManuBarbershop, soy ${name}. Necesito reprogramar o avisar un retraso para mi cita del ${day} a las ${slot}.`;
        openWhatsApp(getWhatsappNumber(), msg);
      });
    }

    const galleryFilterBar = document.getElementById("gallery-filter-bar");
    if (galleryFilterBar) {
      galleryFilterBar.addEventListener("click", (e) => {
        const chip = e.target.closest(".gallery-filter-chip");
        if (!chip) return;
        currentGalleryFilter = chip.dataset.filter || "all";
        galleryFilterBar.querySelectorAll(".gallery-filter-chip").forEach((btn) => {
          btn.classList.toggle("is-active", btn === chip);
        });
        renderGallery(currentGallerySection);
      });
    }

    const pwaBanner = document.getElementById("pwa-install-banner");
    const pwaText = document.getElementById("pwa-install-text");
    const btnPwaInstall = document.getElementById("btn-pwa-install");
    const btnPwaDismiss = document.getElementById("btn-pwa-dismiss");
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      window.navigator.standalone === true;

    if (pwaBanner && !isStandalone) {
      let deferredInstallPrompt = null;
      window.addEventListener("beforeinstallprompt", (e) => {
        e.preventDefault();
        deferredInstallPrompt = e;
        if (btnPwaInstall) btnPwaInstall.hidden = false;
        pwaBanner.hidden = false;
      });

      if (btnPwaInstall) {
        btnPwaInstall.addEventListener("click", async () => {
          if (!deferredInstallPrompt) return;
          deferredInstallPrompt.prompt();
          await deferredInstallPrompt.userChoice.catch(() => {});
          deferredInstallPrompt = null;
          pwaBanner.hidden = true;
        });
      }

      if (/iPad|iPhone|iPod/.test(navigator.userAgent) && pwaText) {
        pwaText.textContent = "📲 En iPhone: toca Compartir y luego 'Agregar a inicio'.";
        pwaBanner.hidden = false;
      }

      if (btnPwaDismiss) {
        btnPwaDismiss.addEventListener("click", () => {
          pwaBanner.hidden = true;
        });
      }
    }

    if (els.loyaltyModalClose && els.loyaltyPromoModal) {
      els.loyaltyModalClose.addEventListener("click", () => {
        els.loyaltyPromoModal.hidden = true;
      });
      els.loyaltyPromoModal.addEventListener("click", (e) => {
        if (e.target === els.loyaltyPromoModal) {
          els.loyaltyPromoModal.hidden = true;
        }
      });
    }

    if (els.clientPhone) {
      let loyaltyDebounce = null;
      els.clientPhone.addEventListener("input", () => {
        clearTimeout(loyaltyDebounce);
        const normalized = normalizeVePhone(els.clientPhone.value);
        if (normalized.length === 11) {
          loyaltyDebounce = setTimeout(() => {
            fetchLoyaltyStatus(normalized);
          }, 300);
        } else {
          state.loyalty = { cutsCount: 0, freeCutsEarned: 0, isFreeCut: false, loaded: false, phone: "" };
          renderLoyaltyCard(false);
          updateSummary();
          fetchAndRenderClientBonoBanner("");
        }
      });
    }

    if (els.btnSpinWheel) {
      els.btnSpinWheel.addEventListener("click", () => {
        spinLoyaltyWheel();
      });
    }

    if (els.btnWheelWhatsapp) {
      els.btnWheelWhatsapp.addEventListener("click", (e) => {
        e.preventDefault();
        const name = els.clientName?.value.trim() || "Cliente";
        const phone = els.clientPhone?.value.trim() || state.loyalty?.phone || "";
        const msg = [
          "🎉 ¡Hola ManuBarbershop! Acabo de girar la Ruleta VIP y me gané un CORTE GRATIS.",
          `• Nombre: ${name}`,
          ...(phone ? [`• Teléfono: ${phone}`] : []),
        ].join("\n");
        openWhatsApp(getWhatsappNumber(), msg);

        const normalizedPhone = normalizeVePhone(phone);
        setVipSpinPending(normalizedPhone, false);
        setVipPrizePending(normalizedPhone, null);
        if (state.loyalty) {
          state.loyalty.cutsCount = 0;
          state.loyalty.isFreeCut = false;
          state.loyalty.wonFreeCut = false;
          state.loyalty.wheelSpun = false;
        }
        if (els.btnWheelWhatsapp) els.btnWheelWhatsapp.hidden = true;
        if (els.loyaltyWheelResult) els.loyaltyWheelResult.hidden = true;
        renderLoyaltyCard(false);
        updateSummary();
      });
    }

    els.btnSendWhatsapp.addEventListener("click", async (e) => {
      e.preventDefault();
      if (paymentState.captureCompressed && !paymentState.captureUrl) {
        const labelSpan = els.btnSendWhatsapp.querySelector("span");
        const prevText = labelSpan ? labelSpan.textContent : "";
        els.btnSendWhatsapp.disabled = true;
        if (labelSpan) labelSpan.textContent = "Subiendo capture...";
        try {
          paymentState.captureUrl = await uploadCaptureToGas(paymentState.captureCompressed);
        } finally {
          els.btnSendWhatsapp.disabled = false;
          if (labelSpan) labelSpan.textContent = prevText;
        }
      }

      if (window.ManuAndroid && typeof window.ManuAndroid.scheduleBookingReminder === "function") {
        try {
          const dStr = state.selectedDay?.dateStr || "";
          const tStr = String(state.selectedTime || "").slice(0, 5);
          if (dStr && tStr) {
            const apptMs = new Date(`${dStr}T${tStr}:00`).getTime();
            const nowMs = Date.now();
            if (Number.isFinite(apptMs) && apptMs > nowMs) {
              const twoHoursBefore = apptMs - 2 * 60 * 60 * 1000;
              const thirtyMinBefore = apptMs - 30 * 60 * 1000;
              if (twoHoursBefore > nowMs) {
                window.ManuAndroid.scheduleBookingReminder(
                  `${dStr}_${tStr}_2h`,
                  "Recordatorio de cita - ManuBarbershop",
                  `Tu cita de hoy es en 2 horas (${tStr}).`,
                  twoHoursBefore
                );
              }
              if (thirtyMinBefore > nowMs) {
                window.ManuAndroid.scheduleBookingReminder(
                  `${dStr}_${tStr}_30m`,
                  "¡Tu cita está cerca! - ManuBarbershop",
                  `Te esperamos en 30 minutos (${tStr}).`,
                  thirtyMinBefore
                );
              }
            }
            if (typeof window.ManuAndroid.showNotification === "function") {
              window.ManuAndroid.showNotification(
                8001,
                "Cita agendada - ManuBarbershop",
                `Tu cita quedó para el ${dStr} a las ${tStr}.`
              );
            }
          }
        } catch (_) {}
      }

      if (
        paymentState.captureFile &&
        window.ManuAndroid &&
        typeof window.ManuAndroid.shareToWhatsApp === "function"
      ) {
        try {
          const shareMsg = buildBookingMessage(true);
          const dataUrl = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ""));
            reader.onerror = reject;
            reader.readAsDataURL(paymentState.captureFile);
          });
          if (window.ManuAndroid.shareToWhatsApp(shareMsg, dataUrl)) {
            return;
          }
        } catch (err) {
          console.warn("ManuAndroid.shareToWhatsApp falló, usando respaldo:", err);
        }
      }

      if (
        paymentState.captureFile &&
        typeof navigator.share === "function" &&
        navigator.canShare?.({ files: [paymentState.captureFile] })
      ) {
        try {
          const shareMsg = buildBookingMessage(true);
          await navigator.share({ text: shareMsg, files: [paymentState.captureFile] });
          return;
        } catch (err) {
          console.warn("navigator.share falló o fue cancelado, usando wa.me:", err);
        }
      }

      const fallbackMsg = buildBookingMessage(false);
      if (hasPagoMovilCapture() && !paymentState.captureUrl) {
        let notice = document.getElementById("pago-movil-manual-notice");
        if (!notice && els.pagoMovilCapturePreview?.parentElement) {
          notice = document.createElement("p");
          notice.id = "pago-movil-manual-notice";
          notice.className = "promo-eligibility-msg";
          els.pagoMovilCapturePreview.parentElement.appendChild(notice);
        }
        if (notice) {
          notice.textContent = "⚠️ Pega o adjunta manualmente el capture en WhatsApp antes de confirmar tus promos.";
          notice.hidden = false;
        }
      }
      openWhatsApp(getWhatsappNumber(), fallbackMsg);
    });

    if (els.btnCopyReminder) {
      els.btnCopyReminder.addEventListener("click", async () => {
        const ok = await copyTextWithFallback(buildReminderText());
        if (ok) {
          showCopyFeedback(els.btnCopyReminder, "Copiar recordatorio de cita");
        }
      });
    }

    const openGalleryModal = async (section) => {
      if (!els.worksModal) return;
      renderGallery(section);
      els.worksModal.hidden = false;
      await fetchPhotoRatings();
      renderGallery(currentGallerySection);
    };

    if (els.btnOpenWorks && els.worksModal) {
      els.btnOpenWorks.addEventListener("click", () => openGalleryModal("completedWorks"));
    }
    if (els.btnOpenCutStyles && els.worksModal) {
      els.btnOpenCutStyles.addEventListener("click", () => openGalleryModal("cutStyles"));
    }
    if (els.worksTabWorks) {
      els.worksTabWorks.addEventListener("click", () => renderGallery("completedWorks"));
    }
    if (els.worksTabStyles) {
      els.worksTabStyles.addEventListener("click", () => renderGallery("cutStyles"));
    }
    if (els.worksModalClose && els.worksModal) {
      els.worksModalClose.addEventListener("click", () => {
        els.worksModal.hidden = true;
      });
      els.worksModal.addEventListener("click", (e) => {
        if (e.target === els.worksModal) els.worksModal.hidden = true;
      });
    }
    if (els.worksLightboxClose && els.worksLightbox) {
      els.worksLightboxClose.addEventListener("click", () => {
        els.worksLightbox.hidden = true;
      });
      els.worksLightbox.addEventListener("click", (e) => {
        if (e.target === els.worksLightbox) els.worksLightbox.hidden = true;
      });
    }
    if (els.worksLightboxOrder) {
      els.worksLightboxOrder.addEventListener("click", () => {
        if (currentLightboxItem) {
          openCutOrderWhatsApp(currentLightboxItem.item, currentLightboxItem.section);
        }
      });
    }
    if (els.worksLightboxBook) {
      els.worksLightboxBook.addEventListener("click", () => {
        if (currentLightboxItem) {
          bookWithCutStyle(currentLightboxItem.item, currentLightboxItem.section);
        }
      });
    }
    if (els.worksLightboxShare) {
      els.worksLightboxShare.addEventListener("click", () => {
        if (currentLightboxItem) {
          const msg = buildCutWhatsappMessage(currentLightboxItem.item, currentLightboxItem.section);
          shareCutPhoto(currentLightboxItem.item.image, msg, currentLightboxItem.item, currentLightboxItem.section);
        }
      });
    }
    if (els.btnShareCutPhoto) {
      els.btnShareCutPhoto.addEventListener("click", () => {
        if (selectedCutStyle?.image) {
          shareCutPhoto(selectedCutStyle.image, buildBookingMessage());
        }
      });
    }

    if (els.cutsQtyMinus && els.cutsQtyPlus) {
      els.cutsQtyMinus.addEventListener("click", () => {
        if (state.cutsCount > 1) {
          state.cutsCount -= 1;
          state.selectedSlot = null;
          els.btnStep2Next.disabled = true;
          updateCutsQtyUI();
          updateSummary();
        }
      });
      els.cutsQtyPlus.addEventListener("click", () => {
        if (state.cutsCount < 6) {
          state.cutsCount += 1;
          state.selectedSlot = null;
          els.btnStep2Next.disabled = true;
          updateCutsQtyUI();
          updateSummary();
        }
      });
    }

    if (els.referralEnabled) {
      els.referralEnabled.addEventListener("change", () => {
        const active = els.referralEnabled.checked;
        if (els.referralNameGroup) els.referralNameGroup.hidden = !active;
        if (els.referralName) {
          els.referralName.required = active;
          if (!active) els.referralName.value = "";
        }
        updateSummary();
      });
    }

    els.btnNewBooking.addEventListener("click", () => {
      state.selectedService = null;
      state.cutsCount = 1;
      state.selectedDay = null;
      state.selectedSlot = null;
      els.clientForm.reset();
      if (els.referralNameGroup) els.referralNameGroup.hidden = true;
      if (els.referralName) els.referralName.required = false;
      updateCutsQtyUI();
      showScreen(els.screenHome);
    });
  }

  function renderReferrals() {
    const card = document.getElementById("referral-card");
    if (!card) return;
    const ref = state.config?.referrals;
    if (!ref || ref.enabled === false) {
      card.hidden = true;
      return;
    }
    const badgeEl = document.getElementById("referral-badge");
    const titleEl = document.getElementById("referral-title");
    const descEl = document.getElementById("referral-description");
    const tipEl = document.getElementById("referral-tip");

    if (badgeEl && ref.badge) badgeEl.textContent = ref.badge;
    if (titleEl && ref.title) titleEl.textContent = ref.title;
    if (descEl) descEl.textContent = ref.description || "";
    if (tipEl) {
      if (ref.tip) {
        tipEl.textContent = ref.tip;
        tipEl.hidden = false;
      } else {
        tipEl.hidden = true;
      }
    }
    card.hidden = false;
  }

  function bindShareAndInstallActions() {
    const shareBtn = document.getElementById("btn-share-app");
    const copyBtn = document.getElementById("btn-copy-app-link");

    const getSharePayload = () => {
      const url = window.location.href.split("#")[0];
      const msg =
        state.config?.referrals?.shareMessage ||
        "¡Te recomiendo ManuBarbershop! Agenda tu corte fácil desde aquí:";
      return { url, text: `${msg} ${url}`, msg };
    };

    if (copyBtn) {
      copyBtn.addEventListener("click", async () => {
        const { url } = getSharePayload();
        try {
          await navigator.clipboard.writeText(url);
          const prev = copyBtn.textContent;
          copyBtn.textContent = "¡Enlace copiado!";
          setTimeout(() => {
            copyBtn.textContent = prev;
          }, 2000);
        } catch (_) {
          window.prompt("Copia el enlace de ManuBarbershop:", url);
        }
      });
    }

    if (shareBtn) {
      shareBtn.addEventListener("click", async () => {
        const { url, text, msg } = getSharePayload();
        if (navigator.share) {
          try {
            await navigator.share({
              title: state.config?.business?.name || "ManuBarbershop",
              text: msg,
              url,
            });
            return;
          } catch (err) {
            if (err && err.name === "AbortError") return;
          }
        }
        try {
          await navigator.clipboard.writeText(url);
        } catch (_) {}
        const waUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;
        window.open(waUrl, "_blank", "noopener,noreferrer");
      });
    }
  }

  // --- Inicialización ---
  async function init() {
    loadBcvRateFromCache();
    initAppRatingModule();
    fetchAppRatingSummary();
    bindEvents();
    bindShareAndInstallActions();

    try {
      state.config = await loadConfig();
      state.basePagoMovilConfig = state.config?.pagoMovil ? Object.assign({}, state.config.pagoMovil) : null;
      await applyRemoteAdminConfig();
      applyThemeAndBusiness();
      fetchLiveBcvRate();
      initSocialLinks();
      renderReferrals();
      renderBarbers();
      initLoyaltyPromoModal();
      initRemoteAds();
      initNewsModule();
      initRepeatLastCut();
      initWaitlistModule();
      initStylePassportLookup();
    } catch (err) {
      console.error("Error inicializando ManuBarbershop:", err);
    }

    setTimeout(() => {
      showScreen(els.screenHome);
    }, 1500);
  }

  // --- Sistema de publicidad remota estilo HolyTime ---
  function resolveAdAssetUrl(rawUrl, type) {
    try {
      const value = String(rawUrl || "").trim();
      if (!value) return "";
      if (/^https?:\/\//i.test(value)) return value;
      const baseOrigin = "https://manubarbershopapp.vercel.app/";
      const clean = value.replace(/^\/+/, "");
      if (clean.startsWith("assets/")) return baseOrigin + clean;
      const folder = type === "video" ? "assets/video/" : "assets/ads/";
      return baseOrigin + folder + clean;
    } catch {
      return "";
    }
  }

  function sendAdEventToSheets(eventType, ad) {
    try {
      if (eventType !== "ad_impression" && eventType !== "ad_click") return;
      const endpoint = String(state.config?.payment?.endpointUrl || "").trim();
      if (!endpoint) return;
      const payload = {
        action: eventType,
        event: eventType,
        id: ad.id,
        adId: ad.id,
        business: ad.business || "",
        placement: ad.placement || "modal",
        timestamp: new Date().toISOString()
      };
      fetch(endpoint, {
        method: "POST",
        mode: "no-cors",
        keepalive: true,
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload)
      }).catch(() => {});
    } catch {
      // No bloqueante
    }
  }

  async function initRemoteAds() {
    const slot = document.getElementById("promo-overlay-slot");
    if (!slot) return;
    if (state.adminAdsOverride && state.adminAdsOverride.enabled === false) {
      slot.hidden = true;
      return;
    }
    if (slot.parentElement !== document.body) {
      document.body.appendChild(slot);
    }

    try {
      const res = await fetch(`promos.json?t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) {
        slot.hidden = true;
        return;
      }

      const data = await res.json();
      const defaults = data?.defaults || {};
      const baseAdsList = Array.isArray(data?.ads) ? data.ads : [];
      const promosOv = Array.isArray(state.adminPromosOverride) ? state.adminPromosOverride : null;
      const adsList = promosOv
        ? promosOv.filter((item) => item && item.deleted !== true)
        : baseAdsList;
      const nowMs = Date.now();

      if (window.ManuAndroid && typeof window.ManuAndroid.showNotification === "function") {
        try {
          const seen = JSON.parse(localStorage.getItem("manu_notified_promos") || "[]");
          const seenSet = new Set(Array.isArray(seen) ? seen : []);
          const unseenPromo = adsList.find((p) => {
            if (!p || p.enabled === false || (!p.title && !p.badge)) return false;
            const key = String(p.id || p.title || "promo");
            return !seenSet.has(key);
          });
          if (unseenPromo) {
            const promoKey = String(unseenPromo.id || unseenPromo.title || "promo");
            seenSet.add(promoKey);
            localStorage.setItem("manu_notified_promos", JSON.stringify(Array.from(seenSet).slice(-30)));
            window.ManuAndroid.showNotification(
              7001 + (seenSet.size % 100),
              unseenPromo.title || "Nueva promoción en ManuBarbershop",
              unseenPromo.subtitle || unseenPromo.badge || "¡Aprovecha nuestras promociones activas!"
            );
          }
        } catch (_) {}
      }

      const eligible = adsList
        .map((raw) => {
          const intervalUnit = raw.intervalUnit || defaults.intervalUnit || "hours";
          const intervalValue = Number(raw.intervalValue ?? defaults.intervalValue ?? 4);
          const durationSeconds = Math.max(1, Number(raw.durationSeconds ?? defaults.durationSeconds ?? 10));
          const skipDelaySeconds = Math.max(0, Number(raw.skipDelaySeconds ?? defaults.skipDelaySeconds ?? 5));
          return {
            ...raw,
            intervalUnit,
            intervalValue,
            durationSeconds,
            skipDelaySeconds,
            placement: raw.placement || defaults.placement || "home-bottom"
          };
        })
        .filter((ad) => {
          if (!ad || !ad.id || ad.active !== true) return false;
          if (ad.startDate && nowMs < Date.parse(ad.startDate)) return false;
          if (ad.endDate && nowMs > Date.parse(ad.endDate)) return false;

          try {
            const storageKey = `manu_ad_last_${ad.id}`;
            const rawSaved = localStorage.getItem(storageKey);
            if (rawSaved) {
              const parsed = JSON.parse(rawSaved);
              const lastShownAt = Number(parsed?.lastShownAt || 0);
              const unitMs = ad.intervalUnit === "minutes" ? 60 * 1000 : 60 * 60 * 1000;
              const waitMs = Math.max(0, ad.intervalValue) * unitMs;
              if (lastShownAt && nowMs - lastShownAt < waitMs) {
                return false;
              }
            }
          } catch {
            // Si localStorage falla, permitir mostrar
          }
          return true;
        })
        .sort((a, b) => Number(a.priority ?? 999) - Number(b.priority ?? 999));

      const ad =
        eligible.length > 0
          ? eligible[Math.floor(Math.random() * eligible.length)]
          : null;
      if (!ad) {
        slot.hidden = true;
        return;
      }

      const mediaSrc = resolveAdAssetUrl(ad.mediaUrl, ad.type);
      if (!mediaSrc) {
        slot.hidden = true;
        return;
      }

      try {
        localStorage.setItem(
          `manu_ad_last_${ad.id}`,
          JSON.stringify({ lastShownAt: nowMs })
        );
      } catch {
        // Ignorar si localStorage no está disponible
      }

      const posterSrc = resolveAdAssetUrl(ad.posterUrl, "image");
      const safeBusiness = String(ad.business || "Patrocinado");
      const safeCta = String(ad.ctaText || "Ver más");
      const safeUrl = String(ad.url || "#").trim() || "#";

      slot.innerHTML = "";
      const card = document.createElement("div");
      card.className = "promo-card";

      const progressTrack = document.createElement("div");
      progressTrack.className = "promo-progress-track";
      const progressFill = document.createElement("div");
      progressFill.className = "promo-progress-fill";
      progressTrack.appendChild(progressFill);

      const header = document.createElement("div");
      header.className = "promo-header";

      const meta = document.createElement("div");
      meta.className = "promo-meta";
      const badge = document.createElement("span");
      badge.className = "promo-badge";
      badge.textContent = "Publicidad pagada";
      const biz = document.createElement("span");
      biz.className = "promo-business";
      biz.textContent = safeBusiness;
      meta.appendChild(badge);
      meta.appendChild(biz);

      const controls = document.createElement("div");
      controls.className = "promo-controls";

      let soundBtn = null;
      if (ad.type === "video") {
        soundBtn = document.createElement("button");
        soundBtn.type = "button";
        soundBtn.className = "promo-sound-btn";
        soundBtn.setAttribute("aria-label", "Activar o desactivar sonido");
        soundBtn.textContent = "🔇";
        controls.appendChild(soundBtn);
      }

      const timerEl = document.createElement("span");
      timerEl.className = "promo-timer";
      timerEl.textContent = `${ad.durationSeconds}s`;

      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "promo-close-btn";
      closeBtn.setAttribute("aria-label", "Cerrar publicidad");
      closeBtn.textContent = "✕";
      if (ad.skipDelaySeconds > 0) {
        closeBtn.disabled = true;
      }

      controls.appendChild(timerEl);
      controls.appendChild(closeBtn);
      header.appendChild(meta);
      header.appendChild(controls);

      const mediaWrap = document.createElement("div");
      mediaWrap.className = "promo-media-wrap";
      let mediaEl;
      if (ad.type === "video") {
        mediaEl = document.createElement("video");
        mediaEl.className = "promo-media";
        mediaEl.src = mediaSrc;
        if (posterSrc) mediaEl.poster = posterSrc;
        mediaEl.autoplay = true;
        mediaEl.muted = true;
        mediaEl.playsInline = true;
        mediaEl.controls = false;
      } else {
        mediaEl = document.createElement("img");
        mediaEl.className = "promo-media";
        mediaEl.src = mediaSrc;
        mediaEl.alt = safeBusiness;
        mediaEl.loading = "lazy";
      }
      mediaWrap.appendChild(mediaEl);
      if (ad.url) {
        mediaWrap.style.cursor = "pointer";
        mediaWrap.addEventListener("click", () => {
          sendAdEventToSheets("ad_click", ad);
          window.open(ad.url, "_blank", "noopener,noreferrer");
        });
      }

      card.appendChild(progressTrack);
      card.appendChild(header);
      card.appendChild(mediaWrap);
      slot.appendChild(card);
      slot.hidden = false;
      document.body.style.overflow = "hidden";

      let elapsed = 0;
      let impressionSent = false;
      let closed = false;
      let rafId = 0;
      let lastRemaining = ad.durationSeconds;
      const startTime = performance.now();

      const finishImpression = () => {
        if (impressionSent) return;
        impressionSent = true;
        sendAdEventToSheets("ad_impression", ad);
      };

      const updateProgress = (now) => {
        if (closed) return;

        if (ad.type === "video" && mediaEl) {
          if (!mediaEl.paused && !mediaEl.ended && mediaEl.readyState >= 2) {
            elapsed = Math.max(elapsed, mediaEl.currentTime);
          }
        } else {
          elapsed = (now - startTime) / 1000;
        }

        const progress = Math.min(1, Math.max(0, elapsed / ad.durationSeconds));
        progressFill.style.transform = `scaleX(${progress})`;

        const remaining = Math.max(0, Math.ceil(ad.durationSeconds - elapsed));
        if (remaining !== lastRemaining) {
          lastRemaining = remaining;
          timerEl.textContent = `${remaining}s`;
        }

        if (elapsed >= ad.skipDelaySeconds && closeBtn.disabled) {
          closeBtn.disabled = false;
          closeBtn.hidden = false;
        }

        if (elapsed >= ad.durationSeconds) {
          progressFill.style.transform = "scaleX(1)";
          timerEl.textContent = "0s";
          finishImpression();
          return;
        }

        rafId = requestAnimationFrame(updateProgress);
      };

      rafId = requestAnimationFrame(updateProgress);

      if (ad.type === "video" && mediaEl) {
        if (soundBtn) {
          soundBtn.addEventListener("click", () => {
            mediaEl.muted = !mediaEl.muted;
            soundBtn.textContent = mediaEl.muted ? "🔇" : "🔊";
            if (!mediaEl.muted) {
              mediaEl.play().catch(() => {});
            }
          });
        }
        mediaEl.addEventListener("ended", () => {
          cancelAnimationFrame(rafId);
          progressFill.style.transform = "scaleX(1)";
          timerEl.textContent = "0s";
          closeBtn.disabled = false;
          closeBtn.hidden = false;
          finishImpression();
        });
      }

      closeBtn.addEventListener("click", () => {
        if (closeBtn.disabled) return;
        closed = true;
        cancelAnimationFrame(rafId);
        slot.hidden = true;
        slot.innerHTML = "";
        document.body.style.overflow = "";
      });
    } catch (err) {
      console.warn("Error en sistema de publicidad:", err);
      slot.hidden = true;
    }
  }

  let barberInactivityTimer = null;
  let barberHiddenAt = 0;
  const BARBER_INACTIVITY_MS = 5 * 60 * 1000;

  function lockBarberMode() {
    if (!barberMode.active) return;
    barberMode.active = false;
    barberMode.pin = "";
    stopBarberAlertsPolling();
    hideBarberAlertToast();
    clearTimeout(barberInactivityTimer);
    barberInactivityTimer = null;
    updateBarberModeUI();
    ["barber-bookings-list-modal", "barber-admin-modal", "barber-reschedule-modal", "waitlist-notify-modal"].forEach((id) => {
      const m = document.getElementById(id);
      if (m) {
        m.hidden = true;
        m.setAttribute("aria-hidden", "true");
      }
    });
    if (state.selectedDay) renderSlots(state.selectedDay);
  }

  function resetBarberInactivityTimer() {
    if (!barberMode.active) return;
    clearTimeout(barberInactivityTimer);
    barberInactivityTimer = setTimeout(() => {
      lockBarberMode();
    }, BARBER_INACTIVITY_MS);
  }

  function updateBarberModeUI() {
    const bookingsBtn = document.getElementById("btn-barber-bookings");
    const panelBtn = document.getElementById("btn-barber-panel");
    const alertsBtn = document.getElementById("btn-barber-alerts");
    const badge = document.getElementById("barber-mode-badge");
    if (bookingsBtn) bookingsBtn.hidden = !barberMode.active;
    if (panelBtn) panelBtn.hidden = !barberMode.active;
    if (alertsBtn) alertsBtn.hidden = !barberMode.active;
    if (badge) badge.hidden = !barberMode.active;
    updateBarberAlertsBadges();
  }

  async function openBarberBookingsListModal() {
    const modal = document.getElementById("barber-bookings-list-modal");
    const closeBtn = document.getElementById("barber-bookings-list-close");
    const listEl = document.getElementById("barber-bookings-list");
    const filterBtns = document.querySelectorAll(".barber-booking-filter");
    if (!modal || !listEl) return;

    const closeModal = () => {
      modal.hidden = true;
      modal.setAttribute("aria-hidden", "true");
    };
    if (closeBtn) closeBtn.onclick = closeModal;
    modal.onclick = (e) => {
      if (e.target === modal) closeModal();
    };

    modal.hidden = false;
    modal.setAttribute("aria-hidden", "false");
    listEl.innerHTML = '<div style="opacity:0.75; font-size:0.9rem;">Cargando citas agendadas...</div>';

    let activeFilter = "all";
    let allBookings = [];

    const getReviewKey = (b) => `${b.day || ""}|${b.slot || ""}`;

    const isBookingVerified = (b) => {
      const rev = (state.adminPaymentReviews || {})[getReviewKey(b)];
      if (rev === "dudoso") return false;
      if (rev === "aprobado") return true;
      const val = String(b.Capture_Verificado ?? b.captureVerified ?? "").trim().toLowerCase();
      return val === "si" || val === "sí" || val === "true" || val === "1" || val === "verificado";
    };

    const renderFilteredBookings = () => {
      let todayStr = getTodayLocalDateStr();
      try {
        const caracas = getCaracasNowInfo();
        if (caracas?.dateStr) todayStr = caracas.dateStr;
      } catch (e) {}

      const filtered = allBookings.filter((b) => {
        if (activeFilter === "today") return String(b.day || "") === todayStr;
        if (activeFilter === "pending") return !isBookingVerified(b);
        return true;
      });

      if (!filtered.length) {
        listEl.innerHTML = '<div style="opacity:0.75; font-size:0.9rem;">No hay citas para este filtro.</div>';
        return;
      }

      listEl.innerHTML = "";
      filtered.forEach((b) => {
        const card = document.createElement("div");
        card.style.cssText =
          "padding: 12px; border-radius: 12px; background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.12); display: flex; flex-direction: column; gap: 8px;";

        const displayName = b.clientName || b.name || b.nombre || b.cliente || "Cliente";
        const phone = b.clientPhone || b.phone || b.telefono || "";
        const serviceLabel = b.serviceId || "Servicio";
        const reviewKey = getReviewKey(b);
        const curReview = (state.adminPaymentReviews || {})[reviewKey] || "";
        const verified = isBookingVerified(b);
        const statusBadge = verified
          ? '<span style="color:#86efac; font-size:0.75rem; font-weight:700;">✅ Capture Verificado</span>'
          : curReview === "dudoso"
          ? '<span style="color:#fca5a5; font-size:0.75rem; font-weight:700;">⚠️ Pago dudoso</span>'
          : '<span style="color:#fde68a; font-size:0.75rem; font-weight:700;">⏳ Pendiente confirmar</span>';

        const retouchInfo = computeRetouchInfo(b.serviceId, b.day);
        const clientBono = getActiveVerifiedBonoForPhone(phone);
        const pendingBono = !clientBono ? getPendingBonoForPhone(phone) : null;
        const bonoHtml = clientBono
          ? `<div style="margin-top:4px;"><span class="bono-pill">🎟️ Bono: ${clientBono.remainingSessions}/${clientBono.totalSessions} restantes (${escapeHtml(clientBono.packageName || "Prepago")})</span></div>`
          : pendingBono
          ? `<div style="margin-top:4px;"><span class="bono-pill is-pending">⏳ Bono por verificar (${escapeHtml(pendingBono.packageName || "Prepago")})</span></div>`
          : "";
        const info = document.createElement("div");
        info.style.cssText = "font-size: 0.85rem; line-height: 1.4;";
        info.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
            <span style="font-weight:700; color:#fbbf24;">${escapeHtml(b.day || "")} • ${escapeHtml(b.slot || "")}</span>
            ${statusBadge}
          </div>
          <div><strong>${escapeHtml(displayName)}</strong></div>
          <div style="opacity:0.8;">${escapeHtml(phone || "Sin teléfono")}</div>
          <div style="opacity:0.7; font-size:0.78rem;">${escapeHtml(serviceLabel)}</div>
          ${retouchInfo ? `<div style="margin-top:4px;"><span class="retouch-pill ${retouchInfo.isDue ? "is-due" : ""}">🔁 ${escapeHtml(retouchInfo.label)}</span></div>` : ""}
          ${bonoHtml}
        `;

        const actions = document.createElement("div");
        actions.style.cssText = "display:flex; gap:6px; flex-wrap:wrap;";

        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.className = "btn btn-secondary";
        copyBtn.style.cssText = "padding:6px 9px; font-size:0.74rem;";
        copyBtn.textContent = "📋 Copiar";
        copyBtn.onclick = async () => {
          const summary = `📅 ${b.day || ""} ⏰ ${b.slot || ""} | ✂️ ${serviceLabel} | 👤 ${displayName} | Pago: ${verified ? "Capture Verificado ✅" : curReview === "dudoso" ? "Dudoso ⚠️" : "Pendiente ⏳"}`;
          const ok = await copyTextWithFallback(summary);
          if (ok) {
            copyBtn.textContent = "¡Copiado!";
            setTimeout(() => { copyBtn.textContent = "📋 Copiar"; }, 1500);
          }
        };

        const waBtn = document.createElement("button");
        waBtn.type = "button";
        waBtn.className = "btn btn-secondary";
        waBtn.style.cssText = "padding:6px 9px; font-size:0.74rem;";
        waBtn.textContent = "💬 Chat";
        const waPhone = formatVeWhatsappPhone(phone);
        if (!waPhone) waBtn.disabled = true;
        waBtn.onclick = () => {
          if (waPhone) window.open(`https://wa.me/${waPhone}`, "_blank", "noopener");
        };

        const reschedBtn = document.createElement("button");
        reschedBtn.type = "button";
        reschedBtn.className = "btn btn-primary";
        reschedBtn.style.cssText = "padding:6px 10px; font-size:0.74rem;";
        reschedBtn.textContent = "Reprogramar";
        reschedBtn.onclick = () => {
          closeModal();
          openBarberRescheduleModal(b, null);
        };

        const noShowBtn = document.createElement("button");
        noShowBtn.type = "button";
        noShowBtn.className = "btn btn-secondary";
        noShowBtn.style.cssText = "padding:6px 9px; font-size:0.74rem; border-color:rgba(239,68,68,0.5); color:#fecaca;";
        noShowBtn.textContent = "No show";
        noShowBtn.onclick = async () => {
          if (!confirm(`¿Liberar el cupo de ${displayName} (${b.day} ${b.slot}) por No Show?`)) return;
          noShowBtn.disabled = true;
          noShowBtn.textContent = "Liberando...";
          try {
            const res = await fetch(endpoint, {
              method: "POST",
              headers: { "Content-Type": "text/plain;charset=utf-8" },
              body: JSON.stringify({
                action: "cancel_booking",
                pin: barberMode.pin,
                barberId: b.barberId || state.selectedBarber?.id || "manu",
                day: b.day,
                slot: b.slot,
              }),
            });
            const rData = await res.json();
            if (rData && rData.ok) {
              allBookings = allBookings.filter((item) => !(item.day === b.day && item.slot === b.slot));
              renderFilteredBookings();
              if (state.selectedDay) await renderSlots(state.selectedDay);
              openWaitlistNotifyModal(b.day, b.slot);
            } else {
              alert((rData && rData.message) || "No se pudo liberar el cupo.");
              noShowBtn.disabled = false;
              noShowBtn.textContent = "No show";
            }
          } catch (e) {
            alert("Error de conexión al liberar cupo.");
            noShowBtn.disabled = false;
            noShowBtn.textContent = "No show";
          }
        };

        actions.appendChild(copyBtn);
        actions.appendChild(waBtn);
        actions.appendChild(reschedBtn);
        actions.appendChild(noShowBtn);

        const templatesRow = document.createElement("div");
        templatesRow.style.cssText = "display:flex; gap:5px; flex-wrap:wrap; margin-top:2px;";

        const makeWaTplBtn = (label, msgText) => {
          const bTpl = document.createElement("button");
          bTpl.type = "button";
          bTpl.className = "btn btn-secondary";
          bTpl.style.cssText = "padding:4px 7px; font-size:0.7rem;";
          bTpl.textContent = label;
          if (!waPhone) bTpl.disabled = true;
          bTpl.onclick = () => {
            if (waPhone) window.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(msgText)}`, "_blank", "noopener");
          };
          return bTpl;
        };

        templatesRow.appendChild(
          makeWaTplBtn("⏰ 1h", `Hola ${displayName}, te recordamos tu cita en ManuBarbershop hoy a las ${b.slot || ""}. ¡Te esperamos!`)
        );
        templatesRow.appendChild(
          makeWaTplBtn("⏳ Retraso", `Hola ${displayName}, vamos con un pequeño retraso de 10-15 min para tu cita de las ${b.slot || ""}. Gracias por tu paciencia.`)
        );
        templatesRow.appendChild(
          makeWaTplBtn("🔄 Reprog", `Hola ${displayName}, ¿podemos reprogramar tu cita de las ${b.slot || ""}? Escríbeme para coordinar nueva hora.`)
        );
        if (retouchInfo) {
          const retouchMsg = retouchInfo.daysElapsed >= retouchInfo.recommendedDays
            ? `¡Hola ${displayName}! Ya se cumplen ${retouchInfo.daysElapsed} días de tu último corte en ManuBarbershop, ¿te aparto tu turno esta semana?`
            : `¡Hola ${displayName}! Tu retoque recomendado (${retouchInfo.recommendedDays} días) toca alrededor del ${retouchInfo.dueDate}. ¿Te aparto tu turno?`;
          templatesRow.appendChild(makeWaTplBtn("🔁 Retoque WA", retouchMsg));
        }

        const passportJumpBtn = document.createElement("button");
        passportJumpBtn.type = "button";
        passportJumpBtn.className = "btn btn-secondary";
        passportJumpBtn.style.cssText = "padding:4px 7px; font-size:0.7rem;";
        passportJumpBtn.textContent = "🪪 Pasaporte";
        passportJumpBtn.onclick = () => {
          closeModal();
          openBarberAdminModal("passport", { phone, clientName: displayName, lastStyle: b.serviceId || "", lastDate: b.day || "" });
        };
        templatesRow.appendChild(passportJumpBtn);

        if (clientBono) {
          const redeemBtn = document.createElement("button");
          redeemBtn.type = "button";
          redeemBtn.className = "btn btn-primary";
          redeemBtn.style.cssText = "padding:4px 8px; font-size:0.7rem; background:#16a34a; border-color:#22c55e;";
          redeemBtn.textContent = `🎟️ -1 sesión (${clientBono.remainingSessions})`;
          redeemBtn.onclick = async () => {
            if (!confirm(`¿Descontar 1 sesión del bono "${clientBono.packageName}" de ${displayName}? (Quedarán ${clientBono.remainingSessions - 1}/${clientBono.totalSessions})`)) return;
            redeemBtn.disabled = true;
            const res = await redeemBonoSessionAction(clientBono.id, phone, `Asistió a cita ${b.day || ""} ${b.slot || ""}`);
            alert(res.message || (res.ok ? "Sesión descontada." : "No se pudo descontar la sesión."));
            renderFilteredBookings();
          };
          templatesRow.appendChild(redeemBtn);
        }

        const bookingFinRef = `booking:${b.day || ""}|${b.slot || ""}`;
        const existingFinAny = (Array.isArray(finanzasCache) ? finanzasCache : []).find((f) => f && f.sourceRef === bookingFinRef);
        const existingFin = existingFinAny && normalizeFinanceStatus(existingFinAny.status, bookingFinRef) === "confirmed" ? existingFinAny : null;
        const chargeBtn = document.createElement("button");
        chargeBtn.type = "button";
        chargeBtn.className = existingFin ? "btn btn-secondary" : "btn btn-primary";
        chargeBtn.style.cssText = existingFin
          ? "padding:4px 7px; font-size:0.7rem; color:#86efac; border-color:rgba(34,197,94,0.45);"
          : "padding:4px 8px; font-size:0.7rem;";
        chargeBtn.textContent = existingFin ? `💰 Cobrado ($${Number(existingFin.amountUsd || 0).toFixed(2)})` : "💰 Cobrar";
        chargeBtn.onclick = () => {
          const svcObj = (state.config?.services || []).find((s) => s.id === b.serviceId || s.name === b.serviceId);
          closeModal();
          openBarberAdminModal("finanzas", {
            kind: "income",
            category: svcObj ? svcObj.id : "corte-clasico",
            amountUsd: existingFinAny ? existingFinAny.amountUsd : (svcObj ? Number(svcObj.price || 5) : 5),
            date: b.day || getCaracasNowInfo().dateStr,
            description: `${svcObj ? svcObj.name : (b.serviceId || "Servicio")} (${b.slot || ""})`,
            clientName: displayName,
            clientPhone: phone,
            paymentMethod: existingFinAny ? existingFinAny.paymentMethod : (verified ? "pago_movil" : "efectivo_usd"),
            status: curReview === "dudoso" ? "doubtful" : "confirmed",
            origin: existingFinAny ? inferFinanceOrigin(existingFinAny) : "manual",
            sourceRef: bookingFinRef,
          });
        };
        templatesRow.appendChild(chargeBtn);

        const copyLinkBtn = document.createElement("button");
        copyLinkBtn.type = "button";
        copyLinkBtn.className = "btn btn-secondary";
        copyLinkBtn.style.cssText = "padding:4px 7px; font-size:0.7rem;";
        copyLinkBtn.textContent = "🔗 Enlace";
        copyLinkBtn.onclick = async () => {
          const ok = await copyTextWithFallback("https://manubarbershopapp.vercel.app");
          if (ok) {
            copyLinkBtn.textContent = "¡Copiado!";
            setTimeout(() => { copyLinkBtn.textContent = "🔗 Enlace"; }, 1400);
          }
        };
        templatesRow.appendChild(copyLinkBtn);

        const noteKey = String(phone || displayName).replace(/\D/g, "") || displayName;
        const curNote = (state.adminClientNotes || {})[noteKey] || "";

        const reviewRow = document.createElement("div");
        reviewRow.style.cssText = "display:flex; gap:5px; align-items:center; flex-wrap:wrap; margin-top:4px; padding-top:6px; border-top:1px solid rgba(255,255,255,0.08);";
        const approveBtn = document.createElement("button");
        approveBtn.type = "button";
        approveBtn.className = curReview === "aprobado" ? "btn btn-primary" : "btn btn-secondary";
        approveBtn.style.cssText = "padding:4px 8px; font-size:0.7rem;";
        approveBtn.textContent = "✅ Aprobar Pago";
        const submitBookingReview = async (status, btnEl) => {
          btnEl.disabled = true;
          const svcObj = (state.config?.services || []).find((s) => s.id === b.serviceId || s.name === b.serviceId);
          const estUsd = existingFinAny && Number(existingFinAny.amountUsd) > 0
            ? Number(existingFinAny.amountUsd)
            : (svcObj ? Number(svcObj.priceUsd ?? svcObj.price ?? 5) : 5) * Math.max(1, Number(b.cutsCount) || 1);
          const rate = getEffectiveBcvRate() || 0;
          const estBs = convertUsdToBs(estUsd, rate) || 0;
          const descText = `${svcObj ? svcObj.name : (b.serviceId || "Cita Pago Móvil")} (${b.slot || ""})`;
          const nextLocal = Object.assign({}, state.adminPaymentReviews || {}, { [reviewKey]: status });
          state.adminPaymentReviews = nextLocal;
          let handledByNewEndpoint = false;
          let syncedRemoteFinance = null;
          if (endpoint && barberMode.pin) {
            try {
              const res = await fetch(endpoint, {
                method: "POST",
                headers: { "Content-Type": "text/plain;charset=utf-8" },
                body: JSON.stringify({
                  action: "set_booking_payment_review",
                  pin: barberMode.pin,
                  reviewKey,
                  status,
                  phone,
                  clientName: displayName,
                  serviceId: b.serviceId || "corte-clasico",
                  description: descText,
                  amountUsd: estUsd,
                  bcvRate: rate,
                  amountBs: estBs,
                  hadReferral: Boolean(String(b.referralName || "").trim()),
                }),
              });
              const data = await res.json().catch(() => null);
              if (data && data.ok && data.paymentReviews) {
                state.adminPaymentReviews = data.paymentReviews;
                try {
                  const raw = localStorage.getItem(ADMIN_CONFIG_STORAGE_KEY);
                  const cur = raw ? JSON.parse(raw) : {};
                  cur.paymentReviews = data.paymentReviews;
                  localStorage.setItem(ADMIN_CONFIG_STORAGE_KEY, JSON.stringify(cur));
                } catch (_) {}
                if (data.financeEntry) {
                  syncedRemoteFinance = data.financeEntry;
                  upsertFinanceCacheEntry(data.financeEntry);
                }
                handledByNewEndpoint = true;
                if (status === "dudoso" && data.message) {
                  alert(data.message);
                }
              }
            } catch (_) {
              handledByNewEndpoint = false;
            }
          }
          if (!handledByNewEndpoint) {
            const saveRes = await saveAdminSection("paymentReviews", nextLocal, null, true);
            if (saveRes && saveRes.ok === false && saveRes.message) {
              alert(saveRes.message);
            }
          }
          if (!syncedRemoteFinance) {
            syncBookingReviewToFinance({
              day: b.day,
              slot: b.slot,
              serviceId: b.serviceId,
              clientName: displayName,
              clientPhone: phone,
              amountUsd: estUsd,
              description: descText,
            }, status, !handledByNewEndpoint);
          }
          renderFilteredBookings();
        };

        approveBtn.onclick = () => submitBookingReview("aprobado", approveBtn);

        const doubtBtn = document.createElement("button");
        doubtBtn.type = "button";
        doubtBtn.className = curReview === "dudoso" ? "btn btn-primary" : "btn btn-secondary";
        doubtBtn.style.cssText = "padding:4px 8px; font-size:0.7rem; color:#fde68a;";
        doubtBtn.textContent = "⚠️ Dudoso";
        doubtBtn.onclick = () => submitBookingReview("dudoso", doubtBtn);

        const noteInp = document.createElement("input");
        noteInp.type = "text";
        noteInp.className = "form-input";
        noteInp.placeholder = "Nota interna cliente...";
        noteInp.value = curNote;
        noteInp.style.cssText = "flex:1; min-width:120px; padding:4px 7px; font-size:0.72rem;";
        noteInp.onchange = async () => {
          const nextNotes = Object.assign({}, state.adminClientNotes || {}, { [noteKey]: noteInp.value.trim() });
          state.adminClientNotes = nextNotes;
          const saveRes = await saveAdminSection("clientNotes", nextNotes, null, true);
          if (saveRes && saveRes.ok === false && saveRes.message) {
            alert(saveRes.message);
          }
        };

        reviewRow.appendChild(approveBtn);
        reviewRow.appendChild(doubtBtn);
        reviewRow.appendChild(noteInp);

        card.appendChild(info);
        card.appendChild(actions);
        card.appendChild(templatesRow);
        card.appendChild(reviewRow);
        listEl.appendChild(card);
      });
    };

    filterBtns.forEach((btn) => {
      btn.onclick = () => {
        activeFilter = btn.dataset.filter || "all";
        filterBtns.forEach((b) => {
          const isAct = b === btn;
          b.classList.toggle("btn-primary", isAct);
          b.classList.toggle("btn-secondary", !isAct);
        });
        renderFilteredBookings();
      };
    });

    const endpoint = state.config?.bookings?.endpointUrl?.trim();
    if (!endpoint) {
      listEl.innerHTML = '<div style="color:#fecaca;">No hay endpoint configurado.</div>';
      return;
    }

    try {
      const sep = endpoint.includes("?") ? "&" : "?";
      const res = await fetch(`${endpoint}${sep}t=${Date.now()}`, { redirect: "follow" });
      const data = await res.json();
      allBookings = (data && data.bookings) || [];

      if (!allBookings.length) {
        listEl.innerHTML = '<div style="opacity:0.75; font-size:0.9rem;">No hay citas agendadas por ahora.</div>';
        return;
      }

      allBookings.sort((a, b) => {
        const d = String(a.day || "").localeCompare(String(b.day || ""));
        return d !== 0 ? d : String(a.slot || "").localeCompare(String(b.slot || ""));
      });

      renderFilteredBookings();
    } catch (err) {
      listEl.innerHTML = '<div style="color:#fecaca;">Error al cargar las citas. Intenta de nuevo.</div>';
    }
    fetchAllBonosForBarber().then(() => {
      if (allBookings.length && !modal.hidden) renderFilteredBookings();
    }).catch(() => {});
    fetchAllFinanzasForBarber().then(() => {
      if (allBookings.length && !modal.hidden) renderFilteredBookings();
    }).catch(() => {});
  }

  // --- MODO BARBERO OCULTO (3 toques en el logo) ---
  function initBarberModeTrigger() {
    const brandEl = document.getElementById("home-brand-name");
    const pinModal = document.getElementById("barber-pin-modal");
    const pinBackdrop = document.getElementById("barber-pin-backdrop");
    const pinClose = document.getElementById("barber-pin-close");
    const pinInput = document.getElementById("barber-pin-input");
    const pinBtn = document.getElementById("btn-verify-barber-pin");
    const pinFeedback = document.getElementById("barber-pin-feedback");

    if (!brandEl || !pinModal) return;

    let tapCount = 0;
    let tapTimer = null;

    const closePinModal = () => {
      pinModal.hidden = true;
      pinModal.setAttribute("aria-hidden", "true");
    };

    const openPinModal = () => {
      if (pinInput) pinInput.value = "";
      if (pinFeedback) {
        pinFeedback.hidden = true;
        pinFeedback.textContent = "";
      }
      pinModal.hidden = false;
      pinModal.setAttribute("aria-hidden", "false");
      if (pinInput) setTimeout(() => pinInput.focus(), 60);
    };

    brandEl.addEventListener("click", () => {
      tapCount += 1;
      clearTimeout(tapTimer);
      tapTimer = setTimeout(() => {
        tapCount = 0;
      }, 1500);

      if (tapCount >= 3) {
        tapCount = 0;
        clearTimeout(tapTimer);
        if (barberMode.active) {
          barberMode.active = false;
          barberMode.pin = "";
          stopBarberAlertsPolling();
          hideBarberAlertToast();
          updateBarberModeUI();
          if (state.selectedDay) renderSlots(state.selectedDay);
          alert("Modo barbero desactivado.");
        } else {
          openPinModal();
        }
      }
    });

    if (pinBackdrop) pinBackdrop.addEventListener("click", closePinModal);
    if (pinClose) pinClose.addEventListener("click", closePinModal);
    pinModal.addEventListener("click", (e) => {
      if (e.target === pinModal) closePinModal();
    });
    if (pinInput) {
      pinInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && pinBtn && !pinBtn.disabled) {
          e.preventDefault();
          pinBtn.click();
        }
      });
    }

    const bookingsBtn = document.getElementById("btn-barber-bookings");
    if (bookingsBtn) bookingsBtn.addEventListener("click", () => openBarberBookingsListModal());
    const panelBtn = document.getElementById("btn-barber-panel");
    if (panelBtn) panelBtn.addEventListener("click", () => openBarberAdminModal());
    const alertsBtn = document.getElementById("btn-barber-alerts");
    if (alertsBtn) alertsBtn.addEventListener("click", () => openBarberAdminModal("alerts"));

    if (pinBtn) {
      pinBtn.addEventListener("click", async () => {
        const pin = (pinInput?.value || "").trim();
        if (!pin) {
          if (pinFeedback) {
            pinFeedback.hidden = false;
            pinFeedback.textContent = "Ingresa el PIN de barbero.";
          }
          return;
        }
        const endpoint = state.config?.bookings?.endpointUrl?.trim();
        if (!endpoint) {
          if (pinFeedback) {
            pinFeedback.hidden = false;
            pinFeedback.textContent = "No hay endpoint configurado.";
          }
          return;
        }

        pinBtn.disabled = true;
        pinBtn.textContent = "Verificando...";
        try {
          const res = await fetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({ action: "verify_barber_pin", pin }),
          });
          const data = await res.json();
          if (data && data.ok) {
            barberMode.active = true;
            barberMode.pin = pin;
            updateBarberModeUI();
            resetBarberInactivityTimer();
            startBarberAlertsPolling();
            closePinModal();
            if (state.selectedDay) {
              await renderSlots(state.selectedDay);
            }
          } else {
            if (pinFeedback) {
              pinFeedback.hidden = false;
              pinFeedback.textContent = (data && data.message) || "PIN incorrecto.";
            }
          }
        } catch (err) {
          if (pinFeedback) {
            pinFeedback.hidden = false;
            pinFeedback.textContent = "Error de conexión al verificar el PIN.";
          }
        } finally {
          pinBtn.disabled = false;
          pinBtn.textContent = "Activar modo barbero";
        }
      });
    }

    document.addEventListener("visibilitychange", () => {
      if (!barberMode.active) return;
      if (document.hidden) {
        barberHiddenAt = Date.now();
      } else if (barberHiddenAt && Date.now() - barberHiddenAt >= BARBER_INACTIVITY_MS) {
        barberHiddenAt = 0;
        lockBarberMode();
      } else {
        barberHiddenAt = 0;
        resetBarberInactivityTimer();
        pollBarberNotificationsIncremental(false);
      }
    });
    ["pointerdown", "keydown", "touchstart"].forEach((evt) => {
      document.addEventListener(evt, resetBarberInactivityTimer, { passive: true });
    });
  }

  function formatVeWhatsappPhone(rawPhone) {
    const digits = String(rawPhone || "").replace(/\D/g, "");
    if (!digits) return "";
    if (digits.startsWith("58")) return digits;
    if (digits.startsWith("0")) return "58" + digits.slice(1);
    return "58" + digits;
  }

  async function openBarberRescheduleModal(booking, currentDayObj) {
    const modal = document.getElementById("barber-reschedule-modal");
    const backdrop = document.getElementById("barber-reschedule-backdrop");
    const closeBtn = document.getElementById("barber-reschedule-close");
    const infoBox = document.getElementById("barber-booking-info");
    const daySelect = document.getElementById("reschedule-day-select");
    const slotSelect = document.getElementById("reschedule-slot-select");
    const confirmBtn = document.getElementById("btn-confirm-reschedule");
    const feedbackEl = document.getElementById("reschedule-feedback");
    const waBtn = document.getElementById("btn-reschedule-whatsapp");

    if (!modal || !infoBox || !daySelect || !slotSelect || !confirmBtn) return;

    modal.hidden = false;
    modal.setAttribute("aria-hidden", "false");

    const closeModal = () => {
      modal.hidden = true;
      modal.setAttribute("aria-hidden", "true");
    };

    if (backdrop) backdrop.onclick = closeModal;
    if (closeBtn) closeBtn.onclick = closeModal;
    modal.onclick = (e) => {
      if (e.target === modal) closeModal();
    };

    const clientName = booking.clientName || booking.name || booking.nombre || booking.cliente || "Cliente";
    const clientPhone = booking.clientPhone || booking.phone || booking.telefono || booking.whatsapp || "No registrado";
    const serviceName = booking.serviceId || "Servicio";
    const oldDay = booking.day || currentDayObj?.day || "";
    const oldSlot = booking.slot || "";

    infoBox.innerHTML = `
      <div><strong>Cliente:</strong> ${escapeHtml(clientName)}</div>
      <div><strong>Teléfono:</strong> ${escapeHtml(clientPhone)}</div>
      <div><strong>Servicio:</strong> ${escapeHtml(serviceName)}</div>
      <div><strong>Cita actual:</strong> ${escapeHtml(oldDay)} a las ${escapeHtml(oldSlot)}</div>
    `;

    if (feedbackEl) {
      feedbackEl.hidden = true;
      feedbackEl.textContent = "";
    }
    if (waBtn) {
      waBtn.hidden = true;
      waBtn.onclick = null;
    }

    let days = [];
    try {
      days = buildUpcomingDates().filter((d) => d.enabled !== false);
    } catch (e) {
      days = [];
    }
    let todayStr = new Date().toISOString().slice(0, 10);
    try {
      const caracasInfo = getCaracasNowInfo();
      if (caracasInfo && caracasInfo.dateStr) todayStr = caracasInfo.dateStr;
    } catch (e) {}
    daySelect.min = todayStr;
    daySelect.value = /^\d{4}-\d{2}-\d{2}$/.test(oldDay) ? oldDay : (days[0]?.day || todayStr);

    const loadAvailableSlotsForDay = async (targetDayStr) => {
      slotSelect.innerHTML = '<option value="">Cargando horarios...</option>';
      if (!targetDayStr) return;
      const dayObj = days.find((d) => d.day === targetDayStr) || {
        day: targetDayStr,
        open: "09:00",
        close: "19:00",
        isToday: targetDayStr === todayStr,
      };

      const barberId = booking.barberId || state.selectedBarber?.id || "manu";
      const { occupiedSet } = await fetchBookedSlots(barberId, dayObj.day);
      const interval = getSlotIntervalMinutes();
      const baseSlots = generateTimeSlots(dayObj.open || "09:00", dayObj.close || "19:00", interval);
      const extraForDay = (state.adminExtraSlots || [])
        .filter((item) => item && item.day === dayObj.day && item.slot)
        .map((item) => normalizeSlot(item.slot));
      const slotSet = new Set(baseSlots.map((s) => normalizeSlot(s)));
      extraForDay.forEach((s) => slotSet.add(s));
      const allSlots = Array.from(slotSet).sort((a, b) => (timeToMinutes(a) ?? 0) - (timeToMinutes(b) ?? 0));
      const nowCaracas = dayObj.isToday ? getCaracasNowInfo() : null;

      slotSelect.innerHTML = "";
      let count = 0;
      allSlots.forEach((s) => {
        const norm = normalizeSlot(s);
        const startMin = timeToMinutes(norm);
        const isPast = Boolean(nowCaracas) && startMin !== null && startMin <= nowCaracas.minutes;
        if (!occupiedSet.has(norm) && !isSlotBlockedBySchedule(norm, dayObj.day) && !isPast) {
          const opt = document.createElement("option");
          opt.value = norm;
          opt.textContent = s;
          slotSelect.appendChild(opt);
          count += 1;
        }
      });
      if (count === 0) {
        slotSelect.innerHTML = '<option value="">Sin horarios disponibles</option>';
      }
    };

    daySelect.onchange = () => loadAvailableSlotsForDay(daySelect.value);

    confirmBtn.disabled = false;
    confirmBtn.textContent = "Reprogramar cita";

    const noShowBtn = document.getElementById("btn-noshow-booking");
    if (noShowBtn) {
      noShowBtn.disabled = false;
      noShowBtn.onclick = async () => {
        if (!confirm(`¿Liberar el cupo de ${clientName} (${oldDay} ${oldSlot}) por No Show?`)) return;
        const endpoint = state.config?.bookings?.endpointUrl?.trim();
        if (!endpoint) return;
        noShowBtn.disabled = true;
        noShowBtn.textContent = "Liberando...";
        try {
          const res = await fetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({
              action: "cancel_booking",
              pin: barberMode.pin,
              barberId: booking.barberId || state.selectedBarber?.id || "manu",
              day: oldDay,
              slot: oldSlot,
            }),
          });
          const data = await res.json();
          if (data && data.ok) {
            if (feedbackEl) {
              feedbackEl.hidden = false;
              feedbackEl.textContent = "Cupo liberado correctamente.";
            }
            if (state.selectedDay) await renderSlots(state.selectedDay);
            openWaitlistNotifyModal(oldDay, oldSlot);
          } else if (feedbackEl) {
            feedbackEl.hidden = false;
            feedbackEl.textContent = (data && data.message) || "No se pudo liberar el cupo.";
          }
        } catch (err) {
          if (feedbackEl) {
            feedbackEl.hidden = false;
            feedbackEl.textContent = "Error de conexión al liberar cupo.";
          }
        } finally {
          noShowBtn.disabled = false;
          noShowBtn.textContent = "No show / liberar cupo";
        }
      };
    }

    confirmBtn.onclick = async () => {
      const newDay = daySelect.value;
      const newSlot = slotSelect.value;
      if (!newDay || !newSlot) {
        if (feedbackEl) {
          feedbackEl.hidden = false;
          feedbackEl.textContent = "Selecciona una nueva fecha y hora disponible.";
        }
        return;
      }
      const endpoint = state.config?.bookings?.endpointUrl?.trim();
      if (!endpoint) return;

      confirmBtn.disabled = true;
      confirmBtn.textContent = "Reprogramando...";
      try {
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            action: "reschedule_booking",
            pin: barberMode.pin,
            barberId: booking.barberId || state.selectedBarber?.id || "manu",
            oldDay,
            oldSlot,
            newDay,
            newSlot,
          }),
        });
        const data = await res.json();
        if (data && data.ok) {
          if (feedbackEl) {
            feedbackEl.hidden = false;
            feedbackEl.textContent = `Cita reprogramada para el ${newDay} a las ${newSlot}.`;
          }
          if (waBtn) {
            const waPhone = formatVeWhatsappPhone(clientPhone === "No registrado" ? "" : clientPhone);
            waBtn.hidden = false;
            waBtn.onclick = () => {
              const msg = `Hola ${clientName}, tu cita en Manu Barbershop ha sido reprogramada para el ${newDay} a las ${newSlot}. ¡Te esperamos!`;
              const waUrl = waPhone
                ? `https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`
                : `https://wa.me/?text=${encodeURIComponent(msg)}`;
              window.open(waUrl, "_blank", "noopener");
            };
          }
          if (state.selectedDay) {
            await renderSlots(state.selectedDay);
          }
        } else {
          if (feedbackEl) {
            feedbackEl.hidden = false;
            feedbackEl.textContent = (data && data.message) || "No se pudo reprogramar la cita.";
          }
        }
      } catch (err) {
        if (feedbackEl) {
          feedbackEl.hidden = false;
          feedbackEl.textContent = "Error de conexión al reprogramar.";
        }
      } finally {
        confirmBtn.disabled = false;
        confirmBtn.textContent = "Reprogramar cita";
      }
    };

    await loadAvailableSlotsForDay(daySelect.value || oldDay);
  }

  const ADMIN_CONFIG_STORAGE_KEY = "manubarbershop_admin_config_v1";
  const ADMIN_CONFIG_UNDO_KEY = "manubarbershop_admin_undo_v1";

  function getTodayLocalDateStr() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function buildGalleryAssetPath(folder, filenameInput) {
    const raw = String(filenameInput || "").trim();
    if (!raw) return "";
    if (/^https?:\/\//i.test(raw)) return raw;
    const clean = raw.replace(/^\/+/, "").toLowerCase();
    if (clean.startsWith("assets/")) return clean;
    const cleanFolder = String(folder || "assets/works/").replace(/^\/+/, "");
    return cleanFolder + clean;
  }

  function applyAdminConfigObject(adminCfg) {
    if (!adminCfg || typeof adminCfg !== "object" || !state.config) return;
    if (Array.isArray(adminCfg.services)) {
      adminCfg.services.forEach((override) => {
        const target = (state.config.services || []).find((s) => s.id === override.id);
        if (target && Number.isFinite(Number(override.priceUsd))) {
          target.price = Number(override.priceUsd);
          target.priceUsd = Number(override.priceUsd);
        }
      });
    }
    if (adminCfg.banner && typeof adminCfg.banner === "object") {
      state.config.business = state.config.business || {};
      state.adminBannerConfig = adminCfg.banner;
      const isEnabled = adminCfg.banner.enabled !== false;
      const expMs = adminCfg.banner.expiresAt ? Date.parse(adminCfg.banner.expiresAt) : NaN;
      const isExpired = Number.isFinite(expMs) && expMs <= Date.now();
      const txt = typeof adminCfg.banner.text === "string" ? adminCfg.banner.text.trim() : "";
      state.config.business.scheduleNotice = isEnabled && !isExpired && txt ? txt : "";
    }
    if (Array.isArray(adminCfg.extraSlots)) {
      state.adminExtraSlots = adminCfg.extraSlots.slice();
    }
    if (typeof adminCfg.liveStatusOverride === "string") {
      state.adminLiveStatusOverride = adminCfg.liveStatusOverride;
    }
    if (adminCfg.scheduleBlocks && typeof adminCfg.scheduleBlocks === "object") {
      state.adminScheduleBlocks = Object.assign({}, adminCfg.scheduleBlocks);
    }
    if (Array.isArray(adminCfg.schedule) && state.config.schedule) {
      const daysArr = Array.isArray(state.config.schedule.days) ? state.config.schedule.days : null;
      adminCfg.schedule.forEach((ov) => {
        if (!ov || !ov.key) return;
        if (daysArr) {
          const dayCfg = daysArr.find((d) => normalizeText(d.day) === normalizeText(ov.key));
          if (dayCfg) {
            dayCfg.enabled = Boolean(ov.enabled);
            if (ov.open) dayCfg.open = ov.open;
            if (ov.close) dayCfg.close = ov.close;
            return;
          }
        }
        const legacyDayCfg = state.config.schedule[ov.key];
        if (legacyDayCfg && typeof legacyDayCfg === "object" && !Array.isArray(legacyDayCfg)) {
          legacyDayCfg.enabled = Boolean(ov.enabled);
          if (ov.open) legacyDayCfg.open = ov.open;
          if (ov.close) legacyDayCfg.close = ov.close;
        }
      });
    }
    if (adminCfg.ads) {
      state.adminAdsOverride = adminCfg.ads;
    }
    if (adminCfg.promosPaused === true || adminCfg.promosPaused === false) {
      state.adminPromosPaused = adminCfg.promosPaused;
    }
    if (adminCfg.popupNotices && typeof adminCfg.popupNotices === "object") {
      state.adminPopupNoticesOverride = adminCfg.popupNotices;
    }
    if (Array.isArray(adminCfg.promosOverride)) {
      state.adminPromosOverride = adminCfg.promosOverride;
    }
    if (adminCfg.paymentReviews && typeof adminCfg.paymentReviews === "object") {
      state.adminPaymentReviews = adminCfg.paymentReviews;
    }
    if (adminCfg.clientNotes && typeof adminCfg.clientNotes === "object") {
      state.adminClientNotes = adminCfg.clientNotes;
    }
    if (adminCfg.pagoMovil && typeof adminCfg.pagoMovil === "object") {
      const basePm = state.basePagoMovilConfig || state.config.pagoMovil || {};
      const nextPm = adminCfg.pagoMovil;
      state.config.pagoMovil = {
        bank: nextPm.bank !== undefined ? String(nextPm.bank).trim() : String(basePm.bank || "").trim(),
        bankName: nextPm.bankName !== undefined ? String(nextPm.bankName).trim() : String(basePm.bankName || "").trim(),
        phone: nextPm.phone !== undefined ? String(nextPm.phone).trim() : String(basePm.phone || "").trim(),
        id: nextPm.id !== undefined ? String(nextPm.id).trim() : String(basePm.id || "").trim(),
      };
    } else if (state.basePagoMovilConfig) {
      state.config.pagoMovil = Object.assign({}, state.basePagoMovilConfig);
    }
    if (adminCfg.gallery) {
      state.adminGalleryOverride = adminCfg.gallery;
      if (Array.isArray(adminCfg.gallery.works) && adminCfg.gallery.works.length > 0) {
        state.config.completedWorks = adminCfg.gallery.works
          .filter((w) => w.enabled !== false)
          .sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)));
      }
      if (Array.isArray(adminCfg.gallery.styles) && adminCfg.gallery.styles.length > 0) {
        state.config.cutStyles = adminCfg.gallery.styles
          .filter((s) => s.enabled !== false)
          .sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)));
      }
    }
  }

  async function applyRemoteAdminConfig() {
    let cached = null;
    try {
      const raw = localStorage.getItem(ADMIN_CONFIG_STORAGE_KEY);
      if (raw) cached = JSON.parse(raw);
    } catch (e) {}

    const endpoint = state.config?.bookings?.endpointUrl?.trim();
    if (endpoint) {
      try {
        const sep = endpoint.includes("?") ? "&" : "?";
        const res = await fetch(`${endpoint}${sep}action=adminconfig&t=${Date.now()}`, { redirect: "follow" });
        const data = await res.json();
        if (data && data.ok && data.adminConfig) {
          try {
            localStorage.setItem(ADMIN_CONFIG_STORAGE_KEY, JSON.stringify(data.adminConfig));
          } catch (e) {}
          applyAdminConfigObject(data.adminConfig);
          syncDiagnostics.adminConfig = { source: "Google Sheets", time: new Date() };
          return;
        }
      } catch (err) {
        console.warn("Usando respaldo local para adminConfig:", err);
      }
    }
    if (cached) {
      applyAdminConfigObject(cached);
      syncDiagnostics.adminConfig = { source: "respaldo local", time: new Date() };
    }
  }

  async function saveAdminSection(section, dataObj, feedbackEl, skipUndoSnapshot) {
    const endpoint = state.config?.bookings?.endpointUrl?.trim();
    try {
      const raw = localStorage.getItem(ADMIN_CONFIG_STORAGE_KEY);
      if (!skipUndoSnapshot && raw) {
        localStorage.setItem(ADMIN_CONFIG_UNDO_KEY, raw);
      }
      const current = raw ? JSON.parse(raw) : {};
      current[section] = dataObj;
      localStorage.setItem(ADMIN_CONFIG_STORAGE_KEY, JSON.stringify(current));
      applyAdminConfigObject(current);
    } catch (e) {}

    if (!endpoint) {
      const msg = "Guardado localmente (sin endpoint configurado).";
      if (feedbackEl) {
        feedbackEl.hidden = false;
        feedbackEl.textContent = msg;
      }
      return { ok: true, localOnly: true, message: msg };
    }
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "save_admin_config",
          pin: barberMode.pin,
          section,
          data: dataObj,
        }),
      });
      const resJson = await res.json();
      const ok = Boolean(resJson && resJson.ok);
      const msg = ok ? "Guardado en Google Sheets." : ((resJson && resJson.message) || "Error al guardar.");
      if (feedbackEl) {
        feedbackEl.hidden = false;
        feedbackEl.textContent = msg;
      }
      return { ok, localOnly: false, message: msg };
    } catch (err) {
      const msg = "Guardado localmente (sin conexión al servidor).";
      if (feedbackEl) {
        feedbackEl.hidden = false;
        feedbackEl.textContent = msg;
      }
      return { ok: true, localOnly: true, message: msg };
    }
  }

  async function openBarberAdminModal(initialTab, passportPrefill) {
    const modal = document.getElementById("barber-admin-modal");
    const closeBtn = document.getElementById("barber-admin-close");
    const feedbackEl = document.getElementById("barber-admin-feedback");
    if (!modal) return;

    const closeModal = () => {
      modal.hidden = true;
      modal.setAttribute("aria-hidden", "true");
    };
    if (closeBtn) closeBtn.onclick = closeModal;
    modal.onclick = (e) => {
      if (e.target === modal) closeModal();
    };

    modal.hidden = false;
    modal.setAttribute("aria-hidden", "false");
    if (feedbackEl) {
      feedbackEl.hidden = true;
      feedbackEl.textContent = "";
    }

    // Tabs por grupos (4 categorías + sub-pestañas; ignora Event y siempre muestra un tab válido)
    let currentActiveTab = "alerts";
    const lastTabByGroup = {
      hoy: "alerts",
      clientes: "passport",
      contenido: "gallery",
      ajustes: "pricing",
    };
    const groups = modal.querySelectorAll(".barber-admin-group");
    const tabs = modal.querySelectorAll(".barber-admin-tab");
    const panes = modal.querySelectorAll(".admin-tab-pane");
    const adminBodyEl = document.getElementById("barber-admin-body");

    const activateTab = (target) => {
      const requested = typeof target === "string" ? target.trim() : "";
      const safeTarget =
        requested && document.getElementById(`admin-tab-${requested}`) ? requested : "alerts";
      currentActiveTab = safeTarget;

      const targetBtn = Array.from(tabs).find((b) => b.getAttribute("data-tab") === safeTarget);
      const activeGroup = targetBtn?.getAttribute("data-group") || "hoy";
      lastTabByGroup[activeGroup] = safeTarget;

      groups.forEach((g) => {
        const isGrpAct = g.getAttribute("data-group") === activeGroup;
        g.classList.toggle("is-active", isGrpAct);
        g.setAttribute("aria-selected", isGrpAct ? "true" : "false");
      });

      tabs.forEach((b) => {
        const belongsToGroup = b.getAttribute("data-group") === activeGroup;
        b.hidden = !belongsToGroup;
        const isAct = b.getAttribute("data-tab") === safeTarget;
        b.classList.toggle("btn-primary", isAct);
        b.classList.toggle("btn-secondary", !isAct);
        b.setAttribute("aria-selected", isAct ? "true" : "false");
        if (isAct && belongsToGroup && typeof b.scrollIntoView === "function") {
          try {
            b.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
          } catch (_) {}
        }
      });

      panes.forEach((p) => {
        p.hidden = p.id !== `admin-tab-${safeTarget}`;
      });
      if (adminBodyEl) adminBodyEl.scrollTop = 0;
    };

    groups.forEach((g) => {
      g.onclick = () => {
        const grp = g.getAttribute("data-group") || "hoy";
        activateTab(lastTabByGroup[grp] || "alerts");
      };
    });
    tabs.forEach((t) => {
      t.onclick = () => {
        activateTab(t.getAttribute("data-tab"));
      };
    });
    activateTab(typeof initialTab === "string" ? initialTab : "alerts");

    // 1. Publicidad (enlaza botones de inmediato sin bloquear con fetch)
    const adEnabled = document.getElementById("admin-ad-enabled");
    const adBusiness = document.getElementById("admin-ad-business");
    const adCta = document.getElementById("admin-ad-cta");
    const adUrl = document.getElementById("admin-ad-url");
    const adMediaType = document.getElementById("admin-ad-mediatype");
    const adPlacement = document.getElementById("admin-ad-placement");
    const adMediaSrc = document.getElementById("admin-ad-mediasrc");
    const adInterval = document.getElementById("admin-ad-interval");
    const adDuration = document.getElementById("admin-ad-duration");

    let adInputsDirty = false;
    [adEnabled, adBusiness, adCta, adUrl, adMediaType, adPlacement, adMediaSrc, adInterval, adDuration].forEach((el) => {
      if (!el) return;
      el.oninput = () => { adInputsDirty = true; };
      el.onchange = () => { adInputsDirty = true; };
    });

    const fillAdInputs = (adObj) => {
      const src = adObj || {};
      if (adEnabled) {
        adEnabled.checked = src.enabled !== undefined ? Boolean(src.enabled) : src.active !== false;
      }
      if (adBusiness) adBusiness.value = src.business || "";
      if (adCta) adCta.value = src.ctaText || "";
      if (adUrl) adUrl.value = src.url || "";
      if (adMediaType) adMediaType.value = src.mediaType || src.type || "image";
      if (adPlacement) adPlacement.value = src.placement || "home";
      if (adMediaSrc) adMediaSrc.value = src.mediaSrc || src.mediaUrl || src.image || src.video || "";
      if (adInterval) adInterval.value = src.intervalValue ?? 1;
      if (adDuration) adDuration.value = src.durationSeconds ?? 8;
    };

    fillAdInputs(state.adminAdsOverride || {});
    fetch(`./ads.json?t=${Date.now()}`, { cache: "no-store" })
      .then((adsRes) => (adsRes.ok ? adsRes.json() : null))
      .then((adsJson) => {
        if (!adsJson || adInputsDirty) return;
        const firstAd = Array.isArray(adsJson.ads) ? adsJson.ads[0] : adsJson;
        fillAdInputs(Object.assign({}, firstAd || {}, state.adminAdsOverride || {}));
      })
      .catch(() => {});

    const saveAdsBtn = document.getElementById("btn-save-admin-ads");
    const getAdPayloadFromInputs = () => ({
      enabled: Boolean(adEnabled?.checked),
      business: (adBusiness?.value || "").trim(),
      ctaText: (adCta?.value || "").trim(),
      url: (adUrl?.value || "").trim(),
      mediaType: adMediaType?.value || "image",
      placement: (adPlacement?.value || "home").trim(),
      mediaSrc: (adMediaSrc?.value || "").trim(),
      intervalValue: Number(adInterval?.value || 1),
      durationSeconds: Number(adDuration?.value || 8),
    });
    if (saveAdsBtn) {
      saveAdsBtn.onclick = async () => {
        saveAdsBtn.disabled = true;
        saveAdsBtn.textContent = "Guardando...";
        try {
          await saveAdminSection("ads", getAdPayloadFromInputs(), feedbackEl);
        } finally {
          saveAdsBtn.disabled = false;
          saveAdsBtn.textContent = "Guardar Publicidad";
        }
      };
    }

    const toggleAdBtn = document.getElementById("btn-toggle-ad-active");
    if (toggleAdBtn) {
      toggleAdBtn.onclick = async () => {
        toggleAdBtn.disabled = true;
        try {
          if (adEnabled) adEnabled.checked = !adEnabled.checked;
          adInputsDirty = true;
          await saveAdminSection("ads", getAdPayloadFromInputs(), feedbackEl);
        } finally {
          toggleAdBtn.disabled = false;
        }
      };
    }

    const dupAdBtn = document.getElementById("btn-duplicate-ad");
    if (dupAdBtn) {
      dupAdBtn.onclick = () => {
        if (adBusiness && adBusiness.value.trim()) {
          adBusiness.value = `${adBusiness.value.trim()} (Copia)`;
        }
        if (feedbackEl) {
          feedbackEl.hidden = false;
          feedbackEl.textContent = "Anuncio duplicado en el formulario. Edita y presiona Guardar Publicidad.";
        }
      };
    }

    // 2. Precios y Horarios
    const servicesList = document.getElementById("admin-services-list");
    if (servicesList) {
      servicesList.innerHTML = "";
      (state.config?.services || []).forEach((s) => {
        const row = document.createElement("div");
        row.style.cssText = "display:flex; justify-content:space-between; align-items:center; gap:8px;";
        row.innerHTML = `<span>${escapeHtml(s.name || s.id)}</span>`;
        const inp = document.createElement("input");
        inp.type = "number";
        inp.step = "0.5";
        inp.className = "form-input";
        inp.style.width = "84px";
        inp.value = s.priceUsd ?? s.price ?? 0;
        inp.dataset.serviceId = s.id;
        row.appendChild(inp);
        servicesList.appendChild(row);
      });
    }

    const bannerInp = document.getElementById("admin-banner-text");
    const bannerEnabledChk = document.getElementById("admin-banner-enabled");
    const bannerExpiresInp = document.getElementById("admin-banner-expires");
    const liveOverrideSel = document.getElementById("admin-live-status-override");
    if (liveOverrideSel) liveOverrideSel.value = state.adminLiveStatusOverride || "auto";
    const curBanner = state.adminBannerConfig || {};
    if (bannerInp) bannerInp.value = curBanner.text ?? state.config?.business?.scheduleNotice ?? "";
    if (bannerEnabledChk) bannerEnabledChk.checked = curBanner.enabled !== false && Boolean(bannerInp?.value);
    if (bannerExpiresInp) bannerExpiresInp.value = curBanner.expiresAt || "";

    const presetBtns = document.querySelectorAll(".admin-banner-preset");
    presetBtns.forEach((btn) => {
      btn.onclick = () => {
        if (bannerInp) bannerInp.value = btn.dataset.preset || "";
        if (bannerEnabledChk) bannerEnabledChk.checked = true;
        presetBtns.forEach((b) => {
          const isAct = b === btn;
          b.classList.toggle("btn-primary", isAct);
          b.classList.toggle("btn-secondary", !isAct);
        });
      };
    });

    const extraDateInp = document.getElementById("admin-extra-slot-date");
    const extraTimeInp = document.getElementById("admin-extra-slot-time");
    const addExtraBtn = document.getElementById("btn-add-extra-slot");
    const extraListEl = document.getElementById("admin-extra-slots-list");
    let workingExtraSlots = Array.isArray(state.adminExtraSlots) ? state.adminExtraSlots.slice() : [];
    if (extraDateInp && !extraDateInp.value) extraDateInp.value = getTodayLocalDateStr();

    const renderExtraSlotsList = () => {
      if (!extraListEl) return;
      extraListEl.innerHTML = "";
      if (!workingExtraSlots.length) {
        extraListEl.innerHTML = '<div style="opacity:0.65;">Sin cupos extra habilitados.</div>';
        return;
      }
      workingExtraSlots.forEach((item, idx) => {
        const row = document.createElement("div");
        row.style.cssText = "display:flex; justify-content:space-between; align-items:center; padding:4px 8px; border-radius:6px; background:rgba(255,255,255,0.05);";
        row.innerHTML = `<span>${escapeHtml(item.day)} • ${escapeHtml(item.slot)}</span>`;
        const del = document.createElement("button");
        del.type = "button";
        del.className = "btn btn-secondary";
        del.style.cssText = "padding:2px 7px; font-size:0.72rem; color:#fecaca;";
        del.textContent = "Quitar";
        del.onclick = () => {
          workingExtraSlots.splice(idx, 1);
          renderExtraSlotsList();
        };
        row.appendChild(del);
        extraListEl.appendChild(row);
      });
    };
    renderExtraSlotsList();

    if (addExtraBtn) {
      addExtraBtn.onclick = () => {
        const d = (extraDateInp?.value || "").trim();
        const t = (extraTimeInp?.value || "").trim();
        if (!d || !t) {
          if (feedbackEl) {
            feedbackEl.hidden = false;
            feedbackEl.textContent = "Selecciona fecha y hora para el cupo extra.";
          }
          return;
        }
        const normT = normalizeSlot(t);
        if (!workingExtraSlots.some((x) => x.day === d && normalizeSlot(x.slot) === normT)) {
          workingExtraSlots.push({ day: d, slot: normT });
          renderExtraSlotsList();
          if (feedbackEl) {
            feedbackEl.hidden = false;
            feedbackEl.textContent = `Cupo extra agregado (${d} · ${normT}). Presiona Guardar Precios y Horarios para aplicar.`;
          }
        }
      };
    }

    const diagEl = document.getElementById("barber-sync-diagnostics");
    const backupBtn = document.getElementById("btn-copy-admin-backup");
    if (backupBtn) {
      backupBtn.onclick = async () => {
        try {
          const raw = localStorage.getItem(ADMIN_CONFIG_STORAGE_KEY) || "{}";
          const ok = await copyTextWithFallback(JSON.stringify(JSON.parse(raw), null, 2));
          if (ok) {
            backupBtn.textContent = "¡Backup copiado!";
            setTimeout(() => { backupBtn.textContent = "📋 Copiar backup"; }, 1600);
          } else if (feedbackEl) {
            feedbackEl.hidden = false;
            feedbackEl.textContent = "No se pudo copiar el backup.";
          }
        } catch (e) {}
      };
    }
    if (diagEl) {
      const fmtTime = (dt) => (dt ? dt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—");
      diagEl.innerHTML = `
        <div><strong>Sync:</strong> Config: ${escapeHtml(syncDiagnostics.config.source)} (${fmtTime(syncDiagnostics.config.time)}) · Admin: ${escapeHtml(syncDiagnostics.adminConfig.source)} (${fmtTime(syncDiagnostics.adminConfig.time)})</div>
      `;
    }

    const blkMorning = document.getElementById("admin-block-morning");
    const blkAfternoon = document.getElementById("admin-block-afternoon");
    const blkExtension = document.getElementById("admin-block-extension");
    const closeTodayChk = document.getElementById("admin-close-today");
    const promosPausedChk = document.getElementById("admin-promos-paused");
    if (promosPausedChk) promosPausedChk.checked = Boolean(state.adminPromosPaused);
    const curBlocks = state.adminScheduleBlocks || {};
    const todayStr = getTodayLocalDateStr();
    if (blkMorning) blkMorning.checked = curBlocks.blockMorning !== undefined ? Boolean(curBlocks.blockMorning) : Boolean(SCHEDULE_BLOCK_CONFIG.blockMorning);
    if (blkAfternoon) blkAfternoon.checked = Boolean(curBlocks.blockAfternoon);
    if (blkExtension) blkExtension.checked = Boolean(curBlocks.blockExtension);
    if (closeTodayChk) closeTodayChk.checked = curBlocks.closedTodayDate === todayStr;

    const schedList = document.getElementById("admin-schedule-list");
    if (schedList && state.config?.schedule) {
      schedList.innerHTML = "";
      const schedDays = Array.isArray(state.config.schedule.days)
        ? state.config.schedule.days
        : Object.keys(state.config.schedule)
            .filter((k) => state.config.schedule[k] && typeof state.config.schedule[k] === "object" && !Array.isArray(state.config.schedule[k]))
            .map((k) => Object.assign({ day: k }, state.config.schedule[k]));
      schedDays.forEach((d) => {
        const k = String(d.day || "").trim();
        if (!k) return;
        const row = document.createElement("div");
        row.className = "admin-sched-row";
        row.innerHTML = `
          <label class="admin-sched-day">
            <input type="checkbox" data-sched-enabled="${escapeHtml(k)}" ${d.enabled !== false ? "checked" : ""} /> <span>${escapeHtml(k)}</span>
          </label>
          <div class="admin-sched-times">
            <input type="text" class="form-input admin-sched-time" data-sched-open="${escapeHtml(k)}" value="${escapeHtml(d.open || "09:00")}" />
            <span>-</span>
            <input type="text" class="form-input admin-sched-time" data-sched-close="${escapeHtml(k)}" value="${escapeHtml(d.close || "19:00")}" />
          </div>
        `;
        schedList.appendChild(row);
      });
    }

    const savePricingBtn = document.getElementById("btn-save-admin-pricing");
    if (savePricingBtn) {
      savePricingBtn.onclick = async () => {
        savePricingBtn.disabled = true;
        savePricingBtn.textContent = "Guardando...";
        try {
          const servicesPayload = Array.from(servicesList?.querySelectorAll("input[data-service-id]") || []).map((inp) => ({
            id: inp.dataset.serviceId,
            priceUsd: Number(inp.value || 0),
          }));
          const schedulePayload = [];
          schedList?.querySelectorAll("input[data-sched-enabled]").forEach((chk) => {
            const k = chk.getAttribute("data-sched-enabled");
            const openInp = schedList.querySelector(`input[data-sched-open="${k}"]`);
            const closeInp = schedList.querySelector(`input[data-sched-close="${k}"]`);
            schedulePayload.push({
              key: k,
              enabled: chk.checked,
              open: (openInp?.value || "09:00").trim(),
              close: (closeInp?.value || "19:00").trim(),
            });
          });
          const blocksPayload = {
            blockMorning: Boolean(blkMorning?.checked),
            blockAfternoon: Boolean(blkAfternoon?.checked),
            blockExtension: Boolean(blkExtension?.checked),
            closedTodayDate: closeTodayChk?.checked ? getTodayLocalDateStr() : "",
          };
          const results = [];
          results.push(await saveAdminSection("services", servicesPayload, null));
          results.push(await saveAdminSection(
            "banner",
            {
              text: (bannerInp?.value || "").trim(),
              enabled: Boolean(bannerEnabledChk?.checked),
              expiresAt: (bannerExpiresInp?.value || "").trim(),
            },
            null,
            true
          ));
          results.push(await saveAdminSection("extraSlots", workingExtraSlots, null, true));
          results.push(await saveAdminSection("promosPaused", Boolean(promosPausedChk?.checked), null, true));
          results.push(await saveAdminSection("liveStatusOverride", liveOverrideSel?.value || "auto", null, true));
          results.push(await saveAdminSection("schedule", schedulePayload, null, true));
          results.push(await saveAdminSection("scheduleBlocks", blocksPayload, null, true));
          applyThemeAndBusiness();
          renderServices();
          renderDays();
          updateSummary();
          if (state.selectedDay) {
            await renderSlots(state.selectedDay);
          }
          const failed = results.find((r) => r && r.ok === false);
          const localOnly = results.some((r) => r && r.localOnly);
          if (feedbackEl) {
            feedbackEl.hidden = false;
            if (failed) {
              feedbackEl.textContent = `⚠️ ${failed.message || "Algunos cambios no se guardaron en Google Sheets."}`;
            } else if (localOnly) {
              feedbackEl.textContent = "Guardado localmente (sin conexión al servidor).";
            } else {
              feedbackEl.textContent = "✅ Cambios guardados correctamente.";
            }
          }
        } finally {
          savePricingBtn.disabled = false;
          savePricingBtn.textContent = "Guardar Precios y Horarios";
        }
      };
    }

    // 2b. Pago Móvil
    const pmPresetSel = document.getElementById("admin-pm-bank-preset");
    const pmBankInp = document.getElementById("admin-pm-bank");
    const pmBankNameInp = document.getElementById("admin-pm-bankname");
    const pmPhoneInp = document.getElementById("admin-pm-phone");
    const pmIdInp = document.getElementById("admin-pm-id");
    const pmPreviewEl = document.getElementById("admin-pm-preview");
    const savePmBtn = document.getElementById("btn-save-admin-pagomovil");

    const syncPmPresetFromInputs = () => {
      if (!pmPresetSel || !pmBankInp) return;
      const code = pmBankInp.value.trim();
      const matched = Array.from(pmPresetSel.options).find((opt) => opt.value && opt.value.startsWith(`${code}|`));
      pmPresetSel.value = matched ? matched.value : "";
    };

    const renderPmPreview = () => {
      if (!pmPreviewEl) return;
      const bank = (pmBankInp?.value || "").trim();
      const bankName = (pmBankNameInp?.value || "").trim();
      const phone = (pmPhoneInp?.value || "").trim();
      const cleanId = getPagoMovilCleanId(pmIdInp?.value || "");
      const bankLabel = bank ? `${bank}${bankName ? ` (${bankName})` : ""}` : "—";
      pmPreviewEl.innerHTML = `
        <div style="font-weight:700; color:#93c5fd; margin-bottom:4px;">Vista previa para el cliente</div>
        <div><strong>Banco:</strong> ${escapeHtml(bankLabel)}</div>
        <div><strong>Cédula / RIF:</strong> ${escapeHtml(cleanId || "—")}</div>
        <div><strong>Teléfono:</strong> ${escapeHtml(phone || "—")}</div>
      `;
    };

    const curPm = getPagoMovilConfig();
    if (pmBankInp) pmBankInp.value = curPm.bank;
    if (pmBankNameInp) pmBankNameInp.value = curPm.bankName;
    if (pmPhoneInp) pmPhoneInp.value = curPm.phone;
    if (pmIdInp) pmIdInp.value = curPm.id;
    syncPmPresetFromInputs();
    renderPmPreview();

    if (pmPresetSel) {
      pmPresetSel.onchange = () => {
        const val = pmPresetSel.value;
        if (!val) return;
        const [code, name] = val.split("|");
        if (pmBankInp && code) pmBankInp.value = code;
        if (pmBankNameInp && name) pmBankNameInp.value = name;
        renderPmPreview();
      };
    }

    [pmBankInp, pmBankNameInp, pmPhoneInp, pmIdInp].forEach((inp) => {
      if (!inp) return;
      inp.oninput = () => {
        if (inp === pmBankInp) syncPmPresetFromInputs();
        renderPmPreview();
      };
    });

    if (savePmBtn) {
      savePmBtn.onclick = async () => {
        const bank = (pmBankInp?.value || "").trim();
        const bankName = (pmBankNameInp?.value || "").trim();
        const phone = (pmPhoneInp?.value || "").replace(/\s+/g, "");
        const id = getPagoMovilCleanId(pmIdInp?.value || "");

        if (!bank || !phone || !id) {
          if (feedbackEl) {
            feedbackEl.hidden = false;
            feedbackEl.textContent = "Completa al menos código de banco, teléfono y cédula/RIF.";
          }
          return;
        }

        if (pmPhoneInp) pmPhoneInp.value = phone;
        if (pmIdInp) pmIdInp.value = id;

        savePmBtn.disabled = true;
        savePmBtn.textContent = "Guardando...";
        try {
          await saveAdminSection(
            "pagoMovil",
            { bank, bankName, phone, id },
            feedbackEl
          );
          renderPagoMovilDetails();
          renderPmPreview();
        } finally {
          savePmBtn.disabled = false;
          savePmBtn.textContent = "Guardar Pago Móvil";
        }
      };
    }

    // 3. Galería (prioriza adminGalleryOverride para no perder ítems pausados)
    const rawWorks = Array.isArray(state.adminGalleryOverride?.works) && state.adminGalleryOverride.works.length > 0
      ? state.adminGalleryOverride.works
      : Array.isArray(state.config?.completedWorks)
      ? state.config.completedWorks
      : [];
    const rawStyles = Array.isArray(state.adminGalleryOverride?.styles) && state.adminGalleryOverride.styles.length > 0
      ? state.adminGalleryOverride.styles
      : Array.isArray(state.config?.cutStyles)
      ? state.config.cutStyles
      : [];
    const galleryState = {
      works: rawWorks.map((w) => Object.assign({}, w)),
      styles: rawStyles.map((s) => Object.assign({}, s)),
    };
    const galleryList = document.getElementById("admin-gallery-list");
    const renderAdminGalleryList = () => {
      if (!galleryList) return;
      galleryList.innerHTML = "";
      ["works", "styles"].forEach((group) => {
        const groupHeader = document.createElement("div");
        groupHeader.style.cssText = "font-size:0.78rem; font-weight:700; color:#93c5fd; margin-top:6px; margin-bottom:2px;";
        groupHeader.textContent = group === "works" ? `Trabajos realizados (${galleryState.works.length})` : `Tipos de cortes (${galleryState.styles.length})`;
        galleryList.appendChild(groupHeader);

        galleryState[group].forEach((item, idx) => {
          const isEnabled = item.enabled !== false;
          const row = document.createElement("div");
          row.style.cssText = `display:flex; flex-direction:column; gap:6px; padding:8px; border-radius:8px; background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.08); opacity:${isEnabled ? "1" : "0.55"};`;

          const top = document.createElement("div");
          top.style.cssText = "display:flex; align-items:center; justify-content:space-between; gap:6px; font-size:0.82rem; flex-wrap:wrap;";

          const titleSpan = document.createElement("span");
          titleSpan.style.cssText = "font-weight:600; flex:1; min-width:120px;";
          titleSpan.textContent = `${isEnabled ? "●" : "○"} ${item.title || item.name || "Ítem"}`;

          const actionsWrap = document.createElement("div");
          actionsWrap.style.cssText = "display:flex; gap:4px; flex-wrap:wrap;";

          const toggleBtn = document.createElement("button");
          toggleBtn.type = "button";
          toggleBtn.className = "btn btn-secondary";
          toggleBtn.style.cssText = "padding:3px 7px; font-size:0.72rem;";
          toggleBtn.textContent = isEnabled ? "Pausar" : "Activar";
          toggleBtn.onclick = () => {
            galleryState[group][idx].enabled = !isEnabled;
            renderAdminGalleryList();
          };

          const dupBtn = document.createElement("button");
          dupBtn.type = "button";
          dupBtn.className = "btn btn-secondary";
          dupBtn.style.cssText = "padding:3px 7px; font-size:0.72rem;";
          dupBtn.textContent = "Duplicar";
          dupBtn.onclick = () => {
            const copy = Object.assign({}, item, { title: `${item.title || item.name || "Ítem"} (Copia)` });
            galleryState[group].splice(idx + 1, 0, copy);
            renderAdminGalleryList();
          };

          const delBtn = document.createElement("button");
          delBtn.type = "button";
          delBtn.className = "btn btn-secondary";
          delBtn.style.cssText = "padding:3px 7px; font-size:0.72rem; color:#fecaca; border-color:rgba(239,68,68,0.45);";
          delBtn.textContent = "Eliminar";
          delBtn.onclick = () => {
            galleryState[group].splice(idx, 1);
            renderAdminGalleryList();
          };

          actionsWrap.appendChild(toggleBtn);
          actionsWrap.appendChild(dupBtn);
          actionsWrap.appendChild(delBtn);
          top.appendChild(titleSpan);
          top.appendChild(actionsWrap);

          const urlInp = document.createElement("input");
          urlInp.type = "text";
          urlInp.className = "form-input";
          urlInp.style.cssText = "font-size:0.76rem; padding:4px 8px;";
          urlInp.value = item.image || "";
          urlInp.placeholder = "Ruta o URL de imagen";
          urlInp.oninput = () => {
            galleryState[group][idx].image = urlInp.value.trim();
          };

          row.appendChild(top);
          row.appendChild(urlInp);

          if (group === "works") {
            const baGrid = document.createElement("div");
            baGrid.style.cssText = "display:grid; grid-template-columns:1fr 1fr; gap:4px;";
            const beforeInp = document.createElement("input");
            beforeInp.type = "text";
            beforeInp.className = "form-input";
            beforeInp.style.cssText = "font-size:0.72rem; padding:4px 6px;";
            beforeInp.placeholder = "Antes (opcional)";
            beforeInp.value = item.beforeImage || "";
            beforeInp.oninput = () => {
              galleryState[group][idx].beforeImage = beforeInp.value.trim();
            };
            const afterInp = document.createElement("input");
            afterInp.type = "text";
            afterInp.className = "form-input";
            afterInp.style.cssText = "font-size:0.72rem; padding:4px 6px;";
            afterInp.placeholder = "Después (opcional)";
            afterInp.value = item.afterImage || "";
            afterInp.oninput = () => {
              galleryState[group][idx].afterImage = afterInp.value.trim();
            };
            baGrid.appendChild(beforeInp);
            baGrid.appendChild(afterInp);
            row.appendChild(baGrid);
          }

          galleryList.appendChild(row);
        });
      });
    };
    renderAdminGalleryList();

    const targetSelect = document.getElementById("admin-gallery-target");
    const folderSelect = document.getElementById("admin-gallery-folder");
    const filenameInput = document.getElementById("admin-gallery-filename");
    const previewBtn = document.getElementById("btn-preview-gallery-item");
    const previewWrap = document.getElementById("admin-gallery-preview-wrap");
    const previewImg = document.getElementById("admin-gallery-preview-img");
    const previewStatus = document.getElementById("admin-gallery-preview-status");

    if (targetSelect && folderSelect) {
      targetSelect.onchange = () => {
        folderSelect.value = targetSelect.value === "styles" ? "assets/cuts/" : "assets/works/";
      };
    }

    if (previewBtn && previewWrap && previewImg && previewStatus) {
      previewBtn.onclick = () => {
        const path = buildGalleryAssetPath(folderSelect?.value, filenameInput?.value);
        if (!path) {
          previewWrap.hidden = false;
          previewImg.hidden = true;
          previewStatus.style.color = "#fca5a5";
          previewStatus.textContent = "Escribe el nombre del archivo primero.";
          return;
        }
        previewWrap.hidden = false;
        previewImg.hidden = false;
        previewStatus.style.color = "#fde68a";
        previewStatus.textContent = `Probando: ${path}...`;
        previewImg.onload = () => {
          previewStatus.style.color = "#86efac";
          previewStatus.textContent = `Imagen válida: ${path}`;
        };
        previewImg.onerror = () => {
          previewImg.hidden = true;
          previewStatus.style.color = "#fca5a5";
          previewStatus.textContent = `Error 404 / No se pudo cargar: ${path}`;
        };
        previewImg.src = path;
      };
    }

    const addGalleryBtn = document.getElementById("btn-add-gallery-item");
    if (addGalleryBtn) {
      addGalleryBtn.onclick = () => {
        const target = targetSelect?.value === "styles" ? "styles" : "works";
        const title = (document.getElementById("admin-gallery-title")?.value || "").trim();
        const path = buildGalleryAssetPath(folderSelect?.value, filenameInput?.value);
        if (!path) {
          if (feedbackEl) {
            feedbackEl.hidden = false;
            feedbackEl.textContent = "Escribe el nombre del archivo o URL de imagen.";
          }
          return;
        }
        galleryState[target].push({
          title: title || (target === "works" ? "Trabajo realizado" : "Nuevo estilo"),
          image: path,
          note: "ManuBarbershop",
          enabled: true,
        });
        if (filenameInput) filenameInput.value = "";
        renderAdminGalleryList();
        if (feedbackEl) {
          feedbackEl.hidden = false;
          feedbackEl.textContent = "Ítem agregado. Presiona Guardar Galería para confirmar.";
        }
      };
    }

    const saveGalleryBtn = document.getElementById("btn-save-admin-gallery");
    if (saveGalleryBtn) {
      saveGalleryBtn.onclick = async () => {
        saveGalleryBtn.disabled = true;
        saveGalleryBtn.textContent = "Guardando...";
        try {
          await saveAdminSection("gallery", galleryState, feedbackEl);
          if (typeof renderGallery === "function" && els.worksModal && !els.worksModal.hidden) {
            renderGallery(currentGallerySection);
          }
        } finally {
          saveGalleryBtn.disabled = false;
          saveGalleryBtn.textContent = "Guardar Galería";
        }
      };
    }

    // Deshacer último cambio (1 paso)
    const undoBtn = document.getElementById("btn-undo-admin-change");
    if (undoBtn) {
      try {
        undoBtn.hidden = !localStorage.getItem(ADMIN_CONFIG_UNDO_KEY);
      } catch (e) {
        undoBtn.hidden = true;
      }
      undoBtn.onclick = async () => {
        try {
          const undoRaw = localStorage.getItem(ADMIN_CONFIG_UNDO_KEY);
          if (!undoRaw) return;
          const prevCfg = JSON.parse(undoRaw);
          localStorage.setItem(ADMIN_CONFIG_STORAGE_KEY, undoRaw);
          localStorage.removeItem(ADMIN_CONFIG_UNDO_KEY);
          applyAdminConfigObject(prevCfg);
          applyThemeAndBusiness();
          renderPagoMovilDetails();
          undoBtn.hidden = true;
          const endpoint = state.config?.bookings?.endpointUrl?.trim();
          if (endpoint) {
            for (const sec of Object.keys(prevCfg)) {
              await fetch(endpoint, {
                method: "POST",
                headers: { "Content-Type": "text/plain;charset=utf-8" },
                body: JSON.stringify({
                  action: "save_admin_config",
                  pin: barberMode.pin,
                  section: sec,
                  data: prevCfg[sec],
                }),
              }).catch(() => {});
            }
          }
          if (feedbackEl) {
            feedbackEl.hidden = false;
            feedbackEl.textContent = "Último cambio deshecho y restaurado.";
          }
          openBarberAdminModal(currentActiveTab);
        } catch (err) {
          if (feedbackEl) {
            feedbackEl.hidden = false;
            feedbackEl.textContent = "No se pudo deshacer el cambio.";
          }
        }
      };
    }

    // 4. Tabs nuevos en Panel Barbero: Noticias, Avisos, Cazaturnos y Pasaporte de Estilo
    try {
      await initBarberAdminNewTabs(feedbackEl, passportPrefill);
    } catch (err) {
      console.warn("Error inicializando tabs nuevos del panel barbero:", err);
    }

    // Atajos de Finanzas en el bloque "Respaldo y datos"
    const backupReportBtn = document.getElementById("btn-backup-copy-fin-report");
    if (backupReportBtn) {
      backupReportBtn.onclick = () => document.getElementById("btn-copy-fin-report")?.click();
    }
    const backupCsvBtn = document.getElementById("btn-backup-export-fin-csv");
    if (backupCsvBtn) {
      backupCsvBtn.onclick = () => document.getElementById("btn-export-fin-csv")?.click();
    }
  }

  // =========================================================================
  // MÓDULOS NUEVOS:
  // 1. Noticias  2. Gestor de Avisos  3. Repetir último corte
  // 4. Retoque inteligente  5. Cazaturnos  7. Pasaporte de Estilo
  // =========================================================================

  const NEWS_STORAGE_KEY = "manubarbershop_news_v1";
  const NEWS_SEEN_KEY = "manubarbershop_news_seen_v1";
  const LAST_CUT_STORAGE_KEY = "manubarbershop_last_cut_v1";
  const WAITLIST_STORAGE_KEY = "manubarbershop_waitlist_v1";
  const PASSPORT_STORAGE_KEY = "manubarbershop_style_passport_v1";

  let newsCache = [];

  function loadLocalJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function saveLocalJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {}
  }

  // --- 1. Noticias ---
  function updateNewsDot() {
    const dot = document.getElementById("news-dot");
    if (!dot) return;
    const active = newsCache.filter((n) => n && n.active !== false);
    if (!active.length) {
      dot.hidden = true;
      return;
    }
    const latestSig = `${active[0].id || ""}|${active[0].updatedAt || active[0].date || ""}`;
    let seenSig = "";
    try {
      seenSig = localStorage.getItem(NEWS_SEEN_KEY) || "";
    } catch (e) {}
    dot.hidden = seenSig === latestSig;
  }

  function renderPublicNewsModal() {
    const listEl = document.getElementById("news-modal-list");
    if (!listEl) return;
    const active = newsCache.filter((n) => n && n.active !== false);
    if (!active.length) {
      listEl.innerHTML = '<div style="opacity:0.75; font-size:0.88rem; text-align:center; padding:12px 0;">Por ahora no hay novedades publicadas. ¡Vuelve pronto!</div>';
      return;
    }
    listEl.innerHTML = "";
    active.forEach((item) => {
      const card = document.createElement("article");
      card.className = "news-item-card";
      if (item.date) {
        const dt = document.createElement("div");
        dt.className = "news-item-date";
        dt.textContent = item.date;
        card.appendChild(dt);
      }
      if (item.title) {
        const title = document.createElement("div");
        title.className = "news-item-title";
        title.textContent = item.title;
        card.appendChild(title);
      }
      if (item.message) {
        const msg = document.createElement("div");
        msg.className = "news-item-msg";
        msg.textContent = item.message;
        card.appendChild(msg);
      }
      listEl.appendChild(card);
    });
    const latestSig = `${active[0].id || ""}|${active[0].updatedAt || active[0].date || ""}`;
    try {
      localStorage.setItem(NEWS_SEEN_KEY, latestSig);
    } catch (e) {}
    updateNewsDot();
  }

  async function fetchNewsList() {
    newsCache = loadLocalJson(NEWS_STORAGE_KEY, []);
    const endpoint = state.config?.bookings?.endpointUrl?.trim();
    if (endpoint) {
      try {
        const sep = endpoint.includes("?") ? "&" : "?";
        const res = await fetch(`${endpoint}${sep}action=news&t=${Date.now()}`, { redirect: "follow" });
        const data = await res.json();
        if (data && data.ok && Array.isArray(data.news)) {
          newsCache = data.news;
          saveLocalJson(NEWS_STORAGE_KEY, newsCache);
        }
      } catch (err) {
        console.warn("Usando respaldo local de Noticias:", err);
      }
    }
    updateNewsDot();
    return newsCache;
  }

  async function initNewsModule() {
    const btn = document.getElementById("btn-news-badge");
    const modal = document.getElementById("news-modal");
    const closeBtn = document.getElementById("news-modal-close");
    if (!btn || !modal) return;

    const closeModal = () => {
      modal.hidden = true;
      modal.setAttribute("aria-hidden", "true");
    };
    if (closeBtn) closeBtn.onclick = closeModal;
    modal.onclick = (e) => {
      if (e.target === modal) closeModal();
    };
    btn.onclick = async () => {
      modal.hidden = false;
      modal.setAttribute("aria-hidden", "false");
      renderPublicNewsModal();
      await fetchNewsList();
      renderPublicNewsModal();
    };

    await fetchNewsList();
  }

  // --- 3. Repetir mi último corte (1 toque) ---
  function saveLastCutRecord(record) {
    if (!record || !record.serviceId) return;
    saveLocalJson(LAST_CUT_STORAGE_KEY, Object.assign({}, record, { savedAt: new Date().toISOString() }));
    initRepeatLastCut();
  }

  function initRepeatLastCut() {
    const btn = document.getElementById("btn-repeat-last-cut");
    if (!btn) return;
    const saved = loadLocalJson(LAST_CUT_STORAGE_KEY, null);
    const services = state.config?.services || [];
    const matchedService = saved && services.find((s) => s.id === saved.serviceId);
    if (!saved || !matchedService) {
      btn.hidden = true;
      return;
    }

    const labelPart = saved.cutStyle?.title || matchedService.name || "tu último corte";
    btn.textContent = `↺ Repetir último corte (${labelPart})`;
    btn.hidden = false;
    btn.onclick = () => {
      state.selectedService = matchedService;
      if (Array.isArray(saved.extrasIds)) {
        document.querySelectorAll("#booking-extras-list .extra-chip").forEach((chip) => {
          const cid = chip.getAttribute("data-extra-id");
          chip.classList.toggle("is-selected", saved.extrasIds.includes(cid));
        });
      }
      if (saved.cutStyle && saved.cutStyle.title) {
        selectedCutStyle = {
          title: saved.cutStyle.title,
          section: saved.cutStyle.section || "completedWorks",
          image: saved.cutStyle.image || "",
          publicUrl: getPublicAssetUrl(saved.cutStyle.image || ""),
        };
        if (els.clientNotes) {
          const prefix = `Estilo deseado: ${saved.cutStyle.title}`;
          if (!els.clientNotes.value.includes(saved.cutStyle.title)) {
            els.clientNotes.value = prefix;
          }
        }
      }
      if (els.clientName && !els.clientName.value.trim() && saved.clientName) {
        els.clientName.value = saved.clientName;
      }
      if (els.clientPhone && !els.clientPhone.value.trim() && saved.clientPhone) {
        els.clientPhone.value = saved.clientPhone;
      }
      renderServices();
      fetchLiveBcvRate();
      renderDays();
      if (state.selectedDay) {
        renderSlots(state.selectedDay);
      } else if (els.slotsGrid) {
        els.slotsGrid.innerHTML = "";
      }
      showScreen(els.screenBooking);
      goToStep(2);
    };
  }

  // --- 4. Recordatorio inteligente de retoque ---
  function getRecommendedRetouchDays(serviceId) {
    const id = String(serviceId || "").toLowerCase();
    if (id.includes("perfilado") || (id.includes("barba") && !id.includes("corte"))) return 15;
    if (id.includes("corte-barba") || (id.includes("corte") && id.includes("barba"))) return 18;
    return 21;
  }

  function computeRetouchInfo(serviceId, bookingDayStr) {
    const raw = String(bookingDayStr || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
    const [y, m, d] = raw.split("-").map(Number);
    const visitUtc = Date.UTC(y, m - 1, d, 12, 0, 0);
    const recommendedDays = getRecommendedRetouchDays(serviceId);
    const dueUtc = visitUtc + recommendedDays * 86400000;
    const dueDt = new Date(dueUtc);
    const dueDate = `${dueDt.getUTCFullYear()}-${String(dueDt.getUTCMonth() + 1).padStart(2, "0")}-${String(dueDt.getUTCDate()).padStart(2, "0")}`;

    let todayStr = getTodayLocalDateStr();
    try {
      const caracas = getCaracasNowInfo();
      if (caracas?.dateStr) todayStr = caracas.dateStr;
    } catch (e) {}
    const [ty, tm, td] = todayStr.split("-").map(Number);
    const todayUtc = Date.UTC(ty, tm - 1, td, 12, 0, 0);
    const daysElapsed = Math.floor((todayUtc - visitUtc) / 86400000);
    const isDue = daysElapsed >= recommendedDays;
    const label = isDue
      ? `Retoque hoy (hace ${daysElapsed} días · sug. ${recommendedDays}d)`
      : `Retoque sugerido: ${dueDate} (${recommendedDays} días)`;
    return { recommendedDays, dueDate, daysElapsed, isDue, label };
  }

  // --- 5. Lista de espera "Cazaturnos" ---
  function getTimeBlockFromSlot(slotStr) {
    const mins = timeToMinutes(normalizeSlot(slotStr || ""));
    if (mins === null) return "tarde";
    return mins < 12 * 60 ? "manana" : "tarde";
  }

  function getBlockLabel(block) {
    return block === "manana" ? "Mañana (9:00 AM–12:00 PM)" : "Tarde (3:00 PM–8:30 PM)";
  }

  function updateWaitlistBoxVisibility(dayObj, showBox) {
    const box = document.getElementById("waitlist-box");
    const fb = document.getElementById("waitlist-feedback");
    if (!box) return;
    box.hidden = !showBox || !dayObj;
    if (fb) {
      fb.hidden = true;
      fb.textContent = "";
    }
    if (showBox && dayObj) {
      box.dataset.day = dayObj.day || "";
      const nameInp = document.getElementById("waitlist-name");
      const phoneInp = document.getElementById("waitlist-phone");
      const last = loadLocalJson(LAST_CUT_STORAGE_KEY, null);
      if (nameInp && !nameInp.value.trim()) {
        nameInp.value = els.clientName?.value.trim() || last?.clientName || "";
      }
      if (phoneInp && !phoneInp.value.trim()) {
        phoneInp.value = els.clientPhone?.value.trim() || last?.clientPhone || "";
      }
    }
  }

  function initWaitlistModule() {
    const btn = document.getElementById("btn-join-waitlist");
    const box = document.getElementById("waitlist-box");
    const nameInp = document.getElementById("waitlist-name");
    const phoneInp = document.getElementById("waitlist-phone");
    const blockSel = document.getElementById("waitlist-block");
    const fb = document.getElementById("waitlist-feedback");
    if (!btn || !box) return;

    btn.onclick = async () => {
      const day = box.dataset.day || state.selectedDay?.day || "";
      const clientName = (nameInp?.value || "").trim();
      const clientPhone = (phoneInp?.value || "").trim();
      const block = blockSel?.value || "tarde";
      if (!day || !clientName || !clientPhone) {
        if (fb) {
          fb.hidden = false;
          fb.textContent = "Completa tu nombre y WhatsApp para anotarte.";
        }
        return;
      }

      btn.disabled = true;
      btn.textContent = "Anotando...";
      const localEntry = {
        id: `wl-local-${Date.now()}`,
        day,
        block,
        clientName,
        clientPhone,
        serviceId: state.selectedService?.id || "",
        status: "waiting",
        createdAt: new Date().toISOString(),
      };
      const localList = loadLocalJson(WAITLIST_STORAGE_KEY, []);
      if (!localList.some((x) => x.day === day && x.block === block && x.clientPhone === clientPhone)) {
        localList.push(localEntry);
        saveLocalJson(WAITLIST_STORAGE_KEY, localList);
      }

      const endpoint = state.config?.bookings?.endpointUrl?.trim();
      let msg = "¡Listo! Quedaste anotado en Cazaturnos (respaldo local).";
      if (endpoint) {
        try {
          const res = await fetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({
              action: "join_waitlist",
              day,
              block,
              clientName,
              clientPhone,
              serviceId: state.selectedService?.id || "",
            }),
          });
          const data = await res.json();
          if (data && data.message) msg = data.message;
        } catch (err) {
          console.warn("Cazaturnos guardado localmente:", err);
        }
      }
      if (fb) {
        fb.hidden = false;
        fb.textContent = msg;
      }
      btn.disabled = false;
      btn.textContent = "Anotarme en Cazaturnos";
    };
  }

  async function fetchWaitlistForBarber(day, block) {
    let entries = [];
    const endpoint = state.config?.bookings?.endpointUrl?.trim();
    if (endpoint && barberMode.active && barberMode.pin) {
      try {
        const sep = endpoint.includes("?") ? "&" : "?";
        const q = `${sep}action=waitlist&pin=${encodeURIComponent(barberMode.pin)}${day ? `&day=${encodeURIComponent(day)}` : ""}${block ? `&block=${encodeURIComponent(block)}` : ""}&t=${Date.now()}`;
        const res = await fetch(endpoint + q, { redirect: "follow" });
        const data = await res.json();
        if (data && data.ok && Array.isArray(data.waitlist)) {
          entries = data.waitlist;
          if (!day && !block) saveLocalJson(WAITLIST_STORAGE_KEY, entries);
          return entries;
        }
      } catch (err) {
        console.warn("Usando respaldo local de Lista_Espera:", err);
      }
    }
    const local = loadLocalJson(WAITLIST_STORAGE_KEY, []);
    return local.filter((item) => {
      if (item.status === "deleted") return false;
      if (day && item.day !== day) return false;
      if (block && item.block !== block) return false;
      return true;
    });
  }

  async function openWaitlistNotifyModal(day, slot) {
    if (!barberMode.active) return;
    const block = getTimeBlockFromSlot(slot);
    const modal = document.getElementById("waitlist-notify-modal");
    const closeBtn = document.getElementById("waitlist-notify-close");
    const sub = document.getElementById("waitlist-notify-subtitle");
    const listEl = document.getElementById("waitlist-notify-list");
    if (!modal || !listEl) return;

    const entries = await fetchWaitlistForBarber(day, block);
    if (!entries.length) return;

    const closeModal = () => {
      modal.hidden = true;
      modal.setAttribute("aria-hidden", "true");
    };
    if (closeBtn) closeBtn.onclick = closeModal;
    modal.onclick = (e) => {
      if (e.target === modal) closeModal();
    };
    if (sub) {
      sub.textContent = `Se liberó el cupo del ${day} a las ${slot} (${getBlockLabel(block)}). Hay ${entries.length} persona(s) esperando:`;
    }
    listEl.innerHTML = "";
    const endpoint = state.config?.bookings?.endpointUrl?.trim();

    entries.forEach((entry) => {
      const card = document.createElement("div");
      card.className = "admin-item-card";
      card.innerHTML = `
        <div style="font-weight:700; color:#f8fafc;">${escapeHtml(entry.clientName || "Cliente")}</div>
        <div style="font-size:0.78rem; opacity:0.8;">${escapeHtml(entry.clientPhone || "")} · ${escapeHtml(getBlockLabel(entry.block))}</div>
      `;
      const actions = document.createElement("div");
      actions.style.cssText = "display:flex; gap:6px; flex-wrap:wrap;";
      const waPhone = formatVeWhatsappPhone(entry.clientPhone || "");
      const waBtn = document.createElement("button");
      waBtn.type = "button";
      waBtn.className = "btn btn-primary";
      waBtn.style.cssText = "padding:6px 10px; font-size:0.75rem;";
      waBtn.textContent = "💬 Avisar por WhatsApp";
      waBtn.disabled = !waPhone;
      waBtn.onclick = () => {
        const msg = `¡Hola ${entry.clientName || ""}! Se acaba de liberar un cupo en ManuBarbershop para el ${day} a las ${slot}. ¿Te lo aparto?`;
        if (waPhone) window.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`, "_blank", "noopener");
      };

      const markBtn = document.createElement("button");
      markBtn.type = "button";
      markBtn.className = "btn btn-secondary";
      markBtn.style.cssText = "padding:6px 10px; font-size:0.75rem;";
      markBtn.textContent = entry.status === "notified" ? "✓ Avisado" : "Marcar avisado";
      markBtn.onclick = async () => {
        if (endpoint) {
          await fetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({ action: "update_waitlist_status", pin: barberMode.pin, id: entry.id, status: "notified" }),
          }).catch(() => {});
        }
        markBtn.textContent = "✓ Avisado";
      };

      actions.appendChild(waBtn);
      actions.appendChild(markBtn);
      card.appendChild(actions);
      listEl.appendChild(card);
    });

    modal.hidden = false;
    modal.setAttribute("aria-hidden", "false");
  }

  // --- 7. Pasaporte de Estilo ---
  async function recordStylePassportOnBooking(payload) {
    if (!payload || !payload.phone) return;
    const norm = normalizeVePhone(payload.phone);
    if (!norm) return;
    const localMap = loadLocalJson(PASSPORT_STORAGE_KEY, {});
    const prev = localMap[norm] || {};
    localMap[norm] = {
      phone: norm,
      clientName: payload.clientName || prev.clientName || "",
      lastStyle: payload.lastStyle || prev.lastStyle || "",
      fadeLevel: prev.fadeLevel || "",
      lastDate: payload.lastDate || prev.lastDate || "",
      barberNotes: prev.barberNotes || "",
    };
    saveLocalJson(PASSPORT_STORAGE_KEY, localMap);

    const endpoint = state.config?.bookings?.endpointUrl?.trim();
    if (!endpoint) return;
    fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "update_style_last_cut",
        phone: payload.phone,
        clientName: payload.clientName || "",
        lastStyle: payload.lastStyle || "",
        lastDate: payload.lastDate || "",
      }),
    }).catch(() => {});
  }

  function initStylePassportLookup() {
    const inp = document.getElementById("passport-lookup-phone");
    const btn = document.getElementById("btn-passport-lookup");
    const resEl = document.getElementById("passport-lookup-result");
    if (!inp || !btn || !resEl) return;

    const last = loadLocalJson(LAST_CUT_STORAGE_KEY, null);
    if (last?.clientPhone && !inp.value.trim()) inp.value = last.clientPhone;

    btn.onclick = async () => {
      const phone = inp.value.trim();
      if (!phone) {
        resEl.hidden = false;
        resEl.textContent = "Escribe tu número de WhatsApp para consultar.";
        return;
      }
      btn.disabled = true;
      btn.textContent = "Buscando...";
      resEl.hidden = false;
      resEl.textContent = "Consultando tu Pasaporte de Estilo...";

      let entry = null;
      const endpoint = state.config?.bookings?.endpointUrl?.trim();
      if (endpoint) {
        try {
          const sep = endpoint.includes("?") ? "&" : "?";
          const res = await fetch(`${endpoint}${sep}action=stylepassport&phone=${encodeURIComponent(phone)}&t=${Date.now()}`, { redirect: "follow" });
          const data = await res.json();
          if (data && data.ok && data.found && data.entry) {
            entry = data.entry;
          }
        } catch (err) {
          console.warn("Usando respaldo local de Pasaporte:", err);
        }
      }
      if (!entry) {
        const localMap = loadLocalJson(PASSPORT_STORAGE_KEY, {});
        entry = localMap[normalizeVePhone(phone)] || null;
      }

      btn.disabled = false;
      btn.textContent = "Consultar";

      // Vista pública: solo último estilo, nivel de degradado, fecha y saldo de bono (NUNCA notas internas del barbero)
      const bonoLookup = await fetchClientBonosPublic(phone);
      const bonoHtml = buildPublicBonosHtml(bonoLookup);

      if (!entry && !bonoHtml) {
        resEl.textContent = "Aún no encontramos registros para ese número. ¡Aparecerá después de tu primera cita!";
        return;
      }
      resEl.innerHTML = entry
        ? `
          <div><strong>${escapeHtml(entry.clientName || "Cliente")}</strong></div>
          <div>✂️ Último estilo: <strong>${escapeHtml(entry.lastStyle || "Sin especificar")}</strong></div>
          ${entry.fadeLevel ? `<div>📏 Largo / degradado: ${escapeHtml(entry.fadeLevel)}</div>` : ""}
          <div>📅 Última visita: ${escapeHtml(entry.lastDate || "—")}</div>
          ${bonoHtml}
        `
        : bonoHtml;
    };
  }

  // --- Inicialización de los 4 tabs nuevos en Panel Barbero ---
  async function initBarberAdminNewTabs(feedbackEl, passportPrefill) {
    const endpoint = state.config?.bookings?.endpointUrl?.trim();
    const showFb = (msg) => {
      if (!feedbackEl) return;
      feedbackEl.hidden = false;
      feedbackEl.textContent = msg;
    };

    // --- Tab Noticias ---
    const newsIdInp = document.getElementById("admin-news-id");
    const newsTitleInp = document.getElementById("admin-news-title");
    const newsMsgInp = document.getElementById("admin-news-message");
    const newsDateInp = document.getElementById("admin-news-date");
    const newsActiveChk = document.getElementById("admin-news-active");
    const saveNewsBtn = document.getElementById("btn-save-admin-news");
    const clearNewsBtn = document.getElementById("btn-cancel-admin-news");
    const newsListEl = document.getElementById("admin-news-list");
    if (newsDateInp && !newsDateInp.value) newsDateInp.value = getTodayLocalDateStr();

    const clearNewsForm = () => {
      if (newsIdInp) newsIdInp.value = "";
      if (newsTitleInp) newsTitleInp.value = "";
      if (newsMsgInp) newsMsgInp.value = "";
      if (newsDateInp) newsDateInp.value = getTodayLocalDateStr();
      if (newsActiveChk) newsActiveChk.checked = true;
    };
    if (clearNewsBtn) clearNewsBtn.onclick = clearNewsForm;

    const renderAdminNewsList = () => {
      if (!newsListEl) return;
      newsListEl.innerHTML = "";
      if (!newsCache.length) {
        newsListEl.innerHTML = '<div style="opacity:0.7;">No hay noticias registradas aún.</div>';
        return;
      }
      newsCache.forEach((item) => {
        const card = document.createElement("div");
        card.className = "admin-item-card";
        card.style.opacity = item.active === false ? "0.6" : "1";
        card.innerHTML = `
          <div style="display:flex; justify-content:space-between; gap:6px;">
            <strong style="font-size:0.84rem;">${item.active === false ? "○" : "●"} ${escapeHtml(item.title || "Sin título")}</strong>
            <span style="font-size:0.72rem; color:#fbbf24;">${escapeHtml(item.date || "")}</span>
          </div>
          <div style="font-size:0.78rem; opacity:0.85; white-space:pre-wrap;">${escapeHtml(item.message || "")}</div>
        `;
        const acts = document.createElement("div");
        acts.style.cssText = "display:flex; gap:5px; flex-wrap:wrap;";

        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "btn btn-secondary";
        editBtn.style.cssText = "padding:3px 8px; font-size:0.72rem;";
        editBtn.textContent = "Editar";
        editBtn.onclick = () => {
          if (newsIdInp) newsIdInp.value = item.id;
          if (newsTitleInp) newsTitleInp.value = item.title || "";
          if (newsMsgInp) newsMsgInp.value = item.message || "";
          if (newsDateInp) newsDateInp.value = item.date || getTodayLocalDateStr();
          if (newsActiveChk) newsActiveChk.checked = item.active !== false;
          const newsAcc = document.getElementById("admin-news-form-accordion");
          if (newsAcc) {
            newsAcc.open = true;
            newsAcc.scrollIntoView({ behavior: "smooth", block: "nearest" });
          }
        };

        const toggleBtn = document.createElement("button");
        toggleBtn.type = "button";
        toggleBtn.className = "btn btn-secondary";
        toggleBtn.style.cssText = "padding:3px 8px; font-size:0.72rem;";
        toggleBtn.textContent = item.active === false ? "Activar" : "Ocultar";
        toggleBtn.onclick = async () => {
          const updated = Object.assign({}, item, { active: item.active === false, updatedAt: new Date().toISOString() });
          newsCache = newsCache.map((n) => (n.id === item.id ? updated : n));
          saveLocalJson(NEWS_STORAGE_KEY, newsCache);
          updateNewsDot();
          renderAdminNewsList();
          if (endpoint) {
            try {
              const res = await fetch(endpoint, {
                method: "POST",
                headers: { "Content-Type": "text/plain;charset=utf-8" },
                body: JSON.stringify({ action: "save_news", pin: barberMode.pin, item: updated }),
              });
              const data = await res.json();
              showFb((data && data.message) || (data && data.ok ? "Estado de noticia actualizado." : "No se pudo actualizar en Google Sheets."));
            } catch (err) {
              showFb("Estado actualizado localmente (sin conexión).");
            }
          } else {
            showFb("Estado de noticia actualizado.");
          }
        };

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-secondary";
        delBtn.style.cssText = "padding:3px 8px; font-size:0.72rem; color:#fecaca; border-color:rgba(239,68,68,0.45);";
        delBtn.textContent = "Borrar";
        delBtn.onclick = async () => {
          if (!confirm(`¿Eliminar la noticia "${item.title || ""}"?`)) return;
          newsCache = newsCache.filter((n) => n.id !== item.id);
          saveLocalJson(NEWS_STORAGE_KEY, newsCache);
          updateNewsDot();
          renderAdminNewsList();
          if (endpoint) {
            try {
              const res = await fetch(endpoint, {
                method: "POST",
                headers: { "Content-Type": "text/plain;charset=utf-8" },
                body: JSON.stringify({ action: "delete_news", pin: barberMode.pin, id: item.id }),
              });
              const data = await res.json();
              showFb((data && data.message) || (data && data.ok ? "Noticia eliminada." : "No se pudo eliminar en Google Sheets."));
            } catch (err) {
              showFb("Noticia eliminada localmente (sin conexión).");
            }
          } else {
            showFb("Noticia eliminada.");
          }
        };

        acts.appendChild(editBtn);
        acts.appendChild(toggleBtn);
        acts.appendChild(delBtn);
        card.appendChild(acts);
        newsListEl.appendChild(card);
      });
    };
    renderAdminNewsList();
    fetchNewsList().then(() => renderAdminNewsList());

    if (saveNewsBtn) {
      saveNewsBtn.onclick = async () => {
        const title = (newsTitleInp?.value || "").trim();
        const message = (newsMsgInp?.value || "").trim();
        if (!title && !message) {
          showFb("Escribe un título o mensaje para la noticia.");
          return;
        }
        const item = {
          id: (newsIdInp?.value || "").trim() || `news-${Date.now()}`,
          title,
          message,
          date: (newsDateInp?.value || getTodayLocalDateStr()).trim(),
          active: Boolean(newsActiveChk?.checked),
          updatedAt: new Date().toISOString(),
        };
        const exists = newsCache.some((n) => n.id === item.id);
        newsCache = exists ? newsCache.map((n) => (n.id === item.id ? item : n)) : [item, ...newsCache];
        saveLocalJson(NEWS_STORAGE_KEY, newsCache);
        updateNewsDot();
        renderAdminNewsList();
        clearNewsForm();

        if (endpoint) {
          try {
            const res = await fetch(endpoint, {
              method: "POST",
              headers: { "Content-Type": "text/plain;charset=utf-8" },
              body: JSON.stringify({ action: "save_news", pin: barberMode.pin, item }),
            });
            const data = await res.json();
            if (data && data.ok && Array.isArray(data.news)) {
              newsCache = data.news;
              saveLocalJson(NEWS_STORAGE_KEY, newsCache);
              updateNewsDot();
              renderAdminNewsList();
            }
            showFb((data && data.message) || "Noticia guardada en Google Sheets.");
          } catch (err) {
            showFb("Noticia guardada localmente (sin conexión).");
          }
        } else {
          showFb("Noticia guardada localmente.");
        }
      };
    }

    // --- Tab Avisos emergentes (Modal VIP + Overlays promos.json) ---
    const popupsEnabledChk = document.getElementById("admin-popups-enabled");
    const popupListEl = document.getElementById("admin-popup-notices-list");
    const addPopupBtn = document.getElementById("btn-add-popup-notice");
    const savePopupsBtn = document.getElementById("btn-save-admin-popups");
    const promoOverlaysListEl = document.getElementById("admin-promo-overlays-list");
    const savePromoOverlaysBtn = document.getElementById("btn-save-admin-promo-overlays");

    const curPopupOv = state.adminPopupNoticesOverride || {};
    const basePopupList = Array.isArray(curPopupOv.notices)
      ? curPopupOv.notices
      : Array.isArray(state.config?.loyaltyPromo?.notices)
      ? state.config.loyaltyPromo.notices
      : [];
    let workingPopups = basePopupList.map((n, i) => ({
      id: n.id || `notice-${i + 1}`,
      badge: n.badge || "AVISO",
      title: n.title || "",
      subtitle: n.subtitle || "",
      buttonText: n.buttonText || "Entendido",
      linkUrl: n.linkUrl || "",
      durationSeconds: Number(n.durationSeconds) || 0,
      active: n.active !== false,
    }));
    if (popupsEnabledChk) {
      popupsEnabledChk.checked = typeof curPopupOv.enabled === "boolean"
        ? curPopupOv.enabled
        : state.config?.loyaltyPromo?.showPopupOnOpen !== false;
    }

    const renderPopupsEditor = () => {
      if (!popupListEl) return;
      popupListEl.innerHTML = "";
      if (!workingPopups.length) {
        popupListEl.innerHTML = '<div style="opacity:0.7;">Sin avisos configurados.</div>';
        return;
      }
      workingPopups.forEach((n, idx) => {
        const card = document.createElement("div");
        card.className = "admin-item-card";
        card.style.opacity = n.active === false ? "0.6" : "1";
        card.innerHTML = `<div style="display:flex; justify-content:space-between; align-items:center; gap:6px;"><strong style="font-size:0.8rem;">Aviso #${idx + 1} (${n.active === false ? "Oculto" : "Activo"})</strong></div>`;

        const makeInp = (ph, val, onChange, type = "text") => {
          const inp = document.createElement("input");
          inp.type = type;
          inp.className = "form-input";
          inp.style.cssText = "font-size:0.76rem; padding:4px 7px;";
          inp.placeholder = ph;
          inp.value = val;
          inp.oninput = () => onChange(inp.value);
          return inp;
        };

        card.appendChild(makeInp("Etiqueta (badge)", n.badge, (v) => { workingPopups[idx].badge = v; }));
        card.appendChild(makeInp("Título", n.title, (v) => { workingPopups[idx].title = v; }));
        card.appendChild(makeInp("Mensaje / subtítulo", n.subtitle, (v) => { workingPopups[idx].subtitle = v; }));
        const row2 = document.createElement("div");
        row2.style.cssText = "display:grid; grid-template-columns:1fr 90px; gap:5px;";
        row2.appendChild(makeInp("Enlace opcional (https://...)", n.linkUrl, (v) => { workingPopups[idx].linkUrl = v; }));
        row2.appendChild(makeInp("Seg.", String(n.durationSeconds || ""), (v) => { workingPopups[idx].durationSeconds = Number(v) || 0; }, "number"));
        card.appendChild(row2);
        if (window.ManuAndroid && typeof window.ManuAndroid.showNotification === "function") {
          const testBtn = document.createElement("button");
          testBtn.type = "button";
          testBtn.className = "btn-secondary";
          testBtn.style.cssText = "font-size:0.74rem; padding:4px 8px; margin-top:4px;";
          testBtn.textContent = "🔔 Probar notificación";
          testBtn.onclick = () => {
            window.ManuAndroid.showNotification(
              9001,
              workingPopups[idx].title || "ManuBarbershop",
              workingPopups[idx].subtitle || workingPopups[idx].badge || "Notificación de prueba"
            );
          };
          card.appendChild(testBtn);
        }
        card.appendChild(makeInp("Texto del botón", n.buttonText, (v) => { workingPopups[idx].buttonText = v; }));

        const acts = document.createElement("div");
        acts.style.cssText = "display:flex; gap:5px; flex-wrap:wrap;";
        const togBtn = document.createElement("button");
        togBtn.type = "button";
        togBtn.className = "btn btn-secondary";
        togBtn.style.cssText = "padding:3px 8px; font-size:0.72rem;";
        togBtn.textContent = n.active === false ? "Activar" : "Desactivar / Ocultar";
        togBtn.onclick = () => {
          workingPopups[idx].active = n.active === false;
          renderPopupsEditor();
        };
        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-secondary";
        delBtn.style.cssText = "padding:3px 8px; font-size:0.72rem; color:#fecaca; border-color:rgba(239,68,68,0.45);";
        delBtn.textContent = "Eliminar";
        delBtn.onclick = () => {
          workingPopups.splice(idx, 1);
          renderPopupsEditor();
        };
        acts.appendChild(togBtn);
        acts.appendChild(delBtn);
        card.appendChild(acts);
        popupListEl.appendChild(card);
      });
    };
    renderPopupsEditor();

    if (addPopupBtn) {
      addPopupBtn.onclick = () => {
        workingPopups.push({
          id: `notice-${Date.now()}`,
          badge: "NOVEDAD",
          title: "Nuevo aviso",
          subtitle: "",
          buttonText: "Entendido",
          linkUrl: "",
          durationSeconds: 0,
          active: true,
        });
        renderPopupsEditor();
      };
    }

    if (savePopupsBtn) {
      savePopupsBtn.onclick = async () => {
        savePopupsBtn.disabled = true;
        try {
          const payload = {
            enabled: Boolean(popupsEnabledChk?.checked),
            notices: workingPopups.map((n) => Object.assign({}, n)),
          };
          state.adminPopupNoticesOverride = payload;
          await saveAdminSection("popupNotices", payload, feedbackEl);
        } finally {
          savePopupsBtn.disabled = false;
        }
      };
    }

    // Overlays de promos.json (no bloquea los tabs Cazaturnos ni Pasaporte)
    let workingPromos = [];
    let promosDirty = false;
    if (Array.isArray(state.adminPromosOverride)) {
      workingPromos = state.adminPromosOverride.map((p) => Object.assign({}, p));
    }

    const renderPromosOverlaysEditor = () => {
      if (!promoOverlaysListEl) return;
      promoOverlaysListEl.innerHTML = "";
      if (!workingPromos.length) {
        promoOverlaysListEl.innerHTML = '<div style="opacity:0.7;">Sin overlays promocionales.</div>';
        return;
      }
      workingPromos.forEach((p, idx) => {
        const card = document.createElement("div");
        card.className = "admin-item-card";
        card.style.opacity = p.active === false ? "0.6" : "1";
        card.innerHTML = `<strong style="font-size:0.8rem;">${p.active === false ? "○" : "●"} ${escapeHtml(p.business || p.id || "Overlay")}</strong>`;

        const makeInp = (ph, val, onChange, type = "text") => {
          const inp = document.createElement("input");
          inp.type = type;
          inp.className = "form-input";
          inp.style.cssText = "font-size:0.76rem; padding:4px 7px;";
          inp.placeholder = ph;
          inp.value = val;
          inp.oninput = () => { promosDirty = true; onChange(inp.value); };
          return inp;
        };
        card.appendChild(makeInp("Título / negocio", p.business || "", (v) => { workingPromos[idx].business = v; }));
        card.appendChild(makeInp("Texto botón (ctaText)", p.ctaText || "", (v) => { workingPromos[idx].ctaText = v; }));
        card.appendChild(makeInp("Enlace (url)", p.url || "", (v) => { workingPromos[idx].url = v; }));
        const row2 = document.createElement("div");
        row2.style.cssText = "display:grid; grid-template-columns:1fr 1fr; gap:5px;";
        row2.appendChild(makeInp("Duración (seg)", String(p.durationSeconds || 10), (v) => { workingPromos[idx].durationSeconds = Math.max(1, Number(v) || 10); }, "number"));
        row2.appendChild(makeInp("Espera cerrar (seg)", String(p.skipDelaySeconds ?? 5), (v) => { workingPromos[idx].skipDelaySeconds = Math.max(0, Number(v) || 0); }, "number"));
        card.appendChild(row2);
        if (window.ManuAndroid && typeof window.ManuAndroid.showNotification === "function") {
          const testBtn = document.createElement("button");
          testBtn.type = "button";
          testBtn.className = "btn-secondary";
          testBtn.style.cssText = "font-size:0.74rem; padding:4px 8px; margin-top:4px;";
          testBtn.textContent = "🔔 Probar notificación";
          testBtn.onclick = () => {
            window.ManuAndroid.showNotification(
              9001,
              workingPopups[idx].title || "ManuBarbershop",
              workingPopups[idx].subtitle || workingPopups[idx].badge || "Notificación de prueba"
            );
          };
          card.appendChild(testBtn);
        }

        const acts = document.createElement("div");
        acts.style.cssText = "display:flex; gap:5px; flex-wrap:wrap;";
        const togBtn = document.createElement("button");
        togBtn.type = "button";
        togBtn.className = "btn btn-secondary";
        togBtn.style.cssText = "padding:3px 8px; font-size:0.72rem;";
        togBtn.textContent = p.active === false ? "Activar" : "Desactivar / Ocultar";
        togBtn.onclick = () => {
          promosDirty = true;
          workingPromos[idx].active = p.active === false;
          renderPromosOverlaysEditor();
        };
        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-secondary";
        delBtn.style.cssText = "padding:3px 8px; font-size:0.72rem; color:#fecaca; border-color:rgba(239,68,68,0.45);";
        delBtn.textContent = "Eliminar";
        delBtn.onclick = () => {
          promosDirty = true;
          workingPromos.splice(idx, 1);
          renderPromosOverlaysEditor();
        };
        acts.appendChild(togBtn);
        acts.appendChild(delBtn);
        card.appendChild(acts);
        promoOverlaysListEl.appendChild(card);
      });
    };
    renderPromosOverlaysEditor();

    if (!Array.isArray(state.adminPromosOverride)) {
      fetch(`./promos.json?t=${Date.now()}`, { cache: "no-store" })
        .then((prRes) => (prRes.ok ? prRes.json() : null))
        .then((prJson) => {
          if (!prJson || promosDirty) return;
          workingPromos = Array.isArray(prJson?.ads) ? prJson.ads.map((p) => Object.assign({}, p)) : [];
          renderPromosOverlaysEditor();
        })
        .catch(() => {});
    }

    if (savePromoOverlaysBtn) {
      savePromoOverlaysBtn.onclick = async () => {
        savePromoOverlaysBtn.disabled = true;
        try {
          state.adminPromosOverride = workingPromos.map((p) => Object.assign({}, p));
          await saveAdminSection("promosOverride", state.adminPromosOverride, feedbackEl);
        } finally {
          savePromoOverlaysBtn.disabled = false;
        }
      };
    }

    // --- Tab Cazaturnos ---
    const wlListEl = document.getElementById("admin-waitlist-list");
    const wlRefreshBtn = document.getElementById("btn-refresh-waitlist");
    const loadAndRenderWaitlist = async () => {
      if (!wlListEl) return;
      wlListEl.innerHTML = '<div style="opacity:0.7;">Cargando lista de espera...</div>';
      const list = await fetchWaitlistForBarber("", "");
      wlListEl.innerHTML = "";
      if (!list.length) {
        wlListEl.innerHTML = '<div style="opacity:0.7;">No hay clientes en Cazaturnos por ahora.</div>';
        return;
      }
      list.forEach((entry) => {
        const card = document.createElement("div");
        card.className = "admin-item-card";
        card.innerHTML = `
          <div style="display:flex; justify-content:space-between; gap:6px; flex-wrap:wrap;">
            <strong>${escapeHtml(entry.clientName || "Cliente")}</strong>
            <span style="font-size:0.72rem; color:#fbbf24;">${escapeHtml(entry.day || "")} · ${entry.block === "manana" ? "Mañana" : "Tarde"}</span>
          </div>
          <div style="font-size:0.76rem; opacity:0.8;">${escapeHtml(entry.clientPhone || "")} · Estado: ${escapeHtml(entry.status || "waiting")}</div>
        `;
        const acts = document.createElement("div");
        acts.style.cssText = "display:flex; gap:5px; flex-wrap:wrap;";
        const waPhone = formatVeWhatsappPhone(entry.clientPhone || "");
        const waBtn = document.createElement("button");
        waBtn.type = "button";
        waBtn.className = "btn btn-primary";
        waBtn.style.cssText = "padding:4px 8px; font-size:0.72rem;";
        waBtn.textContent = "💬 Avisar cupo";
        waBtn.disabled = !waPhone;
        waBtn.onclick = () => {
          const msg = `¡Hola ${entry.clientName || ""}! Se liberó un cupo en ManuBarbershop el ${entry.day || ""} (${getBlockLabel(entry.block)}). ¿Te lo aparto?`;
          if (waPhone) window.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`, "_blank", "noopener");
        };
        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-secondary";
        delBtn.style.cssText = "padding:4px 8px; font-size:0.72rem; color:#fecaca; border-color:rgba(239,68,68,0.45);";
        delBtn.textContent = "Quitar";
        delBtn.onclick = async () => {
          delBtn.disabled = true;
          let removedRemote = true;
          if (endpoint) {
            try {
              const res = await fetch(endpoint, {
                method: "POST",
                headers: { "Content-Type": "text/plain;charset=utf-8" },
                body: JSON.stringify({ action: "update_waitlist_status", pin: barberMode.pin, id: entry.id, status: "deleted" }),
              });
              const data = await res.json();
              if (data && data.ok === false) {
                removedRemote = false;
                showFb(data.message || "No se pudo quitar de Google Sheets.");
              }
            } catch (err) {
              showFb("Quitado localmente (sin conexión).");
            }
          }
          if (removedRemote) {
            const local = loadLocalJson(WAITLIST_STORAGE_KEY, []).filter((x) => x.id !== entry.id);
            saveLocalJson(WAITLIST_STORAGE_KEY, local);
            loadAndRenderWaitlist();
          } else {
            delBtn.disabled = false;
          }
        };
        acts.appendChild(waBtn);
        acts.appendChild(delBtn);
        card.appendChild(acts);
        wlListEl.appendChild(card);
      });
    };
    if (wlRefreshBtn) wlRefreshBtn.onclick = loadAndRenderWaitlist;
    loadAndRenderWaitlist();

    // --- Tab Pasaporte de Estilo ---
    const pPhone = document.getElementById("admin-passport-phone");
    const pName = document.getElementById("admin-passport-name");
    const pStyle = document.getElementById("admin-passport-style");
    const pFade = document.getElementById("admin-passport-fade");
    const pDate = document.getElementById("admin-passport-date");
    const pNotes = document.getElementById("admin-passport-notes");
    const pSaveBtn = document.getElementById("btn-save-admin-passport");
    const pRefreshBtn = document.getElementById("btn-refresh-passports");
    const pSearch = document.getElementById("admin-passport-search");
    const pListEl = document.getElementById("admin-passport-list");
    if (pDate && !pDate.value) pDate.value = getTodayLocalDateStr();

    let allPassports = [];
    const fillPassportForm = (entry) => {
      if (pPhone) pPhone.value = entry.phone || "";
      if (pName) pName.value = entry.clientName || "";
      if (pStyle) pStyle.value = entry.lastStyle || "";
      if (pFade) pFade.value = entry.fadeLevel || "";
      if (pDate) pDate.value = entry.lastDate || getTodayLocalDateStr();
      if (pNotes) pNotes.value = entry.barberNotes || "";
    };

    const renderPassportList = () => {
      if (!pListEl) return;
      const q = (pSearch?.value || "").trim().toLowerCase();
      const filtered = allPassports.filter((e) => {
        if (!q) return true;
        return `${e.clientName || ""} ${e.phone || ""} ${e.lastStyle || ""}`.toLowerCase().includes(q);
      });
      pListEl.innerHTML = "";
      if (!filtered.length) {
        pListEl.innerHTML = '<div style="opacity:0.7;">Sin registros de Pasaporte de Estilo.</div>';
        return;
      }
      filtered.forEach((e) => {
        const card = document.createElement("div");
        card.className = "admin-item-card";
        const activeBono = getActiveVerifiedBonoForPhone(e.phone);
        const pendingBono = !activeBono ? getPendingBonoForPhone(e.phone) : null;
        const bonoLine = activeBono
          ? `<div style="margin-top:2px;"><span class="bono-pill">🎟️ Bono: ${activeBono.remainingSessions}/${activeBono.totalSessions} sesiones (${escapeHtml(activeBono.packageName || "Prepago")})</span></div>`
          : pendingBono
          ? `<div style="margin-top:2px;"><span class="bono-pill is-pending">⏳ Bono por verificar Pago Móvil</span></div>`
          : "";
        card.innerHTML = `
          <div style="display:flex; justify-content:space-between; gap:6px;">
            <strong>${escapeHtml(e.clientName || "Cliente")}</strong>
            <span style="font-size:0.72rem; color:#fbbf24;">${escapeHtml(e.lastDate || "")}</span>
          </div>
          <div style="font-size:0.76rem; opacity:0.85;">${escapeHtml(e.phone || "")} · ${escapeHtml(e.lastStyle || "—")} ${e.fadeLevel ? `(${escapeHtml(e.fadeLevel)})` : ""}</div>
          ${e.barberNotes ? `<div style="font-size:0.74rem; color:#93c5fd;">🔒 ${escapeHtml(e.barberNotes)}</div>` : ""}
          ${bonoLine}
        `;
        const acts = document.createElement("div");
        acts.style.cssText = "display:flex; gap:5px; flex-wrap:wrap;";
        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "btn btn-secondary";
        editBtn.style.cssText = "padding:3px 8px; font-size:0.72rem;";
        editBtn.textContent = "Editar";
        editBtn.onclick = () => {
          fillPassportForm(e);
          const pAcc = document.getElementById("admin-passport-form-accordion");
          if (pAcc) {
            pAcc.open = true;
            pAcc.scrollIntoView({ behavior: "smooth", block: "nearest" });
          }
        };
        acts.appendChild(editBtn);

        if (activeBono) {
          const redeemBtn = document.createElement("button");
          redeemBtn.type = "button";
          redeemBtn.className = "btn btn-primary";
          redeemBtn.style.cssText = "padding:3px 8px; font-size:0.72rem; background:#16a34a; border-color:#22c55e;";
          redeemBtn.textContent = `🎟️ -1 sesión (${activeBono.remainingSessions})`;
          redeemBtn.onclick = async () => {
            if (!confirm(`¿Descontar 1 sesión del bono "${activeBono.packageName}" de ${e.clientName || "Cliente"}? (Quedarán ${activeBono.remainingSessions - 1}/${activeBono.totalSessions})`)) return;
            redeemBtn.disabled = true;
            const res = await redeemBonoSessionAction(activeBono.id, e.phone, "Asistió (desde Pasaporte)");
            showFb(res.message || (res.ok ? "Sesión descontada." : "Error al descontar sesión."));
            renderPassportList();
          };
          acts.appendChild(redeemBtn);
        }

        const bonoJumpBtn = document.createElement("button");
        bonoJumpBtn.type = "button";
        bonoJumpBtn.className = "btn btn-secondary";
        bonoJumpBtn.style.cssText = "padding:3px 8px; font-size:0.72rem;";
        bonoJumpBtn.textContent = activeBono ? "Ver bono" : "🎟️ Crear bono";
        bonoJumpBtn.onclick = () => {
          openBarberAdminModal("bonos", { phone: e.phone, clientName: e.clientName || "" });
        };
        acts.appendChild(bonoJumpBtn);

        card.appendChild(acts);
        pListEl.appendChild(card);
      });
    };

    const loadAllPassports = async () => {
      const localMap = loadLocalJson(PASSPORT_STORAGE_KEY, {});
      allPassports = Object.values(localMap);
      if (endpoint && barberMode.active && barberMode.pin) {
        try {
          const sep = endpoint.includes("?") ? "&" : "?";
          const res = await fetch(`${endpoint}${sep}action=stylepassport_all&pin=${encodeURIComponent(barberMode.pin)}&t=${Date.now()}`, { redirect: "follow" });
          const data = await res.json();
          if (data && data.ok && Array.isArray(data.entries)) {
            allPassports = data.entries;
            const nextMap = {};
            data.entries.forEach((item) => { if (item.phone) nextMap[item.phone] = item; });
            saveLocalJson(PASSPORT_STORAGE_KEY, nextMap);
          }
        } catch (err) {
          console.warn("Usando respaldo local de Pasaporte_Estilo:", err);
        }
      }
      renderPassportList();
      if (passportPrefill && passportPrefill.phone) {
        const match = allPassports.find((x) => normalizeVePhone(x.phone) === normalizeVePhone(passportPrefill.phone));
        fillPassportForm(match || passportPrefill);
      }
    };

    if (pSearch) pSearch.oninput = renderPassportList;
    if (pRefreshBtn) pRefreshBtn.onclick = loadAllPassports;
    loadAllPassports();

    if (pSaveBtn) {
      pSaveBtn.onclick = async () => {
        const phone = (pPhone?.value || "").trim();
        if (!phone) {
          showFb("Escribe el WhatsApp del cliente.");
          return;
        }
        const entry = {
          phone: normalizeVePhone(phone),
          clientName: (pName?.value || "").trim(),
          lastStyle: (pStyle?.value || "").trim(),
          fadeLevel: (pFade?.value || "").trim(),
          lastDate: (pDate?.value || getTodayLocalDateStr()).trim(),
          barberNotes: (pNotes?.value || "").trim(),
        };
        const localMap = loadLocalJson(PASSPORT_STORAGE_KEY, {});
        localMap[entry.phone] = entry;
        saveLocalJson(PASSPORT_STORAGE_KEY, localMap);

        if (endpoint) {
          try {
            const res = await fetch(endpoint, {
              method: "POST",
              headers: { "Content-Type": "text/plain;charset=utf-8" },
              body: JSON.stringify(Object.assign({ action: "save_style_passport", pin: barberMode.pin }, entry)),
            });
            const data = await res.json();
            showFb((data && data.message) || "Pasaporte de Estilo guardado.");
          } catch (err) {
            showFb("Guardado localmente (sin conexión).");
          }
        } else {
          showFb("Pasaporte de Estilo guardado localmente.");
        }
        loadAllPassports();
      };
    }

    // --- Tab Radar de Clientes Inactivos ---
    await initBarberRadarTab(showFb);

    // --- Tab Bonos / Paquetes Prepagos ---
    await initBarberBonosTab(showFb, passportPrefill);

    // --- Tab Alertas / Notificaciones (Modo Barbero) ---
    await initBarberAlertsTab(showFb);

    // --- Tab Finanzas / Administración Semanal (Modo Barbero) ---
    await initBarberFinanzasTab(showFb, passportPrefill);
  }

  // =========================================================================
  // MÓDULOS NUEVOS:
  // A. Radar de clientes inactivos (Modo Barbero)
  // B. Bonos / paquetes prepagos simples (compatibles con Pago Móvil)
  // =========================================================================
  const BONOS_STORAGE_KEY = "manubarbershop_bonos_v1";
  let bonosCache = loadLocalJson(BONOS_STORAGE_KEY, []);

  function isBonoVerified(bono) {
    if (!bono) return false;
    if (normalizeText(bono.status) === "doubtful" || normalizeText(bono.status) === "dudoso") return false;
    const raw = bono.Capture_Verificado ?? bono.captureVerified ?? "";
    const s = normalizeText(raw);
    return raw === true || s === "si" || s === "sí" || s === "true" || s === "1" || s === "verificado";
  }

  function isBonoDoubtful(bono) {
    if (!bono) return false;
    const st = normalizeText(bono.status || "");
    if (st === "doubtful" || st === "dudoso") return true;
    if (st === "active" || st === "exhausted") return false;
    const rev = normalizeText((state.adminPaymentReviews || {})[`bono:${bono.id || ""}`] || "");
    return rev === "dudoso" || rev === "doubtful";
  }

  function normalizeBonoObj(raw) {
    if (!raw || typeof raw !== "object") return null;
    const total = Math.max(1, Number(raw.totalSessions) || 1);
    const used = Math.max(0, Math.min(total, Number(raw.usedSessions) || 0));
    const remaining = Math.max(0, total - used);
    const rawStatus = normalizeText(raw.status || "");
    const doubtful = rawStatus === "doubtful" || rawStatus === "dudoso";
    const verified = doubtful ? false : isBonoVerified(raw);
    const status =
      rawStatus === "cancelled"
        ? "cancelled"
        : doubtful
        ? "doubtful"
        : remaining <= 0
        ? "exhausted"
        : verified
        ? "active"
        : "pending_verification";
    return {
      id: String(raw.id || "").trim(),
      phone: normalizeVePhone(raw.phone || ""),
      clientName: String(raw.clientName || "Cliente").trim(),
      packageId: String(raw.packageId || "custom").trim(),
      packageName: String(raw.packageName || "Bono prepago").trim(),
      totalSessions: total,
      usedSessions: used,
      remainingSessions: remaining,
      priceUsd: Number(raw.priceUsd) || 0,
      paymentRef: String(raw.paymentRef || "").trim(),
      captureUrl: String(raw.captureUrl || "").trim(),
      Capture_Verificado: verified ? "SI" : "NO",
      status,
      createdAt: String(raw.createdAt || "").trim(),
      updatedAt: String(raw.updatedAt || "").trim(),
      history: Array.isArray(raw.history) ? raw.history : [],
    };
  }

  function getBonoPackages() {
    const services = state.config?.services || [];
    const classic = services.find((s) => s.id === "corte-clasico");
    const combo = services.find((s) => s.id === "corte-barba");
    const classicPrice = Number(classic?.price ?? 5) || 5;
    const comboPrice = Number(combo?.price ?? 6) || 6;
    return [
      { id: "bono-3-clasico", name: "3 Cortes Clásicos", sessions: 3, priceUsd: classicPrice * 3 },
      { id: "bono-4-clasico", name: "4 Cortes Clásicos", sessions: 4, priceUsd: classicPrice * 4 },
      { id: "bono-3-combo", name: "3 Combos Corte + Barba", sessions: 3, priceUsd: comboPrice * 3 },
      { id: "bono-4-combo", name: "4 Combos Corte + Barba", sessions: 4, priceUsd: comboPrice * 4 },
      { id: "custom", name: "Personalizado", sessions: 3, priceUsd: classicPrice * 3 },
    ];
  }

  function getActiveVerifiedBonoForPhone(phone, list) {
    const norm = normalizeVePhone(phone);
    if (!norm) return null;
    const src = Array.isArray(list) ? list : bonosCache;
    return (
      src
        .map(normalizeBonoObj)
        .find((b) => b && b.phone === norm && isBonoVerified(b) && b.remainingSessions > 0 && b.status !== "cancelled") ||
      null
    );
  }

  function getPendingBonoForPhone(phone, list) {
    const norm = normalizeVePhone(phone);
    if (!norm) return null;
    const src = Array.isArray(list) ? list : bonosCache;
    return (
      src
        .map(normalizeBonoObj)
        .find((b) => b && b.phone === norm && !isBonoVerified(b) && b.remainingSessions > 0 && b.status !== "cancelled") ||
      null
    );
  }

  async function fetchAllBonosForBarber() {
    const endpoint = state.config?.bookings?.endpointUrl?.trim();
    if (endpoint && barberMode.active && barberMode.pin) {
      try {
        const sep = endpoint.includes("?") ? "&" : "?";
        const res = await fetch(`${endpoint}${sep}action=bonos_all&pin=${encodeURIComponent(barberMode.pin)}&t=${Date.now()}`, { redirect: "follow" });
        const data = await res.json();
        if (data && data.ok && Array.isArray(data.bonos)) {
          bonosCache = data.bonos.map(normalizeBonoObj).filter(Boolean);
          saveLocalJson(BONOS_STORAGE_KEY, bonosCache);
          return bonosCache;
        }
      } catch (err) {
        console.warn("[Bonos] Usando respaldo local:", err);
      }
    }
    bonosCache = loadLocalJson(BONOS_STORAGE_KEY, []).map(normalizeBonoObj).filter(Boolean);
    return bonosCache;
  }

  async function fetchClientBonosPublic(phone) {
    const norm = normalizeVePhone(phone);
    if (!norm) return { bonos: [], totalRemainingSessions: 0 };
    const endpoint = state.config?.bookings?.endpointUrl?.trim();
    if (endpoint) {
      try {
        const sep = endpoint.includes("?") ? "&" : "?";
        const res = await fetch(`${endpoint}${sep}action=bonos&phone=${encodeURIComponent(norm)}&t=${Date.now()}`, { redirect: "follow" });
        const data = await res.json();
        if (data && data.ok && Array.isArray(data.bonos)) {
          const bonos = data.bonos.map(normalizeBonoObj).filter(Boolean);
          return {
            bonos,
            totalRemainingSessions: Number(data.totalRemainingSessions) || bonos.reduce((s, b) => s + (isBonoVerified(b) ? b.remainingSessions : 0), 0),
          };
        }
      } catch (err) {
        console.warn("[Bonos] Consulta pública con respaldo local:", err);
      }
    }
    const localBonos = loadLocalJson(BONOS_STORAGE_KEY, [])
      .map(normalizeBonoObj)
      .filter((b) => b && b.phone === norm && b.status !== "cancelled");
    return {
      bonos: localBonos,
      totalRemainingSessions: localBonos.reduce((s, b) => s + (isBonoVerified(b) ? b.remainingSessions : 0), 0),
    };
  }

  function buildPublicBonosHtml(bonoLookup) {
    const list = (bonoLookup && Array.isArray(bonoLookup.bonos) ? bonoLookup.bonos : []).filter(
      (b) => b && b.remainingSessions > 0 && b.status !== "cancelled"
    );
    if (!list.length) return "";
    const active = list.filter((b) => isBonoVerified(b));
    const pending = list.filter((b) => !isBonoVerified(b));
    const rows = [];
    active.forEach((b) => {
      rows.push(
        `<div><span class="bono-pill">🎟️ Bono activo</span> <strong>${escapeHtml(b.packageName)}</strong> — Te quedan <strong>${b.remainingSessions} de ${b.totalSessions}</strong> sesiones.</div>`
      );
    });
    pending.forEach((b) => {
      rows.push(
        `<div><span class="bono-pill is-pending">⏳ Por verificar</span> <strong>${escapeHtml(b.packageName)}</strong> (${b.totalSessions} sesiones) — pendiente validar Pago Móvil.</div>`
      );
    });
    return `<div class="passport-bono-box">${rows.join("")}</div>`;
  }

  async function fetchAndRenderClientBonoBanner(phone) {
    const banner = document.getElementById("client-bono-banner");
    if (!banner) return;
    const norm = normalizeVePhone(phone);
    if (norm.length !== 11) {
      banner.hidden = true;
      banner.innerHTML = "";
      return;
    }
    const lookup = await fetchClientBonosPublic(norm);
    const active = lookup.bonos.find((b) => isBonoVerified(b) && b.remainingSessions > 0 && b.status !== "cancelled");
    const pending = !active ? lookup.bonos.find((b) => !isBonoVerified(b) && b.remainingSessions > 0 && b.status !== "cancelled") : null;
    if (active) {
      banner.classList.remove("is-pending");
      banner.innerHTML = `🎟️ <strong>Bono prepago activo:</strong> ${escapeHtml(active.packageName)} — te quedan <strong>${active.remainingSessions} de ${active.totalSessions}</strong> sesiones. Manu puede descontar 1 sesión al asistir.`;
      banner.hidden = false;
    } else if (pending) {
      banner.classList.add("is-pending");
      banner.innerHTML = `⏳ <strong>Bono registrado:</strong> ${escapeHtml(pending.packageName)} (${pending.totalSessions} sesiones) — pendiente de verificar capture de Pago Móvil.`;
      banner.hidden = false;
    } else {
      banner.hidden = true;
      banner.innerHTML = "";
    }
  }

  async function redeemBonoSessionAction(bonoId, phone, note) {
    const endpoint = state.config?.bookings?.endpointUrl?.trim();
    const localList = loadLocalJson(BONOS_STORAGE_KEY, []).map(normalizeBonoObj).filter(Boolean);
    const targetLocal = localList.find((b) => (bonoId && b.id === bonoId) || (!bonoId && b.phone === normalizeVePhone(phone) && isBonoVerified(b) && b.remainingSessions > 0));

    if (endpoint && barberMode.active && barberMode.pin) {
      try {
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            action: "redeem_bono_session",
            pin: barberMode.pin,
            id: bonoId || "",
            phone: phone || "",
            note: note || "Asistió a cita",
          }),
        });
        const data = await res.json();
        if (data && data.ok && data.bono) {
          const updated = normalizeBonoObj(data.bono);
          bonosCache = bonosCache.some((x) => x.id === updated.id)
            ? bonosCache.map((x) => (x.id === updated.id ? updated : x))
            : [updated, ...bonosCache];
          saveLocalJson(BONOS_STORAGE_KEY, bonosCache);
          return { ok: true, message: data.message, bono: updated };
        }
        if (data && data.ok === false) {
          return { ok: false, message: data.message || "No se pudo descontar la sesión." };
        }
      } catch (err) {
        console.warn("[Bonos] Sin conexión al descontar sesión, usando respaldo local:", err);
      }
    }

    if (!targetLocal) {
      return { ok: false, message: "No se encontró un bono activo." };
    }
    if (!isBonoVerified(targetLocal)) {
      return { ok: false, message: "Primero verifica el capture de Pago Móvil (Capture_Verificado)." };
    }
    if (targetLocal.remainingSessions <= 0) {
      return { ok: false, message: "Este bono ya no tiene sesiones disponibles." };
    }
    const nextUsed = targetLocal.usedSessions + 1;
    const nextRem = Math.max(0, targetLocal.totalSessions - nextUsed);
    const updatedLocal = {
      ...targetLocal,
      usedSessions: nextUsed,
      remainingSessions: nextRem,
      status: nextRem <= 0 ? "exhausted" : "active",
      updatedAt: new Date().toISOString(),
    };
    bonosCache = localList.map((x) => (x.id === updatedLocal.id ? updatedLocal : x));
    saveLocalJson(BONOS_STORAGE_KEY, bonosCache);
    return {
      ok: true,
      message: nextRem > 0
        ? `Sesión descontada (local). Quedan ${nextRem} de ${updatedLocal.totalSessions}.`
        : "Última sesión descontada (local). Bono agotado.",
      bono: updatedLocal,
    };
  }

  function formatSlot12h(slotStr) {
    const norm = normalizeSlot(slotStr || "");
    const m = norm.match(/^(\d{2}):(\d{2})$/);
    if (!m) return slotStr || "";
    let h = Number(m[1]);
    const min = m[2];
    const ampm = h >= 12 ? "PM" : "AM";
    h = h % 12;
    if (h === 0) h = 12;
    return `${h}:${min} ${ampm}`;
  }

  function computeDaysBetweenDates(fromDateStr, toDateStr) {
    const m1 = String(fromDateStr || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const m2 = String(toDateStr || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m1 || !m2) return null;
    const d1 = Date.UTC(Number(m1[1]), Number(m1[2]) - 1, Number(m1[3]), 12, 0, 0);
    const d2 = Date.UTC(Number(m2[1]), Number(m2[2]) - 1, Number(m2[3]), 12, 0, 0);
    return Math.floor((d2 - d1) / 86400000);
  }

  function getNextTwoFreeSlots(bookingsList) {
    const upcomingDays = buildUpcomingDates().filter((d) => d.enabled !== false);
    const caracasNow = getCaracasNowInfo();
    const interval = getSlotIntervalMinutes();
    const occupiedMap = {};
    (Array.isArray(bookingsList) ? bookingsList : []).forEach((b) => {
      const d = String(b.day || "").trim();
      const s = normalizeSlot(b.slot || "");
      if (d && s) {
        if (!occupiedMap[d]) occupiedMap[d] = new Set();
        occupiedMap[d].add(s);
      }
    });

    const picks = [];
    for (let i = 0; i < upcomingDays.length && picks.length < 2; i++) {
      const dayObj = upcomingDays[i];
      const baseSlots = generateTimeSlots(dayObj.open || "09:00", dayObj.close || "20:30", interval);
      const extraForDay = (state.adminExtraSlots || [])
        .filter((item) => item && item.day === dayObj.day && item.slot)
        .map((item) => normalizeSlot(item.slot));
      const slotSet = new Set(baseSlots.map((s) => normalizeSlot(s)));
      extraForDay.forEach((s) => slotSet.add(s));
      const allSlots = Array.from(slotSet).sort((a, b) => (timeToMinutes(a) ?? 0) - (timeToMinutes(b) ?? 0));
      const occ = occupiedMap[dayObj.day] || new Set();

      let dayPickMin = -999;
      for (let j = 0; j < allSlots.length && picks.length < 2; j++) {
        const s = allSlots[j];
        const min = timeToMinutes(s);
        if (min === null) continue;
        if (dayObj.isToday && min <= caracasNow.minutes + 15) continue;
        if (occ.has(s) || isSlotBlockedBySchedule(s, dayObj.day)) continue;
        if (picks.length === 1 && picks[0].day === dayObj.day && min - dayPickMin < 60) continue;

        const dayPrefix = dayObj.isToday
          ? "Hoy"
          : i === 1
          ? `Mañana (${dayObj.shortLabel})`
          : dayObj.shortLabel;
        picks.push({
          day: dayObj.day,
          slot: s,
          label: `${dayPrefix} a las ${formatSlot12h(s)}`,
        });
        dayPickMin = min;
      }
    }
    return picks;
  }

  async function initBarberRadarTab(showFb) {
    const refreshBtn = document.getElementById("btn-refresh-radar");
    const summaryEl = document.getElementById("admin-radar-summary");
    const nextSlotsEl = document.getElementById("admin-radar-next-slots");
    const listEl = document.getElementById("admin-radar-list");
    const searchInp = document.getElementById("admin-radar-search");
    const filterBtns = document.querySelectorAll(".admin-radar-filter");
    if (!listEl) return;

    let activeBucket = "all";
    let radarClients = [];
    let radarBookings = [];
    let suggestedSlots = [];

    const renderRadar = () => {
      const q = (searchInp?.value || "").trim().toLowerCase();
      const withoutUpcoming = radarClients.filter((c) => !c.hasUpcomingBooking && c.daysInactive !== null && c.daysInactive >= 21);
      const count40 = withoutUpcoming.filter((c) => c.daysInactive >= 40).length;
      const count30 = withoutUpcoming.filter((c) => c.daysInactive >= 30 && c.daysInactive < 40).length;
      const count21 = withoutUpcoming.filter((c) => c.daysInactive >= 21 && c.daysInactive < 30).length;

      if (summaryEl) {
        summaryEl.innerHTML = `
          <div class="radar-stat-card is-critical">
            <div class="radar-stat-num">${count40}</div>
            <div class="radar-stat-label">40+ días</div>
          </div>
          <div class="radar-stat-card is-warning">
            <div class="radar-stat-num">${count30}</div>
            <div class="radar-stat-label">30–39 días</div>
          </div>
          <div class="radar-stat-card is-retouch">
            <div class="radar-stat-num">${count21}</div>
            <div class="radar-stat-label">21–29 días</div>
          </div>
        `;
      }

      suggestedSlots = getNextTwoFreeSlots(radarBookings);
      if (nextSlotsEl) {
        if (suggestedSlots.length) {
          nextSlotsEl.innerHTML = `🗓️ <strong>Próximos 2 horarios libres sugeridos para WhatsApp:</strong><br/>1) ${escapeHtml(suggestedSlots[0].label)}${suggestedSlots[1] ? `<br/>2) ${escapeHtml(suggestedSlots[1].label)}` : ""}`;
          nextSlotsEl.hidden = false;
        } else {
          nextSlotsEl.hidden = true;
        }
      }

      const filtered = withoutUpcoming.filter((c) => {
        if (activeBucket === "40" && c.daysInactive < 40) return false;
        if (activeBucket === "30" && (c.daysInactive < 30 || c.daysInactive >= 40)) return false;
        if (activeBucket === "21" && (c.daysInactive < 21 || c.daysInactive >= 30)) return false;
        if (q && !`${c.clientName || ""} ${c.phone || ""} ${c.lastStyle || ""}`.toLowerCase().includes(q)) return false;
        return true;
      });

      listEl.innerHTML = "";
      if (!filtered.length) {
        listEl.innerHTML = '<div style="opacity:0.72; font-size:0.84rem;">No hay clientes inactivos en este filtro. ¡Buen ritmo de reservas!</div>';
        return;
      }

      const groups = [
        { key: "critical", title: "Críticos (40+ días sin cita)", cls: "is-critical", items: filtered.filter((c) => c.daysInactive >= 40) },
        { key: "warning", title: "Inactivos (30–39 días sin cita)", cls: "", items: filtered.filter((c) => c.daysInactive >= 30 && c.daysInactive < 40) },
        { key: "retouch", title: "Ciclo vencido (21–29 días)", cls: "is-retouch", items: filtered.filter((c) => c.daysInactive >= 21 && c.daysInactive < 30) },
      ];

      groups.forEach((grp) => {
        if (!grp.items.length) return;
        const header = document.createElement("div");
        header.className = `radar-group-title ${grp.cls}`;
        header.textContent = `${grp.title} · ${grp.items.length}`;
        listEl.appendChild(header);

        grp.items.forEach((c) => {
          const card = document.createElement("div");
          card.className = "admin-item-card";
          const bonoInfo = c.bonoSummary;
          const activeBono = bonoInfo && bonoInfo.remainingSessions > 0 ? bonoInfo : getActiveVerifiedBonoForPhone(c.phone);
          const bonoBadge = activeBono
            ? `<span class="bono-pill">🎟️ Bono: ${activeBono.remainingSessions} sesión(es)</span>`
            : bonoInfo?.hasPending
            ? `<span class="bono-pill is-pending">⏳ Bono por verificar</span>`
            : "";

          card.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
              <strong>${escapeHtml(c.clientName || "Cliente")}</strong>
              <span class="radar-days-pill ${grp.cls}">Hace ${c.daysInactive} días</span>
            </div>
            <div style="font-size:0.76rem; opacity:0.84;">${escapeHtml(c.phone || "")} · Última visita: ${escapeHtml(c.lastDate || "—")}${c.lastStyle ? ` · ${escapeHtml(c.lastStyle)}` : ""}</div>
            ${bonoBadge ? `<div>${bonoBadge}</div>` : ""}
          `;

          const acts = document.createElement("div");
          acts.style.cssText = "display:flex; gap:5px; flex-wrap:wrap;";
          const waPhone = formatVeWhatsappPhone(c.phone || "");
          const waBtn = document.createElement("button");
          waBtn.type = "button";
          waBtn.className = "btn btn-primary";
          waBtn.style.cssText = "padding:5px 9px; font-size:0.72rem;";
          waBtn.textContent = "💬 WhatsApp (2 horarios)";
          waBtn.disabled = !waPhone;
          waBtn.onclick = () => {
            if (!waPhone) return;
            const slotLines = suggestedSlots.length
              ? suggestedSlots.map((sl, idx) => `${idx === 0 ? "1️⃣" : "2️⃣"} ${sl.label}`).join("\n")
              : "Escríbeme el día y la hora que mejor te quede esta semana.";
            const msg = [
              `¡Hola ${c.clientName || ""}! Ya van ${c.daysInactive} días desde tu último corte en ManuBarbershop y ya te toca un buen retoque ✂️`,
              "",
              suggestedSlots.length
                ? "Tengo estos 2 horarios libres próximos para ti:"
                : "¿Cuándo te gustaría pasar?",
              slotLines,
              "",
              "¿Te aparto alguno? También puedes agendar directo en https://manubarbershop.vercel.app",
            ].join("\n");
            window.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`, "_blank", "noopener");
          };

          const pBtn = document.createElement("button");
          pBtn.type = "button";
          pBtn.className = "btn btn-secondary";
          pBtn.style.cssText = "padding:5px 8px; font-size:0.72rem;";
          pBtn.textContent = "🪪 Pasaporte";
          pBtn.onclick = () => {
            openBarberAdminModal("passport", {
              phone: c.phone,
              clientName: c.clientName,
              lastStyle: c.lastStyle || "",
              lastDate: c.lastDate || "",
              fadeLevel: c.fadeLevel || "",
              barberNotes: c.barberNotes || "",
            });
          };

          acts.appendChild(waBtn);
          acts.appendChild(pBtn);
          card.appendChild(acts);
          listEl.appendChild(card);
        });
      });
    };

    const loadRadar = async () => {
      listEl.innerHTML = '<div style="opacity:0.7;">Analizando historial de clientes...</div>';
      const todayStr = getCaracasNowInfo().dateStr;
      const endpoint = state.config?.bookings?.endpointUrl?.trim();
      let loadedFromDedicatedEndpoint = false;

      if (endpoint && barberMode.active && barberMode.pin) {
        try {
          const sep = endpoint.includes("?") ? "&" : "?";
          const res = await fetch(`${endpoint}${sep}action=inactive_radar&pin=${encodeURIComponent(barberMode.pin)}&t=${Date.now()}`, { redirect: "follow" });
          const data = await res.json();
          if (data && data.ok && Array.isArray(data.clients)) {
            radarClients = data.clients;
            radarBookings = Array.isArray(data.bookings) ? data.bookings : [];
            loadedFromDedicatedEndpoint = true;
          }
        } catch (err) {
          console.warn("[Radar] Usando fallback cliente:", err);
        }
      }

      if (!loadedFromDedicatedEndpoint) {
        // Fallback automático: funciona aunque google-apps-script.gs aún no esté redeployado
        const localPassports = Object.values(loadLocalJson(PASSPORT_STORAGE_KEY, {}));
        let remotePassports = localPassports;
        let bookings = getLocalBookings();

        if (endpoint && barberMode.active && barberMode.pin) {
          try {
            const sep = endpoint.includes("?") ? "&" : "?";
            const [pRes, bRes] = await Promise.all([
              fetch(`${endpoint}${sep}action=stylepassport_all&pin=${encodeURIComponent(barberMode.pin)}&t=${Date.now()}`, { redirect: "follow" }),
              fetch(`${endpoint}${sep}t=${Date.now()}`, { redirect: "follow" }),
            ]);
            const pJson = await pRes.json().catch(() => null);
            const bJson = await bRes.json().catch(() => null);
            if (pJson && pJson.ok && Array.isArray(pJson.entries)) {
              remotePassports = pJson.entries;
            }
            if (bJson && Array.isArray(bJson.bookings)) {
              bookings = bJson.bookings;
            }
          } catch (err) {
            console.warn("[Radar] Usando caché local:", err);
          }
        }

        const upcomingPhones = new Set(
          bookings
            .filter((b) => b.day && b.day >= todayStr)
            .map((b) => normalizeVePhone(b.clientPhone || ""))
            .filter(Boolean)
        );

        radarBookings = bookings;
        radarClients = remotePassports
          .map((e) => {
            const phone = normalizeVePhone(e.phone || "");
            const lastDate = String(e.lastDate || "").trim();
            const daysInactive = computeDaysBetweenDates(lastDate, todayStr);
            const activeBono = getActiveVerifiedBonoForPhone(phone);
            return {
              phone,
              clientName: e.clientName || "Cliente",
              lastStyle: e.lastStyle || "",
              fadeLevel: e.fadeLevel || "",
              lastDate,
              barberNotes: e.barberNotes || "",
              daysInactive,
              hasUpcomingBooking: upcomingPhones.has(phone),
              bonoSummary: activeBono ? { remainingSessions: activeBono.remainingSessions, count: 1, hasPending: false } : null,
            };
          })
          .filter((c) => c.phone && c.lastDate && c.daysInactive !== null && c.daysInactive >= 0)
          .sort((a, b) => (b.daysInactive || 0) - (a.daysInactive || 0));
      }

      renderRadar();
    };

    filterBtns.forEach((btn) => {
      btn.onclick = () => {
        activeBucket = btn.dataset.bucket || "all";
        filterBtns.forEach((b) => {
          const isAct = b === btn;
          b.classList.toggle("btn-primary", isAct);
          b.classList.toggle("btn-secondary", !isAct);
        });
        renderRadar();
      };
    });
    if (searchInp) searchInp.oninput = renderRadar;
    if (refreshBtn) {
      refreshBtn.onclick = async () => {
        await loadRadar();
        showFb("Radar de clientes actualizado.");
      };
    }

    loadRadar();
  }

  async function initBarberBonosTab(showFb, prefill) {
    const idInp = document.getElementById("admin-bono-id");
    const phoneInp = document.getElementById("admin-bono-phone");
    const nameInp = document.getElementById("admin-bono-name");
    const pkgSel = document.getElementById("admin-bono-package");
    const pkgNameInp = document.getElementById("admin-bono-pkg-name");
    const sessionsInp = document.getElementById("admin-bono-sessions");
    const priceInp = document.getElementById("admin-bono-price");
    const bsPreviewEl = document.getElementById("admin-bono-bs-preview");
    const copyPmBtn = document.getElementById("btn-copy-bono-pagomovil");
    const refInp = document.getElementById("admin-bono-ref");
    const capInput = document.getElementById("admin-bono-capture-input");
    const capBtn = document.getElementById("btn-admin-bono-capture");
    const capStatus = document.getElementById("admin-bono-capture-status");
    const capUrlInp = document.getElementById("admin-bono-capture-url");
    const verifiedChk = document.getElementById("admin-bono-verified");
    const saveBtn = document.getElementById("btn-save-admin-bono");
    const clearBtn = document.getElementById("btn-clear-admin-bono");
    const refreshBtn = document.getElementById("btn-refresh-bonos");
    const searchInp = document.getElementById("admin-bono-search");
    const filterBtns = document.querySelectorAll(".admin-bono-filter");
    const listEl = document.getElementById("admin-bonos-list");
    if (!listEl || !pkgSel) return;

    const endpoint = state.config?.bookings?.endpointUrl?.trim();
    const packages = getBonoPackages();
    pkgSel.innerHTML = packages
      .map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}${p.id !== "custom" ? ` (${p.sessions} ses. · $${p.priceUsd})` : ""}</option>`)
      .join("");

    const updateBsPreview = () => {
      if (!bsPreviewEl) return;
      const usd = Number(priceInp?.value || 0);
      const rate = getEffectiveBcvRate();
      const bsText = formatBs(usd);
      bsPreviewEl.textContent = bsText
        ? `Total: $${usd.toFixed(2)} USD (${bsText}${rate ? ` · BCV ${rate.toFixed(2)}` : ""})`
        : `Total: $${usd.toFixed(2)} USD`;
    };
    bcvBonosRefreshHook = () => {
      updateBsPreview();
      if (typeof renderBonosList === "function") renderBonosList();
    };
    ensureLiveBcvRate().then(() => {
      updateBsPreview();
      if (typeof renderBonosList === "function") renderBonosList();
    }).catch(() => {});

    const applyPackagePreset = () => {
      const selected = packages.find((p) => p.id === pkgSel.value);
      if (!selected || selected.id === "custom") return;
      if (pkgNameInp) pkgNameInp.value = selected.name;
      if (sessionsInp) sessionsInp.value = String(selected.sessions);
      if (priceInp) priceInp.value = String(selected.priceUsd);
      updateBsPreview();
    };

    pkgSel.onchange = applyPackagePreset;
    if (priceInp) priceInp.oninput = updateBsPreview;

    const clearBonoForm = () => {
      if (idInp) idInp.value = "";
      if (phoneInp) phoneInp.value = "";
      if (nameInp) nameInp.value = "";
      if (pkgSel) pkgSel.value = packages[0].id;
      applyPackagePreset();
      if (refInp) refInp.value = "";
      if (capUrlInp) capUrlInp.value = "";
      if (capStatus) { capStatus.hidden = true; capStatus.textContent = ""; }
      if (verifiedChk) verifiedChk.checked = false;
      if (saveBtn) saveBtn.textContent = "Guardar Bono";
    };

    if (clearBtn) clearBtn.onclick = clearBonoForm;
    applyPackagePreset();

    if (prefill && prefill.phone) {
      if (phoneInp) phoneInp.value = prefill.phone;
      if (nameInp && prefill.clientName) nameInp.value = prefill.clientName;
      const bAcc = document.getElementById("admin-bono-form-accordion");
      if (bAcc) bAcc.open = true;
    }

    if (copyPmBtn) {
      copyPmBtn.onclick = async () => {
        const pm = getPagoMovilConfig();
        const cleanId = getPagoMovilCleanId(pm.id);
        const usd = Number(priceInp?.value || 0);
        const bsText = formatBs(usd);
        const pkgLabel = (pkgNameInp?.value || "Bono prepago").trim();
        const clientLabel = (nameInp?.value || "").trim();
        const lines = [
          `Pago Móvil — ${pkgLabel}${clientLabel ? ` (${clientLabel})` : ""}`,
          `Banco: ${pm.bank}${pm.bankName ? ` (${pm.bankName})` : ""}`,
          `Cédula/RIF: ${cleanId}`,
          `Teléfono: ${pm.phone}`,
          `Monto: $${usd} USD${bsText ? ` / ${bsText}` : ""}`,
        ];
        const ok = await copyTextWithFallback(lines.join("\n"));
        if (ok) showCopyFeedback(copyPmBtn, "Copiar Pago Móvil");
      };
    }

    if (capBtn && capInput) {
      capBtn.onclick = () => capInput.click();
      capInput.onchange = async () => {
        const file = capInput.files?.[0];
        if (!file) return;
        if (capStatus) {
          capStatus.hidden = false;
          capStatus.textContent = "Comprimiendo y subiendo capture...";
        }
        try {
          const compressed = await compressCaptureImage(file, 1024, 0.75);
          const url = await uploadCaptureToGas(compressed);
          if (url) {
            if (capUrlInp) capUrlInp.value = url;
            if (capStatus) capStatus.textContent = "✅ Capture subido correctamente.";
          } else {
            if (capStatus) capStatus.textContent = "⚠️ No se pudo subir automático. Pega la URL o verifica el capture por WhatsApp.";
          }
        } catch (err) {
          if (capStatus) capStatus.textContent = "⚠️ Error al procesar la imagen.";
        }
      };
    }

    let activeFilter = "all";

    const fillBonoForm = (b) => {
      if (idInp) idInp.value = b.id || "";
      if (phoneInp) phoneInp.value = b.phone || "";
      if (nameInp) nameInp.value = b.clientName || "";
      if (pkgSel) pkgSel.value = packages.some((p) => p.id === b.packageId) ? b.packageId : "custom";
      if (pkgNameInp) pkgNameInp.value = b.packageName || "";
      if (sessionsInp) sessionsInp.value = String(b.totalSessions || 3);
      if (priceInp) priceInp.value = String(b.priceUsd || 0);
      if (refInp) refInp.value = b.paymentRef || "";
      if (capUrlInp) capUrlInp.value = b.captureUrl || "";
      if (verifiedChk) verifiedChk.checked = isBonoVerified(b);
      if (saveBtn) saveBtn.textContent = "Actualizar Bono";
      updateBsPreview();
      const bAcc = document.getElementById("admin-bono-form-accordion");
      if (bAcc) {
        bAcc.open = true;
        bAcc.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    };

    const renderBonosList = () => {
      const q = (searchInp?.value || "").trim().toLowerCase();
      const filtered = bonosCache.filter((b) => {
        if (!b || b.status === "cancelled") return false;
        const doubtful = isBonoDoubtful(b);
        const verified = !doubtful && isBonoVerified(b);
        if (activeFilter === "active" && (!verified || b.remainingSessions <= 0)) return false;
        if (activeFilter === "pending" && verified) return false;
        if (activeFilter === "exhausted" && b.remainingSessions > 0) return false;
        if (q && !`${b.clientName || ""} ${b.phone || ""} ${b.packageName || ""} ${b.paymentRef || ""}`.toLowerCase().includes(q)) return false;
        return true;
      });

      listEl.innerHTML = "";
      if (!filtered.length) {
        listEl.innerHTML = '<div style="opacity:0.72; font-size:0.84rem;">No hay bonos registrados para este filtro.</div>';
        return;
      }

      filtered.forEach((b) => {
        const doubtful = isBonoDoubtful(b);
        const verified = !doubtful && isBonoVerified(b);
        const card = document.createElement("div");
        card.className = "admin-item-card";
        const pillHtml = doubtful
          ? '<span class="bono-pill is-doubtful">⚠️ Pago dudoso</span>'
          : b.remainingSessions <= 0
          ? '<span class="bono-pill is-exhausted">Agotado</span>'
          : verified
          ? '<span class="bono-pill">✅ Capture_Verificado</span>'
          : '<span class="bono-pill is-pending">⏳ Por verificar</span>';
        const bsFormatted = formatBs(b.priceUsd || 0);

        const dots = [];
        for (let i = 1; i <= b.totalSessions; i++) {
          const isUsed = i <= b.usedSessions;
          dots.push(`<span class="bono-session-dot ${isUsed ? "is-used" : ""}">${i}</span>`);
        }

        card.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
            <strong>${escapeHtml(b.clientName || "Cliente")}</strong>
            ${pillHtml}
          </div>
          <div style="font-size:0.76rem; opacity:0.86;">${escapeHtml(b.phone || "")} · <strong>${escapeHtml(b.packageName || "Bono")}</strong> ($${Number(b.priceUsd || 0).toFixed(2)}${bsFormatted ? ` · ${escapeHtml(bsFormatted)}` : ""})</div>
          <div style="font-size:0.76rem; color:${b.remainingSessions > 0 ? "#86efac" : "#cbd5e1"}; font-weight:700;">Saldo restante: ${b.remainingSessions} de ${b.totalSessions} sesiones</div>
          <div class="bono-sessions-dots">${dots.join("")}</div>
          ${b.paymentRef ? `<div style="font-size:0.72rem; opacity:0.78;">Ref. Pago Móvil: ${escapeHtml(b.paymentRef)}</div>` : ""}
          ${b.captureUrl ? `<div style="font-size:0.72rem;"><a href="${escapeHtml(b.captureUrl)}" target="_blank" rel="noopener noreferrer" style="color:#93c5fd;">Ver capture</a></div>` : ""}
        `;

        const acts = document.createElement("div");
        acts.style.cssText = "display:flex; gap:5px; flex-wrap:wrap;";

        if (verified && b.remainingSessions > 0) {
          const redeemBtn = document.createElement("button");
          redeemBtn.type = "button";
          redeemBtn.className = "btn btn-primary";
          redeemBtn.style.cssText = "padding:4px 9px; font-size:0.72rem; background:#16a34a; border-color:#22c55e;";
          redeemBtn.textContent = "🎟️ -1 sesión";
          redeemBtn.onclick = async () => {
            if (!confirm(`¿Descontar 1 sesión del bono "${b.packageName}" de ${b.clientName}? (Quedarán ${b.remainingSessions - 1}/${b.totalSessions})`)) return;
            redeemBtn.disabled = true;
            const res = await redeemBonoSessionAction(b.id, b.phone, "Asistió (desde Bonos)");
            showFb(res.message || (res.ok ? "Sesión descontada." : "No se pudo descontar la sesión."));
            renderBonosList();
          };
          acts.appendChild(redeemBtn);
        }

        const runBonoVerification = async (nextVerified, markDoubtful, btnEl) => {
          btnEl.disabled = true;
          const rate = getEffectiveBcvRate() || 0;
          const amountBs = convertUsdToBs(b.priceUsd || 0, rate) || 0;
          const nextReviews = Object.assign({}, state.adminPaymentReviews || {});
          if (markDoubtful) {
            nextReviews[`bono:${b.id}`] = "dudoso";
          } else {
            delete nextReviews[`bono:${b.id}`];
          }
          state.adminPaymentReviews = nextReviews;
          if (endpoint) {
            try {
              const res = await fetch(endpoint, {
                method: "POST",
                headers: { "Content-Type": "text/plain;charset=utf-8" },
                body: JSON.stringify({
                  action: "verify_bono_payment",
                  pin: barberMode.pin,
                  id: b.id,
                  verified: markDoubtful ? false : nextVerified,
                  doubtful: Boolean(markDoubtful),
                  status: markDoubtful ? "dudoso" : "",
                  bcvRate: rate,
                  amountBs,
                }),
              });
              const data = await res.json();
              if (data && data.ok && data.bono) {
                const normalizedBono = normalizeBonoObj(data.bono);
                bonosCache = bonosCache.map((x) => (x.id === b.id ? normalizedBono : x));
                saveLocalJson(BONOS_STORAGE_KEY, bonosCache);
                if (data.financeEntry) {
                  upsertFinanceCacheEntry(data.financeEntry);
                } else {
                  syncBonoToFinance(normalizedBono, Boolean(markDoubtful), false);
                }
                showFb(data.message || "Estado actualizado.");
                renderBonosList();
                return;
              }
            } catch (err) {
              console.warn("[Bonos] Error verificando en servidor:", err);
            }
          }
          bonosCache = bonosCache.map((x) =>
            x.id === b.id
              ? {
                  ...x,
                  Capture_Verificado: !markDoubtful && nextVerified ? "SI" : "NO",
                  status: markDoubtful
                    ? "doubtful"
                    : x.remainingSessions <= 0
                    ? "exhausted"
                    : nextVerified
                    ? "active"
                    : "pending_verification",
                }
              : x
          );
          saveLocalJson(BONOS_STORAGE_KEY, bonosCache);
          const updatedLocal = bonosCache.find((x) => x.id === b.id);
          if (updatedLocal) syncBonoToFinance(updatedLocal, Boolean(markDoubtful), true);
          showFb(markDoubtful ? "Bono marcado como dudoso (no suma en Finanzas)." : (nextVerified ? "Capture verificado (local)." : "Marcado pendiente (local)."));
          renderBonosList();
        };

        const verifyBtn = document.createElement("button");
        verifyBtn.type = "button";
        verifyBtn.className = "btn btn-secondary";
        verifyBtn.style.cssText = "padding:4px 8px; font-size:0.72rem;";
        verifyBtn.textContent = verified ? "Marcar pendiente" : "✅ Verificar capture";
        verifyBtn.onclick = () => runBonoVerification(!verified, false, verifyBtn);
        acts.appendChild(verifyBtn);

        const doubtBonoBtn = document.createElement("button");
        doubtBonoBtn.type = "button";
        doubtBonoBtn.className = doubtful ? "btn btn-primary" : "btn btn-secondary";
        doubtBonoBtn.style.cssText = "padding:4px 8px; font-size:0.72rem; color:#fde68a;";
        doubtBonoBtn.textContent = "⚠️ Dudoso";
        doubtBonoBtn.onclick = () => runBonoVerification(false, !doubtful, doubtBonoBtn);
        acts.appendChild(doubtBonoBtn);

        const waPhone = formatVeWhatsappPhone(b.phone || "");
        const waBtn = document.createElement("button");
        waBtn.type = "button";
        waBtn.className = "btn btn-secondary";
        waBtn.style.cssText = "padding:4px 8px; font-size:0.72rem;";
        waBtn.textContent = "💬 Recibo WA";
        waBtn.disabled = !waPhone;
        waBtn.onclick = () => {
          const bBsText = formatBs(b.priceUsd || 0);
          const msg = [
            `🎟️ *Bono Prepago ManuBarbershop*`,
            `Cliente: ${b.clientName}`,
            `Paquete: ${b.packageName} ($${Number(b.priceUsd || 0).toFixed(2)} USD${bBsText ? ` / ${bBsText}` : ""})`,
            `Estado de pago: ${doubtful ? "Pago en revisión (Dudoso) ⚠️" : (verified ? "Pago Móvil verificado ✅" : "Pendiente por verificar ⏳")}`,
            `Saldo restante: *${b.remainingSessions} de ${b.totalSessions}* sesiones`,
            ...(b.paymentRef ? [`Ref.: ${b.paymentRef}`] : []),
            "",
            "Agenda tu próximo turno en https://manubarbershop.vercel.app",
          ].join("\n");
          if (waPhone) window.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`, "_blank", "noopener");
        };
        acts.appendChild(waBtn);

        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "btn btn-secondary";
        editBtn.style.cssText = "padding:4px 8px; font-size:0.72rem;";
        editBtn.textContent = "Editar";
        editBtn.onclick = () => fillBonoForm(b);
        acts.appendChild(editBtn);

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-secondary";
        delBtn.style.cssText = "padding:4px 8px; font-size:0.72rem; color:#fecaca; border-color:rgba(239,68,68,0.45);";
        delBtn.textContent = "Borrar";
        delBtn.onclick = async () => {
          if (!confirm(`¿Eliminar el bono "${b.packageName}" de ${b.clientName}?`)) return;
          if (endpoint) {
            try {
              const res = await fetch(endpoint, {
                method: "POST",
                headers: { "Content-Type": "text/plain;charset=utf-8" },
                body: JSON.stringify({ action: "delete_bono", pin: barberMode.pin, id: b.id }),
              });
              const data = await res.json();
              if (data && data.ok === false) {
                showFb(data.message || "No se pudo eliminar en Google Sheets.");
                return;
              }
            } catch (err) {
              console.warn("[Bonos] Borrando local:", err);
            }
          }
          bonosCache = bonosCache.filter((x) => x.id !== b.id);
          saveLocalJson(BONOS_STORAGE_KEY, bonosCache);
          removeAutoCaptureFinanceBySourceRef(`bono:${b.id}`);
          showFb("Bono eliminado.");
          renderBonosList();
        };
        acts.appendChild(delBtn);

        card.appendChild(acts);
        listEl.appendChild(card);
      });
    };

    filterBtns.forEach((btn) => {
      btn.onclick = () => {
        activeFilter = btn.dataset.filter || "all";
        filterBtns.forEach((b) => {
          const isAct = b === btn;
          b.classList.toggle("btn-primary", isAct);
          b.classList.toggle("btn-secondary", !isAct);
        });
        renderBonosList();
      };
    });
    if (searchInp) searchInp.oninput = renderBonosList;
    if (refreshBtn) {
      refreshBtn.onclick = async () => {
        await fetchAllBonosForBarber();
        renderBonosList();
        showFb("Lista de bonos actualizada.");
      };
    }

    if (saveBtn) {
      saveBtn.onclick = async () => {
        const phone = normalizeVePhone(phoneInp?.value || "");
        if (!phone || phone.length < 10) {
          showFb("Ingresa un WhatsApp válido del cliente.");
          return;
        }
        const totalSessions = Math.max(1, Math.min(20, Math.round(Number(sessionsInp?.value || 3))));
        const priceUsd = Math.max(0, Number(priceInp?.value || 0));
        const rate = getEffectiveBcvRate() || 0;
        const bonoPayload = {
          id: (idInp?.value || "").trim() || `bono-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          phone,
          clientName: (nameInp?.value || "").trim() || "Cliente",
          packageId: pkgSel.value || "custom",
          packageName: (pkgNameInp?.value || "").trim() || "Bono prepago",
          totalSessions,
          priceUsd,
          bcvRate: rate,
          amountBs: convertUsdToBs(priceUsd, rate) || 0,
          paymentRef: (refInp?.value || "").trim(),
          captureUrl: (capUrlInp?.value || "").trim(),
          Capture_Verificado: verifiedChk?.checked ? "SI" : "NO",
        };

        saveBtn.disabled = true;
        saveBtn.textContent = "Guardando...";
        try {
          if (endpoint) {
            try {
              const res = await fetch(endpoint, {
                method: "POST",
                headers: { "Content-Type": "text/plain;charset=utf-8" },
                body: JSON.stringify({ action: "save_bono", pin: barberMode.pin, bono: bonoPayload }),
              });
              const data = await res.json();
              if (data && data.ok && data.bono) {
                const saved = normalizeBonoObj(data.bono);
                bonosCache = bonosCache.some((x) => x.id === saved.id)
                  ? bonosCache.map((x) => (x.id === saved.id ? saved : x))
                  : [saved, ...bonosCache];
                saveLocalJson(BONOS_STORAGE_KEY, bonosCache);
                if (data.financeEntry) {
                  upsertFinanceCacheEntry(data.financeEntry);
                } else {
                  syncBonoToFinance(saved, isBonoDoubtful(saved), false);
                }
                showFb(data.message || "Bono guardado en Google Sheets.");
                clearBonoForm();
                renderBonosList();
                return;
              }
              if (data && data.ok === false) {
                showFb(data.message || "Error al guardar bono.");
                return;
              }
            } catch (err) {
              console.warn("[Bonos] Guardando en respaldo local:", err);
            }
          }

          const existing = bonosCache.find((x) => x.id === bonoPayload.id);
          const localBono = normalizeBonoObj({
            ...bonoPayload,
            usedSessions: existing ? existing.usedSessions : 0,
            createdAt: existing ? existing.createdAt : new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          });
          bonosCache = existing
            ? bonosCache.map((x) => (x.id === localBono.id ? localBono : x))
            : [localBono, ...bonosCache];
          saveLocalJson(BONOS_STORAGE_KEY, bonosCache);
          syncBonoToFinance(localBono, isBonoDoubtful(localBono), true);
          showFb("Bono guardado localmente (sin conexión).");
          clearBonoForm();
          renderBonosList();
        } finally {
          saveBtn.disabled = false;
          if (!idInp?.value) saveBtn.textContent = "Guardar Bono";
        }
      };
    }

    await fetchAllBonosForBarber();
    renderBonosList();
  }

  // =========================================================================
  // SISTEMA DE NOTIFICACIONES EN 3 CAPAS (Modo Barbero)
  // - Bandeja in-app con badge, sonido suave opcional, deduplicación por event_id
  // - Lectura incremental (since / lastEventId) desde Notificaciones_Log
  // - Acciones rápidas de 1 toque en WhatsApp (sin envío automático)
  // =========================================================================
  const NOTIFICATIONS_STORAGE_KEY = "manubarbershop_notifications_v1";
  const NOTIFICATIONS_PREFS_KEY = "manubarbershop_notifications_prefs_v1";
  const NOTIFICATIONS_POLL_MS = 45000;
  const MAX_SEEN_EVENT_IDS = 500;

  let alertsPollingTimer = null;
  let alertsToastTimer = null;
  let alertsBootstrapDone = false;
  let alertsUserInteracted = false;
  let alertsBackendAvailable = true;
  let alertsRenderHook = null;
  let alertsPollInFlight = null;

  ["pointerdown", "keydown", "touchstart"].forEach((evt) => {
    document.addEventListener(evt, () => { alertsUserInteracted = true; }, { passive: true, once: true });
  });

  function loadNotificationsStore() {
    const raw = loadLocalJson(NOTIFICATIONS_STORAGE_KEY, null);
    if (!raw || typeof raw !== "object") {
      return { items: [], seenIds: [], lastEventId: "", lastTimestamp: "" };
    }
    return {
      items: Array.isArray(raw.items) ? raw.items : [],
      seenIds: Array.isArray(raw.seenIds) ? raw.seenIds : [],
      lastEventId: String(raw.lastEventId || ""),
      lastTimestamp: String(raw.lastTimestamp || ""),
    };
  }

  function saveNotificationsStore(store) {
    const safeSeen = Array.isArray(store.seenIds)
      ? store.seenIds.slice(-MAX_SEEN_EVENT_IDS)
      : [];
    const safeItems = Array.isArray(store.items) ? store.items.slice(0, 200) : [];
    saveLocalJson(NOTIFICATIONS_STORAGE_KEY, {
      items: safeItems,
      seenIds: safeSeen,
      lastEventId: String(store.lastEventId || ""),
      lastTimestamp: String(store.lastTimestamp || ""),
    });
  }

  function loadNotificationsPrefs() {
    const raw = loadLocalJson(NOTIFICATIONS_PREFS_KEY, null);
    return {
      dnd: Boolean(raw?.dnd),
      // Silenciado por defecto hasta que el barbero lo active explícitamente
      soundEnabled: Boolean(raw?.soundEnabled),
    };
  }

  function saveNotificationsPrefs(prefs) {
    saveLocalJson(NOTIFICATIONS_PREFS_KEY, {
      dnd: Boolean(prefs?.dnd),
      soundEnabled: Boolean(prefs?.soundEnabled),
    });
  }

  function getUnreadAlertsCount() {
    const store = loadNotificationsStore();
    return store.items.filter((n) => n && !n.read).length;
  }

  function updateBarberAlertsBadges() {
    const count = barberMode.active ? getUnreadAlertsCount() : 0;
    const text = count > 99 ? "99+" : String(count);
    ["barber-alerts-badge", "barber-alerts-tab-badge", "barber-alerts-group-badge"].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.textContent = text;
      el.hidden = count <= 0;
    });
  }

  function playSoftAlertChime() {
    const prefs = loadNotificationsPrefs();
    if (!prefs.soundEnabled || prefs.dnd || !alertsUserInteracted) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      [1046.5, 1318.5].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now + idx * 0.09);
        gain.gain.setValueAtTime(0.0001, now + idx * 0.09);
        gain.gain.exponentialRampToValueAtTime(0.08, now + idx * 0.09 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.09 + 0.24);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.09);
        osc.stop(now + idx * 0.09 + 0.26);
      });
      setTimeout(() => { try { ctx.close(); } catch (_) {} }, 600);
    } catch (_) {
      // Audio no bloqueante
    }
  }

  function hideBarberAlertToast() {
    clearTimeout(alertsToastTimer);
    alertsToastTimer = null;
    const toast = document.getElementById("barber-alert-toast");
    if (toast) toast.hidden = true;
  }

  function showBarberAlertToast(alertItem, extraCount = 0) {
    const prefs = loadNotificationsPrefs();
    if (!barberMode.active || prefs.dnd || !alertItem) return;
    const toast = document.getElementById("barber-alert-toast");
    const openBtn = document.getElementById("barber-alert-toast-open");
    const closeBtn = document.getElementById("barber-alert-toast-close");
    const titleEl = document.getElementById("barber-alert-toast-title");
    const msgEl = document.getElementById("barber-alert-toast-msg");
    if (!toast) return;

    if (titleEl) titleEl.textContent = `🔔 ${alertItem.title || "Nueva alerta"}`;
    const suffix = extraCount > 0 ? ` (+${extraCount} más)` : "";
    if (msgEl) msgEl.textContent = `${alertItem.message || ""}${suffix}`;
    if (openBtn) {
      openBtn.onclick = () => {
        hideBarberAlertToast();
        ["barber-bookings-list-modal", "barber-reschedule-modal", "waitlist-notify-modal"].forEach((id) => {
          const m = document.getElementById(id);
          if (m) {
            m.hidden = true;
            m.setAttribute("aria-hidden", "true");
          }
        });
        openBarberAdminModal("alerts");
      };
    }
    if (closeBtn) {
      closeBtn.onclick = (e) => {
        e.stopPropagation();
        hideBarberAlertToast();
      };
    }

    toast.hidden = false;
    clearTimeout(alertsToastTimer);
    alertsToastTimer = setTimeout(hideBarberAlertToast, 6500);
  }

  function getAlertTypeMeta(type) {
    switch (type) {
      case "new_booking":
        return { label: "Nueva reserva", icon: "📅" };
      case "payment_pending":
        return { label: "Pago Móvil", icon: "💳" };
      case "slot_freed":
        return { label: "Cupo liberado", icon: "🕳️" };
      case "bono_retouch":
        return { label: "Bono / Retoque", icon: "🎟️" };
      default:
        return { label: "Alerta", icon: "🔔" };
    }
  }

  function formatAlertRelativeTime(isoStr) {
    const ms = isoStr ? Date.parse(isoStr) : NaN;
    if (!Number.isFinite(ms)) return "";
    const diffMin = Math.max(0, Math.floor((Date.now() - ms) / 60000));
    if (diffMin < 1) return "Ahora";
    if (diffMin < 60) return `Hace ${diffMin}m`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `Hace ${diffHr}h`;
    const dt = new Date(ms);
    return dt.toLocaleDateString("es-VE", { day: "2-digit", month: "2-digit" });
  }

  async function pollBarberNotificationsIncremental(forceFull) {
    if (!barberMode.active || !barberMode.pin || document.hidden) return { ok: false, added: 0 };
    if (alertsPollInFlight && !forceFull) {
      return alertsPollInFlight;
    }
    const endpoint = state.config?.bookings?.endpointUrl?.trim();
    if (!endpoint) return { ok: false, added: 0 };

    const runPoll = async () => {
      const store = loadNotificationsStore();
      const sep = endpoint.includes("?") ? "&" : "?";
      let url = `${endpoint}${sep}action=notifications&pin=${encodeURIComponent(barberMode.pin)}&limit=60&t=${Date.now()}`;
      if (!forceFull && store.lastEventId) {
        url += `&lastEventId=${encodeURIComponent(store.lastEventId)}`;
      }
      if (!forceFull && store.lastTimestamp) {
        url += `&since=${encodeURIComponent(store.lastTimestamp)}`;
      }

      try {
        const res = await fetch(url, { redirect: "follow" });
        const data = await res.json();
        if (!data || data.ok !== true || !Array.isArray(data.notifications)) {
          alertsBackendAvailable = false;
          return { ok: false, added: 0 };
        }
        alertsBackendAvailable = true;

        const hadInitializedHistory = store.seenIds.length > 0 || store.items.length > 0 || Boolean(store.lastEventId);
        const seenSet = new Set(store.seenIds);
        const existingMap = new Map(store.items.map((x) => [x.event_id, x]));
        const newlyArrived = [];

        data.notifications.forEach((n) => {
          if (!n || !n.event_id) return;
          const alreadySeen = seenSet.has(n.event_id) || existingMap.has(n.event_id);
          if (!alreadySeen) {
            newlyArrived.push({ ...n, read: Boolean(n.read) });
            seenSet.add(n.event_id);
          }
        });

        if (newlyArrived.length) {
          store.items = [...newlyArrived, ...store.items]
            .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")))
            .slice(0, 200);
        }
        store.seenIds = Array.from(seenSet).slice(-MAX_SEEN_EVENT_IDS);
        if (data.latestEventId) store.lastEventId = data.latestEventId;
        if (data.latestTimestamp) store.lastTimestamp = data.latestTimestamp;
        saveNotificationsStore(store);

        updateBarberAlertsBadges();
        if (typeof alertsRenderHook === "function") alertsRenderHook();

        const unreadNew = newlyArrived.filter((n) => !n.read);
        const newestMs = unreadNew[0]?.createdAt ? Date.parse(unreadNew[0].createdAt) : NaN;
        const isRecentInitial = Number.isFinite(newestMs) && Date.now() - newestMs < 24 * 60 * 60 * 1000;
        const shouldShowBanner = unreadNew.length > 0 && (alertsBootstrapDone || hadInitializedHistory || isRecentInitial);
        if (shouldShowBanner) {
          showBarberAlertToast(unreadNew[0], unreadNew.length - 1);
          playSoftAlertChime();
        }
        alertsBootstrapDone = true;
        return { ok: true, added: newlyArrived.length };
      } catch (err) {
        console.warn("[Alertas] No se pudo consultar Notificaciones_Log:", err);
        return { ok: false, added: 0 };
      }
    };

    const p = runPoll().finally(() => {
      if (alertsPollInFlight === p) alertsPollInFlight = null;
    });
    alertsPollInFlight = p;
    return p;
  }

  function startBarberAlertsPolling() {
    stopBarberAlertsPolling();
    alertsBootstrapDone = false;
    updateBarberAlertsBadges();
    pollBarberNotificationsIncremental(false);
    alertsPollingTimer = setInterval(() => {
      if (!barberMode.active) {
        stopBarberAlertsPolling();
        return;
      }
      pollBarberNotificationsIncremental(false);
    }, NOTIFICATIONS_POLL_MS);
  }

  function stopBarberAlertsPolling() {
    if (alertsPollingTimer) {
      clearInterval(alertsPollingTimer);
      alertsPollingTimer = null;
    }
    alertsBootstrapDone = false;
  }

  async function initBarberAlertsTab(showFb) {
    const listEl = document.getElementById("admin-alerts-list");
    const statusEl = document.getElementById("admin-alerts-status");
    const dndToggle = document.getElementById("alerts-dnd-toggle");
    const soundToggle = document.getElementById("alerts-sound-toggle");
    const refreshBtn = document.getElementById("btn-refresh-alerts");
    const markAllBtn = document.getElementById("btn-mark-all-alerts-read");
    const clearReadBtn = document.getElementById("btn-clear-read-alerts");
    const filterBtns = document.querySelectorAll(".admin-alert-filter");
    if (!listEl) return;

    const endpoint = state.config?.bookings?.endpointUrl?.trim();
    const prefs = loadNotificationsPrefs();
    if (dndToggle) {
      dndToggle.checked = prefs.dnd;
      dndToggle.onchange = () => {
        const next = { ...loadNotificationsPrefs(), dnd: dndToggle.checked };
        saveNotificationsPrefs(next);
        if (next.dnd) hideBarberAlertToast();
        showFb(next.dnd ? "No molestar activado (se mantiene el historial)." : "No molestar desactivado.");
      };
    }
    if (soundToggle) {
      soundToggle.checked = prefs.soundEnabled;
      soundToggle.onchange = () => {
        alertsUserInteracted = true;
        const next = { ...loadNotificationsPrefs(), soundEnabled: soundToggle.checked };
        saveNotificationsPrefs(next);
        if (next.soundEnabled && !next.dnd) playSoftAlertChime();
        showFb(next.soundEnabled ? "Sonido suave activado." : "Alertas silenciadas.");
      };
    }

    let activeFilter = "all";

    const buildAlertWaAction = (n) => {
      const waPhone = formatVeWhatsappPhone(n.clientPhone || "");
      const name = n.clientName || "Cliente";
      if (!waPhone) return null;

      if (n.type === "payment_pending") {
        const ref = n.meta?.paymentRef || "";
        const msg = ref
          ? `¡Hola ${name}! Recibimos tu Pago Móvil en ManuBarbershop (Ref: ${ref}). En breve verificamos el comprobante y te confirmamos. ✅`
          : `¡Hola ${name}! Recibimos tu solicitud en ManuBarbershop${n.day && n.slot ? ` (${n.day} ${n.slot})` : ""}. ¿Nos confirmas el capture/referencia de tu Pago Móvil para validar tu turno? 💳`;
        return { label: "💬 Confirmar Pago Móvil", msg };
      }
      if (n.type === "new_booking") {
        const msg = `¡Hola ${name}! Confirmamos tu cita en ManuBarbershop${n.day && n.slot ? ` para el ${n.day} a las ${n.slot}` : ""}. Por favor llega 5 min antes. ¡Te esperamos! ✂️`;
        return { label: "💬 Recordatorio cita", msg };
      }
      if (n.type === "slot_freed") {
        const msg = `¡Hola ${name}! Liberamos tu turno${n.day && n.slot ? ` del ${n.day} a las ${n.slot}` : ""}. Cuando gustes reagendar puedes escribirme o entrar a https://manubarbershop.vercel.app ✂️`;
        return { label: "💬 Reagendar WA", msg };
      }
      if (n.type === "bono_retouch") {
        const pkg = n.meta?.packageName || "Bono ManuBarbershop";
        const rem = n.meta?.remainingSessions;
        const tot = n.meta?.totalSessions;
        const msg = rem !== undefined && tot !== undefined
          ? `¡Hola ${name}! Actualización de tu ${pkg}: te quedan *${rem} de ${tot}* sesiones disponibles. ¡Gracias por preferir ManuBarbershop! 🎟️`
          : `¡Hola ${name}! Te escribimos de ManuBarbershop para tu próximo retoque o consulta de bono. Agenda en https://manubarbershop.vercel.app ✂️`;
        return { label: "💬 WhatsApp cliente", msg };
      }
      return {
        label: "💬 WhatsApp",
        msg: `¡Hola ${name}! Te escribimos de ManuBarbershop.`,
      };
    };

    const renderAlertsList = () => {
      const store = loadNotificationsStore();
      const filtered = store.items.filter((n) => {
        if (!n) return false;
        if (activeFilter !== "all" && n.type !== activeFilter) return false;
        return true;
      });

      if (statusEl) {
        const unread = store.items.filter((n) => !n.read).length;
        statusEl.textContent = alertsBackendAvailable
          ? `${unread} sin leer · ${store.items.length} en historial`
          : "Publica la nueva versión de google-apps-script.gs para activar Notificaciones_Log en vivo.";
      }

      listEl.innerHTML = "";
      if (!filtered.length) {
        listEl.innerHTML = '<div style="opacity:0.72; font-size:0.84rem;">No hay alertas en esta categoría.</div>';
        return;
      }

      filtered.forEach((n) => {
        const meta = getAlertTypeMeta(n.type);
        const card = document.createElement("div");
        card.className = `alert-card ${n.read ? "is-read" : "is-unread"}`;
        card.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
            <span class="alert-type-pill type-${escapeHtml(n.type)}">${meta.icon} ${escapeHtml(meta.label)}</span>
            <span style="font-size:0.7rem; opacity:0.75;">${escapeHtml(formatAlertRelativeTime(n.createdAt))}</span>
          </div>
          <div style="font-weight:700; font-size:0.84rem; color:#f8fafc;">${escapeHtml(n.title || "Alerta")}</div>
          <div style="font-size:0.78rem; opacity:0.88; line-height:1.38;">${escapeHtml(n.message || "")}</div>
        `;

        const acts = document.createElement("div");
        acts.style.cssText = "display:flex; gap:5px; flex-wrap:wrap;";

        // Capa 3: Botón rápido para Cazaturnos en No show / Cupo liberado
        if (n.type === "slot_freed" && n.day && n.slot) {
          const wlBtn = document.createElement("button");
          wlBtn.type = "button";
          wlBtn.className = "btn btn-primary";
          wlBtn.style.cssText = "padding:4px 8px; font-size:0.72rem;";
          wlBtn.textContent = "📣 Avisar Cazaturnos";
          wlBtn.onclick = () => openWaitlistNotifyModal(n.day, n.slot);
          acts.appendChild(wlBtn);
        }

        // Capa 3: Acción rápida de WhatsApp con mensaje prellenado (sin envío automático)
        const waAction = buildAlertWaAction(n);
        if (waAction) {
          const waPhone = formatVeWhatsappPhone(n.clientPhone || "");
          const waBtn = document.createElement("button");
          waBtn.type = "button";
          waBtn.className = n.type === "slot_freed" ? "btn btn-secondary" : "btn btn-primary";
          waBtn.style.cssText = "padding:4px 8px; font-size:0.72rem;";
          waBtn.textContent = waAction.label;
          waBtn.onclick = () => {
            window.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(waAction.msg)}`, "_blank", "noopener");
          };
          acts.appendChild(waBtn);
        }

        if (!n.read) {
          const readBtn = document.createElement("button");
          readBtn.type = "button";
          readBtn.className = "btn btn-secondary";
          readBtn.style.cssText = "padding:4px 8px; font-size:0.72rem;";
          readBtn.textContent = "Marcar leída";
          readBtn.onclick = () => {
            const st = loadNotificationsStore();
            st.items = st.items.map((x) => (x.event_id === n.event_id ? { ...x, read: true } : x));
            saveNotificationsStore(st);
            updateBarberAlertsBadges();
            renderAlertsList();
            if (endpoint && barberMode.pin) {
              fetch(endpoint, {
                method: "POST",
                headers: { "Content-Type": "text/plain;charset=utf-8" },
                body: JSON.stringify({ action: "mark_notification_read", pin: barberMode.pin, event_id: n.event_id }),
              }).catch(() => {});
            }
          };
          acts.appendChild(readBtn);
        }

        card.appendChild(acts);
        listEl.appendChild(card);
      });
    };

    alertsRenderHook = renderAlertsList;

    filterBtns.forEach((btn) => {
      btn.onclick = () => {
        activeFilter = btn.dataset.filter || "all";
        filterBtns.forEach((b) => {
          const isAct = b === btn;
          b.classList.toggle("btn-primary", isAct);
          b.classList.toggle("btn-secondary", !isAct);
        });
        renderAlertsList();
      };
    });

    if (refreshBtn) {
      refreshBtn.onclick = async () => {
        const res = await pollBarberNotificationsIncremental(false);
        renderAlertsList();
        showFb(res.ok ? (res.added ? `${res.added} alerta(s) nueva(s).` : "Alertas al día.") : "Sin conexión con Notificaciones_Log.");
      };
    }

    if (markAllBtn) {
      markAllBtn.onclick = () => {
        const st = loadNotificationsStore();
        st.items = st.items.map((x) => ({ ...x, read: true }));
        saveNotificationsStore(st);
        updateBarberAlertsBadges();
        renderAlertsList();
        if (endpoint && barberMode.pin) {
          fetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({ action: "mark_notification_read", pin: barberMode.pin, markAll: true }),
          }).catch(() => {});
        }
        showFb("Todas las alertas marcadas como leídas.");
      };
    }

    if (clearReadBtn) {
      clearReadBtn.onclick = () => {
        const st = loadNotificationsStore();
        const readIds = st.items.filter((x) => x.read).map((x) => x.event_id);
        if (!readIds.length) {
          showFb("No hay alertas leídas para limpiar.");
          return;
        }
        st.items = st.items.filter((x) => !x.read);
        saveNotificationsStore(st);
        updateBarberAlertsBadges();
        renderAlertsList();
        if (endpoint && barberMode.pin) {
          fetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({ action: "clear_read_notifications", pin: barberMode.pin, readIds }),
          }).catch(() => {});
        }
        showFb(`${readIds.length} alerta(s) leída(s) eliminada(s).`);
      };
    }

    renderAlertsList();
    pollBarberNotificationsIncremental(false);
  }

  // =========================================================================
  // SISTEMA ADMINISTRATIVO / FINANZAS SEMANALES (Modo Barbero)
  // - Semana estándar Lunes a Domingo (America/Caracas)
  // - Ingresos, Gastos, Ganancia neta, Meta semanal, Gráfico L-D y Export CSV
  // =========================================================================
  const FINANZAS_STORAGE_KEY = "manubarbershop_finanzas_v1";
  const FINANZAS_GOAL_KEY = "manubarbershop_finanzas_goal_v1";

  function inferFinanceOrigin(entry) {
    if (!entry || typeof entry !== "object") return "manual";
    const raw = normalizeText(entry.origin || "");
    if (raw === "auto_capture" || raw === "manual") return raw;
    const ref = String(entry.sourceRef || "").trim();
    const pm = normalizeText(entry.paymentMethod || "");
    if (ref.startsWith("bono:")) return "auto_capture";
    if (ref.startsWith("booking:") && pm === "pago_movil") return "auto_capture";
    return "manual";
  }

  function normalizeFinanceStatus(rawStatus, sourceRef, origin) {
    const s = normalizeText(rawStatus || "confirmed");
    let normalized = "confirmed";
    if (s === "doubtful" || s === "dudoso" || s === "sospechoso" || s === "rechazado" || s === "rejected") {
      normalized = "doubtful";
    } else if (s === "pending" || s === "pendiente" || s === "por_verificar" || s === "por verificar" || s === "sin_confirmar") {
      normalized = "pending";
    }
    const ref = String(sourceRef || "").trim();
    if (ref.startsWith("booking:")) {
      const reviewKey = ref.slice("booking:".length);
      const rev = normalizeText((state.adminPaymentReviews || {})[reviewKey] || "");
      if (rev === "dudoso" || rev === "doubtful") return "doubtful";
    } else if (ref.startsWith("bono:")) {
      const rev = normalizeText((state.adminPaymentReviews || {})[ref] || "");
      if (rev === "dudoso" || rev === "doubtful") return "doubtful";
      const bonoId = ref.slice("bono:".length);
      const matchedBono = (Array.isArray(bonosCache) ? bonosCache : []).find((b) => b && b.id === bonoId);
      if (matchedBono) {
        if (isBonoDoubtful(matchedBono)) return "doubtful";
        if (origin === "auto_capture" && !isBonoVerified(matchedBono)) return "pending";
      }
    }
    return normalized;
  }

  function normalizeFinanceEntry(raw) {
    if (!raw || typeof raw !== "object") return null;
    const origin = inferFinanceOrigin(raw);
    const sourceRef = String(raw.sourceRef || "").trim();
    const status = normalizeFinanceStatus(raw.status, sourceRef, origin);
    return {
      ...raw,
      id: String(raw.id || "").trim(),
      date: String(raw.date || "").trim(),
      kind: normalizeText(raw.kind) === "expense" ? "expense" : "income",
      paymentMethod: normalizeText(raw.paymentMethod || "efectivo_usd"),
      amountUsd: Number(raw.amountUsd) || 0,
      bcvRate: Number(raw.bcvRate) || 0,
      amountBs: Number(raw.amountBs) || 0,
      status,
      sourceRef,
      origin,
    };
  }

  function dedupeAndNormalizeFinanzas(list) {
    const out = [];
    const seenRefs = new Set();
    const seenIds = new Set();
    (Array.isArray(list) ? list : []).forEach((item) => {
      const norm = normalizeFinanceEntry(item);
      if (!norm || !norm.id || !norm.date) return;
      if (norm.sourceRef) {
        if (seenRefs.has(norm.sourceRef)) return;
        seenRefs.add(norm.sourceRef);
      }
      if (seenIds.has(norm.id)) return;
      seenIds.add(norm.id);
      out.push(norm);
    });
    return out;
  }

  let finanzasCache = dedupeAndNormalizeFinanzas(loadLocalJson(FINANZAS_STORAGE_KEY, []));

  function upsertFinanceCacheEntry(rawEntry, silent = false) {
    const norm = normalizeFinanceEntry(rawEntry);
    if (!norm || !norm.id) return null;
    const ref = norm.sourceRef;
    const exists = finanzasCache.some((x) => x && (x.id === norm.id || (ref && x.sourceRef === ref)));
    finanzasCache = dedupeAndNormalizeFinanzas(
      exists
        ? finanzasCache.map((x) => (x && (x.id === norm.id || (ref && x.sourceRef === ref)) ? { ...x, ...norm } : x))
        : [norm, ...finanzasCache]
    );
    saveLocalJson(FINANZAS_STORAGE_KEY, finanzasCache);
    if (!silent && typeof bcvFinanzasRefreshHook === "function") {
      try { bcvFinanzasRefreshHook(); } catch (_) {}
    }
    return norm;
  }

  function removeAutoCaptureFinanceBySourceRef(sourceRef) {
    const ref = String(sourceRef || "").trim();
    if (!ref) return;
    finanzasCache = finanzasCache.filter((x) => !(x && x.sourceRef === ref && inferFinanceOrigin(x) === "auto_capture"));
    saveLocalJson(FINANZAS_STORAGE_KEY, finanzasCache);
    if (typeof bcvFinanzasRefreshHook === "function") {
      try { bcvFinanzasRefreshHook(); } catch (_) {}
    }
  }

  function pushFinanceEntryToServerBg(entryPayload) {
    const endpoint = state.config?.bookings?.endpointUrl?.trim();
    if (!endpoint || !barberMode.active || !barberMode.pin) return;
    fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: "save_finance_entry", pin: barberMode.pin, entry: entryPayload }),
    })
      .then((r) => r.json())
      .then((data) => {
        if (data && data.ok && data.entry) {
          upsertFinanceCacheEntry(data.entry);
        }
      })
      .catch(() => {});
  }

  function syncBonoToFinance(bono, forceDoubtful = false, pushRemote = false) {
    if (!bono || !bono.id) return null;
    const sourceRef = `bono:${bono.id}`;
    const existing = finanzasCache.find((x) => x && x.sourceRef === sourceRef);
    const verified = !forceDoubtful && isBonoVerified(bono);
    const hasAttachment = Boolean(String(bono.captureUrl || "").trim() || String(bono.paymentRef || "").trim());
    const status = forceDoubtful ? "doubtful" : verified ? "confirmed" : "pending";
    if (!existing && status === "pending" && !hasAttachment) {
      return null;
    }
    const usd = Number(bono.priceUsd) || (existing ? Number(existing.amountUsd) || 0 : 0);
    if (usd <= 0 && !existing) return null;
    const rate = getEffectiveBcvRate() || (existing ? Number(existing.bcvRate) || 0 : 0);
    const amountBs = convertUsdToBs(usd, rate) || 0;
    const dateVal = existing?.date || String(bono.createdAt || "").slice(0, 10) || getCaracasNowInfo().dateStr;
    const payload = {
      id: existing?.id || `fin-bono-${bono.id}`,
      date: dateVal,
      weekKey: getIsoWeekKeyClient(dateVal),
      kind: "income",
      category: "bono",
      description: `Bono: ${bono.packageName || "Prepago"} (${bono.totalSessions || 1} ses.)`,
      clientName: bono.clientName || "",
      clientPhone: bono.phone || "",
      paymentMethod: "pago_movil",
      amountUsd: Number(usd.toFixed(2)),
      bcvRate: rate,
      amountBs,
      status,
      origin: "auto_capture",
      sourceRef,
      createdAt: existing?.createdAt || bono.createdAt || new Date().toISOString(),
    };
    const saved = upsertFinanceCacheEntry(payload, !pushRemote);
    if (pushRemote && saved) pushFinanceEntryToServerBg(saved);
    return saved;
  }

  function syncBookingReviewToFinance(booking, reviewStatus, pushRemote = false) {
    if (!booking || !booking.day || !booking.slot) return null;
    const sourceRef = `booking:${booking.day}|${booking.slot}`;
    const existing = finanzasCache.find((x) => x && x.sourceRef === sourceRef);
    const isDoubtful = normalizeText(reviewStatus) === "dudoso" || normalizeText(reviewStatus) === "doubtful";
    const status = isDoubtful ? "doubtful" : "confirmed";
    const usd = existing && Number(existing.amountUsd) > 0 ? Number(existing.amountUsd) : (Number(booking.amountUsd) || 5);
    const rate = existing && Number(existing.bcvRate) > 0 ? Number(existing.bcvRate) : (getEffectiveBcvRate() || 0);
    const amountBs = existing && Number(existing.amountBs) > 0 ? Number(existing.amountBs) : (convertUsdToBs(usd, rate) || 0);
    const payload = {
      id: existing?.id || `fin-cita-${booking.day}-${String(booking.slot).replace(/[^0-9]/g, "")}`,
      date: booking.day,
      weekKey: getIsoWeekKeyClient(booking.day),
      kind: "income",
      category: existing?.category || booking.serviceId || "corte-clasico",
      description: existing?.description || booking.description || `Cita Pago Móvil (${booking.slot})`,
      clientName: booking.clientName || existing?.clientName || "",
      clientPhone: booking.clientPhone || existing?.clientPhone || "",
      paymentMethod: existing?.paymentMethod || "pago_movil",
      amountUsd: Number(usd.toFixed(2)),
      bcvRate: rate,
      amountBs,
      status,
      origin: existing ? inferFinanceOrigin(existing) : "auto_capture",
      sourceRef,
      createdAt: existing?.createdAt || new Date().toISOString(),
    };
    const saved = upsertFinanceCacheEntry(payload, !pushRemote);
    if (pushRemote && saved) pushFinanceEntryToServerBg(saved);
    return saved;
  }

  const INCOME_CATEGORIES = [
    { id: "corte-clasico", label: "Corte Clásico" },
    { id: "corte-barba", label: "Corte + Barba" },
    { id: "perfilado-barba", label: "Perfilado de Barba" },
    { id: "extra", label: "Extra / Combo" },
    { id: "bono", label: "Bono prepago" },
    { id: "walkin", label: "Sin reserva (walk-in)" },
    { id: "otro_ingreso", label: "Otro ingreso" },
  ];
  const EXPENSE_CATEGORIES = [
    { id: "insumo", label: "Cuchillas / Insumos" },
    { id: "producto", label: "Productos / Higiene" },
    { id: "transporte", label: "Transporte / Domicilio" },
    { id: "servicios", label: "Luz / Internet / Local" },
    { id: "equipos", label: "Herramientas / Mant." },
    { id: "otro_gasto", label: "Otro gasto" },
  ];
  const PAYMENT_METHOD_LABELS = {
    pago_movil: "Pago Móvil",
    efectivo_usd: "Efectivo $",
    efectivo_bs: "Efectivo Bs.",
    transferencia: "Transferencia",
    bono: "Bono",
  };

  function getCategoryLabel(catId) {
    const all = [...INCOME_CATEGORIES, ...EXPENSE_CATEGORIES];
    const hit = all.find((c) => c.id === catId);
    return hit ? hit.label : (catId || "Otro");
  }

  function parseUtcNoon(dateStr) {
    const m = String(dateStr || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0));
  }

  function formatUtcDateStr(dt) {
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
    const d = String(dt.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function shiftDateStr(dateStr, deltaDays) {
    const dt = parseUtcNoon(dateStr);
    if (!dt) return dateStr;
    dt.setUTCDate(dt.getUTCDate() + deltaDays);
    return formatUtcDateStr(dt);
  }

  function getMondayOfWeekStr(dateStr) {
    const dt = parseUtcNoon(dateStr) || parseUtcNoon(getCaracasNowInfo().dateStr);
    const dow = dt.getUTCDay(); // 0=Dom, 1=Lun ... 6=Sab
    const diffToMonday = dow === 0 ? -6 : 1 - dow;
    dt.setUTCDate(dt.getUTCDate() + diffToMonday);
    return formatUtcDateStr(dt);
  }

  function formatShortDayMonth(dateStr) {
    const m = String(dateStr || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return dateStr || "";
    const months = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
    return `${Number(m[3])} ${months[Number(m[2]) - 1]}`;
  }

  function getIsoWeekKeyClient(dateStr) {
    const dt = parseUtcNoon(dateStr);
    if (!dt) return "";
    const dayNum = dt.getUTCDay() || 7;
    dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1, 12, 0, 0));
    const weekNo = Math.ceil((((dt - yearStart) / 86400000) + 1) / 7);
    return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
  }

  async function fetchAllFinanzasForBarber() {
    const endpoint = state.config?.bookings?.endpointUrl?.trim();
    if (endpoint && barberMode.active && barberMode.pin) {
      try {
        const sep = endpoint.includes("?") ? "&" : "?";
        const res = await fetch(`${endpoint}${sep}action=finanzas_all&pin=${encodeURIComponent(barberMode.pin)}&t=${Date.now()}`, { redirect: "follow" });
        const data = await res.json();
        if (data && Number(data.bcvRate) > 0) {
          applyRemoteBcvRate(data.bcvRate, data.bcvRateUpdatedAt);
        }
        if (data && data.ok && Array.isArray(data.entries)) {
          finanzasCache = dedupeAndNormalizeFinanzas(data.entries);
          saveLocalJson(FINANZAS_STORAGE_KEY, finanzasCache);
          if (Number(data.weeklyGoalUsd) > 0) {
            saveLocalJson(FINANZAS_GOAL_KEY, Number(data.weeklyGoalUsd));
          }
          return { ok: true, entries: finanzasCache, weeklyGoalUsd: Number(data.weeklyGoalUsd) || Number(loadLocalJson(FINANZAS_GOAL_KEY, 100)) };
        }
      } catch (err) {
        console.warn("[Finanzas] Usando respaldo local:", err);
      }
    }
    finanzasCache = dedupeAndNormalizeFinanzas(loadLocalJson(FINANZAS_STORAGE_KEY, []));
    return { ok: false, entries: finanzasCache, weeklyGoalUsd: Number(loadLocalJson(FINANZAS_GOAL_KEY, 100)) || 100 };
  }

  function csvEscapeCell(val) {
    const s = String(val ?? "");
    return `"${s.replace(/"/g, '""')}"`;
  }

  async function initBarberFinanzasTab(showFb, prefill) {
    const prevBtn = document.getElementById("btn-fin-prev-week");
    const nextBtn = document.getElementById("btn-fin-next-week");
    const todayBtn = document.getElementById("btn-fin-this-week");
    const refreshBtn = document.getElementById("btn-refresh-finanzas");
    const weekLabelEl = document.getElementById("fin-week-label");

    const kpiIncEl = document.getElementById("fin-kpi-income");
    const kpiIncBsEl = document.getElementById("fin-kpi-income-bs");
    const kpiExpEl = document.getElementById("fin-kpi-expense");
    const kpiExpBsEl = document.getElementById("fin-kpi-expense-bs");
    const kpiNetEl = document.getElementById("fin-kpi-net");
    const kpiCompareEl = document.getElementById("fin-kpi-compare");
    const kpiCountEl = document.getElementById("fin-kpi-count");
    const kpiAvgEl = document.getElementById("fin-kpi-avg");
    const pendingBannerEl = document.getElementById("fin-pending-banner");

    const goalInp = document.getElementById("fin-goal-input");
    const saveGoalBtn = document.getElementById("btn-save-fin-goal");
    const goalFillEl = document.getElementById("fin-goal-bar-fill");
    const goalTextEl = document.getElementById("fin-goal-text");

    const dailyChartEl = document.getElementById("fin-daily-chart");
    const methodsEl = document.getElementById("fin-methods-breakdown");
    const categoriesEl = document.getElementById("fin-categories-breakdown");
    const entriesListEl = document.getElementById("fin-week-entries-list");
    const historyEl = document.getElementById("fin-history-table");

    const idInp = document.getElementById("fin-entry-id");
    const refInp = document.getElementById("fin-entry-sourceref");
    const originInp = document.getElementById("fin-entry-origin");
    const kindSel = document.getElementById("fin-entry-kind");
    const catSel = document.getElementById("fin-entry-category");
    const dateInp = document.getElementById("fin-entry-date");
    const amountInp = document.getElementById("fin-entry-amount");
    const methodSel = document.getElementById("fin-entry-method");
    const bsPreviewEl = document.getElementById("fin-entry-bs-preview");
    const descInp = document.getElementById("fin-entry-desc");
    const clientInp = document.getElementById("fin-entry-client");
    const phoneInp = document.getElementById("fin-entry-phone");
    const statusSel = document.getElementById("fin-entry-status");
    const saveEntryBtn = document.getElementById("btn-save-fin-entry");
    const clearEntryBtn = document.getElementById("btn-clear-fin-entry");

    const copyReportBtn = document.getElementById("btn-copy-fin-report");
    const exportCsvBtn = document.getElementById("btn-export-fin-csv");

    if (!weekLabelEl || !dailyChartEl || !entriesListEl) return;

    const endpoint = state.config?.bookings?.endpointUrl?.trim();
    const todayStr = getCaracasNowInfo().dateStr;
    let selectedMonday = getMondayOfWeekStr(todayStr);
    let weeklyGoalUsd = Number(loadLocalJson(FINANZAS_GOAL_KEY, 100)) || 100;
    if (goalInp) goalInp.value = String(weeklyGoalUsd);

    const populateCategories = (kind, preferredVal) => {
      if (!catSel) return;
      const list = kind === "expense" ? EXPENSE_CATEGORIES : INCOME_CATEGORIES;
      catSel.innerHTML = list.map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.label)}</option>`).join("");
      if (preferredVal && list.some((c) => c.id === preferredVal)) {
        catSel.value = preferredVal;
      }
    };

    const updateBsPreview = () => {
      if (!bsPreviewEl) return;
      const usd = Number(amountInp?.value || 0);
      const rate = getEffectiveBcvRate();
      const bsText = formatBs(usd);
      bsPreviewEl.textContent = bsText
        ? `Monto BCV: ${bsText}${rate ? ` (Tasa: ${rate.toFixed(2)})` : ""}`
        : "Monto BCV: —";
    };

    const clearForm = () => {
      if (idInp) idInp.value = "";
      if (refInp) refInp.value = "";
      if (originInp) originInp.value = "manual";
      if (kindSel) kindSel.value = "income";
      populateCategories("income");
      if (dateInp) dateInp.value = todayStr;
      if (amountInp) amountInp.value = "";
      if (methodSel) methodSel.value = "pago_movil";
      if (descInp) descInp.value = "";
      if (clientInp) clientInp.value = "";
      if (phoneInp) phoneInp.value = "";
      if (statusSel) statusSel.value = "confirmed";
      if (saveEntryBtn) saveEntryBtn.textContent = "Guardar movimiento";
      updateBsPreview();
    };

    if (kindSel) kindSel.onchange = () => populateCategories(kindSel.value);
    if (amountInp) amountInp.oninput = updateBsPreview;
    if (clearEntryBtn) clearEntryBtn.onclick = clearForm;
    clearForm();

    // Prefill si viene desde botón "💰 Cobrar" en Citas agendadas
    if (prefill && prefill.sourceRef && String(prefill.sourceRef).startsWith("booking:")) {
      if (refInp) refInp.value = prefill.sourceRef;
      if (originInp) originInp.value = prefill.origin || "manual";
      if (kindSel) kindSel.value = prefill.kind || "income";
      populateCategories(prefill.kind || "income", prefill.category);
      if (dateInp) dateInp.value = prefill.date || todayStr;
      if (amountInp) amountInp.value = String(prefill.amountUsd ?? "");
      if (methodSel) methodSel.value = prefill.paymentMethod || "pago_movil";
      if (descInp) descInp.value = prefill.description || "";
      if (clientInp) clientInp.value = prefill.clientName || "";
      if (phoneInp) phoneInp.value = prefill.clientPhone || "";
      if (statusSel) statusSel.value = prefill.status || "confirmed";
      selectedMonday = getMondayOfWeekStr(prefill.date || todayStr);
      updateBsPreview();
      const fAcc = document.getElementById("admin-fin-form-accordion");
      if (fAcc) fAcc.open = true;
    }

    const computeWeekStats = (mondayStr) => {
      const sundayStr = shiftDateStr(mondayStr, 6);
      const entries = dedupeAndNormalizeFinanzas(finanzasCache).filter(
        (e) => e && e.date >= mondayStr && e.date <= sundayStr
      );
      let incomeUsd = 0, incomeBs = 0, expenseUsd = 0, expenseBs = 0, count = 0;
      let pendingUsd = 0, pendingCount = 0, doubtfulUsd = 0, doubtfulCount = 0;
      const byDay = [0, 0, 0, 0, 0, 0, 0];
      const byMethod = {};
      const byCat = {};

      entries.forEach((e) => {
        const usd = Number(e.amountUsd) || 0;
        const bs = Number(e.amountBs) > 0
          ? Number(e.amountBs)
          : (convertUsdToBs(usd, e.bcvRate) || 0);
        const effStatus = normalizeFinanceStatus(e.status, e.sourceRef, inferFinanceOrigin(e));
        if (effStatus === "doubtful") {
          if (e.kind === "income") {
            doubtfulUsd += usd;
            doubtfulCount += 1;
          }
          return;
        }
        if (effStatus === "pending") {
          if (e.kind === "income") {
            pendingUsd += usd;
            pendingCount += 1;
          }
          return;
        }
        if (e.kind === "income") {
          incomeUsd += usd;
          incomeBs += bs;
          count += 1;
          const dt = parseUtcNoon(e.date);
          if (dt) {
            const idx = dt.getUTCDay() === 0 ? 6 : dt.getUTCDay() - 1;
            byDay[idx] += usd;
          }
          byMethod[e.paymentMethod || "otro"] = (byMethod[e.paymentMethod || "otro"] || 0) + usd;
          byCat[e.category || "otro_ingreso"] = (byCat[e.category || "otro_ingreso"] || 0) + usd;
        } else if (e.kind === "expense") {
          expenseUsd += usd;
          expenseBs += bs;
        }
      });

      const netUsd = incomeUsd - expenseUsd;
      const avgUsd = count > 0 ? incomeUsd / count : 0;
      return {
        mondayStr, sundayStr, entries,
        incomeUsd, incomeBs, expenseUsd, expenseBs, netUsd, count, avgUsd,
        pendingUsd, pendingCount, doubtfulUsd, doubtfulCount,
        byDay, byMethod, byCat,
      };
    };

    const renderBreakdown = (container, mapObj, labelFn, cls) => {
      if (!container) return;
      const rows = Object.entries(mapObj).sort((a, b) => b[1] - a[1]);
      if (!rows.length) {
        container.innerHTML = '<div style="font-size:0.72rem; opacity:0.65;">Sin ingresos confirmados esta semana.</div>';
        return;
      }
      const maxVal = Math.max(...rows.map((r) => r[1]), 1);
      container.innerHTML = rows
        .map(([k, val]) => {
          const pct = Math.max(4, Math.round((val / maxVal) * 100));
          return `
            <div class="fin-breakdown-row">
              <span style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(labelFn(k))}</span>
              <div class="fin-breakdown-bar-wrap"><div class="fin-breakdown-bar ${cls || ""}" style="width:${pct}%;"></div></div>
              <strong style="text-align:right;">$${val.toFixed(2)}</strong>
            </div>
          `;
        })
        .join("");
    };

    const fmtBsRaw = (bs) => formatBsAmount(Number(bs || 0)) || "Bs. 0,00";

    let latestWeekStats = null;

    const renderFinanzas = () => {
      const stats = computeWeekStats(selectedMonday);
      latestWeekStats = stats;
      const prevStats = computeWeekStats(shiftDateStr(selectedMonday, -7));

      if (weekLabelEl) {
        const isCurrent = selectedMonday === getMondayOfWeekStr(todayStr);
        weekLabelEl.textContent = `${isCurrent ? "Esta semana · " : ""}${formatShortDayMonth(stats.mondayStr)} – ${formatShortDayMonth(stats.sundayStr)}`;
      }
      if (kpiIncEl) kpiIncEl.textContent = `$${stats.incomeUsd.toFixed(2)}`;
      if (kpiIncBsEl) kpiIncBsEl.textContent = fmtBsRaw(stats.incomeBs);
      if (kpiExpEl) kpiExpEl.textContent = `$${stats.expenseUsd.toFixed(2)}`;
      if (kpiExpBsEl) kpiExpBsEl.textContent = fmtBsRaw(stats.expenseBs);
      if (kpiNetEl) {
        kpiNetEl.textContent = `${stats.netUsd < 0 ? "-" : ""}$${Math.abs(stats.netUsd).toFixed(2)}`;
        kpiNetEl.style.color = stats.netUsd >= 0 ? "#86efac" : "#fca5a5";
      }
      if (kpiCompareEl) {
        if (prevStats.incomeUsd > 0) {
          const pct = Math.round(((stats.incomeUsd - prevStats.incomeUsd) / prevStats.incomeUsd) * 100);
          kpiCompareEl.textContent = `${pct >= 0 ? "+" : ""}${pct}% vs sem. pasada`;
          kpiCompareEl.style.color = pct >= 0 ? "#86efac" : "#fca5a5";
        } else {
          const diff = stats.incomeUsd - prevStats.incomeUsd;
          kpiCompareEl.textContent = diff > 0 ? `+$${diff.toFixed(2)} vs sem. pasada` : "Sin base sem. pasada";
          kpiCompareEl.style.color = "#94a3b8";
        }
      }
      if (kpiCountEl) kpiCountEl.textContent = String(stats.count);
      if (kpiAvgEl) kpiAvgEl.textContent = `Prom. $${stats.avgUsd.toFixed(2)}`;

      if (pendingBannerEl) {
        const parts = [];
        if (stats.pendingCount > 0) parts.push(`${stats.pendingCount} pendiente(s): $${stats.pendingUsd.toFixed(2)}`);
        if (stats.doubtfulCount > 0) parts.push(`${stats.doubtfulCount} dudoso(s): $${stats.doubtfulUsd.toFixed(2)}`);
        if (parts.length) {
          pendingBannerEl.textContent = `⏳ No sumado como ingreso real → ${parts.join(" · ")}`;
          pendingBannerEl.hidden = false;
        } else {
          pendingBannerEl.hidden = true;
        }
      }

      if (goalFillEl && goalTextEl) {
        const pct = weeklyGoalUsd > 0 ? Math.min(100, Math.round((stats.incomeUsd / weeklyGoalUsd) * 100)) : 0;
        goalFillEl.style.width = `${pct}%`;
        goalTextEl.textContent = weeklyGoalUsd > 0
          ? `$${stats.incomeUsd.toFixed(2)} de $${weeklyGoalUsd.toFixed(2)} (${pct}%)${stats.incomeUsd >= weeklyGoalUsd ? " · 🎉 ¡Meta cumplida!" : ""}`
          : "Define una meta semanal en USD";
      }

      if (dailyChartEl) {
        const dayNames = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
        const maxDay = Math.max(...stats.byDay, 1);
        dailyChartEl.innerHTML = stats.byDay
          .map((val, idx) => {
            const hPct = val > 0 ? Math.max(8, Math.round((val / maxDay) * 100)) : 4;
            return `
              <div class="fin-day-col">
                <span class="fin-day-val">${val > 0 ? `$${Math.round(val)}` : ""}</span>
                <div class="fin-day-bar-wrap">
                  <div class="fin-day-bar ${val <= 0 ? "is-zero" : ""}" style="height:${hPct}%;"></div>
                </div>
                <span class="fin-day-lbl">${dayNames[idx]}</span>
              </div>
            `;
          })
          .join("");
      }

      renderBreakdown(methodsEl, stats.byMethod, (m) => PAYMENT_METHOD_LABELS[m] || m, "");
      renderBreakdown(categoriesEl, stats.byCat, getCategoryLabel, "is-cat");

      // Lista de movimientos de la semana
      entriesListEl.innerHTML = "";
      if (!stats.entries.length) {
        entriesListEl.innerHTML = '<div style="opacity:0.68; font-size:0.78rem;">No hay movimientos registrados esta semana.</div>';
      } else {
        stats.entries.forEach((e) => {
          const effStatus = normalizeFinanceStatus(e.status, e.sourceRef, inferFinanceOrigin(e));
          const originType = inferFinanceOrigin(e);
          const originPill = originType === "auto_capture"
            ? '<span class="fin-origin-pill is-auto">⚡ Automático · Capture</span>'
            : '<span class="fin-origin-pill is-manual">✍️ Manual</span>';
          const card = document.createElement("div");
          card.className = `fin-entry-card ${e.kind === "expense" ? "is-expense" : ""} ${effStatus === "doubtful" ? "is-doubtful" : ""}`;
          const sign = e.kind === "expense" ? "-" : "+";
          const color = effStatus === "doubtful" ? "#fde68a" : (effStatus === "pending" ? "#93c5fd" : (e.kind === "expense" ? "#fca5a5" : "#86efac"));
          const statusLabel = effStatus === "doubtful" ? " · Dudoso (no suma)" : (effStatus === "pending" ? " · Pendiente (no suma)" : "");
          const bsDisplay = Number(e.amountBs) > 0 ? fmtBsRaw(e.amountBs) : formatBs(e.amountUsd || 0);
          card.innerHTML = `
            <div style="display:flex; justify-content:space-between; gap:6px; align-items:center;">
              <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap; min-width:0;">
                <strong>${escapeHtml(getCategoryLabel(e.category))}${e.clientName ? ` · ${escapeHtml(e.clientName)}` : ""}</strong>
                ${originPill}
              </div>
              <strong style="color:${color}; white-space:nowrap;">${sign}$${Number(e.amountUsd || 0).toFixed(2)}</strong>
            </div>
            <div style="font-size:0.7rem; opacity:0.8;">${escapeHtml(e.date)} · ${escapeHtml(PAYMENT_METHOD_LABELS[e.paymentMethod] || e.paymentMethod)}${bsDisplay ? ` · ${escapeHtml(bsDisplay)}` : ""}${statusLabel}${e.description ? ` · ${escapeHtml(e.description)}` : ""}</div>
          `;
          const acts = document.createElement("div");
          acts.style.cssText = "display:flex; gap:5px;";
          const editBtn = document.createElement("button");
          editBtn.type = "button";
          editBtn.className = "btn btn-secondary";
          editBtn.style.cssText = "padding:3px 7px; font-size:0.7rem;";
          editBtn.textContent = "Editar";
          editBtn.onclick = () => {
            if (idInp) idInp.value = e.id || "";
            if (refInp) refInp.value = e.sourceRef || "";
            if (originInp) originInp.value = originType;
            if (kindSel) kindSel.value = e.kind || "income";
            populateCategories(e.kind || "income", e.category);
            if (dateInp) dateInp.value = e.date || todayStr;
            if (amountInp) amountInp.value = String(e.amountUsd ?? 0);
            if (methodSel) methodSel.value = e.paymentMethod || "pago_movil";
            if (descInp) descInp.value = e.description || "";
            if (clientInp) clientInp.value = e.clientName || "";
            if (phoneInp) phoneInp.value = e.clientPhone || "";
            if (statusSel) statusSel.value = effStatus;
            if (saveEntryBtn) saveEntryBtn.textContent = "Actualizar movimiento";
            updateBsPreview();
            const fAcc = document.getElementById("admin-fin-form-accordion");
            if (fAcc) {
              fAcc.open = true;
              fAcc.scrollIntoView({ behavior: "smooth", block: "nearest" });
            }
          };
          const delBtn = document.createElement("button");
          delBtn.type = "button";
          delBtn.className = "btn btn-secondary";
          delBtn.style.cssText = "padding:3px 7px; font-size:0.7rem; color:#fecaca; border-color:rgba(239,68,68,0.45);";
          delBtn.textContent = "Borrar";
          delBtn.onclick = async () => {
            if (!confirm("¿Eliminar este movimiento financiero?")) return;
            if (endpoint) {
              try {
                await fetch(endpoint, {
                  method: "POST",
                  headers: { "Content-Type": "text/plain;charset=utf-8" },
                  body: JSON.stringify({ action: "delete_finance_entry", pin: barberMode.pin, id: e.id }),
                });
              } catch (_) {}
            }
            finanzasCache = finanzasCache.filter((x) => x.id !== e.id);
            saveLocalJson(FINANZAS_STORAGE_KEY, finanzasCache);
            renderFinanzas();
            showFb("Movimiento eliminado.");
          };
          acts.appendChild(editBtn);
          acts.appendChild(delBtn);
          card.appendChild(acts);
          entriesListEl.appendChild(card);
        });
      }

      // Historial últimas 8 semanas
      if (historyEl) {
        const curMon = getMondayOfWeekStr(todayStr);
        const rowsHtml = ['<div class="fin-history-row is-header"><span>Semana</span><span style="text-align:right;">Ingr.</span><span style="text-align:right;">Gasto</span><span style="text-align:right;">Neto</span></div>'];
        for (let w = 0; w < 8; w++) {
          const mon = shiftDateStr(curMon, -7 * w);
          const ws = computeWeekStats(mon);
          const cls = mon === selectedMonday ? "is-current" : "";
          rowsHtml.push(`
            <div class="fin-history-row ${cls}" data-week-mon="${mon}" style="cursor:pointer;">
              <span>${escapeHtml(formatShortDayMonth(ws.mondayStr))}–${escapeHtml(formatShortDayMonth(ws.sundayStr))}</span>
              <span style="text-align:right; color:#86efac;">$${ws.incomeUsd.toFixed(0)}</span>
              <span style="text-align:right; color:#fca5a5;">$${ws.expenseUsd.toFixed(0)}</span>
              <strong style="text-align:right;">$${ws.netUsd.toFixed(0)}</strong>
            </div>
          `);
        }
        historyEl.innerHTML = rowsHtml.join("");
        historyEl.querySelectorAll("[data-week-mon]").forEach((rowEl) => {
          rowEl.onclick = () => {
            selectedMonday = rowEl.getAttribute("data-week-mon") || curMon;
            renderFinanzas();
          };
        });
      }
    };

    if (prevBtn) prevBtn.onclick = () => { selectedMonday = shiftDateStr(selectedMonday, -7); renderFinanzas(); };
    if (nextBtn) nextBtn.onclick = () => { selectedMonday = shiftDateStr(selectedMonday, 7); renderFinanzas(); };
    if (todayBtn) todayBtn.onclick = () => { selectedMonday = getMondayOfWeekStr(todayStr); renderFinanzas(); };
    if (refreshBtn) {
      refreshBtn.onclick = async () => {
        const res = await fetchAllFinanzasForBarber();
        weeklyGoalUsd = res.weeklyGoalUsd || weeklyGoalUsd;
        if (goalInp) goalInp.value = String(weeklyGoalUsd);
        renderFinanzas();
        showFb(res.ok ? "Finanzas actualizadas." : "Mostrando respaldo local de Finanzas.");
      };
    }

    if (saveGoalBtn) {
      saveGoalBtn.onclick = async () => {
        const nextGoal = Math.max(0, Number(goalInp?.value || 0));
        weeklyGoalUsd = nextGoal;
        saveLocalJson(FINANZAS_GOAL_KEY, nextGoal);
        renderFinanzas();
        if (endpoint) {
          try {
            const res = await fetch(endpoint, {
              method: "POST",
              headers: { "Content-Type": "text/plain;charset=utf-8" },
              body: JSON.stringify({ action: "save_finance_goal", pin: barberMode.pin, weeklyGoalUsd: nextGoal }),
            });
            const data = await res.json();
            showFb((data && data.message) || "Meta semanal guardada.");
            return;
          } catch (_) {}
        }
        showFb("Meta semanal guardada localmente.");
      };
    }

    if (saveEntryBtn) {
      saveEntryBtn.onclick = async () => {
        const amountUsd = Number(amountInp?.value);
        if (!Number.isFinite(amountUsd) || amountUsd < 0) {
          showFb("Ingresa un monto USD válido.");
          return;
        }
        const dateVal = (dateInp?.value || todayStr).trim();
        const rate = getEffectiveBcvRate() || 0;
        const sourceRefVal = (refInp?.value || "").trim();
        const entryStatus = statusSel?.value || "confirmed";
        const entryPayload = {
          id: (idInp?.value || "").trim() || `fin-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          date: dateVal,
          weekKey: getIsoWeekKeyClient(dateVal),
          kind: kindSel?.value === "expense" ? "expense" : "income",
          category: catSel?.value || "otro_ingreso",
          description: (descInp?.value || "").trim(),
          clientName: (clientInp?.value || "").trim(),
          clientPhone: (phoneInp?.value || "").trim(),
          paymentMethod: methodSel?.value || "pago_movil",
          amountUsd: Number(amountUsd.toFixed(2)),
          bcvRate: rate,
          amountBs: convertUsdToBs(amountUsd, rate) || 0,
          status: entryStatus,
          origin: (originInp?.value || "").trim() || "manual",
          sourceRef: sourceRefVal,
          createdAt: new Date().toISOString(),
        };

        const syncLinkedSourceStatus = () => {
          if (!sourceRefVal) return;
          if (sourceRefVal.startsWith("booking:")) {
            const reviewKey = sourceRefVal.slice("booking:".length);
            const mappedStatus = entryStatus === "doubtful"
              ? "dudoso"
              : (entryStatus === "confirmed" ? "aprobado" : "pendiente");
            const nextReviews = Object.assign({}, state.adminPaymentReviews || {});
            if (mappedStatus === "pendiente") {
              delete nextReviews[reviewKey];
            } else {
              nextReviews[reviewKey] = mappedStatus;
            }
            state.adminPaymentReviews = nextReviews;
            if (endpoint && barberMode.pin) {
              fetch(endpoint, {
                method: "POST",
                headers: { "Content-Type": "text/plain;charset=utf-8" },
                body: JSON.stringify({
                  action: "set_booking_payment_review",
                  pin: barberMode.pin,
                  reviewKey,
                  status: mappedStatus,
                  phone: entryPayload.clientPhone,
                  clientName: entryPayload.clientName,
                  serviceId: entryPayload.category,
                  description: entryPayload.description,
                  amountUsd: entryPayload.amountUsd,
                  bcvRate: entryPayload.bcvRate,
                  amountBs: entryPayload.amountBs,
                }),
              }).catch(() => {});
            }
          } else if (sourceRefVal.startsWith("bono:")) {
            const bonoId = sourceRefVal.slice("bono:".length);
            const nextReviews = Object.assign({}, state.adminPaymentReviews || {});
            if (entryStatus === "doubtful") {
              nextReviews[sourceRefVal] = "dudoso";
            } else {
              delete nextReviews[sourceRefVal];
            }
            state.adminPaymentReviews = nextReviews;
            bonosCache = bonosCache.map((b) =>
              b && b.id === bonoId
                ? {
                    ...b,
                    Capture_Verificado: entryStatus === "confirmed" ? "SI" : "NO",
                    status: entryStatus === "doubtful" ? "doubtful" : (entryStatus === "confirmed" ? (b.remainingSessions <= 0 ? "exhausted" : "active") : "pending_verification"),
                  }
                : b
            );
            saveLocalJson(BONOS_STORAGE_KEY, bonosCache);
            if (endpoint && barberMode.pin) {
              fetch(endpoint, {
                method: "POST",
                headers: { "Content-Type": "text/plain;charset=utf-8" },
                body: JSON.stringify({
                  action: "verify_bono_payment",
                  pin: barberMode.pin,
                  id: bonoId,
                  verified: entryStatus === "confirmed",
                  doubtful: entryStatus === "doubtful",
                  status: entryStatus === "doubtful" ? "dudoso" : (entryStatus === "confirmed" ? "aprobado" : "pendiente"),
                  bcvRate: entryPayload.bcvRate,
                  amountBs: entryPayload.amountBs,
                }),
              }).catch(() => {});
            }
          }
        };

        saveEntryBtn.disabled = true;
        saveEntryBtn.textContent = "Guardando...";
        try {
          if (endpoint) {
            try {
              const res = await fetch(endpoint, {
                method: "POST",
                headers: { "Content-Type": "text/plain;charset=utf-8" },
                body: JSON.stringify({ action: "save_finance_entry", pin: barberMode.pin, entry: entryPayload }),
              });
              const data = await res.json();
              if (data && data.ok && data.entry) {
                syncLinkedSourceStatus();
                const saved = upsertFinanceCacheEntry(data.entry);
                selectedMonday = getMondayOfWeekStr(saved?.date || dateVal);
                clearForm();
                renderFinanzas();
                showFb(data.message || "Movimiento guardado en Finanzas_Log.");
                return;
              }
            } catch (_) {}
          }
          syncLinkedSourceStatus();
          upsertFinanceCacheEntry(entryPayload);
          selectedMonday = getMondayOfWeekStr(dateVal);
          clearForm();
          renderFinanzas();
          showFb("Movimiento guardado localmente (sin conexión).");
        } finally {
          saveEntryBtn.disabled = false;
          if (!idInp?.value) saveEntryBtn.textContent = "Guardar movimiento";
        }
      };
    }

    if (copyReportBtn) {
      copyReportBtn.onclick = async () => {
        const s = latestWeekStats || computeWeekStats(selectedMonday);
        const methodsTxt = Object.entries(s.byMethod)
          .sort((a, b) => b[1] - a[1])
          .map(([m, v]) => `• ${PAYMENT_METHOD_LABELS[m] || m}: $${v.toFixed(2)}`)
          .join("\n");
        const report = [
          `💈 *Cierre Semanal ManuBarbershop*`,
          `Semana: ${s.mondayStr} al ${s.sundayStr}`,
          `• Ingresos confirmados: $${s.incomeUsd.toFixed(2)} USD (${fmtBsRaw(s.incomeBs)})`,
          `• Gastos: $${s.expenseUsd.toFixed(2)} USD`,
          `• Ganancia neta: $${s.netUsd.toFixed(2)} USD`,
          `• Servicios: ${s.count} (Ticket prom.: $${s.avgUsd.toFixed(2)})`,
          ...(methodsTxt ? ["\nMétodos de pago:", methodsTxt] : []),
          ...(s.pendingCount || s.doubtfulCount ? [`\n⏳ No contado: ${s.pendingCount} pendiente(s), ${s.doubtfulCount} dudoso(s)`] : []),
        ].join("\n");
        const ok = await copyTextWithFallback(report);
        if (ok) showCopyFeedback(copyReportBtn, "📋 Copiar cierre semanal");
      };
    }

    if (exportCsvBtn) {
      exportCsvBtn.onclick = () => {
        const headers = ["Fecha", "Semana", "Tipo", "Categoría", "Detalle", "Cliente", "WhatsApp", "Método", "USD", "Tasa BCV", "Bs", "Estado", "Origen", "RefOrigen"];
        const rows = dedupeAndNormalizeFinanzas(finanzasCache).map((e) => [
          e.date, e.weekKey || getIsoWeekKeyClient(e.date), e.kind === "expense" ? "Gasto" : "Ingreso",
          getCategoryLabel(e.category), e.description, e.clientName, e.clientPhone,
          PAYMENT_METHOD_LABELS[e.paymentMethod] || e.paymentMethod,
          Number(e.amountUsd || 0).toFixed(2), Number(e.bcvRate || 0).toFixed(2), Number(e.amountBs || 0).toFixed(2),
          e.status, inferFinanceOrigin(e) === "auto_capture" ? "Automático (Capture)" : "Manual", e.sourceRef,
        ]);
        const csv = "\uFEFF" + [headers, ...rows].map((r) => r.map(csvEscapeCell).join(",")).join("\r\n");
        const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `finanzas-manubarbershop-${selectedMonday}.csv`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        showFb("Archivo CSV exportado.");
      };
    }

    bcvFinanzasRefreshHook = () => {
      updateBsPreview();
      renderFinanzas();
    };
    ensureLiveBcvRate().then(() => {
      updateBsPreview();
      renderFinanzas();
    }).catch(() => {});

    renderFinanzas();
    const fetched = await fetchAllFinanzasForBarber();
    weeklyGoalUsd = fetched.weeklyGoalUsd || weeklyGoalUsd;
    if (goalInp) goalInp.value = String(weeklyGoalUsd);
    (Array.isArray(bonosCache) ? bonosCache : []).forEach((b) => {
      if (!b || b.status === "cancelled") return;
      const ref = `bono:${b.id}`;
      const alreadySynced = finanzasCache.some((f) => f && f.sourceRef === ref);
      if ((!fetched.ok || !alreadySynced) && (isBonoVerified(b) || isBonoDoubtful(b))) {
        syncBonoToFinance(b, isBonoDoubtful(b), false);
      }
    });
    renderFinanzas();
  }

  function initAndroidDownloadBanner() {
    const banner = document.getElementById("android-app-banner");
    if (!banner) return;

    const ua = navigator.userAgent || "";
    const isAndroid = /Android/i.test(ua);
    const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const isInsideApp =
      window.location.hostname === "appassets.androidplatform.net" ||
      /; wv\)/i.test(ua) ||
      Boolean(window.ManuAppBridge);

    if (!isAndroid || isIOS || isInsideApp) {
      banner.hidden = true;
      return;
    }

    try {
      if (sessionStorage.getItem("manu_android_banner_dismissed") === "1") {
        banner.hidden = true;
        return;
      }
    } catch (_) {}

    banner.hidden = false;

    const closeBtn = document.getElementById("android-app-banner-close");
    if (closeBtn) {
      closeBtn.addEventListener("click", () => {
        banner.hidden = true;
        try {
          sessionStorage.setItem("manu_android_banner_dismissed", "1");
        } catch (_) {}
      });
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    init();
    initBarberModeTrigger();
    initAndroidDownloadBanner();
  });
})();

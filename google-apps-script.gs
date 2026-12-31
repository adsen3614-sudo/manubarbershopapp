const BCV_RATE_PROP_KEY = "BCV_RATE";
const BCV_RATE_UPDATED_PROP_KEY = "BCV_RATE_UPDATED_AT";
const BCV_CACHE_MAX_AGE_MS = 6 * 60 * 60 * 1000;
const BARBER_PIN_PROP_KEY = "BARBER_PIN";

function verifyBarberPin_(pin) {
  const storedPin = PropertiesService.getScriptProperties().getProperty(BARBER_PIN_PROP_KEY);
  if (!storedPin) {
    return { ok: false, message: "PIN de barbero no configurado en ScriptProperties (BARBER_PIN)." };
  }
  if (String(pin || "").trim() !== String(storedPin).trim()) {
    return { ok: false, message: "PIN incorrecto." };
  }
  return { ok: true };
}

function rescheduleBooking_(body) {
  const pinCheck = verifyBarberPin_(body.pin);
  if (!pinCheck.ok) {
    return pinCheck;
  }

  const barberId = String(body.barberId || "manu").trim();
  const oldDay = String(body.oldDay || "").trim();
  const oldSlot = normalizeSlot_(body.oldSlot || "");
  const newDay = String(body.newDay || "").trim();
  const newSlot = normalizeSlot_(body.newSlot || "");

  if (!oldDay || !oldSlot || !newDay || !newSlot) {
    return { ok: false, message: "Faltan datos de fecha u hora para reprogramar." };
  }

  const sheet = getBookingsSheet_();
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol === 0) {
    return { ok: false, message: "No se encontraron citas registradas." };
  }

  const timeZone = sheet.getParent().getSpreadsheetTimeZone() || Session.getScriptTimeZone();
  const map = getHeaderMap_(sheet);
  if (map.day === undefined || map.slot === undefined) {
    return { ok: false, message: "La hoja no tiene las columnas 'day' y 'slot'." };
  }

  const existing = readBookings_(sheet);
  const isSameSlot = normalizeText_(oldDay) === normalizeText_(newDay) && oldSlot === newSlot;
  if (!isSameSlot) {
    const conflict = existing.some(function (b) {
      return (
        normalizeText_(b.barberId || "manu") === normalizeText_(barberId) &&
        normalizeText_(b.day) === normalizeText_(newDay) &&
        normalizeSlot_(b.slot) === newSlot
      );
    });
    if (conflict) {
      return {
        ok: false,
        conflict: true,
        message: "El nuevo horario seleccionado ya está ocupado.",
      };
    }
  }

  const rows = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
  let updatedRowNumber = -1;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const rowBarber = map.barberid !== undefined ? String(row[map.barberid]).trim() : "";
    const rawDay = row[map.day];
    const rowDay = extractDateStr_(rawDay, timeZone) || String(rawDay || "").trim();
    const rowSlot = normalizeSlot_(row[map.slot], timeZone);

    const barberMatches = !rowBarber || normalizeText_(rowBarber) === normalizeText_(barberId);
    if (barberMatches && normalizeText_(rowDay) === normalizeText_(oldDay) && rowSlot === oldSlot) {
      updatedRowNumber = i + 2;
      break;
    }
  }

  if (updatedRowNumber === -1) {
    return { ok: false, message: "No se encontró la cita original para reprogramar." };
  }

  // Actualiza únicamente day y slot en la misma fila, preservando pago y Capture_Verificado
  sheet.getRange(updatedRowNumber, map.day + 1).setValue(newDay);
  sheet.getRange(updatedRowNumber, map.slot + 1).setValue(newSlot);
  const oldKey = oldDay + "|" + oldSlot;
  const newKey = newDay + "|" + newSlot;
  if (oldKey !== newKey) {
    try {
      const cfg = getAdminConfig_();
      if (cfg.paymentReviews && cfg.paymentReviews[oldKey] !== undefined) {
        const reviews = Object.assign({}, cfg.paymentReviews);
        reviews[newKey] = reviews[oldKey];
        delete reviews[oldKey];
        setAdminConfigKey_("paymentReviews", reviews);
      }
      if (cfg.bookingCaptures && cfg.bookingCaptures[oldKey] !== undefined) {
        const caps = Object.assign({}, cfg.bookingCaptures);
        caps[newKey] = caps[oldKey];
        delete caps[oldKey];
        setAdminConfigKey_("bookingCaptures", caps);
      }
      if (cfg.promoReversals && cfg.promoReversals[oldKey] !== undefined) {
        const revs = Object.assign({}, cfg.promoReversals);
        revs[newKey] = revs[oldKey];
        delete revs[oldKey];
        setAdminConfigKey_("promoReversals", revs);
      }
    } catch (e) {}
  }
  relocateFinanceSourceRef_("booking:" + oldKey, "booking:" + newKey, newDay);

  return {
    ok: true,
    message: "Cita reprogramada correctamente.",
    oldDay: oldDay,
    oldSlot: oldSlot,
    newDay: newDay,
    newSlot: newSlot,
  };
}

const ADMIN_CONFIG_SHEET_NAME = "AdminConfig";

function getAdminConfigSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(ADMIN_CONFIG_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(ADMIN_CONFIG_SHEET_NAME);
    sheet.appendRow(["key", "jsonValue", "updatedAt"]);
  }
  return sheet;
}

function getAdminConfig_() {
  const sheet = getAdminConfigSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return {};
  const rows = sheet.getRange(2, 1, lastRow - 1, 2).getValues();
  const result = {};
  rows.forEach(function (r) {
    const k = String(r[0] || "").trim();
    const raw = String(r[1] || "").trim();
    if (k && raw) {
      try {
        result[k] = JSON.parse(raw);
      } catch (e) {}
    }
  });
  return result;
}

function saveAdminConfig_(body) {
  const pinCheck = verifyBarberPin_(body.pin);
  if (!pinCheck.ok) return pinCheck;

  const section = String(body.section || "").trim();
  if (!section || body.data === undefined) {
    return { ok: false, message: "Falta sección o datos para guardar." };
  }

  const sheet = getAdminConfigSheet_();
  const lastRow = sheet.getLastRow();
  const jsonStr = JSON.stringify(body.data);
  const nowStr = new Date().toISOString();

  if (lastRow >= 2) {
    const keys = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = 0; i < keys.length; i++) {
      if (String(keys[i][0] || "").trim() === section) {
        sheet.getRange(i + 2, 2, 1, 2).setValues([[jsonStr, nowStr]]);
        return { ok: true, section: section, message: "Configuración guardada." };
      }
    }
  }
  sheet.appendRow([section, jsonStr, nowStr]);
  return { ok: true, section: section, message: "Configuración guardada." };
}

function cancelBooking_(body) {
  const pinCheck = verifyBarberPin_(body.pin);
  if (!pinCheck.ok) return pinCheck;

  const barberId = String(body.barberId || "manu").trim();
  const day = String(body.day || "").trim();
  const slot = normalizeSlot_(body.slot || "");
  if (!day || !slot) {
    return { ok: false, message: "Faltan datos de fecha u hora para liberar el cupo." };
  }

  const sheet = getBookingsSheet_();
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol === 0) {
    return { ok: false, message: "No se encontraron citas." };
  }

  const timeZone = sheet.getParent().getSpreadsheetTimeZone() || Session.getScriptTimeZone();
  const map = getHeaderMap_(sheet);
  const rows = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const rowBarber = map.barberid !== undefined ? String(row[map.barberid]).trim() : "";
    const rawDay = row[map.day];
    const rowDay = extractDateStr_(rawDay, timeZone) || String(rawDay || "").trim();
    const rowSlot = normalizeSlot_(row[map.slot], timeZone);
    const barberMatches = !rowBarber || normalizeText_(rowBarber) === normalizeText_(barberId);
    if (barberMatches && normalizeText_(rowDay) === normalizeText_(day) && rowSlot === slot) {
      const headerKeys = Object.keys(map);
      const nameKey = headerKeys.find(function (k) {
        return k === "clientname" || k === "nombre" || k === "cliente" || k === "name" ||
          (k.indexOf("nombre") !== -1 && k.indexOf("refer") === -1) ||
          (k.indexOf("client") !== -1 && k.indexOf("name") !== -1);
      });
      const phoneKey = headerKeys.find(function (k) {
        return k === "clientphone" || k === "telefono" || k === "phone" || k === "whatsapp" ||
          k.indexOf("tel") !== -1 || k.indexOf("phone") !== -1 || k.indexOf("cel") !== -1;
      });
      const freedName = nameKey !== undefined ? String(row[map[nameKey]] || "").trim() : "";
      const freedPhone = phoneKey !== undefined ? String(row[map[phoneKey]] || "").trim() : "";
      const freedService = map.serviceid !== undefined ? String(row[map.serviceid] || "").trim() : "";
      sheet.deleteRow(i + 2);
      logNotificationEvent_({
        type: "slot_freed",
        title: "Cupo liberado / No show",
        message: "Se liberó el turno del " + day + " a las " + slot + (freedName ? " (" + freedName + ")" : "") + ".",
        clientName: freedName,
        clientPhone: freedPhone,
        day: day,
        slot: slot,
        refId: day + "|" + slot,
        meta: { barberId: barberId, serviceId: freedService },
      });
      return { ok: true, message: "Cupo liberado (No show registrado)." };
    }
  }
  return { ok: false, message: "No se encontró la cita para liberar." };
}

function fetchBcvRateFromApi_() {
  const endpoints = [
    {
      url: "https://ve.dolarapi.com/v1/dolares/oficial",
      extract: function (json) {
        return Number(json && (json.promedio || json.venta || json.compra));
      },
    },
    {
      url: "https://pydolarve.org/api/v1/dollar?page=bcv",
      extract: function (json) {
        return Number(
          json && json.monitors && json.monitors.usd && json.monitors.usd.price
        );
      },
    },
  ];

  for (let i = 0; i < endpoints.length; i++) {
    try {
      const res = UrlFetchApp.fetch(endpoints[i].url, {
        muteHttpExceptions: true,
        followRedirects: true,
      });
      if (res.getResponseCode() >= 200 && res.getResponseCode() < 300) {
        const json = JSON.parse(res.getContentText() || "{}");
        const rate = endpoints[i].extract(json);
        if (Number.isFinite(rate) && rate > 0) {
          return rate;
        }
      }
    } catch (err) {
      Logger.log("Error consultando tasa BCV en " + endpoints[i].url + ": " + err);
    }
  }
  return null;
}

function updateBcvRate() {
  const rate = fetchBcvRateFromApi_();
  if (!rate) return null;

  const updatedAt = new Date().toISOString();
  const props = PropertiesService.getScriptProperties();
  props.setProperties({
    [BCV_RATE_PROP_KEY]: String(rate),
    [BCV_RATE_UPDATED_PROP_KEY]: updatedAt,
  });
  return { bcvRate: rate, bcvRateUpdatedAt: updatedAt };
}

function getBcvRateInfo_() {
  const props = PropertiesService.getScriptProperties();
  const storedRate = Number(props.getProperty(BCV_RATE_PROP_KEY));
  const storedUpdatedAt = props.getProperty(BCV_RATE_UPDATED_PROP_KEY) || "";
  const updatedMs = storedUpdatedAt ? Date.parse(storedUpdatedAt) : NaN;
  const isFresh =
    Number.isFinite(storedRate) &&
    storedRate > 0 &&
    Number.isFinite(updatedMs) &&
    Date.now() - updatedMs < BCV_CACHE_MAX_AGE_MS;

  if (isFresh) {
    return { bcvRate: storedRate, bcvRateUpdatedAt: storedUpdatedAt };
  }

  const refreshed = updateBcvRate();
  if (refreshed) {
    return refreshed;
  }

  if (Number.isFinite(storedRate) && storedRate > 0) {
    return { bcvRate: storedRate, bcvRateUpdatedAt: storedUpdatedAt };
  }
  return { bcvRate: null, bcvRateUpdatedAt: "" };
}

function normalizeText_(val) {
  return String(val || "").trim().toLowerCase();
}

function normalizeSlot_(val, timeZone) {
  if (val instanceof Date) {
    return Utilities.formatDate(val, timeZone || Session.getScriptTimeZone(), "HH:mm");
  }
  const raw = String(val || "").trim();
  const match = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (match) {
    return String(Number(match[1])).padStart(2, "0") + ":" + match[2];
  }
  return raw;
}

function getBookingsSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return ss.getSheetByName("Hoja 1") || ss.getSheets()[0];
}

function getHeaderMap_(sheet) {
  const lastCol = sheet.getLastColumn();
  if (lastCol === 0) return {};
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const map = {};
  headers.forEach(function (h, idx) {
    const key = String(h || "").trim().toLowerCase();
    if (key) map[key] = idx;
  });
  return map;
}

function extractDateStr_(raw, timeZone) {
  if (raw === "" || raw === null || raw === undefined) return "";
  if (raw instanceof Date) {
    return Utilities.formatDate(raw, timeZone, "yyyy-MM-dd");
  }
  const str = String(raw).trim();
  const isoMatch = str.match(/(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) return isoMatch[1];
  const parsed = new Date(str);
  if (!isNaN(parsed.getTime())) {
    return Utilities.formatDate(parsed, timeZone, "yyyy-MM-dd");
  }
  return "";
}

function cleanupOldBookings_(sheet) {
  const targetSheet = sheet || getBookingsSheet_();
  const lastRow = targetSheet.getLastRow();
  const lastCol = targetSheet.getLastColumn();
  if (lastRow < 2 || lastCol === 0) return 0;

  const map = getHeaderMap_(targetSheet);
  const timeZone = "America/Caracas";
  const todayStr = Utilities.formatDate(new Date(), timeZone, "yyyy-MM-dd");
  const rows = targetSheet.getRange(2, 1, lastRow - 1, lastCol).getValues();

  let deleted = 0;
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    let rowDateStr = "";

    // Prioriza la fecha agendada (columna "day") para no borrar citas futuras
    if (map.day !== undefined) {
      rowDateStr = extractDateStr_(row[map.day], timeZone);
    }
    // Respaldo para registros antiguos sin fecha en "day"
    if (!rowDateStr && map.createdat !== undefined) {
      rowDateStr = extractDateStr_(row[map.createdat], timeZone);
    }

    if (rowDateStr && rowDateStr < todayStr) {
      targetSheet.deleteRow(i + 2);
      deleted++;
    }
  }
  return deleted;
}

function cleanupOldBookings() {
  return cleanupOldBookings_();
}

function readBookings_(sheet) {
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol === 0) return [];

  const timeZone = sheet.getParent().getSpreadsheetTimeZone() || Session.getScriptTimeZone();
  const map = getHeaderMap_(sheet);
  const rows = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();

  return rows
    .map(function (row) {
      const rawDay = map.day !== undefined ? row[map.day] : "";
      const parsedDay = extractDateStr_(rawDay, timeZone);
      const headerKeys = Object.keys(map);
      const nameKey = headerKeys.find(function (k) {
        return k === "clientname" || k === "nombre" || k === "cliente" || k === "name" ||
          (k.indexOf("nombre") !== -1 && k.indexOf("refer") === -1) ||
          (k.indexOf("client") !== -1 && k.indexOf("name") !== -1);
      });
      const phoneKey = headerKeys.find(function (k) {
        return k === "clientphone" || k === "telefono" || k === "phone" || k === "whatsapp" ||
          k.indexOf("tel") !== -1 || k.indexOf("phone") !== -1 || k.indexOf("cel") !== -1;
      });
      const nameIdx = nameKey !== undefined ? map[nameKey] : undefined;
      const phoneIdx = phoneKey !== undefined ? map[phoneKey] : undefined;
      const verifiedKey = headerKeys.find(function (k) {
        return k === "capture_verificado" || k === "captureverificado" || k === "verificado";
      });
      const verifiedIdx = verifiedKey !== undefined ? map[verifiedKey] : undefined;
      return {
        barberId: map.barberid !== undefined ? String(row[map.barberid]).trim() : "",
        serviceId: map.serviceid !== undefined ? String(row[map.serviceid]).trim() : "",
        day: parsedDay || String(rawDay || "").trim(),
        slot: map.slot !== undefined ? normalizeSlot_(row[map.slot], timeZone) : "",
        clientName: nameIdx !== undefined ? String(row[nameIdx]).trim() : "",
        clientPhone: phoneIdx !== undefined ? String(row[phoneIdx]).trim() : "",
        createdAt: map.createdat !== undefined ? String(row[map.createdat]).trim() : "",
        Capture_Verificado: verifiedIdx !== undefined ? String(row[verifiedIdx]).trim() : "",
      };
    })
    .filter(function (b) {
      return b.day && b.slot;
    });
}

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function normalizePhone_(phone) {
  let digits = String(phone || "").replace(/\D/g, "");
  if (digits.indexOf("584") === 0 && digits.length === 12) {
    digits = "0" + digits.slice(2);
  }
  return digits;
}

function getLoyaltySheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName("Fidelizacion");
  if (!sheet) {
    sheet = ss.insertSheet("Fidelizacion");
    sheet.appendRow(["phone", "clientName", "cutsCount", "freeCutsEarned", "lastUpdated", "referralsCount"]);
  } else if (sheet.getLastRow() === 0) {
    sheet.appendRow(["phone", "clientName", "cutsCount", "freeCutsEarned", "lastUpdated", "referralsCount"]);
  }
  return sheet;
}

function findLoyaltyRowIndex_(sheet, normalizedPhone) {
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (normalizePhone_(data[i][0]) === normalizedPhone) {
      return i + 1;
    }
  }
  return -1;
}

function getDoubtfulReviewKeysMap_() {
  const cfg = getAdminConfig_();
  const reviews = (cfg && cfg.paymentReviews && typeof cfg.paymentReviews === "object")
    ? cfg.paymentReviews
    : {};
  const map = {};
  Object.keys(reviews).forEach(function (k) {
    if (normalizeText_(reviews[k]) === "dudoso") {
      map[k] = true;
    }
  });
  return map;
}

function phoneHasDoubtfulPayment_(normalizedPhone) {
  if (!normalizedPhone) return false;
  const doubtfulKeys = getDoubtfulReviewKeysMap_();
  if (!Object.keys(doubtfulKeys).length) return false;
  const bookings = readBookings_(getBookingsSheet_());
  return bookings.some(function (b) {
    const key = String(b.day || "").trim() + "|" + String(b.slot || "").trim();
    return Boolean(doubtfulKeys[key]) && normalizePhone_(b.clientPhone) === normalizedPhone;
  });
}

function adjustLoyaltyCounts_(normalizedPhone, clientName, cutsDelta, refDelta) {
  if (!normalizedPhone || (cutsDelta === 0 && refDelta === 0)) return null;
  const sheet = getLoyaltySheet_();
  const rowIndex = findLoyaltyRowIndex_(sheet, normalizedPhone);
  const now = new Date().toISOString();
  if (rowIndex === -1) {
    const initCuts = Math.max(0, cutsDelta);
    const initRefs = Math.max(0, refDelta);
    if (initCuts === 0 && initRefs === 0) return null;
    sheet.appendRow([normalizedPhone, clientName || "", initCuts, 0, now, initRefs]);
    return { phone: normalizedPhone, cutsCount: initCuts, referralsCount: initRefs };
  }
  const row = sheet.getRange(rowIndex, 1, 1, 6).getValues()[0];
  const nextCuts = Math.max(0, (Number(row[2]) || 0) + cutsDelta);
  const nextFree = Number(row[3]) || 0;
  const nextRefs = Math.max(0, (Number(row[5]) || 0) + refDelta);
  sheet.getRange(rowIndex, 1, 1, 6).setValues([
    [normalizedPhone, clientName || row[1] || "", nextCuts, nextFree, now, nextRefs],
  ]);
  return { phone: normalizedPhone, cutsCount: nextCuts, freeCutsEarned: nextFree, referralsCount: nextRefs };
}

function setAdminConfigKey_(section, dataObj) {
  const sheet = getAdminConfigSheet_();
  const lastRow = sheet.getLastRow();
  const jsonStr = JSON.stringify(dataObj);
  const nowStr = new Date().toISOString();
  if (lastRow >= 2) {
    const keys = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = 0; i < keys.length; i++) {
      if (String(keys[i][0] || "").trim() === section) {
        sheet.getRange(i + 2, 2, 1, 2).setValues([[jsonStr, nowStr]]);
        return;
      }
    }
  }
  sheet.appendRow([section, jsonStr, nowStr]);
}

function setBookingPaymentReview_(body) {
  const pinCheck = verifyBarberPin_(body.pin);
  if (!pinCheck.ok) return pinCheck;

  const reviewKey = String(body.reviewKey || "").trim();
  const status = normalizeText_(body.status || "");
  if (!reviewKey || (status !== "aprobado" && status !== "dudoso" && status !== "pendiente")) {
    return { ok: false, message: "Datos inválidos para revisar el pago." };
  }

  const normalizedPhone = normalizePhone_(body.phone || "");
  const clientName = String(body.clientName || "").trim();
  const hadReferral = Boolean(body.hadReferral);

  const cfg = getAdminConfig_();
  const reviews = (cfg && cfg.paymentReviews && typeof cfg.paymentReviews === "object")
    ? Object.assign({}, cfg.paymentReviews)
    : {};
  const reversals = (cfg && cfg.promoReversals && typeof cfg.promoReversals === "object")
    ? Object.assign({}, cfg.promoReversals)
    : {};

  const prevStatus = normalizeText_(reviews[reviewKey] || "");
  if (status === "pendiente") {
    delete reviews[reviewKey];
  } else {
    reviews[reviewKey] = status;
  }
  setAdminConfigKey_("paymentReviews", reviews);

  let loyaltyMsg = "";
  let loyalty = null;
  const bookingDay = reviewKey.split("|")[0] || Utilities.formatDate(new Date(), "America/Caracas", "yyyy-MM-dd");
  const fallbackPrice = getFallbackBookingUsd_(body.serviceId, reviewKey);
  const resolvedUsd = Number(body.amountUsd) > 0 ? Number(body.amountUsd) : fallbackPrice;
  const bcvInfo = getBcvRateInfo_();
  const resolvedRate = Number(body.bcvRate) > 0 ? Number(body.bcvRate) : (Number(bcvInfo.bcvRate) || 0);
  const resolvedBs = Number(body.amountBs) > 0
    ? Number(body.amountBs)
    : (resolvedRate > 0 ? Number((resolvedUsd * resolvedRate).toFixed(2)) : 0);
  const finDesc = String(body.description || "").trim() || ("Cita Pago Móvil (" + reviewKey.replace("|", " · ") + ")");
  let syncedFinanceEntry = null;

  if (status === "dudoso") {
    const prevRev = reversals[reviewKey];
    if (!prevRev || !prevRev.cutsRevoked) {
      const refDelta = hadReferral ? -1 : 0;
      loyalty = adjustLoyaltyCounts_(normalizedPhone, clientName, -1, refDelta);
      reversals[reviewKey] = {
        cutsRevoked: true,
        refRevoked: hadReferral,
        phone: normalizedPhone,
        at: new Date().toISOString(),
      };
      setAdminConfigKey_("promoReversals", reversals);
      loyaltyMsg = hadReferral
        ? " Se descontó -1 sello y -1 referido por pago dudoso."
        : " Se descontó -1 sello de Fidelización por pago dudoso.";
    } else {
      loyaltyMsg = " (Las promos de esta cita ya estaban revertidas.)";
    }
    const updatedFin = updateFinanceStatusBySourceRef_("booking:" + reviewKey, "doubtful");
    if (updatedFin && typeof updatedFin === "object") {
      syncedFinanceEntry = updatedFin;
    } else if (resolvedUsd > 0) {
      const finRes = saveFinanceEntryInternal_({
        date: bookingDay,
        kind: "income",
        category: String(body.serviceId || "corte-clasico").trim(),
        description: finDesc,
        clientName: clientName,
        clientPhone: body.phone || "",
        paymentMethod: "pago_movil",
        amountUsd: resolvedUsd,
        bcvRate: resolvedRate,
        amountBs: resolvedBs,
        status: "doubtful",
        origin: "auto_capture",
        sourceRef: "booking:" + reviewKey,
        preserveExistingAmounts: true,
      });
      syncedFinanceEntry = finRes && finRes.entry ? finRes.entry : null;
    }
    if (prevStatus !== "dudoso") {
      logNotificationEvent_({
        type: "payment_pending",
        title: "Pago dudoso (no cuenta promo)",
        message: (clientName || "Cliente") + " (" + reviewKey.replace("|", " · ") + ") marcado como dudoso." + loyaltyMsg,
        clientName: clientName,
        clientPhone: body.phone || "",
        day: reviewKey.split("|")[0] || "",
        slot: reviewKey.split("|")[1] || "",
        refId: reviewKey,
        meta: { status: "dudoso" },
      });
    }
  } else if (status === "aprobado") {
    const prevRev = reversals[reviewKey];
    if (prevRev && prevRev.cutsRevoked) {
      const targetPhone = normalizedPhone || normalizePhone_(prevRev.phone || "");
      const refRestore = prevRev.refRevoked ? 1 : 0;
      loyalty = adjustLoyaltyCounts_(targetPhone, clientName, 1, refRestore);
      delete reversals[reviewKey];
      setAdminConfigKey_("promoReversals", reversals);
      loyaltyMsg = refRestore
        ? " Se restauró +1 sello y +1 referido."
        : " Se restauró +1 sello de Fidelización.";
    }
    const finRes = saveFinanceEntryInternal_({
      date: bookingDay,
      kind: "income",
      category: String(body.serviceId || "corte-clasico").trim(),
      description: finDesc,
      clientName: clientName,
      clientPhone: body.phone || "",
      paymentMethod: "pago_movil",
      amountUsd: resolvedUsd,
      bcvRate: resolvedRate,
      amountBs: resolvedBs,
      status: "confirmed",
      origin: "auto_capture",
      sourceRef: "booking:" + reviewKey,
      preserveExistingAmounts: true,
    });
    syncedFinanceEntry = finRes && finRes.entry ? finRes.entry : null;
  } else if (status === "pendiente") {
    const prevRev = reversals[reviewKey];
    if (prevRev && prevRev.cutsRevoked) {
      const targetPhone = normalizedPhone || normalizePhone_(prevRev.phone || "");
      const refRestore = prevRev.refRevoked ? 1 : 0;
      loyalty = adjustLoyaltyCounts_(targetPhone, clientName, 1, refRestore);
      delete reversals[reviewKey];
      setAdminConfigKey_("promoReversals", reversals);
    }
    const upd = updateFinanceStatusBySourceRef_("booking:" + reviewKey, "pending");
    if (upd && typeof upd === "object") syncedFinanceEntry = upd;
  }

  return {
    ok: true,
    reviewKey: reviewKey,
    status: status,
    paymentReviews: reviews,
    loyalty: loyalty,
    financeEntry: syncedFinanceEntry,
    message: (status === "dudoso"
      ? "Pago marcado como dudoso."
      : (status === "pendiente"
        ? "Pago marcado como pendiente."
        : "Pago aprobado (Capture Verificado).")) + loyaltyMsg,
  };
}

function getLoyaltyStatus_(phone, requiredCuts) {
  const req = Number(requiredCuts) > 0 ? Number(requiredCuts) : 4;
  const normalized = normalizePhone_(phone);
  if (!normalized) {
    return { phone: "", cutsCount: 0, freeCutsEarned: 0, requiredCuts: req, isFreeCut: false, hasDoubtfulPayment: false };
  }
  const hasDoubtful = phoneHasDoubtfulPayment_(normalized);
  const sheet = getLoyaltySheet_();
  const rowIndex = findLoyaltyRowIndex_(sheet, normalized);
  if (rowIndex === -1) {
    return { phone: normalized, cutsCount: 0, freeCutsEarned: 0, requiredCuts: req, isFreeCut: false, hasDoubtfulPayment: hasDoubtful };
  }
  const row = sheet.getRange(rowIndex, 1, 1, 6).getValues()[0];
  const cutsCount = Number(row[2]) || 0;
  const freeCutsEarned = Number(row[3]) || 0;
  const referralsCount = Number(row[5]) || 0;
  return {
    phone: normalized,
    cutsCount: cutsCount,
    freeCutsEarned: freeCutsEarned,
    referralsCount: referralsCount,
    requiredCuts: req,
    isFreeCut: cutsCount >= req && !hasDoubtful,
    hasDoubtfulPayment: hasDoubtful,
  };
}

function updateLoyaltyOnBooking_(phone, clientName, requiredCuts, referralName) {
  const req = Number(requiredCuts) > 0 ? Number(requiredCuts) : 4;
  const normalized = normalizePhone_(phone);
  if (!normalized) return null;

  const sheet = getLoyaltySheet_();
  const rowIndex = findLoyaltyRowIndex_(sheet, normalized);
  const now = new Date().toISOString();
  const hasReferral = Boolean(String(referralName || "").trim());
  const refDelta = hasReferral ? 1 : 0;

  if (rowIndex === -1) {
    sheet.appendRow([normalized, clientName || "", 1, 0, now, refDelta]);
    return { phone: normalized, cutsCount: 1, freeCutsEarned: 0, referralsCount: refDelta, requiredCuts: req, isFreeCut: false };
  }

  const row = sheet.getRange(rowIndex, 1, 1, 6).getValues()[0];
  const currentCuts = Number(row[2]) || 0;
  const currentFree = Number(row[3]) || 0;
  const currentRefs = Number(row[5]) || 0;
  let nextCuts = currentCuts + 1;
  let nextFree = currentFree;

  if (currentCuts >= req) {
    nextCuts = 0;
    nextFree = currentFree + 1;
  }

  const nextRefs = currentRefs + refDelta;
  sheet.getRange(rowIndex, 1, 1, 6).setValues([
    [normalized, clientName || row[1] || "", nextCuts, nextFree, now, nextRefs],
  ]);

  return {
    phone: normalized,
    cutsCount: nextCuts,
    freeCutsEarned: nextFree,
    referralsCount: nextRefs,
    requiredCuts: req,
    isFreeCut: nextCuts >= req,
  };
}

// Función auxiliar para sumar o corregir sellos manualmente desde Apps Script sin dañar el formato
function addManualLoyaltyStamps(phone, delta, clientName) {
  const normalized = normalizePhone_(phone);
  if (!normalized) throw new Error("Teléfono inválido");
  const sheet = getLoyaltySheet_();
  const rowIndex = findLoyaltyRowIndex_(sheet, normalized);
  const now = new Date().toISOString();
  const change = Number(delta) || 0;

  if (rowIndex === -1) {
    const initial = Math.max(0, change);
    sheet.appendRow([normalized, clientName || "", initial, 0, now]);
    return { phone: normalized, cutsCount: initial, freeCutsEarned: 0 };
  }

  const row = sheet.getRange(rowIndex, 1, 1, 5).getValues()[0];
  const nextCuts = Math.max(0, (Number(row[2]) || 0) + change);
  sheet.getRange(rowIndex, 1, 1, 5).setValues([
    [normalized, clientName || row[1] || "", nextCuts, Number(row[3]) || 0, now],
  ]);
  return { phone: normalized, cutsCount: nextCuts, freeCutsEarned: Number(row[3]) || 0 };
}

function getAppRatingsSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName("Calificaciones");
  if (!sheet) {
    sheet = ss.insertSheet("Calificaciones");
    sheet.appendRow(["timestamp", "type", "stars", "comment"]);
  } else if (sheet.getLastRow() === 0) {
    sheet.appendRow(["timestamp", "type", "stars", "comment"]);
  }
  return sheet;
}

function getAppRatingsSummary_() {
  const sheet = getAppRatingsSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) {
    return { ok: true, goldTotal: 0, redTotal: 0, goldCount: 0, redCount: 0, total: 0 };
  }
  const rows = sheet.getRange(2, 1, lastRow - 1, 4).getValues();
  let goldCount = 0;
  let goldTotal = 0;
  let redCount = 0;
  let redTotal = 0;
  rows.forEach(function (r) {
    const t = normalizeText_(r[1]);
    const s = Math.max(1, Math.min(5, Number(r[2]) || 5));
    if (t === "red") {
      redCount++;
      redTotal += 1;
    } else {
      goldCount++;
      goldTotal += s;
    }
  });
  return {
    ok: true,
    goldTotal: goldTotal,
    redTotal: redTotal,
    goldCount: goldCount,
    redCount: redCount,
    total: goldCount + redCount,
  };
}

function addAppRating_(type, stars, comment) {
  const sheet = getAppRatingsSheet_();
  const cleanType = normalizeText_(type) === "red" ? "red" : "gold";
  const cleanStars = Math.max(1, Math.min(5, Number(stars) || 5));
  const cleanComment = String(comment || "").trim().slice(0, 240);
  sheet.appendRow([new Date().toISOString(), cleanType, cleanStars, cleanComment]);
  return getAppRatingsSummary_();
}

function getPhotoRatingsSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName("FotosLikes");
  if (!sheet) {
    sheet = ss.insertSheet("FotosLikes");
    sheet.appendRow(["photoKey", "goldCount", "redCount", "lastUpdated"]);
  } else if (sheet.getLastRow() === 0) {
    sheet.appendRow(["photoKey", "goldCount", "redCount", "lastUpdated"]);
  }
  return sheet;
}

function getPhotoRatings_() {
  const sheet = getPhotoRatingsSheet_();
  const lastRow = sheet.getLastRow();
  const photos = {};
  if (lastRow < 2) return { ok: true, photos: photos };
  const rows = sheet.getRange(2, 1, lastRow - 1, 4).getValues();
  rows.forEach(function (r) {
    const key = String(r[0] || "").trim();
    if (key) {
      photos[key] = { gold: Number(r[1]) || 0, red: Number(r[2]) || 0 };
    }
  });
  return { ok: true, photos: photos };
}

function votePhotoRating_(photoKey, type) {
  const key = String(photoKey || "").trim();
  if (!key) return { ok: false, message: "Foto inválida." };
  const cleanType = normalizeText_(type) === "red" ? "red" : "gold";
  const sheet = getPhotoRatingsSheet_();
  const data = sheet.getDataRange().getValues();
  const now = new Date().toISOString();
  let rowIndex = -1;
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0] || "").trim() === key) {
      rowIndex = i + 1;
      break;
    }
  }
  if (rowIndex === -1) {
    const gold = cleanType === "gold" ? 1 : 0;
    const red = cleanType === "red" ? 1 : 0;
    sheet.appendRow([key, gold, red, now]);
    return { ok: true, photoKey: key, gold: gold, red: red };
  }
  const row = sheet.getRange(rowIndex, 1, 1, 4).getValues()[0];
  const nextGold = (Number(row[1]) || 0) + (cleanType === "gold" ? 1 : 0);
  const nextRed = (Number(row[2]) || 0) + (cleanType === "red" ? 1 : 0);
  sheet.getRange(rowIndex, 1, 1, 4).setValues([[key, nextGold, nextRed, now]]);
  return { ok: true, photoKey: key, gold: nextGold, red: nextRed };
}

// --- Noticias (pestaña dedicada: Noticias) ---
const NEWS_SHEET_NAME = "Noticias";

function getNewsSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(NEWS_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(NEWS_SHEET_NAME);
    sheet.appendRow(["id", "title", "message", "date", "active", "updatedAt"]);
  } else if (sheet.getLastRow() === 0) {
    sheet.appendRow(["id", "title", "message", "date", "active", "updatedAt"]);
  }
  return sheet;
}

function getNewsList_() {
  const sheet = getNewsSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return { ok: true, news: [] };
  const rows = sheet.getRange(2, 1, lastRow - 1, 6).getValues();
  const news = rows
    .map(function (r) {
      const activeRaw = r[4];
      const isActive =
        activeRaw === true ||
        normalizeText_(activeRaw) === "true" ||
        normalizeText_(activeRaw) === "si" ||
        normalizeText_(activeRaw) === "sí" ||
        String(activeRaw) === "1";
      return {
        id: String(r[0] || "").trim(),
        title: String(r[1] || "").trim(),
        message: String(r[2] || "").trim(),
        date: String(r[3] || "").trim(),
        active: isActive,
        updatedAt: String(r[5] || "").trim(),
      };
    })
    .filter(function (n) {
      return n.id && (n.title || n.message);
    })
    .sort(function (a, b) {
      return String(b.date || b.updatedAt || "").localeCompare(String(a.date || a.updatedAt || ""));
    });
  return { ok: true, news: news };
}

function saveNewsItem_(body) {
  const pinCheck = verifyBarberPin_(body.pin);
  if (!pinCheck.ok) return pinCheck;

  const item = body.item || body;
  const id = String(item.id || ("news-" + Date.now())).trim();
  const title = String(item.title || "").trim().slice(0, 120);
  const message = String(item.message || "").trim().slice(0, 1000);
  const date = String(item.date || Utilities.formatDate(new Date(), "America/Caracas", "yyyy-MM-dd")).trim();
  const active = item.active !== false;
  const updatedAt = new Date().toISOString();

  if (!title && !message) {
    return { ok: false, message: "Escribe un título o mensaje para la noticia." };
  }

  const sheet = getNewsSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = 0; i < ids.length; i++) {
      if (String(ids[i][0] || "").trim() === id) {
        sheet.getRange(i + 2, 1, 1, 6).setValues([[id, title, message, date, active, updatedAt]]);
        return Object.assign({ ok: true, message: "Noticia actualizada." }, getNewsList_());
      }
    }
  }
  sheet.appendRow([id, title, message, date, active, updatedAt]);
  return Object.assign({ ok: true, message: "Noticia creada." }, getNewsList_());
}

function deleteNewsItem_(body) {
  const pinCheck = verifyBarberPin_(body.pin);
  if (!pinCheck.ok) return pinCheck;

  const id = String(body.id || "").trim();
  if (!id) return { ok: false, message: "ID de noticia inválido." };

  const sheet = getNewsSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return { ok: false, message: "No hay noticias." };

  const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0] || "").trim() === id) {
      sheet.deleteRow(i + 2);
      return Object.assign({ ok: true, message: "Noticia eliminada." }, getNewsList_());
    }
  }
  return { ok: false, message: "No se encontró la noticia." };
}

// --- Lista de Espera "Cazaturnos" (pestaña dedicada: Lista_Espera) ---
const WAITLIST_SHEET_NAME = "Lista_Espera";

function getWaitlistSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(WAITLIST_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(WAITLIST_SHEET_NAME);
    sheet.appendRow(["id", "day", "block", "clientName", "clientPhone", "serviceId", "status", "createdAt"]);
  } else if (sheet.getLastRow() === 0) {
    sheet.appendRow(["id", "day", "block", "clientName", "clientPhone", "serviceId", "status", "createdAt"]);
  }
  return sheet;
}

function getWaitlistEntries_(pin, filterDay, filterBlock) {
  const pinCheck = verifyBarberPin_(pin);
  if (!pinCheck.ok) return pinCheck;

  const sheet = getWaitlistSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return { ok: true, waitlist: [] };
  const timeZone = "America/Caracas";
  const rows = sheet.getRange(2, 1, lastRow - 1, 8).getValues();
  const dayNorm = normalizeText_(filterDay || "");
  const blockNorm = normalizeText_(filterBlock || "");

  const list = rows
    .map(function (r) {
      return {
        id: String(r[0] || "").trim(),
        day: extractDateStr_(r[1], timeZone) || String(r[1] || "").trim(),
        block: normalizeText_(r[2] || "tarde"),
        clientName: String(r[3] || "").trim(),
        clientPhone: String(r[4] || "").trim(),
        serviceId: String(r[5] || "").trim(),
        status: normalizeText_(r[6] || "waiting"),
        createdAt: String(r[7] || "").trim(),
      };
    })
    .filter(function (item) {
      if (!item.id || item.status === "deleted") return false;
      if (dayNorm && normalizeText_(item.day) !== dayNorm) return false;
      if (blockNorm && item.block !== blockNorm) return false;
      return true;
    })
    .sort(function (a, b) {
      const d = String(a.day || "").localeCompare(String(b.day || ""));
      return d !== 0 ? d : String(a.createdAt || "").localeCompare(String(b.createdAt || ""));
    });

  return { ok: true, waitlist: list };
}

function joinWaitlist_(body) {
  const day = String(body.day || "").trim();
  const blockRaw = normalizeText_(body.block || "tarde");
  const block = blockRaw === "manana" || blockRaw === "mañana" ? "manana" : "tarde";
  const clientName = String(body.clientName || "").trim().slice(0, 100);
  const clientPhone = String(body.clientPhone || "").trim().slice(0, 30);
  const serviceId = String(body.serviceId || "").trim().slice(0, 80);

  if (!day || !clientName || !clientPhone) {
    return { ok: false, message: "Faltan nombre, WhatsApp o fecha para anotarte." };
  }

  const sheet = getWaitlistSheet_();
  const normPhone = normalizePhone_(clientPhone);
  const lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    const timeZone = "America/Caracas";
    const rows = sheet.getRange(2, 1, lastRow - 1, 8).getValues();
    for (let i = 0; i < rows.length; i++) {
      const rowDay = extractDateStr_(rows[i][1], timeZone) || String(rows[i][1] || "").trim();
      const rowBlock = normalizeText_(rows[i][2]);
      const rowPhone = normalizePhone_(rows[i][4]);
      const rowStatus = normalizeText_(rows[i][6]);
      if (rowStatus !== "deleted" && rowDay === day && rowBlock === block && rowPhone === normPhone) {
        return {
          ok: true,
          duplicate: true,
          message: "Ya estabas anotado en Cazaturnos para ese día y bloque.",
        };
      }
    }
  }

  const id = "wl-" + Date.now() + "-" + Math.floor(Math.random() * 1000);
  const createdAt = new Date().toISOString();
  sheet.appendRow([id, day, block, clientName, clientPhone, serviceId, "waiting", createdAt]);

  return {
    ok: true,
    message: "¡Listo! Quedaste anotado en la lista de espera Cazaturnos.",
    entry: { id: id, day: day, block: block, clientName: clientName, clientPhone: clientPhone, serviceId: serviceId, status: "waiting", createdAt: createdAt },
  };
}

function updateWaitlistStatus_(body) {
  const pinCheck = verifyBarberPin_(body.pin);
  if (!pinCheck.ok) return pinCheck;

  const id = String(body.id || "").trim();
  const status = normalizeText_(body.status || "notified");
  if (!id) return { ok: false, message: "ID inválido." };

  const sheet = getWaitlistSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return { ok: false, message: "Lista vacía." };

  const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0] || "").trim() === id) {
      if (status === "deleted") {
        sheet.deleteRow(i + 2);
      } else {
        sheet.getRange(i + 2, 7).setValue(status);
      }
      return { ok: true, id: id, status: status, message: "Estado actualizado." };
    }
  }
  return { ok: false, message: "Registro no encontrado." };
}

// --- Pasaporte de Estilo (pestaña dedicada: Pasaporte_Estilo) ---
const STYLE_PASSPORT_SHEET_NAME = "Pasaporte_Estilo";

function getStylePassportSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(STYLE_PASSPORT_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(STYLE_PASSPORT_SHEET_NAME);
    sheet.appendRow(["phone", "clientName", "lastStyle", "fadeLevel", "lastDate", "barberNotes", "updatedAt"]);
  } else if (sheet.getLastRow() === 0) {
    sheet.appendRow(["phone", "clientName", "lastStyle", "fadeLevel", "lastDate", "barberNotes", "updatedAt"]);
  }
  return sheet;
}

function getStylePassportByPhone_(phone, pin) {
  const normalized = normalizePhone_(phone);
  if (!normalized) {
    return { ok: false, message: "Número de WhatsApp inválido." };
  }
  const sheet = getStylePassportSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return { ok: true, found: false, entry: null };

  const isBarber = Boolean(pin) && verifyBarberPin_(pin).ok;
  const timeZone = "America/Caracas";
  const rows = sheet.getRange(2, 1, lastRow - 1, 7).getValues();
  for (let i = 0; i < rows.length; i++) {
    if (normalizePhone_(rows[i][0]) === normalized) {
      const entry = {
        phone: normalized,
        clientName: String(rows[i][1] || "").trim(),
        lastStyle: String(rows[i][2] || "").trim(),
        fadeLevel: String(rows[i][3] || "").trim(),
        lastDate: extractDateStr_(rows[i][4], timeZone) || String(rows[i][4] || "").trim(),
      };
      if (isBarber) {
        entry.barberNotes = String(rows[i][5] || "").trim();
      }
      return { ok: true, found: true, entry: entry };
    }
  }
  return { ok: true, found: false, entry: null };
}

function getAllStylePassports_(pin) {
  const pinCheck = verifyBarberPin_(pin);
  if (!pinCheck.ok) return pinCheck;

  const sheet = getStylePassportSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return { ok: true, entries: [] };

  const timeZone = "America/Caracas";
  const rows = sheet.getRange(2, 1, lastRow - 1, 7).getValues();
  const entries = rows
    .map(function (r) {
      return {
        phone: normalizePhone_(r[0]),
        clientName: String(r[1] || "").trim(),
        lastStyle: String(r[2] || "").trim(),
        fadeLevel: String(r[3] || "").trim(),
        lastDate: extractDateStr_(r[4], timeZone) || String(r[4] || "").trim(),
        barberNotes: String(r[5] || "").trim(),
        updatedAt: String(r[6] || "").trim(),
      };
    })
    .filter(function (e) { return Boolean(e.phone); })
    .sort(function (a, b) {
      return String(b.lastDate || b.updatedAt || "").localeCompare(String(a.lastDate || a.updatedAt || ""));
    });

  return { ok: true, entries: entries };
}

function saveStylePassport_(body) {
  const pinCheck = verifyBarberPin_(body.pin);
  if (!pinCheck.ok) return pinCheck;

  const normalized = normalizePhone_(body.phone);
  if (!normalized) return { ok: false, message: "Teléfono inválido." };

  const clientName = String(body.clientName || "").trim().slice(0, 100);
  const lastStyle = String(body.lastStyle || "").trim().slice(0, 160);
  const fadeLevel = String(body.fadeLevel || "").trim().slice(0, 100);
  const lastDate = String(body.lastDate || Utilities.formatDate(new Date(), "America/Caracas", "yyyy-MM-dd")).trim();
  const barberNotes = String(body.barberNotes || "").trim().slice(0, 500);
  const updatedAt = new Date().toISOString();

  const sheet = getStylePassportSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    const phones = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = 0; i < phones.length; i++) {
      if (normalizePhone_(phones[i][0]) === normalized) {
        sheet.getRange(i + 2, 1, 1, 7).setValues([
          [normalized, clientName, lastStyle, fadeLevel, lastDate, barberNotes, updatedAt],
        ]);
        return {
          ok: true,
          message: "Pasaporte de Estilo actualizado.",
          entry: { phone: normalized, clientName: clientName, lastStyle: lastStyle, fadeLevel: fadeLevel, lastDate: lastDate, barberNotes: barberNotes },
        };
      }
    }
  }

  sheet.appendRow([normalized, clientName, lastStyle, fadeLevel, lastDate, barberNotes, updatedAt]);
  return {
    ok: true,
    message: "Pasaporte de Estilo guardado.",
    entry: { phone: normalized, clientName: clientName, lastStyle: lastStyle, fadeLevel: fadeLevel, lastDate: lastDate, barberNotes: barberNotes },
  };
}

function recordStyleLastCut_(body) {
  const normalized = normalizePhone_(body.phone || body.clientPhone);
  if (!normalized) return { ok: false, message: "Teléfono inválido." };

  const clientName = String(body.clientName || "").trim().slice(0, 100);
  const lastStyle = String(body.lastStyle || "").trim().slice(0, 160);
  const lastDate = String(body.lastDate || body.day || Utilities.formatDate(new Date(), "America/Caracas", "yyyy-MM-dd")).trim();
  const updatedAt = new Date().toISOString();

  const sheet = getStylePassportSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    const rows = sheet.getRange(2, 1, lastRow - 1, 7).getValues();
    for (let i = 0; i < rows.length; i++) {
      if (normalizePhone_(rows[i][0]) === normalized) {
        // Preserva siempre fadeLevel y barberNotes internos
        const keepName = clientName || String(rows[i][1] || "").trim();
        const keepStyle = lastStyle || String(rows[i][2] || "").trim();
        const keepFade = String(rows[i][3] || "").trim();
        const keepNotes = String(rows[i][5] || "").trim();
        sheet.getRange(i + 2, 1, 1, 7).setValues([
          [normalized, keepName, keepStyle, keepFade, lastDate, keepNotes, updatedAt],
        ]);
        return { ok: true };
      }
    }
  }

  sheet.appendRow([normalized, clientName, lastStyle, "", lastDate, "", updatedAt]);
  return { ok: true };
}

// --- 1. Radar de Clientes Inactivos (Modo Barbero) ---
function parseDateUtcNoon_(dateStr) {
  const m = String(dateStr || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
}

function getInactiveClientsRadar_(pin) {
  const pinCheck = verifyBarberPin_(pin);
  if (!pinCheck.ok) return pinCheck;

  const timeZone = "America/Caracas";
  const todayStr = Utilities.formatDate(new Date(), timeZone, "yyyy-MM-dd");
  const todayUtc = parseDateUtcNoon_(todayStr);

  // 1) Citas activas/próximas para excluir clientes con reserva y sugerir 2 horarios libres
  const bookingsSheet = getBookingsSheet_();
  const bookings = readBookings_(bookingsSheet);
  const upcomingByPhone = {};
  bookings.forEach(function (b) {
    if (!b.day || b.day < todayStr) return;
    const p = normalizePhone_(b.clientPhone);
    if (!p) return;
    if (!upcomingByPhone[p] || b.day < upcomingByPhone[p].day) {
      upcomingByPhone[p] = { day: b.day, slot: b.slot || "" };
    }
  });

  // 2) Mapa de clientes desde Pasaporte_Estilo (fuente principal de última visita)
  const clientsByPhone = {};
  const passportSheet = getStylePassportSheet_();
  const pLastRow = passportSheet.getLastRow();
  if (pLastRow >= 2) {
    const pRows = passportSheet.getRange(2, 1, pLastRow - 1, 7).getValues();
    pRows.forEach(function (r) {
      const phone = normalizePhone_(r[0]);
      if (!phone) return;
      const lastDate = extractDateStr_(r[4], timeZone) || extractDateStr_(r[6], timeZone) || "";
      clientsByPhone[phone] = {
        phone: phone,
        clientName: String(r[1] || "").trim() || "Cliente",
        lastStyle: String(r[2] || "").trim(),
        fadeLevel: String(r[3] || "").trim(),
        lastDate: lastDate,
        barberNotes: String(r[5] || "").trim(),
        source: "Pasaporte_Estilo",
      };
    });
  }

  // 3) Respaldo desde Fidelizacion para clientes que reservaron antes de Pasaporte_Estilo
  const loyaltySheet = getLoyaltySheet_();
  const lLastRow = loyaltySheet.getLastRow();
  if (lLastRow >= 2) {
    const lRows = loyaltySheet.getRange(2, 1, lLastRow - 1, 6).getValues();
    lRows.forEach(function (r) {
      const phone = normalizePhone_(r[0]);
      if (!phone) return;
      const lastDate = extractDateStr_(r[4], timeZone) || "";
      if (!clientsByPhone[phone]) {
        clientsByPhone[phone] = {
          phone: phone,
          clientName: String(r[1] || "").trim() || "Cliente",
          lastStyle: "",
          fadeLevel: "",
          lastDate: lastDate,
          barberNotes: "",
          source: "Fidelizacion",
        };
      } else if (!clientsByPhone[phone].lastDate && lastDate) {
        clientsByPhone[phone].lastDate = lastDate;
      }
    });
  }

  // 4) Resúmenes de bonos activos por cliente
  const activeBonosByPhone = {};
  const bonosRes = getAllBonos_(pin);
  if (bonosRes && bonosRes.ok && Array.isArray(bonosRes.bonos)) {
    bonosRes.bonos.forEach(function (bono) {
      if (!bono.phone || bono.status === "cancelled" || bono.status === "exhausted") return;
      if (!activeBonosByPhone[bono.phone]) {
        activeBonosByPhone[bono.phone] = {
          remainingSessions: 0,
          count: 0,
          hasPending: false,
        };
      }
      if (isTruthyVerified_(bono.Capture_Verificado)) {
        activeBonosByPhone[bono.phone].remainingSessions += Number(bono.remainingSessions) || 0;
        activeBonosByPhone[bono.phone].count += 1;
      } else {
        activeBonosByPhone[bono.phone].hasPending = true;
      }
    });
  }

  const clients = Object.keys(clientsByPhone)
    .map(function (phone) {
      const c = clientsByPhone[phone];
      const visitUtc = parseDateUtcNoon_(c.lastDate);
      const daysInactive = visitUtc !== null && todayUtc !== null
        ? Math.floor((todayUtc - visitUtc) / 86400000)
        : null;
      const upcoming = upcomingByPhone[phone] || null;
      return {
        phone: c.phone,
        clientName: c.clientName,
        lastStyle: c.lastStyle,
        fadeLevel: c.fadeLevel,
        lastDate: c.lastDate,
        barberNotes: c.barberNotes,
        source: c.source,
        daysInactive: daysInactive,
        hasUpcomingBooking: Boolean(upcoming),
        upcomingBooking: upcoming,
        bonoSummary: activeBonosByPhone[phone] || null,
      };
    })
    .filter(function (c) {
      return c.lastDate && c.daysInactive !== null && c.daysInactive >= 0;
    })
    .sort(function (a, b) {
      return (b.daysInactive || 0) - (a.daysInactive || 0);
    });

  return {
    ok: true,
    today: todayStr,
    clients: clients,
    bookings: bookings,
  };
}

// --- 2. Bonos / Paquetes Prepagos Simples (pestaña dedicada: Bonos_Prepago) ---
const BONOS_SHEET_NAME = "Bonos_Prepago";
const BONOS_HEADERS = [
  "id",
  "phone",
  "clientName",
  "packageId",
  "packageName",
  "totalSessions",
  "usedSessions",
  "remainingSessions",
  "priceUsd",
  "paymentRef",
  "captureUrl",
  "Capture_Verificado",
  "status",
  "createdAt",
  "updatedAt",
  "historyJson",
];

function isTruthyVerified_(val) {
  const s = normalizeText_(val);
  return val === true || s === "si" || s === "sí" || s === "true" || s === "1" || s === "verificado";
}

function getBonosSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(BONOS_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(BONOS_SHEET_NAME);
    sheet.appendRow(BONOS_HEADERS);
  } else if (sheet.getLastRow() === 0) {
    sheet.appendRow(BONOS_HEADERS);
  }
  return sheet;
}

function parseBonoHistory_(raw) {
  try {
    const parsed = JSON.parse(String(raw || "[]"));
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

function parseBonoRow_(r) {
  const total = Math.max(1, Number(r[5]) || 1);
  const used = Math.max(0, Math.min(total, Number(r[6]) || 0));
  const remaining = Math.max(0, total - used);
  const verified = isTruthyVerified_(r[11]);
  let status = normalizeText_(r[12] || "");
  if (!status || status === "active" || status === "pending_verification" || status === "exhausted") {
    if (remaining <= 0) {
      status = "exhausted";
    } else if (verified) {
      status = "active";
    } else {
      status = "pending_verification";
    }
  }
  return {
    id: String(r[0] || "").trim(),
    phone: normalizePhone_(r[1]),
    clientName: String(r[2] || "").trim(),
    packageId: String(r[3] || "").trim(),
    packageName: String(r[4] || "").trim(),
    totalSessions: total,
    usedSessions: used,
    remainingSessions: remaining,
    priceUsd: Number(r[8]) || 0,
    paymentRef: String(r[9] || "").trim(),
    captureUrl: String(r[10] || "").trim(),
    Capture_Verificado: verified ? "SI" : "NO",
    status: status,
    createdAt: String(r[13] || "").trim(),
    updatedAt: String(r[14] || "").trim(),
    history: parseBonoHistory_(r[15]),
  };
}

function getAllBonos_(pin) {
  const pinCheck = verifyBarberPin_(pin);
  if (!pinCheck.ok) return pinCheck;

  const sheet = getBonosSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return { ok: true, bonos: [] };

  const rows = sheet.getRange(2, 1, lastRow - 1, BONOS_HEADERS.length).getValues();
  const bonos = rows
    .map(parseBonoRow_)
    .filter(function (b) { return Boolean(b.id && b.phone); })
    .sort(function (a, b) {
      return String(b.updatedAt || b.createdAt || "").localeCompare(String(a.updatedAt || a.createdAt || ""));
    });

  return { ok: true, bonos: bonos };
}

function getBonosByPhone_(phone, pin) {
  const normalized = normalizePhone_(phone);
  if (!normalized) {
    return { ok: false, message: "Número de WhatsApp inválido." };
  }
  const sheet = getBonosSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) {
    return { ok: true, phone: normalized, bonos: [], totalRemainingSessions: 0 };
  }

  const isBarber = Boolean(pin) && verifyBarberPin_(pin).ok;
  const rows = sheet.getRange(2, 1, lastRow - 1, BONOS_HEADERS.length).getValues();
  let totalRemaining = 0;
  const bonos = rows
    .map(parseBonoRow_)
    .filter(function (b) {
      return b.id && b.phone === normalized && b.status !== "cancelled";
    })
    .map(function (b) {
      if (b.Capture_Verificado === "SI" && b.remainingSessions > 0) {
        totalRemaining += b.remainingSessions;
      }
      if (isBarber) return b;
      return {
        id: b.id,
        phone: b.phone,
        clientName: b.clientName,
        packageId: b.packageId,
        packageName: b.packageName,
        totalSessions: b.totalSessions,
        usedSessions: b.usedSessions,
        remainingSessions: b.remainingSessions,
        priceUsd: b.priceUsd,
        Capture_Verificado: b.Capture_Verificado,
        status: b.status,
        createdAt: b.createdAt,
        updatedAt: b.updatedAt,
      };
    });

  return {
    ok: true,
    phone: normalized,
    bonos: bonos,
    totalRemainingSessions: totalRemaining,
  };
}

function saveBono_(body) {
  const pinCheck = verifyBarberPin_(body.pin);
  if (!pinCheck.ok) return pinCheck;

  const bono = body.bono || body;
  const phone = normalizePhone_(bono.phone);
  if (!phone) return { ok: false, message: "WhatsApp del cliente inválido." };

  const id = String(bono.id || ("bono-" + Date.now() + "-" + Math.floor(Math.random() * 1000))).trim();
  const clientName = String(bono.clientName || "").trim().slice(0, 100) || "Cliente";
  const packageId = String(bono.packageId || "custom").trim().slice(0, 60);
  const packageName = String(bono.packageName || "").trim().slice(0, 120) || "Bono prepago";
  const totalSessions = Math.max(1, Math.min(20, Math.round(Number(bono.totalSessions) || 3)));
  const priceUsd = Math.max(0, Number(bono.priceUsd) || 0);
  const paymentRef = String(bono.paymentRef || "").trim().slice(0, 60);
  const captureUrl = String(bono.captureUrl || "").trim().slice(0, 500);
  const verified = isTruthyVerified_(bono.Capture_Verificado);
  const now = new Date().toISOString();

  const sheet = getBonosSheet_();
  const lastRow = sheet.getLastRow();

  if (lastRow >= 2) {
    const rows = sheet.getRange(2, 1, lastRow - 1, BONOS_HEADERS.length).getValues();
    for (let i = 0; i < rows.length; i++) {
      if (String(rows[i][0] || "").trim() === id) {
        const prev = parseBonoRow_(rows[i]);
        const used = Math.min(totalSessions, prev.usedSessions);
        const remaining = Math.max(0, totalSessions - used);
        const keepDoubtful = !verified && prev.status === "doubtful";
        const status = keepDoubtful
          ? "doubtful"
          : (remaining <= 0 ? "exhausted" : (verified ? "active" : "pending_verification"));
        const history = prev.history.slice();
        history.push({ at: now, action: "edit", verified: verified });
        const rowValues = [
          id, phone, clientName, packageId, packageName, totalSessions, used, remaining,
          priceUsd, paymentRef, captureUrl, verified ? "SI" : "NO", status,
          prev.createdAt || now, now, JSON.stringify(history.slice(-30)),
        ];
        sheet.getRange(i + 2, 1, 1, BONOS_HEADERS.length).setValues([rowValues]);
        const updatedBono = parseBonoRow_(rowValues);
        let syncedFinanceEntry = null;
        if (verified && priceUsd > 0) {
          const finRes = saveFinanceEntryInternal_({
            date: extractDateStr_(prev.createdAt || now, "America/Caracas") || Utilities.formatDate(new Date(), "America/Caracas", "yyyy-MM-dd"),
            kind: "income",
            category: "bono",
            description: "Bono: " + packageName + " (" + totalSessions + " ses.)",
            clientName: clientName,
            clientPhone: phone,
            paymentMethod: "pago_movil",
            amountUsd: priceUsd,
            bcvRate: bono.bcvRate,
            amountBs: bono.amountBs,
            status: "confirmed",
            origin: "auto_capture",
            sourceRef: "bono:" + id,
          });
          syncedFinanceEntry = finRes && finRes.entry ? finRes.entry : null;
        } else if (!verified && !keepDoubtful) {
          if ((captureUrl || paymentRef) && priceUsd > 0) {
            const finRes = saveFinanceEntryInternal_({
              date: extractDateStr_(prev.createdAt || now, "America/Caracas") || Utilities.formatDate(new Date(), "America/Caracas", "yyyy-MM-dd"),
              kind: "income",
              category: "bono",
              description: "Bono: " + packageName + " (" + totalSessions + " ses.)",
              clientName: clientName,
              clientPhone: phone,
              paymentMethod: "pago_movil",
              amountUsd: priceUsd,
              bcvRate: bono.bcvRate,
              amountBs: bono.amountBs,
              status: "pending",
              origin: "auto_capture",
              sourceRef: "bono:" + id,
            });
            syncedFinanceEntry = finRes && finRes.entry ? finRes.entry : null;
          } else {
            const upd = updateFinanceStatusBySourceRef_("bono:" + id, "pending");
            if (upd && typeof upd === "object") syncedFinanceEntry = upd;
          }
        }
        logNotificationEvent_({
          type: verified ? "bono_retouch" : "payment_pending",
          title: verified ? "Bono actualizado (verificado)" : "Bono pendiente de Pago Móvil",
          message: clientName + " — " + packageName + " (" + remaining + "/" + totalSessions + " ses., $" + priceUsd + " USD)" + (paymentRef ? " · Ref: " + paymentRef : ""),
          clientName: clientName,
          clientPhone: phone,
          refId: id,
          meta: { packageName: packageName, remainingSessions: remaining, totalSessions: totalSessions, verified: verified, paymentRef: paymentRef },
        });
        return { ok: true, message: "Bono actualizado.", bono: updatedBono, financeEntry: syncedFinanceEntry };
      }
    }
  }

  const used = 0;
  const remaining = totalSessions;
  const status = verified ? "active" : "pending_verification";
  const history = [{ at: now, action: "created", delta: totalSessions, verified: verified, paymentRef: paymentRef }];
  const rowValues = [
    id, phone, clientName, packageId, packageName, totalSessions, used, remaining,
    priceUsd, paymentRef, captureUrl, verified ? "SI" : "NO", status,
    now, now, JSON.stringify(history),
  ];
  sheet.appendRow(rowValues);
  const createdBono = parseBonoRow_(rowValues);
  let syncedCreatedFinance = null;
  if (verified && priceUsd > 0) {
    const finRes = saveFinanceEntryInternal_({
      date: Utilities.formatDate(new Date(), "America/Caracas", "yyyy-MM-dd"),
      kind: "income",
      category: "bono",
      description: "Bono: " + packageName + " (" + totalSessions + " ses.)",
      clientName: clientName,
      clientPhone: phone,
      paymentMethod: "pago_movil",
      amountUsd: priceUsd,
      bcvRate: bono.bcvRate,
      amountBs: bono.amountBs,
      status: "confirmed",
      origin: "auto_capture",
      sourceRef: "bono:" + id,
    });
    syncedCreatedFinance = finRes && finRes.entry ? finRes.entry : null;
  } else if (!verified && (captureUrl || paymentRef) && priceUsd > 0) {
    const finRes = saveFinanceEntryInternal_({
      date: Utilities.formatDate(new Date(), "America/Caracas", "yyyy-MM-dd"),
      kind: "income",
      category: "bono",
      description: "Bono: " + packageName + " (" + totalSessions + " ses.)",
      clientName: clientName,
      clientPhone: phone,
      paymentMethod: "pago_movil",
      amountUsd: priceUsd,
      bcvRate: bono.bcvRate,
      amountBs: bono.amountBs,
      status: "pending",
      origin: "auto_capture",
      sourceRef: "bono:" + id,
    });
    syncedCreatedFinance = finRes && finRes.entry ? finRes.entry : null;
  }
  logNotificationEvent_({
    type: verified ? "bono_retouch" : "payment_pending",
    title: verified ? "Nuevo bono activo" : "Pago Móvil pendiente (Bono)",
    message: clientName + " — " + packageName + " (" + totalSessions + " ses., $" + priceUsd + " USD)" + (paymentRef ? " · Ref: " + paymentRef : ""),
    clientName: clientName,
    clientPhone: phone,
    refId: id,
    meta: { packageName: packageName, remainingSessions: remaining, totalSessions: totalSessions, verified: verified, paymentRef: paymentRef },
  });
  return { ok: true, message: "Bono registrado correctamente.", bono: createdBono, financeEntry: syncedCreatedFinance };
}

function verifyBonoPayment_(body) {
  const pinCheck = verifyBarberPin_(body.pin);
  if (!pinCheck.ok) return pinCheck;

  const id = String(body.id || "").trim();
  if (!id) return { ok: false, message: "ID de bono inválido." };
  const statusReq = normalizeText_(body.status || "");
  const isDoubtful = Boolean(body.doubtful) || statusReq === "dudoso" || statusReq === "doubtful";
  const verified = isDoubtful ? false : isTruthyVerified_(body.verified !== undefined ? body.verified : body.Capture_Verificado);
  const paymentRef = body.paymentRef !== undefined ? String(body.paymentRef || "").trim().slice(0, 60) : null;

  const sheet = getBonosSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return { ok: false, message: "No hay bonos registrados." };

  const rows = sheet.getRange(2, 1, lastRow - 1, BONOS_HEADERS.length).getValues();
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i][0] || "").trim() === id) {
      const prev = parseBonoRow_(rows[i]);
      const now = new Date().toISOString();
      const nextRef = paymentRef !== null ? paymentRef : prev.paymentRef;
      const nextStatus = isDoubtful
        ? "doubtful"
        : (prev.remainingSessions <= 0 ? "exhausted" : (verified ? "active" : "pending_verification"));
      const history = prev.history.slice();
      history.push({ at: now, action: isDoubtful ? "payment_doubtful" : (verified ? "payment_verified" : "payment_unverified"), paymentRef: nextRef });
      const rowValues = [
        prev.id, prev.phone, prev.clientName, prev.packageId, prev.packageName,
        prev.totalSessions, prev.usedSessions, prev.remainingSessions, prev.priceUsd,
        nextRef, prev.captureUrl, verified ? "SI" : "NO", nextStatus,
        prev.createdAt || now, now, JSON.stringify(history.slice(-30)),
      ];
      sheet.getRange(i + 2, 1, 1, BONOS_HEADERS.length).setValues([rowValues]);
      const verifiedBono = parseBonoRow_(rowValues);
      let syncedFinanceEntry = null;
      if (isDoubtful) {
        const upd = updateFinanceStatusBySourceRef_("bono:" + prev.id, "doubtful");
        if (upd && typeof upd === "object") {
          syncedFinanceEntry = upd;
        } else if (prev.priceUsd > 0) {
          const finRes = saveFinanceEntryInternal_({
            date: extractDateStr_(prev.createdAt || now, "America/Caracas") || Utilities.formatDate(new Date(), "America/Caracas", "yyyy-MM-dd"),
            kind: "income",
            category: "bono",
            description: "Bono: " + prev.packageName + " (" + prev.totalSessions + " ses.)",
            clientName: prev.clientName,
            clientPhone: prev.phone,
            paymentMethod: "pago_movil",
            amountUsd: prev.priceUsd,
            bcvRate: body.bcvRate,
            amountBs: body.amountBs,
            status: "doubtful",
            origin: "auto_capture",
            sourceRef: "bono:" + prev.id,
          });
          syncedFinanceEntry = finRes && finRes.entry ? finRes.entry : null;
        }
      } else if (verified && prev.priceUsd > 0) {
        const finRes = saveFinanceEntryInternal_({
          date: extractDateStr_(prev.createdAt || now, "America/Caracas") || Utilities.formatDate(new Date(), "America/Caracas", "yyyy-MM-dd"),
          kind: "income",
          category: "bono",
          description: "Bono: " + prev.packageName + " (" + prev.totalSessions + " ses.)",
          clientName: prev.clientName,
          clientPhone: prev.phone,
          paymentMethod: "pago_movil",
          amountUsd: prev.priceUsd,
          bcvRate: body.bcvRate,
          amountBs: body.amountBs,
          status: "confirmed",
          origin: "auto_capture",
          sourceRef: "bono:" + prev.id,
        });
        syncedFinanceEntry = finRes && finRes.entry ? finRes.entry : null;
      } else if (!verified) {
        const upd = updateFinanceStatusBySourceRef_("bono:" + prev.id, "pending");
        if (upd && typeof upd === "object") syncedFinanceEntry = upd;
      }
      logNotificationEvent_({
        type: verified ? "bono_retouch" : "payment_pending",
        title: isDoubtful ? "Pago Móvil de bono dudoso" : (verified ? "Pago Móvil de bono verificado" : "Bono marcado pendiente"),
        message: prev.clientName + " — " + prev.packageName + (nextRef ? " · Ref: " + nextRef : ""),
        clientName: prev.clientName,
        clientPhone: prev.phone,
        refId: prev.id,
        meta: { packageName: prev.packageName, remainingSessions: prev.remainingSessions, totalSessions: prev.totalSessions, verified: verified, doubtful: isDoubtful, paymentRef: nextRef },
      });
      return {
        ok: true,
        message: isDoubtful
          ? "Bono marcado como dudoso (no suma en Finanzas)."
          : (verified ? "Pago Móvil verificado. Bono activado." : "Bono marcado como pendiente de verificación."),
        bono: verifiedBono,
        financeEntry: syncedFinanceEntry,
      };
    }
  }
  return { ok: false, message: "Bono no encontrado." };
}

function redeemBonoSession_(body) {
  const pinCheck = verifyBarberPin_(body.pin);
  if (!pinCheck.ok) return pinCheck;

  const id = String(body.id || "").trim();
  const phone = normalizePhone_(body.phone || "");
  const note = String(body.note || "Asistió a cita").trim().slice(0, 120);

  const sheet = getBonosSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return { ok: false, message: "No hay bonos registrados." };

  const rows = sheet.getRange(2, 1, lastRow - 1, BONOS_HEADERS.length).getValues();
  let targetIdx = -1;
  for (let i = 0; i < rows.length; i++) {
    const parsed = parseBonoRow_(rows[i]);
    if (id && parsed.id === id) {
      targetIdx = i;
      break;
    }
    if (!id && phone && parsed.phone === phone && parsed.Capture_Verificado === "SI" && parsed.remainingSessions > 0) {
      targetIdx = i;
      break;
    }
  }
  if (targetIdx === -1) {
    return { ok: false, message: "No se encontró un bono activo con sesiones disponibles." };
  }

  const prev = parseBonoRow_(rows[targetIdx]);
  if (prev.Capture_Verificado !== "SI") {
    return { ok: false, message: "Primero verifica el capture de Pago Móvil (Capture_Verificado) antes de descontar sesiones." };
  }
  if (prev.remainingSessions <= 0) {
    return { ok: false, message: "Este bono ya no tiene sesiones restantes." };
  }

  const now = new Date().toISOString();
  const nextUsed = prev.usedSessions + 1;
  const nextRemaining = Math.max(0, prev.totalSessions - nextUsed);
  const nextStatus = nextRemaining <= 0 ? "exhausted" : "active";
  const history = prev.history.slice();
  history.push({ at: now, action: "redeem", delta: -1, note: note });

  const rowValues = [
    prev.id, prev.phone, prev.clientName, prev.packageId, prev.packageName,
    prev.totalSessions, nextUsed, nextRemaining, prev.priceUsd,
    prev.paymentRef, prev.captureUrl, prev.Capture_Verificado, nextStatus,
    prev.createdAt || now, now, JSON.stringify(history.slice(-30)),
  ];
  sheet.getRange(targetIdx + 2, 1, 1, BONOS_HEADERS.length).setValues([rowValues]);
  const redeemedBono = parseBonoRow_(rowValues);
  logNotificationEvent_({
    type: "bono_retouch",
    title: nextRemaining > 0 ? "Sesión de bono descontada" : "Bono agotado",
    message: prev.clientName + " — " + prev.packageName + ". Quedan " + nextRemaining + " de " + prev.totalSessions + " sesiones.",
    clientName: prev.clientName,
    clientPhone: prev.phone,
    refId: prev.id,
    meta: { packageName: prev.packageName, remainingSessions: nextRemaining, totalSessions: prev.totalSessions, note: note },
  });

  return {
    ok: true,
    message: nextRemaining > 0
      ? "Sesión descontada. Quedan " + nextRemaining + " de " + prev.totalSessions + "."
      : "Última sesión descontada. Bono agotado.",
    bono: redeemedBono,
  };
}

function deleteBono_(body) {
  const pinCheck = verifyBarberPin_(body.pin);
  if (!pinCheck.ok) return pinCheck;

  const id = String(body.id || "").trim();
  if (!id) return { ok: false, message: "ID de bono inválido." };

  const sheet = getBonosSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return { ok: false, message: "No hay bonos." };

  const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0] || "").trim() === id) {
      sheet.deleteRow(i + 2);
      deleteFinanceBySourceRef_("bono:" + id, true);
      return { ok: true, id: id, message: "Bono eliminado." };
    }
  }
  return { ok: false, message: "No se encontró el bono." };
}

// --- 3. Sistema de Notificaciones (pestaña dedicada: Notificaciones_Log) ---
const NOTIFICATIONS_SHEET_NAME = "Notificaciones_Log";
const NOTIFICATIONS_HEADERS = [
  "event_id",
  "type",
  "title",
  "message",
  "clientName",
  "clientPhone",
  "day",
  "slot",
  "refId",
  "metaJson",
  "createdAt",
  "read",
];

function getNotificationsSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(NOTIFICATIONS_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(NOTIFICATIONS_SHEET_NAME);
    sheet.appendRow(NOTIFICATIONS_HEADERS);
  } else if (sheet.getLastRow() === 0) {
    sheet.appendRow(NOTIFICATIONS_HEADERS);
  }
  return sheet;
}

function dispatchExternalNotification_(entry) {
  try {
    const props = PropertiesService.getScriptProperties();
    const tgToken = String(props.getProperty("TELEGRAM_BOT_TOKEN") || "").trim();
    const tgChatId = String(props.getProperty("TELEGRAM_CHAT_ID") || "").trim();
    const webhookUrl = String(props.getProperty("NOTIFY_WEBHOOK_URL") || "").trim();

    if (tgToken && tgChatId) {
      const text = [
        "💈 ManuBarbershop — " + entry.title,
        entry.message,
        entry.clientPhone ? "Tel: " + entry.clientPhone : "",
      ].filter(Boolean).join("\n");
      UrlFetchApp.fetch("https://api.telegram.org/bot" + tgToken + "/sendMessage", {
        method: "post",
        contentType: "application/json",
        payload: JSON.stringify({
          chat_id: tgChatId,
          text: text,
          disable_web_page_preview: true,
        }),
        muteHttpExceptions: true,
      });
    }

    if (webhookUrl && /^https?:\/\//i.test(webhookUrl)) {
      UrlFetchApp.fetch(webhookUrl, {
        method: "post",
        contentType: "application/json",
        payload: JSON.stringify({
          source: "ManuBarbershop",
          event: entry,
          content: "💈 " + entry.title + ": " + entry.message,
        }),
        muteHttpExceptions: true,
      });
    }
  } catch (err) {
    Logger.log("Aviso externo opcional falló (no bloqueante): " + err);
  }
}

function logNotificationEvent_(evt) {
  try {
    const now = new Date().toISOString();
    const eventId = String(evt.event_id || ("evt-" + Date.now() + "-" + Math.floor(Math.random() * 10000))).trim();
    const type = normalizeText_(evt.type || "new_booking");
    const title = String(evt.title || "Alerta").trim().slice(0, 120);
    const message = String(evt.message || "").trim().slice(0, 500);
    const clientName = String(evt.clientName || "").trim().slice(0, 100);
    const clientPhone = String(evt.clientPhone || "").trim().slice(0, 30);
    const day = String(evt.day || "").trim().slice(0, 20);
    const slot = String(evt.slot || "").trim().slice(0, 20);
    const refId = String(evt.refId || "").trim().slice(0, 120);
    const metaObj = evt.meta && typeof evt.meta === "object" ? evt.meta : {};
    const metaJson = JSON.stringify(metaObj);

    const sheet = getNotificationsSheet_();
    sheet.appendRow([
      eventId,
      type,
      title,
      message,
      clientName,
      clientPhone,
      day,
      slot,
      refId,
      metaJson,
      now,
      "NO",
    ]);

    const entry = {
      event_id: eventId,
      type: type,
      title: title,
      message: message,
      clientName: clientName,
      clientPhone: clientPhone,
      day: day,
      slot: slot,
      refId: refId,
      meta: metaObj,
      createdAt: now,
      read: false,
    };
    dispatchExternalNotification_(entry);
    return entry;
  } catch (err) {
    Logger.log("Error registrando notificación: " + err);
    return null;
  }
}

function parseNotificationRow_(r) {
  let meta = {};
  try {
    meta = JSON.parse(String(r[9] || "{}"));
  } catch (e) {
    meta = {};
  }
  const readRaw = normalizeText_(r[11]);
  const isRead = readRaw === "si" || readRaw === "sí" || readRaw === "true" || readRaw === "1";
  return {
    event_id: String(r[0] || "").trim(),
    type: normalizeText_(r[1] || "new_booking"),
    title: String(r[2] || "").trim(),
    message: String(r[3] || "").trim(),
    clientName: String(r[4] || "").trim(),
    clientPhone: String(r[5] || "").trim(),
    day: String(r[6] || "").trim(),
    slot: String(r[7] || "").trim(),
    refId: String(r[8] || "").trim(),
    meta: meta,
    createdAt: String(r[10] || "").trim(),
    read: isRead,
  };
}

function getNotifications_(params) {
  const pinCheck = verifyBarberPin_(params.pin);
  if (!pinCheck.ok) return pinCheck;

  const sheet = getNotificationsSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) {
    return {
      ok: true,
      notifications: [],
      latestEventId: "",
      latestTimestamp: "",
      totalCount: 0,
      incremental: Boolean(params.since || params.lastEventId),
    };
  }

  const limit = Math.max(1, Math.min(200, Number(params.limit) || 60));
  const sinceStr = String(params.since || "").trim();
  const sinceMs = sinceStr ? Date.parse(sinceStr) : NaN;
  const lastEventId = String(params.lastEventId || "").trim();
  const typeFilter = normalizeText_(params.type || "");

  const rows = sheet.getRange(2, 1, lastRow - 1, NOTIFICATIONS_HEADERS.length).getValues();
  let startIdx = 0;
  let incremental = false;

  if (lastEventId) {
    for (let i = rows.length - 1; i >= 0; i--) {
      if (String(rows[i][0] || "").trim() === lastEventId) {
        startIdx = i + 1;
        incremental = true;
        break;
      }
    }
  }

  let items = [];
  for (let i = startIdx; i < rows.length; i++) {
    const item = parseNotificationRow_(rows[i]);
    if (!item.event_id) continue;
    if (!incremental && Number.isFinite(sinceMs)) {
      const itemMs = item.createdAt ? Date.parse(item.createdAt) : NaN;
      if (Number.isFinite(itemMs) && itemMs <= sinceMs) continue;
    }
    if (typeFilter && typeFilter !== "all" && item.type !== typeFilter) continue;
    items.push(item);
  }
  if (!incremental && Number.isFinite(sinceMs)) {
    incremental = true;
  }

  const lastRowParsed = parseNotificationRow_(rows[rows.length - 1]);
  // Si no es incremental, devolver solo los últimos `limit` eventos más recientes primero
  if (!incremental && items.length > limit) {
    items = items.slice(items.length - limit);
  }
  items.reverse();

  return {
    ok: true,
    notifications: items,
    latestEventId: lastRowParsed.event_id || "",
    latestTimestamp: lastRowParsed.createdAt || "",
    totalCount: rows.length,
    incremental: incremental,
  };
}

function markNotificationRead_(body) {
  const pinCheck = verifyBarberPin_(body.pin);
  if (!pinCheck.ok) return pinCheck;

  const sheet = getNotificationsSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return { ok: true, updated: 0 };

  const markAll = Boolean(body.markAll);
  const eventId = String(body.event_id || body.eventId || "").trim();
  const readVal = body.read === false ? "NO" : "SI";

  if (markAll) {
    const range = sheet.getRange(2, 12, lastRow - 1, 1);
    const vals = range.getValues().map(function () { return ["SI"]; });
    range.setValues(vals);
    return { ok: true, updated: vals.length };
  }
  if (!eventId) return { ok: false, message: "Falta event_id." };

  const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0] || "").trim() === eventId) {
      sheet.getRange(i + 2, 12).setValue(readVal);
      return { ok: true, event_id: eventId, read: readVal === "SI", updated: 1 };
    }
  }
  return { ok: false, message: "Notificación no encontrada." };
}

function clearReadNotifications_(body) {
  const pinCheck = verifyBarberPin_(body.pin);
  if (!pinCheck.ok) return pinCheck;

  const sheet = getNotificationsSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return { ok: true, deleted: 0 };

  const readIds = Array.isArray(body.readIds) ? body.readIds.map(function (x) { return String(x || "").trim(); }) : [];
  const rows = sheet.getRange(2, 1, lastRow - 1, NOTIFICATIONS_HEADERS.length).getValues();
  let deleted = 0;
  for (let i = rows.length - 1; i >= 0; i--) {
    const id = String(rows[i][0] || "").trim();
    const readRaw = normalizeText_(rows[i][11]);
    const isRead = readRaw === "si" || readRaw === "sí" || readRaw === "true" || readRaw === "1";
    if (isRead || (id && readIds.indexOf(id) !== -1)) {
      sheet.deleteRow(i + 2);
      deleted++;
    }
  }
  return { ok: true, deleted: deleted, message: "Alertas leídas limpiadas." };
}

function handleUploadCapture_(body) {
  let fileUrl = "";
  let uploadError = "";
  if (body.base64) {
    try {
      const folderName = "ManuBarbershop_Captures";
      const folders = DriveApp.getFoldersByName(folderName);
      const folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(folderName);
      const bytes = Utilities.base64Decode(String(body.base64));
      const blob = Utilities.newBlob(
        bytes,
        String(body.mimeType || "image/jpeg"),
        String(body.fileName || "capture.jpg")
      );
      const file = folder.createFile(blob);
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      fileUrl = file.getUrl();
    } catch (err) {
      uploadError = String(err);
      Logger.log("Error subiendo capture a Drive (se registra igual la alerta): " + err);
    }
  }

  const clientName = String(body.clientName || "").trim() || "Cliente";
  const clientPhone = String(body.clientPhone || "").trim();
  const paymentRef = String(body.paymentRef || "").trim();
  const day = String(body.day || "").trim();
  const slot = normalizeSlot_(body.slot || "");
  const serviceId = String(body.serviceId || "").trim();
  const serviceName = String(body.serviceName || "").trim();
  const amountUsd = Number(body.amountUsd);
  const bcvInfo = getBcvRateInfo_();
  const bcvRate = Number(body.bcvRate) > 0 ? Number(body.bcvRate) : (Number(bcvInfo.bcvRate) || 0);
  const resolvedUsd = Number.isFinite(amountUsd) && amountUsd >= 0 ? amountUsd : getFallbackBookingUsd_(serviceId, day + "|" + slot);
  const amountBs = Number(body.amountBs) > 0
    ? Number(body.amountBs)
    : (bcvRate > 0 ? Number((resolvedUsd * bcvRate).toFixed(2)) : 0);

  if (day && slot) {
    try {
      const cfg = getAdminConfig_();
      const capturesMap = (cfg && cfg.bookingCaptures && typeof cfg.bookingCaptures === "object")
        ? Object.assign({}, cfg.bookingCaptures)
        : {};
      capturesMap[day + "|" + slot] = {
        captureUrl: fileUrl,
        paymentRef: paymentRef,
        amountUsd: resolvedUsd,
        bcvRate: bcvRate,
        amountBs: amountBs,
        serviceId: serviceId,
        serviceName: serviceName,
        clientName: clientName,
        clientPhone: clientPhone,
        hasCapture: Boolean(fileUrl || paymentRef),
        updatedAt: new Date().toISOString(),
      };
      setAdminConfigKey_("bookingCaptures", capturesMap);
    } catch (capErr) {
      Logger.log("Error guardando metadata de capture: " + capErr);
    }

    if ((fileUrl || paymentRef) && resolvedUsd > 0) {
      try {
        saveFinanceEntryInternal_({
          date: day,
          kind: "income",
          category: serviceId || "corte-clasico",
          description: (serviceName || serviceId || "Servicio") + " (" + slot + ")" + (paymentRef ? " · Ref: " + paymentRef : ""),
          clientName: clientName,
          clientPhone: clientPhone,
          paymentMethod: "pago_movil",
          amountUsd: resolvedUsd,
          bcvRate: bcvRate,
          amountBs: amountBs,
          status: "pending",
          origin: "auto_capture",
          sourceRef: "booking:" + day + "|" + slot,
          preserveExistingStatus: true,
        });
      } catch (finErr) {
        Logger.log("Error registrando pendiente en Finanzas_Log: " + finErr);
      }
    }
  }

  const evt = logNotificationEvent_({
    type: "payment_pending",
    title: "Pago Móvil pendiente (Capture)",
    message: clientName + " adjuntó comprobante de Pago Móvil" + (day && slot ? " para " + day + " " + slot : "") + (paymentRef ? " · Ref: " + paymentRef : "") + ".",
    clientName: clientName,
    clientPhone: clientPhone,
    day: day,
    slot: slot,
    refId: paymentRef || fileUrl || "",
    meta: { captureUrl: fileUrl, paymentRef: paymentRef },
  });

  return {
    ok: Boolean(fileUrl) || !body.base64,
    url: fileUrl,
    logged: Boolean(evt),
    event_id: evt ? evt.event_id : "",
    message: fileUrl ? "Capture subido y alerta registrada." : (uploadError || "Alerta de Pago Móvil registrada."),
  };
}

function handleRemoveCapture_(body) {
  const day = String(body.day || "").trim();
  const slot = normalizeSlot_(body.slot || "");
  if (!day || !slot) {
    return { ok: false, message: "Datos insuficientes." };
  }
  const key = day + "|" + slot;
  try {
    const cfg = getAdminConfig_();
    const capturesMap = (cfg && cfg.bookingCaptures && typeof cfg.bookingCaptures === "object")
      ? Object.assign({}, cfg.bookingCaptures)
      : {};
    if (capturesMap[key]) {
      capturesMap[key] = Object.assign({}, capturesMap[key], {
        captureUrl: "",
        hasCapture: false,
        updatedAt: new Date().toISOString(),
      });
      setAdminConfigKey_("bookingCaptures", capturesMap);
    }
  } catch (err) {}
  updateFinanceStatusBySourceRef_("booking:" + key, "pending");
  return { ok: true, removed: true };
}

// --- 4. Sistema Administrativo / Finanzas Semanales (pestaña dedicada: Finanzas_Log) ---
const FINANZAS_SHEET_NAME = "Finanzas_Log";
const FINANZAS_HEADERS = [
  "id",
  "date",
  "weekKey",
  "kind",
  "category",
  "description",
  "clientName",
  "clientPhone",
  "paymentMethod",
  "amountUsd",
  "bcvRate",
  "amountBs",
  "status",
  "sourceRef",
  "createdAt",
  "origin",
];

function getFinanzasSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(FINANZAS_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(FINANZAS_SHEET_NAME);
    sheet.appendRow(FINANZAS_HEADERS);
  } else if (sheet.getLastRow() === 0) {
    sheet.appendRow(FINANZAS_HEADERS);
  } else if (sheet.getLastColumn() < FINANZAS_HEADERS.length) {
    sheet.getRange(1, FINANZAS_HEADERS.length).setValue("origin");
  }
  return sheet;
}

function normalizeFinanceStatus_(raw) {
  const s = normalizeText_(raw || "confirmed");
  if (s === "doubtful" || s === "dudoso" || s === "sospechoso" || s === "rechazado" || s === "rejected") {
    return "doubtful";
  }
  if (s === "pending" || s === "pendiente" || s === "por_verificar" || s === "por verificar" || s === "sin_confirmar") {
    return "pending";
  }
  return "confirmed";
}

function inferFinanceOrigin_(rawOrigin, sourceRef, paymentMethod) {
  const o = normalizeText_(rawOrigin || "");
  if (o === "auto_capture" || o === "manual") return o;
  const ref = String(sourceRef || "").trim();
  const pm = normalizeText_(paymentMethod || "");
  if (ref.indexOf("bono:") === 0) return "auto_capture";
  if (ref.indexOf("booking:") === 0 && pm === "pago_movil") return "auto_capture";
  return "manual";
}

function getFallbackBookingUsd_(serviceId, reviewKey) {
  const sid = normalizeText_(serviceId || "");
  try {
    const cfg = getAdminConfig_();
    if (cfg && Array.isArray(cfg.services)) {
      const svc = cfg.services.find(function (s) {
        return s && normalizeText_(s.id) === sid && Number(s.priceUsd) > 0;
      });
      if (svc) return Number(svc.priceUsd);
    }
    if (reviewKey && cfg && cfg.bookingCaptures && cfg.bookingCaptures[reviewKey]) {
      const cap = cfg.bookingCaptures[reviewKey];
      if (Number(cap.amountUsd) > 0) return Number(cap.amountUsd);
    }
  } catch (e) {}
  if (sid === "corte-barba" || (sid.indexOf("barba") !== -1 && sid.indexOf("corte") !== -1)) return 6;
  if (sid === "perfilado-barba") return 1;
  if (sid === "corte-clasico") return 5;
  return 5;
}

function deleteFinanceBySourceRef_(sourceRef, onlyAutoCapture) {
  try {
    const ref = String(sourceRef || "").trim();
    if (!ref) return false;
    const sheet = getFinanzasSheet_();
    const lastRow = sheet.getLastRow();
    if (lastRow < 2) return false;
    const rows = sheet.getRange(2, 1, lastRow - 1, FINANZAS_HEADERS.length).getValues();
    let deleted = false;
    for (let i = rows.length - 1; i >= 0; i--) {
      if (String(rows[i][13] || "").trim() === ref) {
        const parsed = parseFinanceRow_(rows[i]);
        if (!onlyAutoCapture || parsed.origin === "auto_capture") {
          sheet.deleteRow(i + 2);
          deleted = true;
        }
      }
    }
    return deleted;
  } catch (err) {
    Logger.log("Error eliminando movimiento por sourceRef: " + err);
    return false;
  }
}

function syncAutoCaptureFinances_() {
  try {
    const cfg = getAdminConfig_();
    const reviews = (cfg && cfg.paymentReviews && typeof cfg.paymentReviews === "object") ? cfg.paymentReviews : {};
    const captures = (cfg && cfg.bookingCaptures && typeof cfg.bookingCaptures === "object") ? cfg.bookingCaptures : {};
    const bookings = readBookings_(getBookingsSheet_());
    const finSheet = getFinanzasSheet_();
    const existingByRef = {};
    const finLastRow = finSheet.getLastRow();
    if (finLastRow >= 2) {
      const finRows = finSheet.getRange(2, 1, finLastRow - 1, FINANZAS_HEADERS.length).getValues();
      finRows.forEach(function (r) {
        const parsed = parseFinanceRow_(r);
        if (parsed.sourceRef && !existingByRef[parsed.sourceRef]) {
          existingByRef[parsed.sourceRef] = parsed;
        }
      });
    }

    bookings.forEach(function (b) {
      const reviewKey = String(b.day || "").trim() + "|" + String(b.slot || "").trim();
      const sourceRef = "booking:" + reviewKey;
      const revStatus = normalizeText_(reviews[reviewKey] || "");
      const hasSheetVerified = isTruthyVerified_(b.Capture_Verificado);
      const capMeta = captures[reviewKey] || null;
      const hasCap = Boolean(capMeta && capMeta.hasCapture);
      const existing = existingByRef[sourceRef] || null;

      if (revStatus === "dudoso") {
        if (existing && existing.status !== "doubtful") {
          updateFinanceStatusBySourceRef_(sourceRef, "doubtful");
        }
        return;
      }

      if (hasSheetVerified || revStatus === "aprobado") {
        if (!existing || existing.status !== "confirmed") {
          const usd = (existing && existing.amountUsd > 0)
            ? existing.amountUsd
            : (capMeta && Number(capMeta.amountUsd) > 0 ? Number(capMeta.amountUsd) : getFallbackBookingUsd_(b.serviceId, reviewKey));
          const rate = (capMeta && Number(capMeta.bcvRate) > 0) ? Number(capMeta.bcvRate) : undefined;
          const bs = (capMeta && Number(capMeta.amountBs) > 0) ? Number(capMeta.amountBs) : undefined;
          saveFinanceEntryInternal_({
            date: b.day,
            kind: "income",
            category: b.serviceId || "corte-clasico",
            description: (b.serviceId || "Cita") + " (" + b.slot + ")",
            clientName: b.clientName || "",
            clientPhone: b.clientPhone || "",
            paymentMethod: (existing && existing.paymentMethod) || "pago_movil",
            amountUsd: usd,
            bcvRate: rate,
            amountBs: bs,
            status: "confirmed",
            origin: existing && existing.origin === "manual" ? "manual" : "auto_capture",
            sourceRef: sourceRef,
            preserveExistingAmounts: true,
          });
        }
      } else if (existing && existing.origin === "auto_capture" && existing.status === "confirmed") {
        updateFinanceStatusBySourceRef_(sourceRef, "pending");
      } else if (hasCap && !existing) {
        const usd = Number(capMeta.amountUsd) > 0 ? Number(capMeta.amountUsd) : getFallbackBookingUsd_(b.serviceId, reviewKey);
        if (usd > 0) {
          saveFinanceEntryInternal_({
            date: b.day,
            kind: "income",
            category: b.serviceId || "corte-clasico",
            description: (capMeta.serviceName || b.serviceId || "Servicio") + " (" + b.slot + ")" + (capMeta.paymentRef ? " · Ref: " + capMeta.paymentRef : ""),
            clientName: b.clientName || capMeta.clientName || "",
            clientPhone: b.clientPhone || capMeta.clientPhone || "",
            paymentMethod: "pago_movil",
            amountUsd: usd,
            bcvRate: capMeta.bcvRate,
            amountBs: capMeta.amountBs,
            status: "pending",
            origin: "auto_capture",
            sourceRef: sourceRef,
          });
        }
      }
    });

    const bonosSheet = getBonosSheet_();
    const bLastRow = bonosSheet.getLastRow();
    if (bLastRow >= 2) {
      const bonos = bonosSheet.getRange(2, 1, bLastRow - 1, BONOS_HEADERS.length).getValues().map(parseBonoRow_);
      bonos.forEach(function (bo) {
        if (!bo.id || bo.status === "cancelled") return;
        const sourceRef = "bono:" + bo.id;
        const existing = existingByRef[sourceRef] || null;
        if (bo.status === "doubtful") {
          if (existing && existing.status !== "doubtful") {
            updateFinanceStatusBySourceRef_(sourceRef, "doubtful");
          }
          return;
        }
        if (isTruthyVerified_(bo.Capture_Verificado) && bo.priceUsd > 0) {
          if (!existing || existing.status !== "confirmed" || Number(existing.amountUsd) !== Number(bo.priceUsd)) {
            saveFinanceEntryInternal_({
              date: extractDateStr_(bo.createdAt, "America/Caracas") || Utilities.formatDate(new Date(), "America/Caracas", "yyyy-MM-dd"),
              kind: "income",
              category: "bono",
              description: "Bono: " + bo.packageName + " (" + bo.totalSessions + " ses.)",
              clientName: bo.clientName,
              clientPhone: bo.phone,
              paymentMethod: "pago_movil",
              amountUsd: bo.priceUsd,
              status: "confirmed",
              origin: "auto_capture",
              sourceRef: sourceRef,
            });
          }
        } else if (existing && existing.origin === "auto_capture" && existing.status === "confirmed") {
          updateFinanceStatusBySourceRef_(sourceRef, "pending");
        }
      });
    }
  } catch (err) {
    Logger.log("Error en syncAutoCaptureFinances_: " + err);
  }
}

function relocateFinanceSourceRef_(oldRef, newRef, newDate) {
  try {
    if (!oldRef || !newRef || oldRef === newRef) return false;
    const sheet = getFinanzasSheet_();
    const lastRow = sheet.getLastRow();
    if (lastRow < 2) return false;
    const rows = sheet.getRange(2, 1, lastRow - 1, FINANZAS_HEADERS.length).getValues();
    for (let i = 0; i < rows.length; i++) {
      if (String(rows[i][13] || "").trim() === oldRef) {
        const dt = String(newDate || "").trim() || String(rows[i][1] || "").trim();
        sheet.getRange(i + 2, 2).setValue(dt);
        sheet.getRange(i + 2, 3).setValue(getIsoWeekKey_(dt));
        sheet.getRange(i + 2, 14).setValue(newRef);
        return true;
      }
    }
    return false;
  } catch (err) {
    Logger.log("Error reubicando sourceRef en Finanzas_Log: " + err);
    return false;
  }
}

function getIsoWeekKey_(dateStr) {
  const m = String(dateStr || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return "";
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1, 12, 0, 0));
  const weekNo = Math.ceil((((dt - yearStart) / 86400000) + 1) / 7);
  return dt.getUTCFullYear() + "-W" + String(weekNo).padStart(2, "0");
}

function parseFinanceRow_(r) {
  const timeZone = "America/Caracas";
  const dateStr = extractDateStr_(r[1], timeZone) || String(r[1] || "").trim();
  const kind = normalizeText_(r[3]) === "expense" ? "expense" : "income";
  const status = normalizeFinanceStatus_(r[12] || "confirmed");
  const paymentMethod = normalizeText_(r[8] || "efectivo_usd");
  const sourceRef = String(r[13] || "").trim();
  return {
    id: String(r[0] || "").trim(),
    date: dateStr,
    weekKey: String(r[2] || "").trim() || getIsoWeekKey_(dateStr),
    kind: kind,
    category: String(r[4] || "").trim(),
    description: String(r[5] || "").trim(),
    clientName: String(r[6] || "").trim(),
    clientPhone: String(r[7] || "").trim(),
    paymentMethod: paymentMethod,
    amountUsd: Number(r[9]) || 0,
    bcvRate: Number(r[10]) || 0,
    amountBs: Number(r[11]) || 0,
    status: status,
    sourceRef: sourceRef,
    createdAt: String(r[14] || "").trim(),
    origin: inferFinanceOrigin_(r[15], sourceRef, paymentMethod),
  };
}

function saveFinanceEntryInternal_(raw) {
  const timeZone = "America/Caracas";
  const todayStr = Utilities.formatDate(new Date(), timeZone, "yyyy-MM-dd");
  const dateStr = extractDateStr_(raw.date, timeZone) || todayStr;
  const weekKey = getIsoWeekKey_(dateStr);
  const kind = normalizeText_(raw.kind) === "expense" ? "expense" : "income";
  const category = String(raw.category || (kind === "expense" ? "insumo" : "corte")).trim().slice(0, 60);
  const description = String(raw.description || "").trim().slice(0, 200);
  const clientName = String(raw.clientName || "").trim().slice(0, 100);
  const clientPhone = String(raw.clientPhone || "").trim().slice(0, 30);
  const paymentMethod = normalizeText_(raw.paymentMethod || "pago_movil");
  const amountUsd = Math.max(0, Number(Number(raw.amountUsd || 0).toFixed(2)));
  const bcvInfo = getBcvRateInfo_();
  const bcvRate = Number(raw.bcvRate) > 0 ? Number(raw.bcvRate) : (Number(bcvInfo.bcvRate) || 0);
  const amountBs = Number(raw.amountBs) > 0
    ? Number(Number(raw.amountBs).toFixed(2))
    : (bcvRate > 0 ? Number((amountUsd * bcvRate).toFixed(2)) : 0);
  const status = normalizeFinanceStatus_(raw.status || "confirmed");
  const sourceRef = String(raw.sourceRef || "").trim().slice(0, 120);
  const origin = inferFinanceOrigin_(raw.origin, sourceRef, paymentMethod);
  const now = new Date().toISOString();
  const id = String(raw.id || ("fin-" + Date.now() + "-" + Math.floor(Math.random() * 1000))).trim();

  const sheet = getFinanzasSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    const rows = sheet.getRange(2, 1, lastRow - 1, FINANZAS_HEADERS.length).getValues();
    for (let i = 0; i < rows.length; i++) {
      const rowId = String(rows[i][0] || "").trim();
      const rowRef = String(rows[i][13] || "").trim();
      if (rowId === id || (sourceRef && rowRef === sourceRef)) {
        const prev = parseFinanceRow_(rows[i]);
        const keepId = rowId || id;
        const keepCreated = prev.createdAt || now;
        const keepStatus = (raw.preserveExistingStatus && (prev.status === "confirmed" || prev.status === "doubtful"))
          ? prev.status
          : status;
        const finalUsd = (raw.preserveExistingAmounts && prev.amountUsd > 0) ? prev.amountUsd : amountUsd;
        const finalRate = (raw.preserveExistingAmounts && prev.bcvRate > 0) ? prev.bcvRate : bcvRate;
        const finalBs = (raw.preserveExistingAmounts && prev.amountBs > 0)
          ? prev.amountBs
          : (finalRate > 0 ? Number((finalUsd * finalRate).toFixed(2)) : amountBs);
        const finalOrigin = raw.origin ? origin : prev.origin;
        const updatedRow = [
          keepId, dateStr, weekKey, kind, category, description || prev.description,
          clientName || prev.clientName, clientPhone || prev.clientPhone, paymentMethod || prev.paymentMethod,
          finalUsd, finalRate, finalBs, keepStatus, sourceRef, keepCreated, finalOrigin,
        ];
        sheet.getRange(i + 2, 1, 1, FINANZAS_HEADERS.length).setValues([updatedRow]);
        return { entry: parseFinanceRow_(updatedRow), updated: true };
      }
    }
  }

  const newRow = [
    id, dateStr, weekKey, kind, category, description,
    clientName, clientPhone, paymentMethod, amountUsd, bcvRate, amountBs,
    status, sourceRef, now, origin,
  ];
  sheet.appendRow(newRow);
  return { entry: parseFinanceRow_(newRow), updated: false };
}

function updateFinanceStatusBySourceRef_(sourceRef, newStatus) {
  try {
    const ref = String(sourceRef || "").trim();
    if (!ref) return false;
    const status = normalizeFinanceStatus_(newStatus || "confirmed");
    const sheet = getFinanzasSheet_();
    const lastRow = sheet.getLastRow();
    if (lastRow < 2) return false;
    const rows = sheet.getRange(2, 1, lastRow - 1, FINANZAS_HEADERS.length).getValues();
    for (let i = 0; i < rows.length; i++) {
      if (String(rows[i][13] || "").trim() === ref) {
        sheet.getRange(i + 2, 13).setValue(status);
        rows[i][12] = status;
        return parseFinanceRow_(rows[i]);
      }
    }
    return false;
  } catch (err) {
    Logger.log("Error actualizando estado financiero: " + err);
    return false;
  }
}

function getFinanzasAll_(params) {
  const pinCheck = verifyBarberPin_(params.pin);
  if (!pinCheck.ok) return pinCheck;

  syncAutoCaptureFinances_();
  const sheet = getFinanzasSheet_();
  const lastRow = sheet.getLastRow();
  const cfg = getAdminConfig_();
  const weeklyGoalUsd = Number(cfg && cfg.financeGoalUsd) || 100;
  const bcvInfo = getBcvRateInfo_();

  if (lastRow < 2) {
    return {
      ok: true,
      entries: [],
      weeklyGoalUsd: weeklyGoalUsd,
      bcvRate: bcvInfo.bcvRate,
      bcvRateUpdatedAt: bcvInfo.bcvRateUpdatedAt,
    };
  }

  const rows = sheet.getRange(2, 1, lastRow - 1, FINANZAS_HEADERS.length).getValues();
  const seenRefs = {};
  const entries = rows
    .map(parseFinanceRow_)
    .filter(function (e) {
      if (!e.id || !e.date) return false;
      if (e.sourceRef) {
        if (seenRefs[e.sourceRef]) return false;
        seenRefs[e.sourceRef] = true;
      }
      return true;
    })
    .sort(function (a, b) {
      const d = String(b.date || "").localeCompare(String(a.date || ""));
      return d !== 0 ? d : String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
    });

  return {
    ok: true,
    entries: entries,
    weeklyGoalUsd: weeklyGoalUsd,
    bcvRate: bcvInfo.bcvRate,
    bcvRateUpdatedAt: bcvInfo.bcvRateUpdatedAt,
  };
}

function saveFinanceEntry_(body) {
  const pinCheck = verifyBarberPin_(body.pin);
  if (!pinCheck.ok) return pinCheck;

  const entryObj = body.entry || body;
  const amount = Number(entryObj.amountUsd);
  if (!Number.isFinite(amount) || amount < 0) {
    return { ok: false, message: "Monto USD inválido." };
  }

  const res = saveFinanceEntryInternal_(entryObj);
  return {
    ok: true,
    updated: res.updated,
    entry: res.entry,
    message: res.updated ? "Movimiento actualizado en Finanzas_Log." : "Movimiento guardado en Finanzas_Log.",
  };
}

function deleteFinanceEntry_(body) {
  const pinCheck = verifyBarberPin_(body.pin);
  if (!pinCheck.ok) return pinCheck;

  const id = String(body.id || "").trim();
  if (!id) return { ok: false, message: "ID de movimiento inválido." };

  const sheet = getFinanzasSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return { ok: false, message: "No hay movimientos registrados." };

  const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0] || "").trim() === id) {
      sheet.deleteRow(i + 2);
      return { ok: true, id: id, message: "Movimiento eliminado." };
    }
  }
  return { ok: false, message: "Movimiento no encontrado." };
}

function saveFinanceGoal_(body) {
  const pinCheck = verifyBarberPin_(body.pin);
  if (!pinCheck.ok) return pinCheck;
  const goal = Math.max(0, Number(body.weeklyGoalUsd) || 0);
  setAdminConfigKey_("financeGoalUsd", goal);
  return { ok: true, weeklyGoalUsd: goal, message: "Meta semanal actualizada." };
}

function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    if (normalizeText_(params.action) === "loyalty") {
      const status = getLoyaltyStatus_(params.phone, params.requiredCuts);
      return jsonResponse_(Object.assign({ ok: true }, status));
    }
    if (normalizeText_(params.action) === "appratings") {
      return jsonResponse_(getAppRatingsSummary_());
    }
    if (normalizeText_(params.action) === "photoratings") {
      return jsonResponse_(getPhotoRatings_());
    }
    if (normalizeText_(params.action) === "adminconfig") {
      const pubCfg = getAdminConfig_();
      delete pubCfg.bookingCaptures;
      return jsonResponse_({ ok: true, adminConfig: pubCfg });
    }
    if (normalizeText_(params.action) === "news") {
      return jsonResponse_(getNewsList_());
    }
    if (normalizeText_(params.action) === "waitlist") {
      return jsonResponse_(getWaitlistEntries_(params.pin, params.day, params.block));
    }
    if (normalizeText_(params.action) === "stylepassport") {
      return jsonResponse_(getStylePassportByPhone_(params.phone, params.pin));
    }
    if (normalizeText_(params.action) === "stylepassport_all") {
      return jsonResponse_(getAllStylePassports_(params.pin));
    }
    if (normalizeText_(params.action) === "inactive_radar") {
      return jsonResponse_(getInactiveClientsRadar_(params.pin));
    }
    if (normalizeText_(params.action) === "bonos") {
      return jsonResponse_(getBonosByPhone_(params.phone, params.pin));
    }
    if (normalizeText_(params.action) === "bonos_all") {
      return jsonResponse_(getAllBonos_(params.pin));
    }
    if (normalizeText_(params.action) === "notifications") {
      return jsonResponse_(getNotifications_(params));
    }
    if (normalizeText_(params.action) === "finanzas_all") {
      return jsonResponse_(getFinanzasAll_(params));
    }

    const barberId = normalizeText_(params.barberId);
    const day = normalizeText_(params.day);

    const sheet = getBookingsSheet_();
    cleanupOldBookings_(sheet);
    let bookings = readBookings_(sheet);

    if (barberId) {
      bookings = bookings.filter(function (b) {
        return !b.barberId || normalizeText_(b.barberId) === barberId;
      });
    }
    if (day) {
      bookings = bookings.filter(function (b) {
        return normalizeText_(b.day) === day;
      });
    }

    const bcvInfo = getBcvRateInfo_();

    return jsonResponse_({
      ok: true,
      bookings: bookings,
      bcvRate: bcvInfo.bcvRate,
      bcvRateUpdatedAt: bcvInfo.bcvRateUpdatedAt,
    });
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err) });
  }
}

function redeemLoyaltyWheel_(phone, outcome, requiredCuts) {
  const req = Number(requiredCuts) > 0 ? Number(requiredCuts) : 4;
  const normalized = normalizePhone_(phone);
  if (!normalized) {
    return { ok: false, message: "Teléfono inválido." };
  }
  if (phoneHasDoubtfulPayment_(normalized)) {
    return {
      ok: false,
      blockedByDoubtful: true,
      message: "Tienes un pago marcado como dudoso. Verifícalo con el barbero para participar en la ruleta VIP.",
    };
  }

  const sheet = getLoyaltySheet_();
  const rowIndex = findLoyaltyRowIndex_(sheet, normalized);
  if (rowIndex === -1) {
    return { ok: false, message: "No tienes cortes acumulados para girar la ruleta." };
  }

  const row = sheet.getRange(rowIndex, 1, 1, 6).getValues()[0];
  const currentCuts = Number(row[2]) || 0;
  const currentFree = Number(row[3]) || 0;
  const currentRefs = Number(row[5]) || 0;

  if (currentCuts < req) {
    return { ok: false, message: "Necesitas 4 cortes acumulados para girar la ruleta." };
  }

  let nextCuts = 0;
  let nextFree = currentFree;
  if (outcome === "free") {
    nextCuts = 0;
    nextFree = currentFree + 1;
  } else if (outcome === "plus3") {
    nextCuts = Math.min(3, req);
  } else {
    nextCuts = 0;
  }

  const now = new Date().toISOString();
  sheet.getRange(rowIndex, 1, 1, 6).setValues([
    [normalized, row[1] || "", nextCuts, nextFree, now, currentRefs],
  ]);

  return {
    ok: true,
    phone: normalized,
    cutsCount: nextCuts,
    freeCutsEarned: nextFree,
    referralsCount: currentRefs,
    requiredCuts: req,
    isFreeCut: nextCuts >= req,
  };
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    if (normalizeText_(body.action) === "spinwheel") {
      const wheelRes = redeemLoyaltyWheel_(body.phone, body.outcome, body.requiredCuts);
      return jsonResponse_(wheelRes);
    }
    if (normalizeText_(body.action) === "rateapp") {
      return jsonResponse_(addAppRating_(body.type, body.stars, body.comment));
    }
    if (normalizeText_(body.action) === "ratephoto") {
      return jsonResponse_(votePhotoRating_(body.photoKey, body.type));
    }
    if (normalizeText_(body.action) === "verify_barber_pin") {
      return jsonResponse_(verifyBarberPin_(body.pin));
    }
    if (normalizeText_(body.action) === "reschedule_booking") {
      return jsonResponse_(rescheduleBooking_(body));
    }
    if (normalizeText_(body.action) === "cancel_booking") {
      return jsonResponse_(cancelBooking_(body));
    }
    if (normalizeText_(body.action) === "save_admin_config") {
      return jsonResponse_(saveAdminConfig_(body));
    }
    if (normalizeText_(body.action) === "save_news") {
      return jsonResponse_(saveNewsItem_(body));
    }
    if (normalizeText_(body.action) === "delete_news") {
      return jsonResponse_(deleteNewsItem_(body));
    }
    if (normalizeText_(body.action) === "join_waitlist") {
      return jsonResponse_(joinWaitlist_(body));
    }
    if (normalizeText_(body.action) === "update_waitlist_status") {
      return jsonResponse_(updateWaitlistStatus_(body));
    }
    if (normalizeText_(body.action) === "save_style_passport") {
      return jsonResponse_(saveStylePassport_(body));
    }
    if (normalizeText_(body.action) === "update_style_last_cut") {
      return jsonResponse_(recordStyleLastCut_(body));
    }
    if (normalizeText_(body.action) === "save_bono") {
      return jsonResponse_(saveBono_(body));
    }
    if (normalizeText_(body.action) === "verify_bono_payment") {
      return jsonResponse_(verifyBonoPayment_(body));
    }
    if (normalizeText_(body.action) === "redeem_bono_session") {
      return jsonResponse_(redeemBonoSession_(body));
    }
    if (normalizeText_(body.action) === "delete_bono") {
      return jsonResponse_(deleteBono_(body));
    }
    if (normalizeText_(body.action) === "uploadcapture") {
      return jsonResponse_(handleUploadCapture_(body));
    }
    if (normalizeText_(body.action) === "removecapture") {
      return jsonResponse_(handleRemoveCapture_(body));
    }
    if (normalizeText_(body.action) === "mark_notification_read") {
      return jsonResponse_(markNotificationRead_(body));
    }
    if (normalizeText_(body.action) === "clear_read_notifications") {
      return jsonResponse_(clearReadNotifications_(body));
    }
    if (normalizeText_(body.action) === "set_booking_payment_review") {
      return jsonResponse_(setBookingPaymentReview_(body));
    }
    if (normalizeText_(body.action) === "save_finance_entry") {
      return jsonResponse_(saveFinanceEntry_(body));
    }
    if (normalizeText_(body.action) === "delete_finance_entry") {
      return jsonResponse_(deleteFinanceEntry_(body));
    }
    if (normalizeText_(body.action) === "save_finance_goal") {
      return jsonResponse_(saveFinanceGoal_(body));
    }
    const barberId = String(body.barberId || "manu").trim();
    const serviceId = String(body.serviceId || "").trim();
    const day = String(body.day || "").trim();
    const slot = normalizeSlot_(body.slot || "");
    const rawSlots = Array.isArray(body.slots) && body.slots.length ? body.slots : (slot ? [slot] : []);
    const slots = rawSlots
      .map(function (s) { return normalizeSlot_(s); })
      .filter(function (s) { return Boolean(s); });
    const clientName = String(body.clientName || "").trim();
    const clientPhone = String(body.clientPhone || "").trim();
    const createdAt = String(body.createdAt || new Date().toISOString()).trim();

    if (!day || slots.length === 0) {
      return jsonResponse_({ ok: false, message: "Faltan datos de día u hora." });
    }

    const sheet = getBookingsSheet_();
    cleanupOldBookings_(sheet);
    const existing = readBookings_(sheet);
    const conflict = existing.some(function (b) {
      return (
        normalizeText_(b.barberId || "manu") === normalizeText_(barberId) &&
        normalizeText_(b.day) === normalizeText_(day) &&
        slots.indexOf(normalizeSlot_(b.slot)) !== -1
      );
    });

    if (conflict) {
      return jsonResponse_({
        ok: false,
        conflict: true,
        message: "Uno o más bloques de ese horario ya fueron reservados. Por favor elige otra hora disponible.",
      });
    }

    const map = getHeaderMap_(sheet);
    const lastCol = Math.max(sheet.getLastColumn(), 7);

    slots.forEach(function (targetSlot) {
      const newRow = new Array(lastCol).fill("");
      const values = {
        barberId: barberId,
        serviceId: serviceId,
        day: day,
        slot: targetSlot,
        clientName: clientName,
        clientPhone: clientPhone,
        createdAt: createdAt,
      };

      Object.keys(values).forEach(function (key) {
        const lowerKey = key.toLowerCase();
        if (map[lowerKey] !== undefined) {
          newRow[map[lowerKey]] = values[key];
        }
      });

      sheet.appendRow(newRow);
    });

    const loyalty = updateLoyaltyOnBooking_(clientPhone, clientName, body.requiredCuts, body.referralName);
    logNotificationEvent_({
      type: "new_booking",
      title: "Nueva reserva",
      message: (clientName || "Cliente") + " reservó " + (serviceId || "servicio") + " para " + day + " · " + slots.join(", ") + ".",
      clientName: clientName,
      clientPhone: clientPhone,
      day: day,
      slot: slots[0] || slot,
      refId: day + "|" + (slots[0] || slot),
      meta: { barberId: barberId, serviceId: serviceId, slots: slots },
    });
    return jsonResponse_({ ok: true, loyalty: loyalty, slotsBooked: slots });
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

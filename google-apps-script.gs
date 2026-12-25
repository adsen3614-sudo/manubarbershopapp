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
      sheet.deleteRow(i + 2);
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
      return {
        barberId: map.barberid !== undefined ? String(row[map.barberid]).trim() : "",
        serviceId: map.serviceid !== undefined ? String(row[map.serviceid]).trim() : "",
        day: parsedDay || String(rawDay || "").trim(),
        slot: map.slot !== undefined ? normalizeSlot_(row[map.slot], timeZone) : "",
        clientName: nameIdx !== undefined ? String(row[nameIdx]).trim() : "",
        clientPhone: phoneIdx !== undefined ? String(row[phoneIdx]).trim() : "",
        createdAt: map.createdat !== undefined ? String(row[map.createdat]).trim() : "",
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

function getLoyaltyStatus_(phone, requiredCuts) {
  const req = Number(requiredCuts) > 0 ? Number(requiredCuts) : 4;
  const normalized = normalizePhone_(phone);
  if (!normalized) {
    return { phone: "", cutsCount: 0, freeCutsEarned: 0, requiredCuts: req, isFreeCut: false };
  }
  const sheet = getLoyaltySheet_();
  const rowIndex = findLoyaltyRowIndex_(sheet, normalized);
  if (rowIndex === -1) {
    return { phone: normalized, cutsCount: 0, freeCutsEarned: 0, requiredCuts: req, isFreeCut: false };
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
    isFreeCut: cutsCount >= req,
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
      return jsonResponse_({ ok: true, adminConfig: getAdminConfig_() });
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
    return jsonResponse_({ ok: true, loyalty: loyalty, slotsBooked: slots });
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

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

function cleanupOldBookings_(sheet) {
  const targetSheet = sheet || getBookingsSheet_();
  const lastRow = targetSheet.getLastRow();
  const lastCol = targetSheet.getLastColumn();
  if (lastRow < 2 || lastCol === 0) return 0;

  const map = getHeaderMap_(targetSheet);
  if (map.createdat === undefined) return 0;

  const timeZone =
    targetSheet.getParent().getSpreadsheetTimeZone() || Session.getScriptTimeZone();
  const todayStr = Utilities.formatDate(new Date(), timeZone, "yyyy-MM-dd");
  const values = targetSheet.getRange(2, map.createdat + 1, lastRow - 1, 1).getValues();

  let deleted = 0;
  for (let i = values.length - 1; i >= 0; i--) {
    const raw = values[i][0];
    if (raw === "" || raw === null || raw === undefined) continue;

    let dateObj = null;
    if (raw instanceof Date) {
      dateObj = raw;
    } else {
      const parsed = new Date(String(raw).trim());
      if (!isNaN(parsed.getTime())) {
        dateObj = parsed;
      }
    }

    if (!dateObj) continue;
    const rowDateStr = Utilities.formatDate(dateObj, timeZone, "yyyy-MM-dd");
    if (rowDateStr < todayStr) {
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
      return {
        barberId: map.barberid !== undefined ? String(row[map.barberid]).trim() : "",
        serviceId: map.serviceid !== undefined ? String(row[map.serviceid]).trim() : "",
        day: map.day !== undefined ? String(row[map.day]).trim() : "",
        slot: map.slot !== undefined ? normalizeSlot_(row[map.slot], timeZone) : "",
        clientName: map.clientname !== undefined ? String(row[map.clientname]).trim() : "",
        clientPhone: map.clientphone !== undefined ? String(row[map.clientPhone] !== undefined ? row[map.clientPhone] : row[map.clientphone]).trim() : "",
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

function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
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

    return jsonResponse_({ ok: true, bookings: bookings });
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    const barberId = String(body.barberId || "manu").trim();
    const serviceId = String(body.serviceId || "").trim();
    const day = String(body.day || "").trim();
    const slot = normalizeSlot_(body.slot || "");
    const clientName = String(body.clientName || "").trim();
    const clientPhone = String(body.clientPhone || "").trim();
    const createdAt = String(body.createdAt || new Date().toISOString()).trim();

    if (!day || !slot) {
      return jsonResponse_({ ok: false, message: "Faltan datos de día u hora." });
    }

    const sheet = getBookingsSheet_();
    cleanupOldBookings_(sheet);
    const existing = readBookings_(sheet);
    const conflict = existing.some(function (b) {
      return (
        normalizeText_(b.barberId || "manu") === normalizeText_(barberId) &&
        normalizeText_(b.day) === normalizeText_(day) &&
        normalizeSlot_(b.slot) === slot
      );
    });

    if (conflict) {
      return jsonResponse_({
        ok: false,
        conflict: true,
        message: "Ese horario ya fue reservado. Por favor elige otra hora disponible.",
      });
    }

    const map = getHeaderMap_(sheet);
    const lastCol = Math.max(sheet.getLastColumn(), 7);
    const newRow = new Array(lastCol).fill("");
    const values = {
      barberId: barberId,
      serviceId: serviceId,
      day: day,
      slot: slot,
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
    return jsonResponse_({ ok: true });
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

import { CourierRule, ScanRecord } from '../types';
import { normalizeSheetDate } from './dateAndAudio';

/**
 * Google Apps Script code to paste into:
 * Google Sheets -> Ekstensi (Extensions) -> Apps Script -> Deploy -> Web app.
 *
 * Columns on main scan sheet: TANGGAL | RESI | EKPEDISI
 * Courier lookup table on tab "DATABASE":
 *   Column A = Prefix huruf depan (contoh: SPX)
 *   Column B = Nama ekspedisi (contoh: SPX)
 * All-digit resi automatically becomes "JNE".
 */
export const APPS_SCRIPT_TEMPLATE = `function getMainSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheets = ss.getSheets();
  var main = null;
  for (var i = 0; i < sheets.length; i++) {
    if (String(sheets[i].getName()).trim().toUpperCase() !== 'DATABASE') {
      main = sheets[i];
      break;
    }
  }
  if (!main) main = sheets[0];
  if (main.getLastRow() === 0) {
    main.getRange(1, 1, 1, 3).setValues([['TANGGAL', 'RESI', 'EKPEDISI']]);
  }
  return main;
}

function getDatabaseInfo_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheets = ss.getSheets();
  var db = null;
  var sheetNames = [];
  for (var i = 0; i < sheets.length; i++) {
    var name = String(sheets[i].getName()).trim();
    sheetNames.push(name);
    if (name.toUpperCase() === 'DATABASE') {
      db = sheets[i];
    }
  }
  if (!db || db.getLastRow() === 0) {
    return { hasDatabaseTab: Boolean(db), sheetNames: sheetNames, rules: [] };
  }

  var values = db.getDataRange().getDisplayValues();
  var rules = [];
  var reversed = false;
  var headerWordsPrefix = ['KODE', 'PREFIX', 'HURUF', 'HURUF DEPAN', 'KODE DEPAN', 'KATA KUNCI', 'KEYWORD', 'AWALAN'];
  var headerWordsName = ['EKSPEDISI', 'EKPEDISI', 'EXPEDISI', 'KURIR', 'NAMA EKSPEDISI', 'NAMA KURIR', 'COURIER'];

  var startRow = 0;
  if (values.length > 0) {
    var hA = String(values[0][0] || '').trim().toUpperCase();
    var hB = String(values[0][1] || '').trim().toUpperCase();
    var aIsPrefix = headerWordsPrefix.indexOf(hA) !== -1;
    var bIsPrefix = headerWordsPrefix.indexOf(hB) !== -1;
    var aIsName = headerWordsName.indexOf(hA) !== -1;
    var bIsName = headerWordsName.indexOf(hB) !== -1;
    if (aIsName && bIsPrefix) {
      reversed = true;
      startRow = 1;
    } else if (aIsPrefix || bIsName || aIsName || bIsPrefix) {
      startRow = 1;
    }
  }

  for (var r = startRow; r < values.length; r++) {
    var colA = String(values[r][0] || '').trim();
    var colB = String(values[r][1] || '').trim();
    var rawPrefix = reversed ? colB : colA;
    var rawName = reversed ? colA : colB;
    if (!rawPrefix) continue;
    var finalName = (rawName || rawPrefix).toUpperCase();
    var parts = rawPrefix.split(/[,;/|]+/);
    for (var p = 0; p < parts.length; p++) {
      var cleanPrefix = String(parts[p] || '').replace(/[*%?]+/g, '').trim().toUpperCase();
      if (cleanPrefix) {
        rules.push({ prefix: cleanPrefix, name: finalName });
      }
    }
  }
  // Longest keyword matches first (e.g. SPXID before SPX, C12 before C1)
  rules.sort(function (a, b) {
    return b.prefix.length - a.prefix.length;
  });
  return { hasDatabaseTab: true, sheetNames: sheetNames, rules: rules };
}

function getCourierRules_() {
  return getDatabaseInfo_().rules;
}

function detectEkspedisi_(resi, rules) {
  var clean = String(resi || '').trim();
  if (!clean) return '';
  if (/^[0-9]+$/.test(clean)) return 'JNE';
  var upper = clean.toUpperCase();
  for (var i = 0; i < rules.length; i++) {
    var p = String(rules[i].prefix || '').replace(/[*%?]+/g, '').trim().toUpperCase();
    if (p && upper.indexOf(p) === 0) {
      return String(rules[i].name || '').trim().toUpperCase();
    }
  }
  return '';
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  try {
    var sheet = getMainSheet_();
    var dbInfo = getDatabaseInfo_();
    var rules = dbInfo.rules;
    var values = sheet.getDataRange().getDisplayValues();
    var rows = [];
    for (var i = 1; i < values.length; i++) {
      var tanggal = String(values[i][0] || '').trim();
      var resi = String(values[i][1] || '').trim();
      if (!resi) continue;
      var ekspedisi = String(values[i][2] || '').trim();
      if (!ekspedisi) {
        ekspedisi = detectEkspedisi_(resi, rules);
      }
      rows.push({
        rowNumber: i + 1,
        rawDate: tanggal,
        resi: resi,
        ekspedisi: ekspedisi
      });
    }
    return jsonOut_({
      ok: true,
      version: 4,
      hasDatabaseTab: dbInfo.hasDatabaseTab,
      sheetNames: dbInfo.sheetNames,
      spreadsheetTitle: SpreadsheetApp.getActiveSpreadsheet().getName(),
      sheetTitle: sheet.getName(),
      courierRules: rules,
      rows: rows
    });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var body = JSON.parse(e.postData.contents || '{}');
    var sheet = getMainSheet_();
    var rules = getCourierRules_();

    if (body.action === 'add') {
      var resi = String(body.resi || '').trim();
      var tanggal = String(body.tanggal || '').trim();
      if (!resi) return jsonOut_({ ok: false, error: 'Resi kosong' });

      var targetKey = resi.toUpperCase();
      var values = sheet.getDataRange().getDisplayValues();
      for (var i = 1; i < values.length; i++) {
        var existingResi = String(values[i][1] || '').trim();
        if (existingResi && existingResi.toUpperCase() === targetKey) {
          var existingExp = String(values[i][2] || '').trim() || detectEkspedisi_(existingResi, rules);
          return jsonOut_({
            ok: true,
            status: 'duplicate',
            rowNumber: i + 1,
            rawDate: String(values[i][0] || '').trim(),
            resi: existingResi,
            ekspedisi: existingExp
          });
        }
      }

      var ekspedisi = String(body.ekspedisi || '').trim() || detectEkspedisi_(resi, rules);
      var newRow = sheet.getLastRow() + 1;
      sheet.getRange(newRow, 1, 1, 3).setNumberFormat('@').setValues([[tanggal, resi, ekspedisi]]);
      return jsonOut_({
        ok: true,
        status: 'saved',
        rowNumber: newRow,
        rawDate: tanggal,
        resi: resi,
        ekspedisi: ekspedisi
      });
    }

    if (body.action === 'updateEkspedisi') {
      var targetResiUpdate = String(body.resi || '').trim().toUpperCase();
      var newExp = String(body.ekspedisi || '').trim();
      var updatedCount = 0;
      if (targetResiUpdate) {
        var updValues = sheet.getDataRange().getDisplayValues();
        for (var u = 1; u < updValues.length; u++) {
          var rowResiUpdate = String(updValues[u][1] || '').trim().toUpperCase();
          if (rowResiUpdate === targetResiUpdate) {
            sheet.getRange(u + 1, 3).setNumberFormat('@').setValue(newExp);
            updatedCount += 1;
          }
        }
        return jsonOut_({
          ok: true,
          status: updatedCount > 0 ? 'updated' : 'not_found',
          updatedCount: updatedCount,
          ekspedisi: newExp
        });
      }
      var targetRow = Number(body.rowNumber || 0);
      if (targetRow >= 2 && targetRow <= sheet.getLastRow()) {
        sheet.getRange(targetRow, 3).setNumberFormat('@').setValue(newExp);
        return jsonOut_({ ok: true, status: 'updated', rowNumber: targetRow, ekspedisi: newExp });
      }
      return jsonOut_({ ok: false, error: 'Resi atau nomor baris tidak valid' });
    }

    if (body.action === 'delete') {
      var targetResiDel = String(body.resi || '').trim().toUpperCase();
      var deletedCount = 0;
      if (targetResiDel) {
        var delValues = sheet.getDataRange().getDisplayValues();
        for (var d = delValues.length - 1; d >= 1; d--) {
          var rowResiDel = String(delValues[d][1] || '').trim().toUpperCase();
          if (rowResiDel === targetResiDel) {
            sheet.deleteRow(d + 1);
            deletedCount += 1;
          }
        }
        return jsonOut_({
          ok: true,
          status: deletedCount > 0 ? 'deleted' : 'not_found',
          deletedCount: deletedCount
        });
      }
      var rowNumber = Number(body.rowNumber || 0);
      if (rowNumber >= 2 && rowNumber <= sheet.getLastRow()) {
        sheet.deleteRow(rowNumber);
        return jsonOut_({ ok: true, status: 'deleted', deletedCount: 1 });
      }
      return jsonOut_({ ok: false, error: 'Nomor baris tidak valid' });
    }

    return jsonOut_({ ok: false, error: 'Aksi tidak dikenal' });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}`;

export interface ScriptConnectionInfo {
  scriptUrl: string;
  spreadsheetTitle: string;
  sheetTitle: string;
  scriptVersion?: number | null;
}

export interface ScriptListResponse {
  spreadsheetTitle: string;
  sheetTitle: string;
  records: ScanRecord[];
  courierRules: CourierRule[];
  scriptVersion: number | null;
  hasDatabaseTab: boolean | null;
  sheetNames: string[];
}

export type ScriptAddResult =
  | { status: 'saved'; record: ScanRecord }
  | { status: 'duplicate'; existing: ScanRecord };

export function isValidAppsScriptUrl(raw: string): boolean {
  const trimmed = raw.trim();
  return /^https:\/\/script\.google\.com\/macros\/s\/[a-zA-Z0-9_-]+\/exec/.test(
    trimmed
  );
}

export async function listScriptRows(
  scriptUrl: string
): Promise<ScriptListResponse> {
  const sep = scriptUrl.includes('?') ? '&' : '?';
  const res = await fetch(`${scriptUrl}${sep}action=list&t=${Date.now()}`, {
    method: 'GET',
    redirect: 'follow',
  });

  if (!res.ok) {
    throw new Error(
      `Tidak dapat terhubung ke Google Sheets (kode ${res.status}). Pastikan akses Web app diatur ke "Anyone / Siapa saja".`
    );
  }

  let data: {
    ok?: boolean;
    error?: string;
    version?: number;
    hasDatabaseTab?: boolean;
    sheetNames?: string[];
    spreadsheetTitle?: string;
    sheetTitle?: string;
    courierRules?: CourierRule[];
    rows?: Array<{
      rowNumber: number;
      rawDate: string;
      resi: string;
      ekspedisi?: string;
    }>;
  };
  try {
    data = (await res.json()) as typeof data;
  } catch {
    throw new Error(
      'Respon bukan JSON. Pastikan link berakhiran /exec dan deployment Web app diatur ke "Who has access: Anyone (Siapa saja)".'
    );
  }

  if (!data.ok) {
    throw new Error(data.error || 'Gagal membaca data dari spreadsheet.');
  }

  const records: ScanRecord[] = (data.rows || [])
    .filter((r) => r.resi && String(r.resi).trim().length > 0)
    .map((r) => {
      const rawDate = String(r.rawDate || '').trim();
      return {
        rowNumber: Number(r.rowNumber),
        rawDate,
        dateIso: normalizeSheetDate(rawDate),
        resi: String(r.resi).trim(),
        ekspedisi: String(r.ekspedisi || '').trim(),
      };
    });

  return {
    spreadsheetTitle: data.spreadsheetTitle || 'Google Sheets',
    sheetTitle: data.sheetTitle || 'Sheet1',
    courierRules: Array.isArray(data.courierRules) ? data.courierRules : [],
    scriptVersion: typeof data.version === 'number' ? data.version : null,
    hasDatabaseTab:
      typeof data.hasDatabaseTab === 'boolean' ? data.hasDatabaseTab : null,
    sheetNames: Array.isArray(data.sheetNames) ? data.sheetNames : [],
    records,
  };
}

export async function addScriptRow(
  scriptUrl: string,
  dateIso: string,
  resi: string,
  ekspedisi = ''
): Promise<ScriptAddResult> {
  // Use text/plain so browsers skip CORS preflight OPTIONS (required for Google Apps Script)
  const res = await fetch(scriptUrl, {
    method: 'POST',
    redirect: 'follow',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8',
    },
    body: JSON.stringify({
      action: 'add',
      tanggal: dateIso,
      resi,
      ekspedisi,
    }),
  });

  if (!res.ok) {
    throw new Error(`Gagal menyimpan ke spreadsheet (kode ${res.status}).`);
  }

  let data: {
    ok?: boolean;
    status?: 'saved' | 'duplicate';
    error?: string;
    rowNumber?: number;
    rawDate?: string;
    resi?: string;
    ekspedisi?: string;
  };
  try {
    data = (await res.json()) as typeof data;
  } catch {
    throw new Error(
      'Respon tidak terbaca. Pastikan kode Apps Script terbaru sudah di-Deploy ulang sebagai Web app (Anyone).'
    );
  }

  if (!data.ok) {
    throw new Error(data.error || 'Gagal menyimpan resi ke spreadsheet.');
  }

  const rawDate = String(data.rawDate || dateIso).trim();
  const record: ScanRecord = {
    rowNumber: Number(data.rowNumber || 0),
    rawDate,
    dateIso: normalizeSheetDate(rawDate),
    resi: String(data.resi || resi).trim(),
    ekspedisi: String(data.ekspedisi || '').trim(),
  };

  if (data.status === 'duplicate') {
    return { status: 'duplicate', existing: record };
  }
  return { status: 'saved', record };
}

export async function updateScriptEkspedisi(
  scriptUrl: string,
  rowNumber: number,
  ekspedisi: string,
  resi?: string
): Promise<void> {
  const res = await fetch(scriptUrl, {
    method: 'POST',
    redirect: 'follow',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8',
    },
    body: JSON.stringify({
      action: 'updateEkspedisi',
      rowNumber,
      resi: resi ? resi.trim() : undefined,
      ekspedisi,
    }),
  });

  if (!res.ok) {
    throw new Error(`Gagal mengubah ekspedisi (kode ${res.status}).`);
  }

  let data: { ok?: boolean; error?: string };
  try {
    data = (await res.json()) as { ok?: boolean; error?: string };
  } catch {
    throw new Error(
      'Gagal memperbarui ekspedisi. Pastikan kode Apps Script terbaru sudah di-Deploy ulang (Versi baru).'
    );
  }
  if (!data.ok) {
    throw new Error(data.error || 'Gagal mengubah ekspedisi di spreadsheet.');
  }
}

export async function deleteScriptRow(
  scriptUrl: string,
  rowNumber: number,
  resi?: string
): Promise<{ status: string; deletedCount?: number }> {
  const res = await fetch(scriptUrl, {
    method: 'POST',
    redirect: 'follow',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8',
    },
    body: JSON.stringify({
      action: 'delete',
      rowNumber,
      resi: resi ? resi.trim() : undefined,
    }),
  });

  if (!res.ok) {
    throw new Error(`Gagal menghapus baris (kode ${res.status}).`);
  }

  let data: { ok?: boolean; status?: string; deletedCount?: number; error?: string };
  try {
    data = (await res.json()) as typeof data;
  } catch {
    throw new Error(
      'Respon tidak terbaca saat menghapus di spreadsheet. Pastikan Apps Script terbaru sudah di-Deploy ulang (Versi baru).'
    );
  }
  if (!data.ok) {
    throw new Error(data.error || 'Gagal menghapus baris di spreadsheet.');
  }
  return {
    status: data.status || 'deleted',
    deletedCount: typeof data.deletedCount === 'number' ? data.deletedCount : undefined,
  };
}

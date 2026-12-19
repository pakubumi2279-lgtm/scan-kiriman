import { ScanRecord } from '../types';
import { normalizeSheetDate } from './dateAndAudio';

/**
 * Exact Google Apps Script code the user pastes once into:
 * Google Sheets -> Extensions (Ekstensi) -> Apps Script -> Deploy -> Web app.
 * No Firebase, no Google Cloud Console, no domain allowlist needed!
 */
export const APPS_SCRIPT_TEMPLATE = `function getSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheets()[0];
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(['TANGGAL', 'RESI']);
  }
  return sheet;
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  try {
    var sheet = getSheet_();
    var values = sheet.getDataRange().getDisplayValues();
    var rows = [];
    for (var i = 1; i < values.length; i++) {
      var tanggal = String(values[i][0] || '').trim();
      var resi = String(values[i][1] || '').trim();
      if (!resi) continue;
      rows.push({
        rowNumber: i + 1,
        rawDate: tanggal,
        resi: resi
      });
    }
    return jsonOut_({
      ok: true,
      spreadsheetTitle: SpreadsheetApp.getActiveSpreadsheet().getName(),
      sheetTitle: sheet.getName(),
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
    var sheet = getSheet_();

    if (body.action === 'add') {
      var resi = String(body.resi || '').trim();
      var tanggal = String(body.tanggal || '').trim();
      if (!resi) return jsonOut_({ ok: false, error: 'Resi kosong' });

      var targetKey = resi.toUpperCase();
      var values = sheet.getDataRange().getDisplayValues();
      for (var i = 1; i < values.length; i++) {
        var existingResi = String(values[i][1] || '').trim();
        if (existingResi && existingResi.toUpperCase() === targetKey) {
          return jsonOut_({
            ok: true,
            status: 'duplicate',
            rowNumber: i + 1,
            rawDate: String(values[i][0] || '').trim(),
            resi: existingResi
          });
        }
      }

      var newRow = sheet.getLastRow() + 1;
      sheet.getRange(newRow, 1, 1, 2).setNumberFormat('@').setValues([[tanggal, resi]]);
      return jsonOut_({
        ok: true,
        status: 'saved',
        rowNumber: newRow,
        rawDate: tanggal,
        resi: resi
      });
    }

    if (body.action === 'delete') {
      var rowNumber = Number(body.rowNumber || 0);
      if (rowNumber >= 2 && rowNumber <= sheet.getLastRow()) {
        sheet.deleteRow(rowNumber);
        return jsonOut_({ ok: true, status: 'deleted' });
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
}

export interface ScriptListResponse {
  spreadsheetTitle: string;
  sheetTitle: string;
  records: ScanRecord[];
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
    spreadsheetTitle?: string;
    sheetTitle?: string;
    rows?: Array<{ rowNumber: number; rawDate: string; resi: string }>;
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
      };
    });

  return {
    spreadsheetTitle: data.spreadsheetTitle || 'Google Sheets',
    sheetTitle: data.sheetTitle || 'Sheet1',
    records,
  };
}

export async function addScriptRow(
  scriptUrl: string,
  dateIso: string,
  resi: string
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
  };

  if (data.status === 'duplicate') {
    return { status: 'duplicate', existing: record };
  }
  return { status: 'saved', record };
}

export async function deleteScriptRow(
  scriptUrl: string,
  rowNumber: number
): Promise<void> {
  const res = await fetch(scriptUrl, {
    method: 'POST',
    redirect: 'follow',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8',
    },
    body: JSON.stringify({
      action: 'delete',
      rowNumber,
    }),
  });

  if (!res.ok) {
    throw new Error(`Gagal menghapus baris (kode ${res.status}).`);
  }

  const data = (await res.json()) as { ok?: boolean; error?: string };
  if (!data.ok) {
    throw new Error(data.error || 'Gagal menghapus baris di spreadsheet.');
  }
}

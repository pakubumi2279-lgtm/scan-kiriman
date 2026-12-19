import {
  DriveSpreadsheetFile,
  ScanRecord,
  SheetTabInfo,
  SpreadsheetMeta,
} from '../types';
import { normalizeSheetDate } from './dateAndAudio';

export class SheetsAuthError extends Error {
  constructor(message = 'Sesi Google telah berakhir. Silakan masuk kembali.') {
    super(message);
    this.name = 'SheetsAuthError';
  }
}

export class SheetsApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'SheetsApiError';
    this.status = status;
  }
}

/**
 * Extracts a Google Sheets spreadsheetId from either a full docs.google.com URL
 * or a raw spreadsheet ID string.
 */
export function extractSpreadsheetId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  if (urlMatch) {
    return urlMatch[1];
  }

  // Fallback for raw ID pasted directly (typical Sheets IDs are 25-60 chars)
  if (/^[a-zA-Z0-9_-]{20,}$/.test(trimmed)) {
    return trimmed;
  }

  return null;
}

function escapeSheetName(title: string): string {
  const escaped = title.replace(/'/g, "''");
  return `'${escaped}'`;
}

async function sheetsRequest<T>(
  url: string,
  token: string,
  options?: RequestInit
): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
  });

  if (res.status === 401) {
    throw new SheetsAuthError();
  }

  if (!res.ok) {
    let apiMessage = `Gagal mengakses Google Sheets (kode ${res.status}).`;
    try {
      const body = (await res.json()) as { error?: { message?: string; status?: string } };
      if (body?.error?.status === 'PERMISSION_DENIED') {
        apiMessage =
          'Tidak ada izin akses ke spreadsheet ini. Pastikan akun Google Anda memiliki akses Edit ke link tersebut.';
      } else if (body?.error?.status === 'NOT_FOUND') {
        apiMessage =
          'Spreadsheet tidak ditemukan. Periksa kembali link Google Sheets yang ditempelkan.';
      } else if (body?.error?.message) {
        apiMessage = body.error.message;
      }
    } catch {
      // Keep default Indonesian message
    }
    throw new SheetsApiError(apiMessage, res.status);
  }

  return (await res.json()) as T;
}

export async function listDriveSpreadsheets(
  token: string,
  searchTerm = ''
): Promise<DriveSpreadsheetFile[]> {
  const filters = [
    "mimeType='application/vnd.google-apps.spreadsheet'",
    'trashed=false',
  ];
  const cleanSearch = searchTerm.trim().replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  if (cleanSearch) {
    filters.push(`name contains '${cleanSearch}'`);
  }

  const params = new URLSearchParams({
    q: filters.join(' and '),
    fields: 'files(id,name,modifiedTime,webViewLink)',
    orderBy: 'modifiedTime desc',
    pageSize: '40',
    includeItemsFromAllDrives: 'true',
    supportsAllDrives: 'true',
  });

  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    }
  );

  if (res.status === 401) {
    throw new SheetsAuthError();
  }

  if (!res.ok) {
    if (res.status === 403) {
      throw new SheetsApiError(
        'Izin Google Drive belum aktif pada sesi ini. Silakan keluar lalu masuk kembali dengan akun Google Anda.',
        403
      );
    }
    throw new SheetsApiError(
      `Gagal memuat daftar spreadsheet dari Google Drive (kode ${res.status}).`,
      res.status
    );
  }

  const data = (await res.json()) as { files?: DriveSpreadsheetFile[] };
  return data.files || [];
}

export async function fetchSpreadsheetMeta(
  token: string,
  spreadsheetId: string
): Promise<SpreadsheetMeta> {
  const fields = encodeURIComponent(
    'spreadsheetId,properties.title,spreadsheetUrl,sheets.properties(sheetId,title,gridProperties)'
  );
  const data = await sheetsRequest<{
    spreadsheetId: string;
    properties: { title: string };
    spreadsheetUrl: string;
    sheets: Array<{
      properties: {
        sheetId: number;
        title: string;
        gridProperties?: { rowCount?: number; columnCount?: number };
      };
    }>;
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}?fields=${fields}`,
    token
  );

  const sheets: SheetTabInfo[] = (data.sheets || []).map((s) => ({
    sheetId: s.properties.sheetId,
    title: s.properties.title,
    rowCount: s.properties.gridProperties?.rowCount ?? 1000,
    columnCount: s.properties.gridProperties?.columnCount ?? 26,
  }));

  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title || 'Spreadsheet',
    spreadsheetUrl:
      data.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}/edit`,
    sheets,
  };
}

export async function createResiSpreadsheet(
  token: string,
  title = 'Scan Resi Kiriman'
): Promise<{ meta: SpreadsheetMeta; defaultTab: SheetTabInfo }> {
  const created = await sheetsRequest<{
    spreadsheetId: string;
    properties: { title: string };
    spreadsheetUrl: string;
    sheets: Array<{
      properties: {
        sheetId: number;
        title: string;
        gridProperties?: { rowCount?: number; columnCount?: number };
      };
    }>;
  }>('https://sheets.googleapis.com/v4/spreadsheets', token, {
    method: 'POST',
    body: JSON.stringify({
      properties: {
        title,
      },
      sheets: [
        {
          properties: {
            title: 'Data Resi',
            gridProperties: {
              frozenRowCount: 1,
            },
          },
        },
      ],
    }),
  });

  const defaultTab: SheetTabInfo = {
    sheetId: created.sheets[0].properties.sheetId,
    title: created.sheets[0].properties.title,
    rowCount: created.sheets[0].properties.gridProperties?.rowCount ?? 1000,
    columnCount: created.sheets[0].properties.gridProperties?.columnCount ?? 26,
  };

  // Write the header row TANGGAL, RESI
  const range = encodeURIComponent(`${escapeSheetName(defaultTab.title)}!A1:B1`);
  await sheetsRequest(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      created.spreadsheetId
    )}/values/${range}?valueInputOption=RAW`,
    token,
    {
      method: 'PUT',
      body: JSON.stringify({
        values: [['TANGGAL', 'RESI']],
      }),
    }
  );

  const meta: SpreadsheetMeta = {
    spreadsheetId: created.spreadsheetId,
    title: created.properties.title,
    spreadsheetUrl: created.spreadsheetUrl,
    sheets: [defaultTab],
  };

  return { meta, defaultTab };
}

export async function initHeaderRow(
  token: string,
  spreadsheetId: string,
  sheetTitle: string
): Promise<void> {
  const range = encodeURIComponent(`${escapeSheetName(sheetTitle)}!A1:B1`);
  await sheetsRequest(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${range}?valueInputOption=RAW`,
    token,
    {
      method: 'PUT',
      body: JSON.stringify({
        values: [['TANGGAL', 'RESI']],
      }),
    }
  );
}

export interface LoadedSheetData {
  records: ScanRecord[];
  hasHeader: boolean;
  isEmptySheet: boolean;
}

export async function fetchScanRows(
  token: string,
  spreadsheetId: string,
  sheetTitle: string
): Promise<LoadedSheetData> {
  const range = encodeURIComponent(`${escapeSheetName(sheetTitle)}!A:B`);
  const data = await sheetsRequest<{
    values?: string[][];
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${range}?valueRenderOption=FORMATTED_VALUE`,
    token
  );

  const rows = data.values || [];
  if (rows.length === 0) {
    return { records: [], hasHeader: false, isEmptySheet: true };
  }

  const firstRowA = (rows[0]?.[0] || '').trim().toUpperCase();
  const firstRowB = (rows[0]?.[1] || '').trim().toUpperCase();

  const looksLikeHeader =
    firstRowA === 'TANGGAL' ||
    firstRowA === 'DATE' ||
    firstRowA === 'TGL' ||
    firstRowB === 'RESI' ||
    firstRowB === 'NO RESI' ||
    firstRowB === 'NO. RESI' ||
    firstRowB === 'AWB';

  const startIndex = looksLikeHeader ? 1 : 0;
  const records: ScanRecord[] = [];

  for (let i = startIndex; i < rows.length; i++) {
    const rawDate = (rows[i]?.[0] || '').trim();
    const resi = (rows[i]?.[1] || '').trim();
    if (!resi) continue;
    records.push({
      rowNumber: i + 1,
      rawDate,
      dateIso: normalizeSheetDate(rawDate),
      resi,
    });
  }

  return {
    records,
    hasHeader: looksLikeHeader,
    isEmptySheet: false,
  };
}

export async function appendScanRow(
  token: string,
  spreadsheetId: string,
  sheetTitle: string,
  dateIso: string,
  resi: string
): Promise<number> {
  const range = encodeURIComponent(`${escapeSheetName(sheetTitle)}!A:B`);
  const result = await sheetsRequest<{
    updates?: {
      updatedRange?: string;
    };
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${range}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        values: [[dateIso, resi]],
      }),
    }
  );

  // Extract appended 1-based row number from updatedRange (e.g. "'Data Resi'!A12:B12")
  const updatedRange = result.updates?.updatedRange || '';
  const match = updatedRange.match(/![A-Z]+(\d+)(?::[A-Z]+\d+)?$/);
  return match ? Number(match[1]) : 0;
}

export async function deleteScanRow(
  token: string,
  spreadsheetId: string,
  sheetId: number,
  rowNumber: number
): Promise<void> {
  const zeroBasedStart = rowNumber - 1;
  await sheetsRequest(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}:batchUpdate`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        requests: [
          {
            deleteDimension: {
              range: {
                sheetId,
                dimension: 'ROWS',
                startIndex: zeroBasedStart,
                endIndex: zeroBasedStart + 1,
              },
            },
          },
        ],
      }),
    }
  );
}

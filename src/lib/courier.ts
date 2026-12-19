import { CourierRule } from '../types';

/**
 * Ready-to-paste Google Sheets formula for column C (EKPEDISI), reading prefix rules
 * from tab "DATABASE" (A = prefix huruf depan, B = nama ekspedisi).
 * All-numeric resi automatically maps to "JNE".
 *
 * Uses semicolon (;) separator for Indonesian-locale Google Sheets.
 */
export const SHEET_EKSPEDISI_FORMULA_ID =
  '=IF(B2="";"";IF(REGEXMATCH(TRIM(TO_TEXT(B2));"^[0-9]+$");"JNE";IFERROR(INDEX(FILTER(DATABASE!$B$2:$B;DATABASE!$A$2:$A<>"");MATCH(TRUE;ARRAYFORMULA(LEFT(UPPER(TRIM(TO_TEXT(B2)));LEN(TRIM(FILTER(DATABASE!$A$2:$A;DATABASE!$A$2:$A<>""))))=UPPER(TRIM(FILTER(DATABASE!$A$2:$A;DATABASE!$A$2:$A<>""))));0));"")))';

/**
 * Same formula with comma (,) separator for English/US-locale Google Sheets.
 */
export const SHEET_EKSPEDISI_FORMULA_EN =
  '=IF(B2="","",IF(REGEXMATCH(TRIM(TO_TEXT(B2)),"^[0-9]+$"),"JNE",IFERROR(INDEX(FILTER(DATABASE!$B$2:$B,DATABASE!$A$2:$A<>""),MATCH(TRUE,ARRAYFORMULA(LEFT(UPPER(TRIM(TO_TEXT(B2))),LEN(TRIM(FILTER(DATABASE!$A$2:$A,DATABASE!$A$2:$A<>""))))=UPPER(TRIM(FILTER(DATABASE!$A$2:$A,DATABASE!$A$2:$A<>"")))),0)),"")))';

export const SHEET_EKSPEDISI_FORMULA = SHEET_EKSPEDISI_FORMULA_ID;

/**
 * Primary courier mappings requested directly for this app.
 * (All-digit resi -> "JNE" is also enforced automatically in detectEkspedisi.)
 */
export const CORE_DEFAULT_RULES: CourierRule[] = [
  { prefix: 'ID', name: 'ID EXPRESS' },
  { prefix: 'SPX', name: 'SPX' },
  { prefix: 'C1', name: 'LION' },
  { prefix: 'EM', name: 'PAXEL' },
  { prefix: 'JT', name: 'J&T' },
];

/**
 * Built-in Indonesian courier prefix defaults used automatically when a prefix
 * is not explicitly overridden in the app's Firebase database.
 * Owner rules in Firebase always take highest priority.
 */
export const DEFAULT_COURIER_RULES: CourierRule[] = [
  ...CORE_DEFAULT_RULES,
  { prefix: 'SPXID', name: 'SPX' },
  { prefix: 'SHPE', name: 'SPX' },
  { prefix: 'JNT', name: 'J&T' },
  { prefix: 'JX', name: 'J&T' },
  { prefix: 'JP', name: 'J&T' },
  { prefix: 'JD', name: 'J&T' },
  { prefix: 'JO', name: 'J&T' },
  { prefix: 'SICEPAT', name: 'SICEPAT' },
  { prefix: 'SCP', name: 'SICEPAT' },
  { prefix: 'ANTERAJA', name: 'ANTERAJA' },
  { prefix: 'ATJ', name: 'ANTERAJA' },
  { prefix: 'NLID', name: 'NINJA' },
  { prefix: 'NINJA', name: 'NINJA' },
  { prefix: 'NV', name: 'NINJA' },
  { prefix: 'IDE', name: 'ID EXPRESS' },
  { prefix: 'IDS', name: 'ID EXPRESS' },
  { prefix: 'IDD', name: 'ID EXPRESS' },
  { prefix: 'LION', name: 'LION' },
  { prefix: 'LP', name: 'LION' },
  { prefix: 'TIKI', name: 'TIKI' },
  { prefix: 'POS', name: 'POS' },
  { prefix: 'KGX', name: 'KGX' },
  { prefix: 'WAHANA', name: 'WAHANA' },
];

/**
 * Splits a prefix cell (e.g. "C1", "C1*", "C1, C2", "LP / LION") into clean uppercase prefixes.
 */
function expandPrefixes(rawPrefix: string): string[] {
  return rawPrefix
    .split(/[,;/|]+/)
    .map((part) => part.replace(/[*%?]+/g, '').trim().toUpperCase())
    .filter((part) => part.length > 0);
}

/**
 * Matches a resi string automatically without needing any Google Sheets formula:
 * 1. If the resi contains only digits (0-9), returns "JNE".
 * 2. Matches user rules from tab "DATABASE" (longest keyword wins, case-insensitive,
 *    supports trailing wildcards like "C1*" and multi-keyword cells like "C1, C2").
 * 3. Falls back to built-in Indonesian courier defaults (longest prefix wins).
 */
export function detectEkspedisi(
  rawResi: string,
  rules: CourierRule[]
): string {
  const clean = rawResi.trim();
  if (!clean) return '';

  // All digits rule: automatically JNE
  if (/^\d+$/.test(clean)) {
    return 'JNE';
  }

  const upper = clean.toUpperCase();

  // 1. Highest priority: custom keyword rules from user's DATABASE tab
  const expandedUserRules: Array<{ prefix: string; name: string }> = [];
  for (const r of rules) {
    const name = r.name.trim().toUpperCase();
    if (!name) continue;
    for (const p of expandPrefixes(r.prefix)) {
      expandedUserRules.push({ prefix: p, name });
    }
  }
  expandedUserRules.sort((a, b) => b.prefix.length - a.prefix.length);

  for (const rule of expandedUserRules) {
    if (upper.startsWith(rule.prefix)) {
      return rule.name;
    }
  }

  // 2. Automatic built-in fallback for common couriers
  const sortedDefaults = [...DEFAULT_COURIER_RULES].sort(
    (a, b) => b.prefix.length - a.prefix.length
  );
  for (const rule of sortedDefaults) {
    if (upper.startsWith(rule.prefix)) {
      return rule.name;
    }
  }

  return '';
}

/**
 * Returns sorted unique ekspedisi names from rules, defaults, and existing scan records.
 */
export function getAllEkspedisiNames(
  rules: CourierRule[],
  existingNames: string[]
): string[] {
  const set = new Set<string>(['JNE', 'SPX', 'LION', 'ID EXPRESS', 'PAXEL', 'J&T']);
  for (const r of rules) {
    const name = r.name.trim().toUpperCase();
    if (name) set.add(name);
  }
  for (const r of DEFAULT_COURIER_RULES) {
    set.add(r.name);
  }
  for (const n of existingNames) {
    const clean = n.trim().toUpperCase();
    if (clean) set.add(clean);
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

/**
 * Merges in-app keyword rules (higher priority) with rules fetched from
 * the spreadsheet's DATABASE tab so both work seamlessly together.
 */
export function mergeCourierRules(
  appRules: CourierRule[],
  sheetRules: CourierRule[]
): CourierRule[] {
  const seen = new Set<string>();
  const merged: CourierRule[] = [];

  const pushRule = (r: CourierRule) => {
    const name = r.name.trim().toUpperCase();
    if (!name) return;
    for (const p of expandPrefixes(r.prefix)) {
      if (!seen.has(p)) {
        seen.add(p);
        merged.push({ prefix: p, name });
      }
    }
  };

  for (const r of appRules) pushRule(r);
  for (const r of sheetRules) pushRule(r);

  return merged.sort((a, b) => b.prefix.length - a.prefix.length);
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

const PREFIX_HEADERS = new Set([
  'KODE',
  'PREFIX',
  'HURUF',
  'HURUF DEPAN',
  'KODE DEPAN',
  'KATA KUNCI',
  'KEYWORD',
  'AWALAN',
]);
const NAME_HEADERS = new Set([
  'EKSPEDISI',
  'EKPEDISI',
  'EXPEDISI',
  'KURIR',
  'NAMA EKSPEDISI',
  'NAMA KURIR',
  'COURIER',
]);

/**
 * Parses rows pasted directly from Google Sheets/Excel or typed as:
 * "C1<TAB>LION", "C1, LION", "C1; LION", "C1 -> LION", or "C1 = LION".
 * Auto-detects reversed header rows (e.g. "EKSPEDISI | KODE").
 */
export function parsePastedCourierRules(rawText: string): CourierRule[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length === 0) return [];

  const splitRow = (line: string): [string, string] => {
    if (line.includes('\t')) {
      const [a = '', b = ''] = line.split('\t');
      return [a.trim(), b.trim()];
    }
    if (line.includes('->')) {
      const [a = '', b = ''] = line.split('->');
      return [a.trim(), b.trim()];
    }
    if (line.includes('→')) {
      const [a = '', b = ''] = line.split('→');
      return [a.trim(), b.trim()];
    }
    if (line.includes('=')) {
      const [a = '', b = ''] = line.split('=');
      return [a.trim(), b.trim()];
    }
    if (line.includes(':')) {
      const [a = '', b = ''] = line.split(':');
      return [a.trim(), b.trim()];
    }
    if (line.includes(';')) {
      const [a = '', b = ''] = line.split(';');
      return [a.trim(), b.trim()];
    }
    if (line.includes(',')) {
      const cols = parseCsvLine(line);
      return [(cols[0] || '').trim(), (cols[1] || '').trim()];
    }
    return [line.trim(), ''];
  };

  let reversed = false;
  let startIdx = 0;
  const [hA, hB] = splitRow(lines[0]).map((s) => s.toUpperCase());
  const aIsPrefix = PREFIX_HEADERS.has(hA);
  const bIsPrefix = PREFIX_HEADERS.has(hB);
  const aIsName = NAME_HEADERS.has(hA);
  const bIsName = NAME_HEADERS.has(hB);
  if (aIsName && bIsPrefix) {
    reversed = true;
    startIdx = 1;
  } else if (aIsPrefix || bIsName || aIsName || bIsPrefix) {
    startIdx = 1;
  }

  const out: CourierRule[] = [];
  const seen = new Set<string>();
  for (let i = startIdx; i < lines.length; i++) {
    const [colA, colB] = splitRow(lines[i]);
    const rawPrefix = reversed ? colB : colA;
    const rawName = reversed ? colA : colB;
    if (!rawPrefix) continue;
    const name = (rawName || rawPrefix).toUpperCase();
    for (const p of expandPrefixes(rawPrefix)) {
      if (!seen.has(p)) {
        seen.add(p);
        out.push({ prefix: p, name });
      }
    }
  }
  return out.sort((a, b) => b.prefix.length - a.prefix.length);
}

export function extractSpreadsheetId(rawUrlOrId: string): string | null {
  const trimmed = rawUrlOrId.trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  if (match?.[1]) return match[1];
  if (/^[a-zA-Z0-9_-]{25,}$/.test(trimmed)) return trimmed;
  return null;
}

export function extractSpreadsheetGid(rawUrl: string): string | null {
  const match = rawUrl.match(/[#?&]gid=([0-9]+)/);
  return match?.[1] ?? null;
}

/**
 * Fetches ONLY the specified tab (by exact tab name, or by URL gid when tabName
 * is blank) from a Google Sheet shared as "Anyone with the link can view".
 * Guards against Google gviz silently falling back to the main scan sheet.
 */
export async function fetchPublicDatabaseRules(
  spreadsheetUrlOrId: string,
  tabName = 'DATABASE'
): Promise<CourierRule[]> {
  const id = extractSpreadsheetId(spreadsheetUrlOrId);
  if (!id) {
    throw new Error(
      'Link Google Sheets belum sesuai. Salin link dari browser (https://docs.google.com/spreadsheets/d/...).'
    );
  }

  const cleanTab = tabName.trim();
  const gid = extractSpreadsheetGid(spreadsheetUrlOrId);
  const targetParam = cleanTab
    ? `sheet=${encodeURIComponent(cleanTab)}`
    : gid
      ? `gid=${encodeURIComponent(gid)}`
      : `sheet=${encodeURIComponent('DATABASE')}`;

  const url = `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&${targetParam}`;
  const res = await fetch(url, { method: 'GET', redirect: 'follow' });
  if (!res.ok) {
    throw new Error(
      `Tidak dapat membaca sheet "${cleanTab || 'DATABASE'}". Pastikan akses spreadsheet diatur ke "Siapa saja yang memiliki link dapat melihat", atau copy-paste isi tabel langsung.`
    );
  }
  const text = await res.text();
  if (/^\s*<!doctype html/i.test(text) || /<html/i.test(text)) {
    throw new Error(
      'Spreadsheet masih dikunci (Privat). Ubah berbagi ke "Siapa saja yang memiliki link", atau copy-paste isi tabel ke kotak di bawah.'
    );
  }

  // Guard against Google gviz silently returning Sheet1 (TANGGAL,RESI,EKPEDISI) when tab name doesn't match
  const firstLine = (text.split(/\r?\n/)[0] || '').toUpperCase();
  if (firstLine.includes('TANGGAL') && firstLine.includes('RESI')) {
    throw new Error(
      `Sheet "${cleanTab || 'DATABASE'}" tidak ditemukan (yang terbaca justru sheet data scan TANGGAL/RESI). Pastikan ejaan nama sheet persis sama seperti tab di Google Sheets.`
    );
  }

  const parsed = parsePastedCourierRules(text);
  if (parsed.length === 0) {
    throw new Error(
      `Sheet "${cleanTab || 'DATABASE'}" tidak berisi kata kunci yang terbaca. Pastikan Kolom A = kata kunci (contoh: C1) dan Kolom B = ekspedisi (contoh: LION).`
    );
  }
  return parsed;
}

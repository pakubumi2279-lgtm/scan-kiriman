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
 * Built-in Indonesian courier prefix defaults used automatically when a prefix
 * is not explicitly listed in the spreadsheet's "DATABASE" tab.
 * User rules in "DATABASE" always take highest priority.
 */
export const DEFAULT_COURIER_RULES: CourierRule[] = [
  { prefix: 'SPXID', name: 'SPX' },
  { prefix: 'SPX', name: 'SPX' },
  { prefix: 'SHPE', name: 'SPX' },
  { prefix: 'JNT', name: 'J&T' },
  { prefix: 'JX', name: 'J&T' },
  { prefix: 'JP', name: 'J&T' },
  { prefix: 'JT', name: 'J&T' },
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
  { prefix: 'ID', name: 'ID EXPRESS' },
  { prefix: 'LION', name: 'LION PARCEL' },
  { prefix: 'LP', name: 'LION PARCEL' },
  { prefix: 'TIKI', name: 'TIKI' },
  { prefix: 'POS', name: 'POS' },
  { prefix: 'KGX', name: 'KGX' },
  { prefix: 'WAHANA', name: 'WAHANA' },
];

/**
 * Matches a resi string automatically without needing any Google Sheets formula:
 * 1. If the resi contains only digits (0-9), returns "JNE".
 * 2. Matches user rules from tab "DATABASE" (longest prefix wins, case-insensitive).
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

  // 1. Highest priority: custom rules from user's DATABASE tab
  const sortedUserRules = [...rules]
    .filter((r) => r.prefix.trim().length > 0 && r.name.trim().length > 0)
    .sort((a, b) => b.prefix.trim().length - a.prefix.trim().length);

  for (const rule of sortedUserRules) {
    const prefixUpper = rule.prefix.trim().toUpperCase();
    if (upper.startsWith(prefixUpper)) {
      return rule.name.trim().toUpperCase();
    }
  }

  // 2. Automatic built-in fallback so scanning fills EKPEDISI even without DATABASE entries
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
  const set = new Set<string>(['JNE', 'SPX']);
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

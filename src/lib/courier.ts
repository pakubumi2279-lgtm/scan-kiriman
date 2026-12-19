import { CourierRule } from '../types';

/**
 * Ready-to-paste Google Sheets formula for column C (EKPEDISI), reading prefix rules
 * from tab "DATABASE" (A = prefix huruf depan, B = nama ekspedisi).
 * All-numeric resi automatically maps to "JNE".
 */
export const SHEET_EKSPEDISI_FORMULA =
  '=IF(B2="","",IF(REGEXMATCH(TRIM(B2),"^[0-9]+$"),"JNE",IFERROR(INDEX(FILTER(DATABASE!$B$2:$B,DATABASE!$A$2:$A<>""),MATCH(TRUE,ARRAYFORMULA(LEFT(UPPER(TRIM(B2)),LEN(FILTER(DATABASE!$A$2:$A,DATABASE!$A$2:$A<>"")))=UPPER(FILTER(DATABASE!$A$2:$A,DATABASE!$A$2:$A<>""))),0)),"")))';

/**
 * Matches a resi string against courier prefix rules loaded from tab "DATABASE".
 * - Longest matching prefix wins (case-insensitive).
 * - If the resi contains only digits (0-9), returns "JNE".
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
  const sortedRules = [...rules]
    .filter((r) => r.prefix.trim().length > 0 && r.name.trim().length > 0)
    .sort((a, b) => b.prefix.trim().length - a.prefix.trim().length);

  for (const rule of sortedRules) {
    const prefixUpper = rule.prefix.trim().toUpperCase();
    if (upper.startsWith(prefixUpper)) {
      return rule.name.trim();
    }
  }

  return '';
}

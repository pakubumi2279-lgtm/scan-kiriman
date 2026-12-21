export interface ScanRecord {
  /** Firestore document ID for owner-only edit/delete */
  docId?: string;
  /** 1-based row index inside the Google Sheet tab (or sequence index) */
  rowNumber: number;
  /** Actual Google Sheets row number when synced */
  sheetRowNumber?: number;
  /** Normalized YYYY-MM-DD date string for grouping and filtering */
  dateIso: string;
  /** Original date text stored in dd/mm/yyyy */
  rawDate: string;
  /** Trimmed resi / tracking number */
  resi: string;
  /** Automatically detected courier name (e.g. SPX, JNE, LION) */
  ekspedisi?: string;
  /** Client epoch ms of Firestore createdAt timestamp (used to guard fresh scans during Sheet sync) */
  createdAtMs?: number;
  /** Present when scan is waiting locally for internet ('offline') or Google Sheets link ('sheet') */
  pendingSync?: 'offline' | 'sheet';
}

export interface CourierRule {
  prefix: string;
  name: string;
}

export interface DeleteRequest {
  scanId: string;
  resi: string;
  dateIso: string;
  rawDate: string;
  ekspedisi: string;
  reason: string;
  status: 'pending';
}

export interface SheetTabInfo {
  sheetId: number;
  title: string;
  rowCount: number;
  columnCount: number;
}

export interface SpreadsheetMeta {
  spreadsheetId: string;
  title: string;
  spreadsheetUrl: string;
  sheets: SheetTabInfo[];
}

export interface SpreadsheetConfig {
  spreadsheetId: string;
  spreadsheetTitle: string;
  spreadsheetUrl: string;
  sheetId: number;
  sheetTitle: string;
}

export type ScanFeedbackKind = 'saved' | 'duplicate' | 'error' | 'saving';

export interface ScanFeedback {
  id: number;
  kind: ScanFeedbackKind;
  resi: string;
  message: string;
  detail?: string;
  timestamp: string;
}

export interface ConfirmDialogState {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  onConfirm: () => Promise<void> | void;
}

export type MobileTab = 'scan' | 'riwayat' | 'sheet';

import { ScanRecord } from '../types';

const ID_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

const ID_DAYS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

/** Returns local calendar date as YYYY-MM-DD (device timezone). */
export function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Returns current local time formatted HH:MM:SS. */
export function getNowTimeLabel(): string {
  const now = new Date();
  return [now.getHours(), now.getMinutes(), now.getSeconds()]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}

/**
 * Normalizes common date representations found in Google Sheets into YYYY-MM-DD.
 * Supports YYYY-MM-DD, YYYY/MM/DD, DD/MM/YYYY, DD-MM-YYYY, and ISO timestamps.
 */
export function normalizeSheetDate(raw: string): string {
  const text = (raw || '').trim();
  if (!text) return '';

  // Match YYYY-MM-DD or YYYY/MM/DD (with optional trailing time)
  const ymdMatch = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (ymdMatch) {
    const [, y, m, d] = ymdMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  // Match DD/MM/YYYY or DD-MM-YYYY (Indonesian default day-first)
  const dmyMatch = text.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (dmyMatch) {
    const [, first, second, y] = dmyMatch;
    const p1 = Number(first);
    const p2 = Number(second);
    // If the second part is > 12, it must be MM/DD/YYYY from US locale
    if (p2 > 12 && p1 <= 12) {
      return `${y}-${String(p1).padStart(2, '0')}-${String(p2).padStart(2, '0')}`;
    }
    return `${y}-${String(p2).padStart(2, '0')}-${String(p1).padStart(2, '0')}`;
  }

  const parsed = new Date(text);
  if (!Number.isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  return text;
}

/** Formats YYYY-MM-DD into concise Indonesian date, e.g. "18 Des 2026". */
export function formatDisplayDate(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso || '—';
  const [, y, monthStr, dayStr] = m;
  const monthIdx = Number(monthStr) - 1;
  const dayNum = Number(dayStr);
  if (monthIdx < 0 || monthIdx > 11) return iso;
  return `${dayNum} ${ID_MONTHS[monthIdx]} ${y}`;
}

/** Returns short day name & day number for horizontal date chips. */
export function getDateChipParts(iso: string): { dayLabel: string; dateNum: string; monthShort: string } {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return { dayLabel: '', dateNum: iso, monthShort: '' };
  const [, y, mo, d] = m;
  const dt = new Date(Number(y), Number(mo) - 1, Number(d));
  const today = getTodayIso();
  return {
    dayLabel: iso === today ? 'Hari ini' : ID_DAYS[dt.getDay()],
    dateNum: String(Number(d)),
    monthShort: ID_MONTHS[Number(mo) - 1],
  };
}

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    if (!sharedAudioCtx) {
      sharedAudioCtx = new Ctx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function unlockAudio(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    // Play a silent 1-sample buffer to fully unlock Web Audio on Android Chrome
    const buffer = ctx.createBuffer(1, 1, 22050);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start(0);
  } catch {
    // Ignore audio unlock errors
  }
}

export function playToneFeedback(
  kind: 'saved' | 'duplicate' | 'error',
  soundEnabled: boolean
): void {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    if (kind === 'saved') navigator.vibrate(75);
    else if (kind === 'duplicate') navigator.vibrate([140, 70, 140]);
    else navigator.vibrate([200, 90, 200]);
  }

  if (!soundEnabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  if (ctx.state === 'suspended') {
    void ctx.resume();
  }

  const now = ctx.currentTime;

  const scheduleBeep = (
    freq: number,
    startOffset: number,
    duration: number,
    type: OscillatorType,
    volume: number
  ) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now + startOffset);
    gain.gain.setValueAtTime(0.001, now + startOffset);
    gain.gain.exponentialRampToValueAtTime(volume, now + startOffset + 0.006);
    gain.gain.setValueAtTime(volume, now + startOffset + Math.max(0.01, duration - 0.015));
    gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + startOffset);
    osc.stop(now + startOffset + duration + 0.015);
  };

  if (kind === 'saved') {
    // Classic sharp barcode-gun "TIT!" beep audible in warehouse/shipping environments
    scheduleBeep(2050, 0, 0.11, 'triangle', 0.34);
    scheduleBeep(2050, 0, 0.095, 'sine', 0.24);
  } else if (kind === 'duplicate') {
    // Distinct low warning double buzz ("TUT-TUT!")
    scheduleBeep(290, 0, 0.15, 'sawtooth', 0.18);
    scheduleBeep(210, 0.18, 0.2, 'sawtooth', 0.18);
  } else {
    scheduleBeep(200, 0, 0.22, 'triangle', 0.2);
  }
}

export function buildCsvDownload(records: ScanRecord[], filename: string): void {
  const escapeCell = (value: string) => {
    const safe = value.replace(/"/g, '""');
    return /[",\n]/.test(safe) ? `"${safe}"` : safe;
  };
  const lines = ['TANGGAL,RESI'];
  for (const r of records) {
    lines.push(`${escapeCell(r.rawDate || r.dateIso)},${escapeCell(r.resi)}`);
  }
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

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

type ToneKind = 'saved' | 'duplicate' | 'error';

const SAMPLE_RATE = 44100;

interface ToneSegment {
  freq: number;
  durationSec: number;
  wave: 'punch' | 'buzz';
  amplitude: number;
}

function encodeWavDataUrl(segments: ToneSegment[]): string {
  const totalSamples = segments.reduce(
    (sum, s) => sum + Math.floor(s.durationSec * SAMPLE_RATE),
    0
  );
  const dataSize = totalSamples * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * 2, true); // Byte rate
  view.setUint16(32, 2, true); // Block align
  view.setUint16(34, 16, true); // Bits per sample
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let sampleOffset = 0;
  const fadeSamples = Math.floor(0.004 * SAMPLE_RATE);

  for (const seg of segments) {
    const count = Math.floor(seg.durationSec * SAMPLE_RATE);
    for (let i = 0; i < count; i++) {
      let sample = 0;
      if (seg.freq > 0) {
        const phase = (2 * Math.PI * seg.freq * i) / SAMPLE_RATE;
        if (seg.wave === 'punch') {
          // Soft-clipped sine produces max RMS loudness on tiny Android phone speakers
          sample = Math.tanh(Math.sin(phase) * 3.8) * seg.amplitude;
        } else {
          // Harsh saw/square blend cuts clearly through warehouse noise for duplicates
          const sq = Math.sin(phase) >= 0 ? 0.7 : -0.7;
          const saw = ((seg.freq * i) / SAMPLE_RATE) % 1;
          sample = (sq + (saw * 2 - 1) * 0.35) * seg.amplitude;
        }
        // Smooth 4ms edges to prevent speaker pop
        if (i < fadeSamples) {
          sample *= i / fadeSamples;
        } else if (i > count - fadeSamples) {
          sample *= (count - i) / fadeSamples;
        }
      }
      const clamped = Math.max(-1, Math.min(1, sample));
      view.setInt16(44 + (sampleOffset + i) * 2, Math.round(clamped * 32767), true);
    }
    sampleOffset += count;
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return `data:audio/wav;base64,${btoa(binary)}`;
}

let sharedAudioCtx: AudioContext | null = null;
let audioElements: Record<ToneKind, HTMLAudioElement> | null = null;

function getAudioElements(): Record<ToneKind, HTMLAudioElement> | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (audioElements) return audioElements;
  try {
    const saved = new Audio(
      encodeWavDataUrl([
        // Sharp, loud barcode-gun "TIT!" tuned to Android speaker peak (2550Hz)
        { freq: 2550, durationSec: 0.14, wave: 'punch', amplitude: 0.98 },
      ])
    );
    saved.preload = 'auto';
    saved.volume = 1;

    const duplicate = new Audio(
      encodeWavDataUrl([
        // Loud double warning buzzer ("TUT-TUT!")
        { freq: 520, durationSec: 0.17, wave: 'buzz', amplitude: 0.92 },
        { freq: 0, durationSec: 0.06, wave: 'buzz', amplitude: 0 },
        { freq: 340, durationSec: 0.23, wave: 'buzz', amplitude: 0.92 },
      ])
    );
    duplicate.preload = 'auto';
    duplicate.volume = 1;

    const error = new Audio(
      encodeWavDataUrl([
        { freq: 380, durationSec: 0.26, wave: 'buzz', amplitude: 0.92 },
      ])
    );
    error.preload = 'auto';
    error.volume = 1;

    audioElements = { saved, duplicate, error };
    return audioElements;
  } catch {
    return null;
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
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
  // 1. Pre-warm HTML5 media-channel WAV elements inside user tap gesture (full Android speaker loudness)
  const els = getAudioElements();
  if (els) {
    for (const el of Object.values(els)) {
      try {
        el.muted = true;
        const p = el.play();
        if (p && typeof p.then === 'function') {
          void p
            .then(() => {
              el.pause();
              el.currentTime = 0;
              el.muted = false;
              el.volume = 1;
            })
            .catch(() => {
              el.muted = false;
              el.volume = 1;
            });
        } else {
          el.pause();
          el.currentTime = 0;
          el.muted = false;
          el.volume = 1;
        }
      } catch {
        el.muted = false;
      }
    }
  }

  // 2. Also unlock Web Audio fallback
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const buffer = ctx.createBuffer(1, 1, 22050);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start(0);
  } catch {
    // Ignore audio unlock errors
  }
}

function playWebAudioFallback(kind: ToneKind): void {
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
    type: OscillatorType
  ) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now + startOffset);
    gain.gain.setValueAtTime(0.001, now + startOffset);
    gain.gain.exponentialRampToValueAtTime(1.0, now + startOffset + 0.005);
    gain.gain.setValueAtTime(1.0, now + startOffset + Math.max(0.01, duration - 0.012));
    gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + startOffset);
    osc.stop(now + startOffset + duration + 0.015);
  };

  if (kind === 'saved') {
    scheduleBeep(2550, 0, 0.14, 'square');
  } else if (kind === 'duplicate') {
    scheduleBeep(520, 0, 0.17, 'sawtooth');
    scheduleBeep(340, 0.23, 0.23, 'sawtooth');
  } else {
    scheduleBeep(380, 0, 0.26, 'sawtooth');
  }
}

export function playToneFeedback(kind: ToneKind, soundEnabled: boolean): void {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    if (kind === 'saved') navigator.vibrate(90);
    else if (kind === 'duplicate') navigator.vibrate([160, 70, 160]);
    else navigator.vibrate([220, 90, 220]);
  }

  if (!soundEnabled) return;

  // Play full-volume WAV through Android's main media speaker channel
  const els = getAudioElements();
  if (els) {
    const el = els[kind];
    try {
      el.muted = false;
      el.volume = 1;
      el.currentTime = 0;
      const playPromise = el.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        void playPromise.catch(() => {
          playWebAudioFallback(kind);
        });
      }
      return;
    } catch {
      // Fall through to Web Audio fallback
    }
  }

  playWebAudioFallback(kind);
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

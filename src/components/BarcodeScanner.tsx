import { ChangeEvent, FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Flashlight,
  FlashlightOff,
  SwitchCamera,
  Volume2,
  VolumeX,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Loader2,
  Send,
  ImagePlus,
  ZoomIn,
  ScanBarcode,
  QrCode,
} from 'lucide-react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { ScanFeedback } from '../types';
import { formatDisplayDate, unlockAudio } from '../lib/dateAndAudio';

const FILE_READER_ELEMENT_ID = 'qr-file-scan-helper';
const STORAGE_SCAN_MODE_KEY = 'scan_resi_scan_mode_v1';

type ScanMode = 'barcode' | 'qr';

function readStoredScanMode(): ScanMode {
  try {
    const raw = localStorage.getItem(STORAGE_SCAN_MODE_KEY);
    return raw === 'qr' ? 'qr' : 'barcode';
  } catch {
    return 'barcode';
  }
}

// High-integrity 1D courier barcode formats for "Scan Barcode" mode.
// Weak/no-checksum formats prone to partial misreads on thermal labels
// (ITF, CODABAR, EAN_8, UPC_E, RSS_14, RSS_EXPANDED) are intentionally excluded
// so barcodes like 16-digit CODE_128 cannot misread as random 8-digit numbers.
const BARCODE_ZXING_FORMATS: Html5QrcodeSupportedFormats[] = [
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_93,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.PDF_417,
];

// 2D QR / square matrix formats for "Scan QR" mode
const QR_ZXING_FORMATS: Html5QrcodeSupportedFormats[] = [
  Html5QrcodeSupportedFormats.QR_CODE,
  Html5QrcodeSupportedFormats.DATA_MATRIX,
  Html5QrcodeSupportedFormats.AZTEC,
  Html5QrcodeSupportedFormats.MAXICODE,
];

const BARCODE_NATIVE_FORMATS = new Set<string>([
  'code_128',
  'code_93',
  'code_39',
  'ean_13',
  'upc_a',
  'pdf417',
]);

const QR_NATIVE_FORMATS = new Set<string>([
  'qr_code',
  'data_matrix',
  'aztec',
]);

const CANDIDATE_WINDOW_MS = 950;

type AimHint = 'none' | 'blur' | 'dim' | 'clipped' | 'too_far' | 'locking';

function getRequiredLiveConfirmations(
  formatLabel: string | undefined,
  engine: 'native' | 'zxing'
): number {
  const fmt = (formatLabel || '').toUpperCase();
  // CODE_39 lacks a mandatory check digit, so demand 3 matching sharp frames
  if (fmt.includes('CODE_39') || fmt.includes('CODE39')) {
    return 3;
  }
  // Native ticks every ~85ms: 3 sharp intact frames (~170-255ms) still feels instant
  // while completely blocking blurry/passing labels. ZXing ticks slower (~280ms).
  return engine === 'native' ? 3 : 2;
}

function getAllowedNativeFormats(mode: ScanMode): Set<string> {
  return mode === 'qr' ? QR_NATIVE_FORMATS : BARCODE_NATIVE_FORMATS;
}

function getZxingFormats(mode: ScanMode): Html5QrcodeSupportedFormats[] {
  return mode === 'qr' ? QR_ZXING_FORMATS : BARCODE_ZXING_FORMATS;
}

interface BarcodeBoundingBoxLike {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface BarcodeDetectorLike {
  detect: (
    source: ImageBitmapSource
  ) => Promise<
    Array<{
      rawValue: string;
      format?: string;
      boundingBox?: BarcodeBoundingBoxLike;
    }>
  >;
}

interface BarcodeDetectorCtor {
  new (opts?: { formats?: string[] }): BarcodeDetectorLike;
  getSupportedFormats?: () => Promise<string[]>;
}

interface CameraOption {
  deviceId: string;
  label: string;
}

/**
 * Selects the real main rear camera on multi-lens Android phones.
 * Avoids picking auxiliary depth/macro/IR sensors (which output a black screen).
 */
function pickPrimaryAndroidRearCamera(devices: CameraOption[]): CameraOption | null {
  if (devices.length === 0) return null;

  const isRear = (label: string) => /back|rear|environment|belakang/i.test(label);
  const isAux = (label: string) =>
    /macro|depth|ir\b|tof|infrared|bokeh|tele|ultra\s*wide|0\.5|0\.6/i.test(label);

  const rearDevices = devices.filter((d) => isRear(d.label));
  if (rearDevices.length > 0) {
    // Prefer explicit camera 0 / main lens first (standard Android Camera2 convention)
    const main = rearDevices.find(
      (d) => (/camera2?\s*0\b|\bmain\b/i.test(d.label)) && !isAux(d.label)
    );
    if (main) return main;

    const nonAux = rearDevices.find((d) => !isAux(d.label));
    if (nonAux) return nonAux;

    return rearDevices[0];
  }

  return devices[0];
}

interface NativeDetectorEntry {
  detector: BarcodeDetectorLike;
  hasFastSupport: boolean;
}

async function createNativeDetector(mode: ScanMode): Promise<NativeDetectorEntry | null> {
  try {
    const win = window as unknown as { BarcodeDetector?: BarcodeDetectorCtor };
    if (!win.BarcodeDetector) return null;

    const allowed = getAllowedNativeFormats(mode);
    let supported: string[] = [];
    if (win.BarcodeDetector.getSupportedFormats) {
      supported = await win.BarcodeDetector.getSupportedFormats();
    }

    const filtered =
      supported.length > 0
        ? supported.filter((f) => allowed.has(f.toLowerCase()))
        : Array.from(allowed);

    if (supported.length > 0 && filtered.length === 0) {
      return null;
    }

    const detector = new win.BarcodeDetector({ formats: filtered });
    const hasFastSupport =
      mode === 'qr'
        ? filtered.includes('qr_code')
        : filtered.includes('code_128') && filtered.includes('ean_13');
    return { detector, hasFastSupport };
  } catch {
    return null;
  }
}

async function decodeFileWithZxing(
  file: File,
  mode: ScanMode
): Promise<{ text: string; formatLabel?: string } | null> {
  const helper = new Html5Qrcode(FILE_READER_ELEMENT_ID, {
    formatsToSupport: getZxingFormats(mode),
    verbose: false,
  });
  try {
    const decoded = await helper.scanFileV2(file, false);
    if (decoded.decodedText?.trim()) {
      return {
        text: decoded.decodedText.trim(),
        formatLabel: decoded.result?.format?.formatName,
      };
    }
    return null;
  } finally {
    try {
      helper.clear();
    } catch {
      // Ignore cleanup errors
    }
  }
}

async function decodeImageFileByMode(
  file: File,
  mode: ScanMode
): Promise<{ text: string; formatLabel?: string } | null> {
  const allowedNative = getAllowedNativeFormats(mode);
  const native = await createNativeDetector(mode);
  if (native && typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      try {
        const results = await native.detector.detect(bitmap);
        const match = results.find(
          (r) =>
            r.rawValue?.trim() &&
            (!r.format || allowedNative.has(r.format.toLowerCase()))
        );
        if (match?.rawValue?.trim()) {
          return {
            text: match.rawValue.trim(),
            formatLabel: match.format?.toUpperCase(),
          };
        }
      } finally {
        bitmap.close();
      }
    } catch {
      // Fall back to ZXing
    }
  }
  return decodeFileWithZxing(file, mode);
}

/**
 * Fast (<1ms) contrast & edge-steepness check on the cropped viewfinder frame.
 * Rejects blurry, out-of-focus, motion-smeared, or washed-out frames before
 * any barcode/QR decoder is allowed to run.
 */
function analyzeFrameSharpness(
  sourceCanvas: HTMLCanvasElement,
  workCanvas: HTMLCanvasElement,
  mode: ScanMode
): { ok: boolean; reason: 'none' | 'blur' | 'dim'; contrast: number } {
  try {
    const sw = sourceCanvas.width;
    const sh = sourceCanvas.height;
    if (sw < 32 || sh < 24) {
      return { ok: false, reason: 'none', contrast: 0 };
    }

    const maxW = mode === 'qr' ? 220 : 360;
    const maxH = mode === 'qr' ? 220 : 180;
    const scale = Math.min(1, maxW / sw, maxH / sh);
    const w = Math.max(24, Math.floor(sw * scale));
    const h = Math.max(20, Math.floor(sh * scale));

    workCanvas.width = w;
    workCanvas.height = h;
    const ctx = workCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return { ok: true, reason: 'none', contrast: 128 };

    ctx.drawImage(sourceCanvas, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;

    // 1. Grayscale contrast (p95 - p5) from luminance histogram
    const lumHist = new Uint32Array(256);
    const gray = new Uint8Array(w * h);
    const marginX = Math.max(1, Math.floor(w * 0.06));
    const marginY = Math.max(1, Math.floor(h * 0.12));
    let totalSamples = 0;

    for (let y = marginY; y < h - marginY; y++) {
      const rowOffset = y * w;
      for (let x = marginX; x < w - marginX; x++) {
        const idx = (rowOffset + x) * 4;
        const g = (data[idx] * 77 + data[idx + 1] * 150 + data[idx + 2] * 29) >> 8;
        gray[rowOffset + x] = g;
        lumHist[g]++;
        totalSamples++;
      }
    }

    if (totalSamples < 40) return { ok: false, reason: 'none', contrast: 0 };

    const p5Target = Math.floor(totalSamples * 0.05);
    const p95Target = Math.floor(totalSamples * 0.95);
    let acc = 0;
    let p5 = 0;
    let p95 = 255;
    let foundP5 = false;
    for (let i = 0; i < 256; i++) {
      acc += lumHist[i];
      if (!foundP5 && acc >= p5Target) {
        p5 = i;
        foundP5 = true;
      }
      if (acc >= p95Target) {
        p95 = i;
        break;
      }
    }

    const contrast = p95 - p5;
    if (contrast < 48) {
      return {
        ok: false,
        reason: contrast >= 26 ? 'dim' : 'none',
        contrast,
      };
    }

    // 2. Edge-steepness sharpness check (top 10% pixel-to-pixel transitions)
    const edgeHist = new Uint32Array(256);
    let edgeCount = 0;

    if (mode === 'barcode') {
      // Sample 5 horizontal scanlines across the center barcode band
      const yFracs = [0.3, 0.4, 0.5, 0.6, 0.7];
      for (const frac of yFracs) {
        const y = Math.min(h - marginY - 1, Math.max(marginY, Math.floor(h * frac)));
        const rowOffset = y * w;
        for (let x = marginX; x < w - marginX - 1; x++) {
          const diff = Math.abs(gray[rowOffset + x + 1] - gray[rowOffset + x]);
          edgeHist[diff]++;
          edgeCount++;
        }
      }
    } else {
      // Sample both horizontal & vertical edges across center QR square
      const step = Math.max(1, Math.floor((h - marginY * 2) / 14));
      for (let y = marginY; y < h - marginY - 1; y += step) {
        const rowOffset = y * w;
        for (let x = marginX; x < w - marginX - 1; x++) {
          const dh = Math.abs(gray[rowOffset + x + 1] - gray[rowOffset + x]);
          const dv = Math.abs(gray[rowOffset + w + x] - gray[rowOffset + x]);
          const d = dh > dv ? dh : dv;
          edgeHist[d]++;
          edgeCount++;
        }
      }
    }

    if (edgeCount < 20) return { ok: false, reason: 'blur', contrast };

    const p90EdgeTarget = Math.floor(edgeCount * 0.9);
    let edgeAcc = 0;
    let p90Edge = 0;
    for (let i = 0; i < 256; i++) {
      edgeAcc += edgeHist[i];
      if (edgeAcc >= p90EdgeTarget) {
        p90Edge = i;
        break;
      }
    }

    const edgeRatio = p90Edge / contrast;
    // Sharp printed barcodes produce crisp 1px jumps (ratio ~0.45-0.90).
    // Blurry/out-of-focus frames smear edges across 4+ px (ratio < 0.34).
    const minEdgeRatio = mode === 'qr' ? 0.32 : 0.35;
    if (p90Edge < 24 || edgeRatio < minEdgeRatio) {
      return { ok: false, reason: 'blur', contrast };
    }

    return { ok: true, reason: 'none', contrast };
  } catch {
    return { ok: true, reason: 'none', contrast: 128 };
  }
}

/**
 * Ensures the detected barcode/QR bounding box lies completely inside the frame
 * with quiet-zone margin and sufficient size (never clipped or too far away).
 */
function checkBoundingBoxIntact(
  box: BarcodeBoundingBoxLike | undefined,
  canvasW: number,
  canvasH: number,
  mode: ScanMode
): { ok: true } | { ok: false; reason: 'clipped' | 'too_far' } {
  if (!box || box.width <= 0 || box.height <= 0) {
    return { ok: true };
  }

  const padX = canvasW * 0.025;
  const padY = canvasH * 0.03;

  if (
    box.x < padX ||
    box.y < padY ||
    box.x + box.width > canvasW - padX ||
    box.y + box.height > canvasH - padY
  ) {
    return { ok: false, reason: 'clipped' };
  }

  if (mode === 'barcode' && box.width < canvasW * 0.24) {
    return { ok: false, reason: 'too_far' };
  }
  if (
    mode === 'qr' &&
    Math.max(box.width, box.height) < Math.min(canvasW, canvasH) * 0.24
  ) {
    return { ok: false, reason: 'too_far' };
  }

  return { ok: true };
}

/**
 * Maps the visible aiming frame element onto exact source pixels inside the raw
 * video feed accounting for CSS object-cover scaling and centering.
 * Only pixels inside this rectangle are ever sent to BarcodeDetector or ZXing.
 */
function getFrameCropRectInVideo(
  video: HTMLVideoElement,
  frameEl: HTMLElement
): { sx: number; sy: number; sw: number; sh: number } | null {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (vw <= 0 || vh <= 0) return null;

  const videoRect = video.getBoundingClientRect();
  const frameRect = frameEl.getBoundingClientRect();
  if (
    videoRect.width <= 0 ||
    videoRect.height <= 0 ||
    frameRect.width <= 0 ||
    frameRect.height <= 0
  ) {
    return null;
  }

  // Match CSS object-cover scaling
  const scale = Math.max(videoRect.width / vw, videoRect.height / vh);
  const renderedW = vw * scale;
  const renderedH = vh * scale;
  const offsetX = (videoRect.width - renderedW) / 2;
  const offsetY = (videoRect.height - renderedH) / 2;

  const fx = frameRect.left - videoRect.left;
  const fy = frameRect.top - videoRect.top;

  const sx = Math.max(0, Math.floor((fx - offsetX) / scale));
  const sy = Math.max(0, Math.floor((fy - offsetY) / scale));
  const sRight = Math.min(vw, Math.ceil((fx + frameRect.width - offsetX) / scale));
  const sBottom = Math.min(vh, Math.ceil((fy + frameRect.height - offsetY) / scale));

  const sw = sRight - sx;
  const sh = sBottom - sy;
  if (sw < 16 || sh < 16) return null;

  return { sx, sy, sw, sh };
}

function canvasLooksPureBlack(video: HTMLVideoElement, canvas: HTMLCanvasElement): boolean {
  try {
    const sampleSize = 16;
    canvas.width = sampleSize;
    canvas.height = sampleSize;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return false;
    ctx.drawImage(video, 0, 0, sampleSize, sampleSize);
    const data = ctx.getImageData(0, 0, sampleSize, sampleSize).data;
    let total = 0;
    for (let i = 0; i < data.length; i += 4) {
      total += data[i] + data[i + 1] + data[i + 2];
    }
    const avg = total / (sampleSize * sampleSize * 3);
    return avg < 2.2;
  } catch {
    return false;
  }
}

interface BarcodeScannerProps {
  todayIso: string;
  todayCount: number;
  totalCount: number;
  isSyncingRows?: boolean;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onResiDetected: (rawCode: string, formatLabel?: string) => Promise<void>;
  lastFeedback: ScanFeedback | null;
  onDismissFeedback: () => void;
  isActiveView: boolean;
}

export function BarcodeScanner({
  todayIso,
  todayCount,
  totalCount,
  isSyncingRows = false,
  soundEnabled,
  onToggleSound,
  onResiDetected,
  lastFeedback,
  onDismissFeedback,
  isActiveView,
}: BarcodeScannerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scanLoopTimerRef = useRef<number | null>(null);
  const blackCheckTimerRef = useRef<number | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sharpnessCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const luminanceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const nativeDetectorsRef = useRef<{
    barcode?: NativeDetectorEntry | null;
    qr?: NativeDetectorEntry | null;
  }>({});
  const isMountedRef = useRef(true);
  const isScanningFrameRef = useRef(false);
  const isHandlingCodeRef = useRef(false);
  const lastScanRef = useRef<{ code: string; time: number }>({ code: '', time: 0 });
  const pendingCandidateRef = useRef<{
    code: string;
    count: number;
    lastTime: number;
  } | null>(null);
  const onResiDetectedRef = useRef(onResiDetected);
  onResiDetectedRef.current = onResiDetected;

  const [scanMode, setScanMode] = useState<ScanMode>(() => readStoredScanMode());
  const scanModeRef = useRef<ScanMode>(scanMode);
  scanModeRef.current = scanMode;

  const [isCameraRunning, setIsCameraRunning] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [isDecodingPhoto, setIsDecodingPhoto] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [blackFrameWarning, setBlackFrameWarning] = useState(false);
  const [aimHint, setAimHint] = useState<AimHint>('none');
  const [cameras, setCameras] = useState<CameraOption[]>([]);
  const [activeCameraIndex, setActiveCameraIndex] = useState<number>(0);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [zoomRange, setZoomRange] = useState<{ min: number; max: number } | null>(null);
  const [isZoomed, setIsZoomed] = useState(false);
  const [manualInput, setManualInput] = useState('');
  const [flashOverlay, setFlashOverlay] = useState<{
    kind: 'saved' | 'duplicate' | 'error';
    resi: string;
    detail?: string;
  } | null>(null);
  const flashTimerRef = useRef<number | null>(null);

  // Trigger unmistakable centered SUKSES / DUPLIKAT overlay and auto-resume scanning
  useEffect(() => {
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = null;
    }

    if (!lastFeedback) {
      setFlashOverlay(null);
      return;
    }

    // Turn green IMMEDIATELY on 'saving' so camera feels instant like a barcode gun
    // Do NOT re-pop the full-screen overlay when background save quietly confirms 'saved'
    if (lastFeedback.kind === 'saved') {
      return;
    }

    const overlayKind = lastFeedback.kind === 'saving' ? 'saved' : lastFeedback.kind;
    setFlashOverlay({
      kind: overlayKind,
      resi: lastFeedback.resi,
      detail:
        lastFeedback.kind === 'saving'
          ? lastFeedback.detail || 'Tersimpan · siap scan berikutnya'
          : lastFeedback.detail,
    });

    const durationMs = lastFeedback.kind === 'saving' ? 650 : 1600;
    flashTimerRef.current = window.setTimeout(() => {
      setFlashOverlay(null);
      // Ensure live camera stays playing and immediately ready for the next scan
      const video = videoRef.current;
      if (streamRef.current && video && video.paused) {
        void video.play().catch(() => {});
      }
      flashTimerRef.current = null;
    }, durationMs);

    return () => {
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
        flashTimerRef.current = null;
      }
    };
  }, [lastFeedback]);

  const stopScanLoops = useCallback(() => {
    if (scanLoopTimerRef.current !== null) {
      window.clearTimeout(scanLoopTimerRef.current);
      scanLoopTimerRef.current = null;
    }
    if (blackCheckTimerRef.current !== null) {
      window.clearTimeout(blackCheckTimerRef.current);
      blackCheckTimerRef.current = null;
    }
    isScanningFrameRef.current = false;
    pendingCandidateRef.current = null;
    setAimHint('none');
  }, []);

  const stopCamera = useCallback(() => {
    stopScanLoops();

    const stream = streamRef.current;
    if (stream) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore stop errors
        }
      }
      streamRef.current = null;
    }

    const video = videoRef.current;
    if (video) {
      try {
        video.pause();
      } catch {
        // Ignore
      }
      video.srcObject = null;
    }

    setIsCameraRunning(false);
    setTorchOn(false);
    setTorchSupported(false);
    setZoomRange(null);
    setIsZoomed(false);
    setBlackFrameWarning(false);
    setAimHint('none');
  }, [stopScanLoops]);

  const handleDecoded = useCallback(
    (
      rawText: string,
      formatLabel?: string,
      engine: 'native' | 'zxing' = 'native'
    ) => {
      const clean = rawText.trim();
      if (!clean) return;

      // Basic sanity floor against stray short partial fragments in live video
      const minLen = scanModeRef.current === 'barcode' ? 6 : 3;
      if (clean.length < minLen) return;

      const now = Date.now();
      const normalized = clean.toUpperCase();
      const isSameCode = lastScanRef.current.code.toUpperCase() === normalized;
      // 2.4s cooldown for the exact same label; 450ms for the next different parcel
      if (isSameCode && now - lastScanRef.current.time < 2400) {
        return;
      }
      if (!isSameCode && now - lastScanRef.current.time < 450) {
        return;
      }
      if (isHandlingCodeRef.current) return;

      // Multi-frame consistency check on sharp, intact frames only
      const requiredHits = getRequiredLiveConfirmations(formatLabel, engine);
      const pending = pendingCandidateRef.current;
      if (
        pending &&
        pending.code === normalized &&
        now - pending.lastTime <= CANDIDATE_WINDOW_MS
      ) {
        pending.count += 1;
        pending.lastTime = now;
      } else {
        pendingCandidateRef.current = {
          code: normalized,
          count: 1,
          lastTime: now,
        };
      }

      if ((pendingCandidateRef.current?.count || 0) < requiredHits) {
        setAimHint('locking');
        return;
      }

      pendingCandidateRef.current = null;
      setAimHint('none');
      lastScanRef.current = { code: clean, time: now };
      isHandlingCodeRef.current = true;
      // Fire immediately without blocking the camera on Google Sheets network latency
      void onResiDetectedRef.current(clean, formatLabel);
      window.setTimeout(() => {
        isHandlingCodeRef.current = false;
      }, 350);
    },
    []
  );

  const handleSelectScanMode = useCallback((nextMode: ScanMode) => {
    setScanMode(nextMode);
    scanModeRef.current = nextMode;
    lastScanRef.current = { code: '', time: 0 };
    pendingCandidateRef.current = null;
    setAimHint('none');
    setCameraError(null);
    try {
      localStorage.setItem(STORAGE_SCAN_MODE_KEY, nextMode);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const startDecodeLoop = useCallback(async () => {
    stopScanLoops();

    // Warm up native detectors for both modes so switching modes is instantaneous
    if (nativeDetectorsRef.current.barcode === undefined) {
      nativeDetectorsRef.current.barcode = await createNativeDetector('barcode');
    }
    if (nativeDetectorsRef.current.qr === undefined) {
      nativeDetectorsRef.current.qr = await createNativeDetector('qr');
    }

    if (!canvasRef.current) {
      canvasRef.current = document.createElement('canvas');
    }
    if (!sharpnessCanvasRef.current) {
      sharpnessCanvasRef.current = document.createElement('canvas');
    }
    if (!luminanceCanvasRef.current) {
      luminanceCanvasRef.current = document.createElement('canvas');
    }

    // Warn Android user if chosen camera lens outputs pure black after 2s
    blackCheckTimerRef.current = window.setTimeout(() => {
      const video = videoRef.current;
      if (
        video &&
        streamRef.current &&
        luminanceCanvasRef.current &&
        video.readyState >= 2 &&
        video.videoWidth > 0 &&
        canvasLooksPureBlack(video, luminanceCanvasRef.current)
      ) {
        setBlackFrameWarning(true);
      } else {
        setBlackFrameWarning(false);
      }
    }, 2000);

    let lastFallbackAttempt = 0;
    let consecutiveBlurFrames = 0;
    let consecutiveDimFrames = 0;

    const tick = async () => {
      if (!isMountedRef.current || !streamRef.current) return;
      const video = videoRef.current;
      const frameEl = frameRef.current;
      if (!video || !frameEl || video.readyState < 2 || video.videoWidth === 0) {
        scanLoopTimerRef.current = window.setTimeout(() => {
          void tick();
        }, 120);
        return;
      }

      if (video.paused) {
        void video.play().catch(() => {});
      }

      const activeMode = scanModeRef.current;
      const native = nativeDetectorsRef.current[activeMode] ?? null;
      const allowedNative = getAllowedNativeFormats(activeMode);

      if (!isScanningFrameRef.current) {
        isScanningFrameRef.current = true;
        try {
          // STRICT FRAME-ONLY CROP: never send pixels outside the active frame to any decoder!
          const crop = getFrameCropRectInVideo(video, frameEl);
          const canvas = canvasRef.current;
          const workCanvas = sharpnessCanvasRef.current;
          if (crop && canvas && workCanvas) {
            const maxDim = 1280;
            const scale = Math.min(1, maxDim / Math.max(crop.sw, crop.sh));
            canvas.width = Math.max(1, Math.floor(crop.sw * scale));
            canvas.height = Math.max(1, Math.floor(crop.sh * scale));
            const ctx = canvas.getContext('2d');

            if (ctx) {
              ctx.drawImage(
                video,
                crop.sx,
                crop.sy,
                crop.sw,
                crop.sh,
                0,
                0,
                canvas.width,
                canvas.height
              );

              // BLUR / FOCUS GATE: refuse to decode blurry, smeared, or dim frames
              const sharpness = analyzeFrameSharpness(canvas, workCanvas, activeMode);
              if (!sharpness.ok) {
                pendingCandidateRef.current = null;
                if (sharpness.reason === 'blur') {
                  consecutiveBlurFrames += 1;
                  consecutiveDimFrames = 0;
                  if (consecutiveBlurFrames >= 2) {
                    setAimHint('blur');
                  }
                } else if (sharpness.reason === 'dim') {
                  consecutiveDimFrames += 1;
                  consecutiveBlurFrames = 0;
                  if (consecutiveDimFrames >= 3) {
                    setAimHint('dim');
                  }
                } else {
                  consecutiveBlurFrames = 0;
                  consecutiveDimFrames = 0;
                  setAimHint('none');
                }
              } else {
                consecutiveBlurFrames = 0;
                consecutiveDimFrames = 0;

                let found = false;
                let rejectedHint: AimHint | null = null;

                // 1. Hardware-accelerated native BarcodeDetector on sharp cropped frame only
                if (native) {
                  try {
                    const results = await native.detector.detect(canvas);
                    const match = results.find(
                      (r) =>
                        r.rawValue?.trim() &&
                        (!r.format || allowedNative.has(r.format.toLowerCase()))
                    );
                    if (match?.rawValue?.trim()) {
                      const boxCheck = checkBoundingBoxIntact(
                        match.boundingBox,
                        canvas.width,
                        canvas.height,
                        activeMode
                      );
                      if (!boxCheck.ok) {
                        // Barcode/QR is clipped by the edge or too far/tiny — refuse to read!
                        found = true;
                        pendingCandidateRef.current = null;
                        rejectedHint = boxCheck.reason;
                      } else {
                        found = true;
                        handleDecoded(
                          match.rawValue,
                          match.format?.toUpperCase(),
                          'native'
                        );
                      }
                    }
                  } catch {
                    // Ignore single-frame detection errors
                  }
                }

                if (rejectedHint) {
                  setAimHint(rejectedHint);
                } else if (!found && !pendingCandidateRef.current) {
                  setAimHint('none');
                }

                // 2. Mode-specific ZXing fallback on the exact same sharp cropped frame
                const now = Date.now();
                const fallbackIntervalMs =
                  !native || !native.hasFastSupport ? 280 : 600;
                const shouldRunZxingFallback =
                  !found &&
                  !rejectedHint &&
                  now - lastFallbackAttempt > fallbackIntervalMs;

                if (shouldRunZxingFallback) {
                  lastFallbackAttempt = now;
                  const blob = await new Promise<Blob | null>((resolve) =>
                    canvas.toBlob(resolve, 'image/jpeg', 0.92)
                  );
                  if (blob && streamRef.current && scanModeRef.current === activeMode) {
                    const file = new File([blob], 'frame.jpg', {
                      type: 'image/jpeg',
                    });
                    try {
                      const decoded = await decodeFileWithZxing(file, activeMode);
                      if (decoded?.text && scanModeRef.current === activeMode) {
                        handleDecoded(decoded.text, decoded.formatLabel, 'zxing');
                      }
                    } catch {
                      // Cropped frame had no matching code for this mode
                    }
                  }
                }
              }
            }
          }
        } finally {
          isScanningFrameRef.current = false;
        }
      }

      if (streamRef.current && isMountedRef.current) {
        const nextNative = nativeDetectorsRef.current[scanModeRef.current];
        scanLoopTimerRef.current = window.setTimeout(() => {
          void tick();
        }, nextNative?.hasFastSupport ? 85 : 130);
      }
    };

    void tick();
  }, [handleDecoded, stopScanLoops]);

  const startCamera = useCallback(
    async (explicitDeviceId?: string) => {
      unlockAudio();
      setCameraError(null);
      setBlackFrameWarning(false);

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        setCameraError(
          'Browser atau tampilan preview ini membatasi akses kamera. Buka link aplikasi langsung di Google Chrome Android (HTTPS), atau tekan tombol "Foto Barcode" di bawah.'
        );
        return;
      }

      setIsStarting(true);
      stopCamera();

      try {
        // Build ordered Android-safe video constraints (never hardcode restrictive aspectRatio!)
        const constraintAttempts: MediaTrackConstraints[] = [];
        if (explicitDeviceId) {
          constraintAttempts.push(
            {
              deviceId: { exact: explicitDeviceId },
              width: { ideal: 1920 },
              height: { ideal: 1080 },
            },
            { deviceId: { exact: explicitDeviceId }, width: { ideal: 1280 } },
            { deviceId: { exact: explicitDeviceId } }
          );
        } else {
          constraintAttempts.push(
            {
              facingMode: { exact: 'environment' },
              width: { ideal: 1920 },
              height: { ideal: 1080 },
            },
            { facingMode: { exact: 'environment' } },
            {
              facingMode: { ideal: 'environment' },
              width: { ideal: 1280 },
            },
            { facingMode: { ideal: 'environment' } },
            { facingMode: 'user' },
            {}
          );
        }

        let stream: MediaStream | null = null;
        let lastErr: unknown = null;

        for (const videoConstraint of constraintAttempts) {
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              video: videoConstraint,
              audio: false,
            });
            break;
          } catch (err) {
            lastErr = err;
            const msg = err instanceof Error ? err.message : String(err);
            const name = (err as { name?: string })?.name || '';
            if (
              name === 'NotAllowedError' ||
              /Permission denied|NotAllowedError/i.test(msg)
            ) {
              throw err;
            }
          }
        }

        if (!stream) {
          throw lastErr || new Error('Kamera tidak tersedia.');
        }

        // Now that permission is granted, enumerate all Android camera lenses
        let cameraList: CameraOption[] = [];
        try {
          const allDevices = await navigator.mediaDevices.enumerateDevices();
          cameraList = allDevices
            .filter((d) => d.kind === 'videoinput')
            .map((d, idx) => ({
              deviceId: d.deviceId,
              label: d.label || `Kamera ${idx + 1}`,
            }));
          setCameras(cameraList);
        } catch {
          // Optional
        }

        // On multi-lens Android phones, ensure we are NOT stuck on a black aux/depth/macro lens!
        const activeTrack = stream.getVideoTracks()[0];
        const activeSettings = activeTrack?.getSettings?.() || {};
        const activeDeviceId = activeSettings.deviceId;

        if (!explicitDeviceId && cameraList.length > 1) {
          const preferred = pickPrimaryAndroidRearCamera(cameraList);
          if (preferred && preferred.deviceId && preferred.deviceId !== activeDeviceId) {
            try {
              const preferredStream = await navigator.mediaDevices.getUserMedia({
                video: {
                  deviceId: { exact: preferred.deviceId },
                  width: { ideal: 1920 },
                  height: { ideal: 1080 },
                },
                audio: false,
              });
              // Replace initial stream with main Android rear lens
              stream.getTracks().forEach((t) => t.stop());
              stream = preferredStream;
            } catch {
              try {
                const fallbackStream = await navigator.mediaDevices.getUserMedia({
                  video: { deviceId: { exact: preferred.deviceId } },
                  audio: false,
                });
                stream.getTracks().forEach((t) => t.stop());
                stream = fallbackStream;
              } catch {
                // Keep initial working stream
              }
            }
          }
        }

        // Update activeCameraIndex state accurately
        const finalTrack = stream.getVideoTracks()[0];
        const finalDeviceId = finalTrack?.getSettings?.().deviceId;
        if (cameraList.length > 0 && finalDeviceId) {
          const idx = cameraList.findIndex((c) => c.deviceId === finalDeviceId);
          setActiveCameraIndex(idx >= 0 ? idx : 0);
        }

        streamRef.current = stream;

        const video = videoRef.current;
        if (!video) {
          throw new Error('Elemen kamera belum siap. Tekan Mulai Scan sekali lagi.');
        }

        video.srcObject = stream;
        video.muted = true;
        video.setAttribute('playsinline', 'true');
        video.setAttribute('webkit-playsinline', 'true');
        video.setAttribute('autoplay', 'true');

        // Explicitly wait for video play & non-zero dimensions
        await video.play().catch(() => {
          // Some Android browsers require a short delay before play resolves
        });

        await new Promise<void>((resolve) => {
          if (video.readyState >= 2 && video.videoWidth > 0) {
            resolve();
            return;
          }
          const done = () => {
            window.clearTimeout(timer);
            video.removeEventListener('loadedmetadata', done);
            video.removeEventListener('canplay', done);
            resolve();
          };
          const timer = window.setTimeout(done, 1800);
          video.addEventListener('loadedmetadata', done, { once: true });
          video.addEventListener('canplay', done, { once: true });
        });

        if (video.paused) {
          try {
            await video.play();
          } catch {
            // Keep going; user can retry
          }
        }

        // Safe capability checks (DO NOT force focusMode constraint in getUserMedia which blacks out some Android cameras!)
        try {
          const track = stream.getVideoTracks()[0];
          const caps = (track?.getCapabilities?.() || {}) as {
            torch?: boolean;
            zoom?: { min: number; max: number };
            focusMode?: string[];
          };
          setTorchSupported(Boolean(caps.torch));
          if (caps.zoom && caps.zoom.max > caps.zoom.min) {
            setZoomRange({ min: caps.zoom.min, max: caps.zoom.max });
          } else {
            setZoomRange(null);
          }
          // Gently hint continuous autofocus when the hardware explicitly advertises it
          if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
            void track
              .applyConstraints({
                advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet],
              })
              .catch(() => {
                // Non-fatal: some drivers ignore dynamic focus constraints
              });
          }
        } catch {
          setTorchSupported(false);
          setZoomRange(null);
        }

        setIsCameraRunning(true);
        void startDecodeLoop();
      } catch (err) {
        stopCamera();
        const name = (err as { name?: string })?.name || '';
        const msg = err instanceof Error ? err.message : String(err);

        if (name === 'NotAllowedError' || /Permission|denied/i.test(msg)) {
          setCameraError(
            'Izin kamera ditolak. Buka ikon gembok/setelan di Chrome Android → Izin → Kamera → Izinkan, lalu tekan Mulai Scan lagi.'
          );
        } else if (name === 'NotReadableError' || /busy|in use|TrackStartError/i.test(msg)) {
          setCameraError(
            'Kamera sedang dipakai aplikasi lain atau tab lain. Tutup aplikasi kamera lain lalu tekan Mulai Scan lagi.'
          );
        } else if (name === 'NotFoundError' || /no camera/i.test(msg)) {
          setCameraError(
            'Kamera tidak ditemukan. Gunakan tombol "Foto Barcode" di bawah untuk scan memakai kamera bawaan HP.'
          );
        } else {
          setCameraError(
            'Gagal membuka kamera langsung. Pastikan dibuka di Google Chrome Android (bukan browser dalam aplikasi lain) — atau gunakan tombol "Foto Barcode" di bawah.'
          );
        }
      } finally {
        setIsStarting(false);
      }
    },
    [startDecodeLoop, stopCamera]
  );

  // Cleanly stop camera when leaving Scan tab or unmounting
  useEffect(() => {
    if (!isActiveView && isCameraRunning) {
      stopCamera();
    }
  }, [isActiveView, isCameraRunning, stopCamera]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      stopCamera();
    };
  }, [stopCamera]);

  const handleToggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  const handleToggleZoom = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !zoomRange) return;
    const nextZoomed = !isZoomed;
    const targetZoom = nextZoomed ? Math.min(2, zoomRange.max) : zoomRange.min;
    try {
      await track.applyConstraints({
        advanced: [{ zoom: targetZoom } as MediaTrackConstraintSet],
      });
      setIsZoomed(nextZoomed);
    } catch {
      setZoomRange(null);
    }
  };

  const handleSwitchCamera = async () => {
    if (cameras.length < 2) return;
    const nextIdx = (activeCameraIndex + 1) % cameras.length;
    setActiveCameraIndex(nextIdx);
    await startCamera(cameras[nextIdx].deviceId);
  };

  const handlePhotoFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const activeMode = scanModeRef.current;
    setCameraError(null);
    setIsDecodingPhoto(true);
    try {
      const decoded = await decodeImageFileByMode(file, activeMode);
      if (decoded?.text) {
        await onResiDetectedRef.current(decoded.text, decoded.formatLabel);
      } else {
        setCameraError(
          activeMode === 'qr'
            ? 'Kode QR tidak terbaca dari foto. Pastikan kode QR terlihat jelas, atau pindah ke mode Scan Barcode jika label berbentuk garis.'
            : 'Barcode garis tidak terbaca dari foto. Pastikan barcode terlihat jelas, atau pindah ke mode Scan QR jika label berbentuk kotak QR.'
        );
      }
    } catch {
      setCameraError(
        activeMode === 'qr'
          ? 'Kode QR tidak terdeteksi di foto ini. Pastikan kotak QR utuh, fokus, dan cukup terang.'
          : 'Barcode tidak terdeteksi di foto ini. Pastikan barcode garis utuh, fokus, dan tidak buram.'
      );
    } finally {
      setIsDecodingPhoto(false);
      // Automatically turn live camera back on so user can keep scanning right away
      if (isMountedRef.current && isActiveView && !streamRef.current) {
        const preferredId = cameras[activeCameraIndex]?.deviceId;
        void startCamera(preferredId);
      }
    }
  };

  const handleManualSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const value = manualInput.trim();
    if (!value) return;
    setManualInput('');
    await onResiDetected(value, 'MANUAL');
  };

  const feedbackStyle =
    lastFeedback?.kind === 'saved'
      ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
      : lastFeedback?.kind === 'duplicate'
        ? 'bg-amber-50 border-amber-300 text-amber-950'
        : lastFeedback?.kind === 'error'
          ? 'bg-red-50 border-red-200 text-red-950'
          : 'bg-slate-50 border-slate-200 text-slate-900';

  return (
    <div className="space-y-4">
      {/* Hidden helper node for photo/fallback decoding */}
      <div id={FILE_READER_ELEMENT_ID} className="hidden" aria-hidden="true" />
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(e) => void handlePhotoFileChange(e)}
        className="hidden"
        aria-label={
          scanMode === 'qr'
            ? 'Ambil foto kode QR dengan kamera HP Android'
            : 'Ambil foto barcode dengan kamera HP Android'
        }
      />

      {/* Compact inline summary strip */}
      <div className="grid grid-cols-2 gap-3">
        <div className="bg-white border border-slate-200 rounded-2xl px-4 py-3.5">
          <p className="text-xs text-slate-500">Tanggal otomatis</p>
          <p className="text-base font-bold text-slate-900 mt-0.5 tabular-nums">
            {formatDisplayDate(todayIso)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl px-4 py-3.5">
          <p className="text-xs text-slate-500">
            {isSyncingRows ? 'Menyinkronkan data...' : 'Scan hari ini'}
          </p>
          <p className="text-base font-bold text-slate-900 mt-0.5 tabular-nums">
            {todayCount}{' '}
            <span className="text-xs font-normal text-slate-500">
              kode · total {totalCount}
            </span>
          </p>
        </div>
      </div>

      {/* Direct native <video> viewfinder with dedicated Barcode / QR mode switcher */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        {/* 2-mode switcher: Scan Barcode (1D wide frame) vs Scan QR (2D square frame) */}
        <div
          role="tablist"
          aria-label="Pilih mode scan"
          className="grid grid-cols-2 border-b border-slate-200 bg-slate-50/70"
        >
          <button
            type="button"
            role="tab"
            aria-selected={scanMode === 'barcode'}
            onClick={() => handleSelectScanMode('barcode')}
            className={`min-h-[48px] px-3 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 border-b-2 transition-colors whitespace-nowrap ${
              scanMode === 'barcode'
                ? 'bg-white text-teal-800 border-teal-700'
                : 'text-slate-600 border-transparent hover:text-slate-900 hover:bg-slate-100/70'
            }`}
          >
            <ScanBarcode className="w-4 h-4 shrink-0" />
            <span>Scan Barcode</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={scanMode === 'qr'}
            onClick={() => handleSelectScanMode('qr')}
            className={`min-h-[48px] px-3 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 border-b-2 transition-colors whitespace-nowrap ${
              scanMode === 'qr'
                ? 'bg-white text-teal-800 border-teal-700'
                : 'text-slate-600 border-transparent hover:text-slate-900 hover:bg-slate-100/70'
            }`}
          >
            <QrCode className="w-4 h-4 shrink-0" />
            <span>Scan QR</span>
          </button>
        </div>

        <div className="relative bg-black aspect-[3/4] sm:aspect-[4/3] w-full overflow-hidden">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="w-full h-full object-cover block"
          />

          {/* Idle overlay ONLY when camera is not running */}
          {!isCameraRunning && (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-[#0B1117]">
              <div
                className={`mb-4 rounded-xl border-2 border-dashed border-teal-400/60 bg-white/5 flex items-center justify-center text-white transition-all ${
                  scanMode === 'qr'
                    ? 'w-28 h-28'
                    : 'w-52 h-20'
                }`}
              >
                {isStarting || isDecodingPhoto ? (
                  <Loader2 className="w-7 h-7 animate-spin" />
                ) : scanMode === 'qr' ? (
                  <QrCode className="w-9 h-9 text-teal-300" strokeWidth={1.6} />
                ) : (
                  <ScanBarcode className="w-10 h-10 text-teal-300" strokeWidth={1.6} />
                )}
              </div>
              <p className="text-sm font-semibold text-white">
                {isStarting
                  ? 'Membuka kamera Android...'
                  : isDecodingPhoto
                    ? scanMode === 'qr'
                      ? 'Membaca kode QR dari foto...'
                      : 'Membaca barcode dari foto...'
                    : scanMode === 'qr'
                      ? 'Frame Scan QR siap'
                      : 'Frame Scan Barcode siap'}
              </p>
              <p className="text-xs text-slate-300 mt-1 max-w-xs leading-relaxed">
                {scanMode === 'qr'
                  ? 'Kamera hanya membaca kode QR / kotak 2D di dalam bingkai persegi — area di luar bingkai diabaikan.'
                  : 'Kamera hanya membaca barcode garis di dalam bingkai memanjang — area di luar bingkai diabaikan.'}
              </p>
            </div>
          )}

          {/* Mode-tailored aiming frame with darkened outside mask (only inside pixels are read!) */}
          {isCameraRunning && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <div
                ref={frameRef}
                className={`relative rounded-xl shadow-[0_0_0_9999px_rgba(0,0,0,0.62)] ${
                  scanMode === 'qr'
                    ? 'w-[64%] max-w-[240px] sm:w-auto sm:h-[62%] sm:max-w-none aspect-square'
                    : 'w-[92%] max-w-[400px] h-[26%] min-h-[96px] max-h-[146px]'
                }`}
              >
                {/* Mode-specific inner aiming guide */}
                {!flashOverlay && scanMode === 'barcode' && (
                  <div
                    className={`absolute inset-x-3 top-1/2 -translate-y-1/2 h-[2px] transition-colors duration-100 ${
                      aimHint === 'blur' ||
                      aimHint === 'dim' ||
                      aimHint === 'clipped' ||
                      aimHint === 'too_far'
                        ? 'bg-amber-400/90 shadow-[0_0_8px_rgba(251,191,36,0.8)]'
                        : 'bg-teal-400/90 shadow-[0_0_8px_rgba(45,212,191,0.85)]'
                    }`}
                  />
                )}
                {!flashOverlay && scanMode === 'qr' && (
                  <div
                    className={`absolute inset-3 rounded-lg border transition-colors duration-100 ${
                      aimHint === 'blur' ||
                      aimHint === 'dim' ||
                      aimHint === 'clipped' ||
                      aimHint === 'too_far'
                        ? 'border-amber-300/60'
                        : 'border-white/25'
                    }`}
                  />
                )}

                {(() => {
                  const cornerColor =
                    flashOverlay?.kind === 'saved'
                      ? 'border-emerald-400'
                      : flashOverlay?.kind === 'duplicate'
                        ? 'border-amber-400'
                        : flashOverlay?.kind === 'error'
                          ? 'border-red-400'
                          : aimHint === 'blur' ||
                              aimHint === 'dim' ||
                              aimHint === 'clipped' ||
                              aimHint === 'too_far'
                            ? 'border-amber-400'
                            : aimHint === 'locking'
                              ? 'border-emerald-300'
                              : 'border-teal-400';
                  return (
                    <>
                      <span
                        className={`absolute -top-[2px] -left-[2px] w-9 h-9 border-t-[4px] border-l-[4px] rounded-tl-xl transition-colors duration-100 ${cornerColor}`}
                      />
                      <span
                        className={`absolute -top-[2px] -right-[2px] w-9 h-9 border-t-[4px] border-r-[4px] rounded-tr-xl transition-colors duration-100 ${cornerColor}`}
                      />
                      <span
                        className={`absolute -bottom-[2px] -left-[2px] w-9 h-9 border-b-[4px] border-l-[4px] rounded-bl-xl transition-colors duration-100 ${cornerColor}`}
                      />
                      <span
                        className={`absolute -bottom-[2px] -right-[2px] w-9 h-9 border-b-[4px] border-r-[4px] rounded-br-xl transition-colors duration-100 ${cornerColor}`}
                      />
                    </>
                  );
                })()}
              </div>
            </div>
          )}

          {/* Subtle top indicator identifying the active scan mode over the darkened outer area */}
          {isCameraRunning && !flashOverlay && (
            <div className="pointer-events-none absolute inset-x-0 top-3 flex justify-center px-4">
              <p className="text-[11px] font-semibold tracking-wider uppercase text-white/95 drop-shadow">
                {scanMode === 'qr'
                  ? 'Mode QR · Hanya dalam kotak'
                  : 'Mode Barcode · Hanya dalam kotak'}
              </p>
            </div>
          )}

          {/* Clean bottom scrim prompt when live camera is ready */}
          {isCameraRunning && !flashOverlay && !blackFrameWarning && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 pt-8 pb-3.5 px-4 text-center">
              <p
                className={`text-xs font-medium tracking-wide drop-shadow transition-colors ${
                  aimHint === 'blur' ||
                  aimHint === 'dim' ||
                  aimHint === 'clipped' ||
                  aimHint === 'too_far'
                    ? 'text-amber-300 font-semibold'
                    : aimHint === 'locking'
                      ? 'text-emerald-300 font-semibold'
                      : 'text-white'
                }`}
              >
                {lastFeedback?.kind === 'saving'
                  ? 'Menyimpan resi...'
                  : aimHint === 'blur'
                    ? 'Gambar masih buram — tahan sampai fokus jelas'
                    : aimHint === 'dim'
                      ? 'Kurang cahaya / kontras rendah — nyalakan senter'
                      : aimHint === 'clipped'
                        ? scanMode === 'qr'
                          ? 'Jauhkan sedikit — kotak QR belum masuk utuh'
                          : 'Jauhkan sedikit — ujung barcode belum masuk utuh'
                        : aimHint === 'too_far'
                          ? 'Dekatkan kamera agar kode terlihat jelas'
                          : aimHint === 'locking'
                            ? 'Fokus jelas — mengunci kode...'
                            : scanMode === 'qr'
                              ? 'Arahkan kode QR tepat ke dalam bingkai persegi'
                              : 'Masukkan seluruh barcode (ujung kiri ke kanan) ke dalam bingkai'}
              </p>
            </div>
          )}

          {/* Helpful warning if a multi-lens Android phone picked a black aux lens */}
          {isCameraRunning && blackFrameWarning && !flashOverlay && (
            <div className="absolute inset-x-3 bottom-3 bg-slate-900/90 text-white rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2.5">
              <p className="text-xs leading-snug">
                Layar kamera gelap? Coba ganti lensa kamera Android Anda.
              </p>
              {cameras.length > 1 ? (
                <button
                  type="button"
                  onClick={() => void handleSwitchCamera()}
                  className="min-h-[36px] px-3 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  Ganti Lensa
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[36px] px-3 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  {scanMode === 'qr' ? 'Foto QR' : 'Foto Barcode'}
                </button>
              )}
            </div>
          )}

          {/* Unmistakable centered SUKSES / DUPLIKAT stamp overlay that auto-clears */}
          {flashOverlay && flashOverlay.kind === 'saved' && (
            <div
              role="status"
              className="pointer-events-none absolute inset-0 bg-emerald-600/80 backdrop-blur-[2px] flex flex-col items-center justify-center p-6 text-center text-white"
            >
              <div className="w-16 h-16 rounded-full bg-white text-emerald-700 flex items-center justify-center shadow-lg mb-3">
                <CheckCircle2 className="w-10 h-10" strokeWidth={2.5} />
              </div>
              <p className="text-2xl font-bold tracking-tight">SUKSES!</p>
              <p className="text-sm font-mono font-semibold mt-1 break-all max-w-xs">
                {flashOverlay.resi}
              </p>
              <p className="text-xs text-emerald-50 mt-2">
                {flashOverlay.detail || 'Tersimpan otomatis · lanjut scan berikutnya...'}
              </p>
            </div>
          )}

          {flashOverlay && flashOverlay.kind === 'duplicate' && (
            <div
              role="alert"
              className="pointer-events-none absolute inset-0 bg-amber-500/90 backdrop-blur-[2px] flex flex-col items-center justify-center p-6 text-center text-slate-950"
            >
              <div className="w-16 h-16 rounded-full bg-slate-950 text-amber-400 flex items-center justify-center shadow-lg mb-3">
                <AlertTriangle className="w-10 h-10" strokeWidth={2.25} />
              </div>
              <p className="text-xl font-bold tracking-tight">
                SUDAH PERNAH DISCAN!
              </p>
              <p className="text-sm font-mono font-semibold mt-1 break-all max-w-xs">
                {flashOverlay.resi}
              </p>
              {flashOverlay.detail && (
                <p className="text-xs font-medium mt-1.5">
                  {flashOverlay.detail}
                </p>
              )}
            </div>
          )}

          {flashOverlay && flashOverlay.kind === 'error' && (
            <div
              role="alert"
              className="pointer-events-none absolute inset-0 bg-red-600/88 backdrop-blur-[2px] flex flex-col items-center justify-center p-6 text-center text-white"
            >
              <div className="w-16 h-16 rounded-full bg-white text-red-700 flex items-center justify-center shadow-lg mb-3">
                <XCircle className="w-10 h-10" strokeWidth={2.25} />
              </div>
              <p className="text-xl font-bold tracking-tight">GAGAL SIMPAN</p>
              <p className="text-sm font-mono font-medium mt-1 break-all max-w-xs">
                {flashOverlay.resi}
              </p>
              {flashOverlay.detail && (
                <p className="text-xs text-red-50 mt-1.5 max-w-xs">
                  {flashOverlay.detail}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Primary controls bar */}
        <div className="p-3.5 sm:p-4 space-y-2.5">
          <div className="flex items-center gap-2">
            {!isCameraRunning ? (
              <button
                type="button"
                disabled={isStarting}
                onClick={() => void startCamera()}
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors active:scale-[0.99] whitespace-nowrap"
              >
                {isStarting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Membuka...</span>
                  </>
                ) : (
                  <>
                    <Camera className="w-4 h-4" />
                    <span>Mulai Scan</span>
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={stopCamera}
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors active:scale-[0.99] whitespace-nowrap"
              >
                <CameraOff className="w-4 h-4" />
                <span>Hentikan</span>
              </button>
            )}

            <button
              type="button"
              disabled={isDecodingPhoto}
              onClick={() => fileInputRef.current?.click()}
              title={
                scanMode === 'qr'
                  ? 'Scan QR memakai kamera bawaan Android'
                  : 'Scan barcode memakai kamera bawaan Android'
              }
              className="min-h-[48px] px-3.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {isDecodingPhoto ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ImagePlus className="w-4 h-4" />
              )}
              <span>{scanMode === 'qr' ? 'Foto QR' : 'Foto Barcode'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleSound}
              aria-label={soundEnabled ? 'Bisukan suara scan' : 'Aktifkan suara scan'}
              title={soundEnabled ? 'Suara aktif' : 'Suara dibisukan'}
              className={`min-h-[48px] min-w-[48px] rounded-xl border flex items-center justify-center transition-colors shrink-0 ${
                soundEnabled
                  ? 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  : 'bg-slate-100 border-slate-200 text-slate-400 hover:bg-slate-200/70'
              }`}
            >
              {soundEnabled ? (
                <Volume2 className="w-5 h-5" />
              ) : (
                <VolumeX className="w-5 h-5" />
              )}
            </button>
          </div>

          {isCameraRunning && (torchSupported || zoomRange || cameras.length > 1) && (
            <div className="flex items-center gap-2 pt-0.5">
              {torchSupported && (
                <button
                  type="button"
                  onClick={() => void handleToggleTorch()}
                  className={`flex-1 min-h-[44px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                    torchOn
                      ? 'bg-amber-100 border-amber-300 text-amber-900'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {torchOn ? (
                    <FlashlightOff className="w-4 h-4" />
                  ) : (
                    <Flashlight className="w-4 h-4" />
                  )}
                  <span>{torchOn ? 'Senter Mati' : 'Senter'}</span>
                </button>
              )}

              {zoomRange && (
                <button
                  type="button"
                  onClick={() => void handleToggleZoom()}
                  className={`flex-1 min-h-[44px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                    isZoomed
                      ? 'bg-teal-50 border-teal-300 text-teal-800'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <ZoomIn className="w-4 h-4" />
                  <span>{isZoomed ? 'Zoom 2×' : 'Zoom 1×'}</span>
                </button>
              )}

              {cameras.length > 1 && (
                <button
                  type="button"
                  onClick={() => void handleSwitchCamera()}
                  className="flex-1 min-h-[44px] px-3 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap tabular-nums"
                >
                  <SwitchCamera className="w-4 h-4" />
                  <span>
                    Lensa {activeCameraIndex + 1}/{cameras.length}
                  </span>
                </button>
              )}
            </div>
          )}

          {!isCameraRunning && (
            <p className="text-[11px] text-slate-500 leading-relaxed">
              Pilih tab <span className="font-semibold text-slate-700">Scan Barcode</span> atau <span className="font-semibold text-slate-700">Scan QR</span> di atas. Kamera hanya membaca kode di dalam bingkai agar tidak salah scan resi di sekitarnya.
            </p>
          )}
        </div>

        {cameraError && (
          <div
            role="alert"
            className="mx-4 mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-xs text-red-800 leading-relaxed"
          >
            {cameraError}
          </div>
        )}
      </div>

      {/* Persistent last-scan notification card */}
      {lastFeedback && (
        <div
          role={lastFeedback.kind === 'duplicate' || lastFeedback.kind === 'error' ? 'alert' : 'status'}
          className={`rounded-2xl border px-4 py-3.5 flex items-start gap-3 transition-colors ${feedbackStyle}`}
        >
          {lastFeedback.kind === 'saved' && (
            <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
          )}
          {lastFeedback.kind === 'duplicate' && (
            <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          )}
          {lastFeedback.kind === 'error' && (
            <XCircle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
          )}
          {lastFeedback.kind === 'saving' && (
            <Loader2 className="w-5 h-5 text-slate-600 shrink-0 mt-0.5 animate-spin" />
          )}

          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">{lastFeedback.message}</p>
            <p className="text-xs font-mono mt-0.5 break-all">
              {lastFeedback.resi}
            </p>
            {lastFeedback.detail && (
              <p className="text-xs opacity-80 mt-0.5">
                {lastFeedback.detail}
                <span aria-hidden="true"> · </span>
                {lastFeedback.timestamp}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onDismissFeedback}
            className="min-h-[36px] px-2 text-xs font-medium opacity-70 hover:opacity-100 whitespace-nowrap"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Manual input fallback for damaged barcodes or Bluetooth/USB scanners */}
      <form
        onSubmit={handleManualSubmit}
        className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5"
      >
        <label
          htmlFor="manual-resi-input"
          className="block text-xs font-semibold text-slate-700"
        >
          Input manual atau alat scan Bluetooth/USB
        </label>
        <div className="flex items-center gap-2">
          <input
            id="manual-resi-input"
            type="text"
            autoComplete="off"
            value={manualInput}
            onChange={(e) => setManualInput(e.target.value)}
            placeholder="Ketik, tempel, atau tembak barcode..."
            className="flex-1 min-w-0 h-12 px-3.5 rounded-xl border border-slate-300 bg-white text-sm font-mono text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
          />
          <button
            type="submit"
            disabled={!manualInput.trim()}
            className="h-12 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <Send className="w-4 h-4" />
            <span>Simpan</span>
          </button>
        </div>
      </form>
    </div>
  );
}

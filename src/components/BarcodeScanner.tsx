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
} from 'lucide-react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { ScanFeedback } from '../types';
import { formatDisplayDate } from '../lib/dateAndAudio';

const READER_ELEMENT_ID = 'qr-reader-container';
const FILE_READER_ELEMENT_ID = 'qr-file-scan-helper';

// Universal list: all 17 barcode & 2D formats supported by html5-qrcode
const UNIVERSAL_FORMATS: Html5QrcodeSupportedFormats[] = [
  Html5QrcodeSupportedFormats.QR_CODE,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.CODE_93,
  Html5QrcodeSupportedFormats.CODABAR,
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.UPC_EAN_EXTENSION,
  Html5QrcodeSupportedFormats.ITF,
  Html5QrcodeSupportedFormats.DATA_MATRIX,
  Html5QrcodeSupportedFormats.PDF_417,
  Html5QrcodeSupportedFormats.AZTEC,
  Html5QrcodeSupportedFormats.MAXICODE,
  Html5QrcodeSupportedFormats.RSS_14,
  Html5QrcodeSupportedFormats.RSS_EXPANDED,
];

interface BarcodeDetectorLike {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue: string; format?: string }>>;
}

interface BarcodeDetectorCtor {
  new (opts?: { formats?: string[] }): BarcodeDetectorLike;
  getSupportedFormats?: () => Promise<string[]>;
}

async function hasFullNativeBarcodeSupport(): Promise<boolean> {
  try {
    const win = window as unknown as { BarcodeDetector?: BarcodeDetectorCtor };
    if (!win.BarcodeDetector?.getSupportedFormats) return false;
    const supported = await win.BarcodeDetector.getSupportedFormats();
    const required = ['qr_code', 'code_128', 'ean_13', 'code_39'];
    return required.every((fmt) => supported.includes(fmt));
  } catch {
    return false;
  }
}

async function decodeImageFileUniversal(file: File): Promise<{ text: string; formatLabel?: string } | null> {
  // 1. Try native BarcodeDetector first if available (handles angled/dense photos rapidly)
  try {
    const win = window as unknown as { BarcodeDetector?: BarcodeDetectorCtor };
    if (win.BarcodeDetector && typeof createImageBitmap === 'function') {
      const formats = win.BarcodeDetector.getSupportedFormats
        ? await win.BarcodeDetector.getSupportedFormats()
        : undefined;
      const detector = new win.BarcodeDetector(
        formats && formats.length > 0 ? { formats } : undefined
      );
      const bitmap = await createImageBitmap(file);
      try {
        const results = await detector.detect(bitmap);
        if (results.length > 0 && results[0].rawValue?.trim()) {
          return {
            text: results[0].rawValue.trim(),
            formatLabel: results[0].format?.toUpperCase(),
          };
        }
      } finally {
        bitmap.close();
      }
    }
  } catch {
    // Fall through to html5-qrcode ZXing universal decoder
  }

  // 2. Fallback: html5-qrcode ZXing universal 17-format file decoder
  const fileScanner = new Html5Qrcode(FILE_READER_ELEMENT_ID, {
    formatsToSupport: UNIVERSAL_FORMATS,
    verbose: false,
  });
  try {
    const decoded = await fileScanner.scanFileV2(file, false);
    if (decoded.decodedText?.trim()) {
      return {
        text: decoded.decodedText.trim(),
        formatLabel: decoded.result?.format?.formatName,
      };
    }
    return null;
  } finally {
    try {
      fileScanner.clear();
    } catch {
      // Ignore cleanup errors
    }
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

interface CameraDevice {
  id: string;
  label: string;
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
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastScanRef = useRef<{ code: string; time: number }>({ code: '', time: 0 });
  const isHandlingRef = useRef(false);
  const onResiDetectedRef = useRef(onResiDetected);
  onResiDetectedRef.current = onResiDetected;

  const [isCameraRunning, setIsCameraRunning] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [isDecodingPhoto, setIsDecodingPhoto] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameras, setCameras] = useState<CameraDevice[]>([]);
  const [activeCameraId, setActiveCameraId] = useState<string | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [zoomRange, setZoomRange] = useState<{ min: number; max: number } | null>(null);
  const [isZoomed, setIsZoomed] = useState(false);
  const [manualInput, setManualInput] = useState('');

  const stopCamera = useCallback(async () => {
    const inst = scannerRef.current;
    if (!inst) {
      setIsCameraRunning(false);
      setTorchOn(false);
      setTorchSupported(false);
      setZoomRange(null);
      setIsZoomed(false);
      return;
    }
    try {
      if (inst.isScanning) {
        await inst.stop();
      }
      inst.clear();
    } catch {
      // Ignore cleanup errors if stream already stopped
    } finally {
      scannerRef.current = null;
      setIsCameraRunning(false);
      setTorchOn(false);
      setTorchSupported(false);
      setZoomRange(null);
      setIsZoomed(false);
    }
  }, []);

  const handleDecoded = useCallback(async (decodedText: string, formatLabel?: string) => {
    const clean = decodedText.trim();
    if (!clean) return;

    const now = Date.now();
    // Prevent rapid re-trigger on the exact same barcode while held in frame
    if (
      lastScanRef.current.code.toUpperCase() === clean.toUpperCase() &&
      now - lastScanRef.current.time < 2600
    ) {
      return;
    }
    if (isHandlingRef.current) return;

    lastScanRef.current = { code: clean, time: now };
    isHandlingRef.current = true;
    try {
      await onResiDetectedRef.current(clean, formatLabel);
    } finally {
      isHandlingRef.current = false;
    }
  }, []);

  const startCamera = useCallback(
    async (preferredCameraId?: string) => {
      setCameraError(null);

      // Verify browser supports live camera API (HTTPS + non-restricted browser)
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        setCameraError(
          'Browser atau tampilan preview ini tidak mengizinkan kamera langsung. Buka link aplikasi di Chrome/Safari (HTTPS) — atau tekan tombol "Foto Barcode" di bawah untuk langsung scan lewat aplikasi kamera HP.'
        );
        return;
      }

      setIsStarting(true);
      await stopCamera();

      const useNative = await hasFullNativeBarcodeSupport();

      const createInstance = () =>
        new Html5Qrcode(READER_ELEMENT_ID, {
          formatsToSupport: UNIVERSAL_FORMATS,
          experimentalFeatures: {
            useBarCodeDetectorIfSupported: useNative,
          },
          verbose: false,
        });

      // Ordered fallback constraints so Android, Samsung, Xiaomi, and iOS Safari all open cleanly
      const attempts: Array<{ camera: string | MediaTrackConstraints; label: string }> =
        preferredCameraId
          ? [{ camera: preferredCameraId, label: 'selected' }]
          : [
              {
                camera: {
                  facingMode: { ideal: 'environment' },
                },
                label: 'ideal-env',
              },
              {
                camera: { facingMode: 'environment' },
                label: 'exact-env',
              },
              {
                camera: { facingMode: 'user' },
                label: 'user-fallback',
              },
            ];

      let lastErr: unknown = null;
      let startedInstance: Html5Qrcode | null = null;

      for (const attempt of attempts) {
        let inst: Html5Qrcode | null = null;
        try {
          inst = createInstance();
          // No hardcoded qrbox or aspectRatio so ALL shapes (QR, 1D wide, tall, rotated) decode anywhere in frame
          // and OverconstrainedError is avoided across mobile sensors!
          await inst.start(
            attempt.camera,
            {
              fps: 15,
              disableFlip: false,
              videoConstraints: {
                facingMode:
                  typeof attempt.camera === 'string'
                    ? undefined
                    : (attempt.camera as MediaTrackConstraints).facingMode,
                width: { ideal: 1280 },
                height: { ideal: 720 },
              },
            },
            (text, result) => {
              void handleDecoded(text, result?.result?.format?.formatName);
            },
            () => {
              // Frame had no readable barcode; continue scanning
            }
          );
          startedInstance = inst;
          break;
        } catch (err) {
          lastErr = err;
          if (inst) {
            try {
              if (inst.isScanning) await inst.stop();
              inst.clear();
            } catch {
              // Ignore
            }
          }
          // If permission was explicitly denied, do not retry other cameras
          const msg = err instanceof Error ? err.message : String(err);
          if (/NotAllowedError|Permission denied|PermissionDismissed/i.test(msg)) {
            break;
          }
        }
      }

      // Final fallback: enumerate devices and try the last (rear) camera ID explicitly
      if (!startedInstance && !preferredCameraId) {
        const msg = lastErr instanceof Error ? lastErr.message : String(lastErr);
        if (!/NotAllowedError|Permission denied/i.test(msg)) {
          try {
            const devices = await Html5Qrcode.getCameras();
            if (devices && devices.length > 0) {
              const back =
                devices.find((d) => /back|rear|environment|belakang/i.test(d.label)) ||
                devices[devices.length - 1];
              const inst = createInstance();
              await inst.start(
                back.id,
                { fps: 15, disableFlip: false },
                (text, result) => {
                  void handleDecoded(text, result?.result?.format?.formatName);
                },
                () => {}
              );
              startedInstance = inst;
              setActiveCameraId(back.id);
              setCameras(devices.map((d) => ({ id: d.id, label: d.label })));
            }
          } catch (err) {
            lastErr = err;
          }
        }
      }

      if (!startedInstance) {
        await stopCamera();
        const message = lastErr instanceof Error ? lastErr.message : String(lastErr);
        if (/NotAllowedError|Permission|denied/i.test(message)) {
          setCameraError(
            'Izin kamera ditolak oleh browser/HP. Aktifkan izin kamera pada pengaturan situs di browser Anda, atau gunakan tombol "Foto Barcode" di bawah.'
          );
        } else if (/NotFoundError|no camera|Requested device not found/i.test(message)) {
          setCameraError(
            'Kamera langsung tidak terdeteksi. Gunakan tombol "Foto Barcode" atau ketik nomor resi manual di bawah.'
          );
        } else if (/NotReadableError|TrackStartError|busy|in use/i.test(message)) {
          setCameraError(
            'Kamera sedang dipakai aplikasi lain. Tutup aplikasi kamera lain lalu tekan Mulai Scan kembali.'
          );
        } else {
          setCameraError(
            'Kamera langsung tidak bisa dibuka di tampilan ini. Buka link aplikasi langsung di Chrome/Safari, atau tekan tombol "Foto Barcode" untuk scan memakai kamera bawaan HP.'
          );
        }
        setIsStarting(false);
        return;
      }

      scannerRef.current = startedInstance;
      setIsCameraRunning(true);

      // Ensure iOS Safari plays video inline instead of fullscreen/black screen
      const videoEl = document.querySelector<HTMLVideoElement>(`#${READER_ELEMENT_ID} video`);
      if (videoEl) {
        videoEl.setAttribute('playsinline', 'true');
        videoEl.setAttribute('webkit-playsinline', 'true');
        videoEl.setAttribute('muted', 'true');
        videoEl.muted = true;
      }

      // Discover available cameras for switching
      try {
        const devices = await Html5Qrcode.getCameras();
        if (devices && devices.length > 0) {
          setCameras(devices.map((d) => ({ id: d.id, label: d.label })));
          if (preferredCameraId) {
            setActiveCameraId(preferredCameraId);
          } else {
            const back =
              devices.find((d) => /back|rear|environment|belakang/i.test(d.label)) ||
              devices[devices.length - 1];
            setActiveCameraId(back.id);
          }
        }
      } catch {
        // Optional enumeration
      }

      // Check torch, continuous autofocus, and zoom capabilities
      try {
        const caps = startedInstance.getRunningTrackCapabilities() as {
          torch?: boolean;
          focusMode?: string[];
          zoom?: { min: number; max: number };
        };
        setTorchSupported(Boolean(caps?.torch));
        if (caps?.zoom && caps.zoom.max > caps.zoom.min) {
          setZoomRange({ min: caps.zoom.min, max: caps.zoom.max });
        } else {
          setZoomRange(null);
        }
        if (caps?.focusMode?.includes('continuous')) {
          await startedInstance.applyVideoConstraints({
            advanced: [{ focusMode: 'continuous' }] as unknown as MediaTrackConstraintSet[],
          });
        }
      } catch {
        // Capabilities are optional across devices
      }

      setIsStarting(false);
    },
    [handleDecoded, stopCamera]
  );

  // Stop camera automatically if user leaves the Scan tab on mobile or unmounts
  useEffect(() => {
    if (!isActiveView && isCameraRunning) {
      void stopCamera();
    }
  }, [isActiveView, isCameraRunning, stopCamera]);

  useEffect(() => {
    return () => {
      void stopCamera();
    };
  }, [stopCamera]);

  const handleToggleTorch = async () => {
    const inst = scannerRef.current;
    if (!inst || !isCameraRunning || !torchSupported) return;
    const next = !torchOn;
    try {
      await inst.applyVideoConstraints({
        advanced: [{ torch: next }] as unknown as MediaTrackConstraintSet[],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  const handleToggleZoom = async () => {
    const inst = scannerRef.current;
    if (!inst || !isCameraRunning || !zoomRange) return;
    const nextZoomed = !isZoomed;
    const targetZoom = nextZoomed
      ? Math.min(2, zoomRange.max)
      : zoomRange.min;
    try {
      await inst.applyVideoConstraints({
        advanced: [{ zoom: targetZoom }] as unknown as MediaTrackConstraintSet[],
      });
      setIsZoomed(nextZoomed);
    } catch {
      setZoomRange(null);
    }
  };

  const handleSwitchCamera = async () => {
    if (cameras.length < 2) return;
    const currentIndex = cameras.findIndex((c) => c.id === activeCameraId);
    const nextCamera = cameras[(currentIndex + 1) % cameras.length];
    await startCamera(nextCamera.id);
  };

  const handlePhotoFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setCameraError(null);
    setIsDecodingPhoto(true);
    try {
      const decoded = await decodeImageFileUniversal(file);
      if (decoded?.text) {
        await onResiDetectedRef.current(decoded.text, decoded.formatLabel);
      } else {
        setCameraError(
          'Barcode atau QR tidak terbaca dari foto. Coba ambil foto lebih dekat, fokus, tegak lurus, dan cukup cahaya.'
        );
      }
    } catch {
      setCameraError(
        'Barcode atau QR tidak terdeteksi di gambar ini. Pastikan seluruh garis barcode terlihat jelas dan tidak buram.'
      );
    } finally {
      setIsDecodingPhoto(false);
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
      {/* Hidden mount node for universal image/photo decoding */}
      <div id={FILE_READER_ELEMENT_ID} className="hidden" aria-hidden="true" />
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(e) => void handlePhotoFileChange(e)}
        className="hidden"
        aria-label="Ambil foto barcode dengan kamera HP"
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

      {/* Camera viewfinder card */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="relative bg-[#0B1117] aspect-[4/3] w-full overflow-hidden">
          <div id={READER_ELEMENT_ID} className="w-full h-full" />

          {!isCameraRunning && (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-[#0B1117]">
              <div className="w-14 h-14 rounded-2xl bg-white/10 text-white flex items-center justify-center mb-3.5">
                {isStarting || isDecodingPhoto ? (
                  <Loader2 className="w-7 h-7 animate-spin" />
                ) : (
                  <Camera className="w-7 h-7" strokeWidth={1.6} />
                )}
              </div>
              <p className="text-sm font-semibold text-white">
                {isStarting
                  ? 'Membuka kamera HP...'
                  : isDecodingPhoto
                    ? 'Membaca kode dari foto...'
                    : 'Scanner universal siap'}
              </p>
              <p className="text-xs text-slate-300 mt-1 max-w-xs leading-relaxed">
                Membaca semua jenis kode: barcode resi & produk (Code 128, EAN, UPC, ITF, Code 39), QR, Data Matrix, PDF417, hingga Aztec.
              </p>
            </div>
          )}

          {/* Subtle full-frame aiming corners (actual decoding covers entire camera frame!) */}
          {isCameraRunning && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="w-[82%] h-[70%] relative">
                <span className="absolute top-0 left-0 w-7 h-7 border-t-[3px] border-l-[3px] border-teal-400 rounded-tl-lg" />
                <span className="absolute top-0 right-0 w-7 h-7 border-t-[3px] border-r-[3px] border-teal-400 rounded-tr-lg" />
                <span className="absolute bottom-0 left-0 w-7 h-7 border-b-[3px] border-l-[3px] border-teal-400 rounded-bl-lg" />
                <span className="absolute bottom-0 right-0 w-7 h-7 border-b-[3px] border-r-[3px] border-teal-400 rounded-br-lg" />
              </div>
            </div>
          )}

          {/* Instant overlay banner inside viewfinder for duplicate / saved */}
          {lastFeedback && lastFeedback.kind === 'duplicate' && (
            <div className="absolute inset-x-3 top-3 bg-amber-500 text-slate-950 rounded-xl px-4 py-3 shadow-lg flex items-center gap-3">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold leading-tight">
                  SUDAH PERNAH DISCAN
                </p>
                <p className="text-xs font-mono font-medium truncate mt-0.5">
                  {lastFeedback.resi}
                  {lastFeedback.detail ? ` · ${lastFeedback.detail}` : ''}
                </p>
              </div>
            </div>
          )}

          {lastFeedback && lastFeedback.kind === 'saved' && (
            <div className="absolute inset-x-3 top-3 bg-emerald-600 text-white rounded-xl px-4 py-2.5 shadow-lg flex items-center gap-2.5">
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold leading-tight">
                  Tersimpan ke Google Sheets
                </p>
                <p className="text-xs font-mono truncate mt-0.5">
                  {lastFeedback.resi}
                </p>
              </div>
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
                onClick={() => void startCamera(activeCameraId || undefined)}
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
                onClick={() => void stopCamera()}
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
              title="Scan memakai kamera bawaan HP atau pilih foto"
              className="min-h-[48px] px-3.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {isDecodingPhoto ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ImagePlus className="w-4 h-4" />
              )}
              <span>Foto Barcode</span>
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
                  className="flex-1 min-h-[44px] px-3 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <SwitchCamera className="w-4 h-4" />
                  <span>Ganti Kamera</span>
                </button>
              )}
            </div>
          )}

          {!isCameraRunning && (
            <p className="text-[11px] text-slate-500 leading-relaxed">
              Mendukung semua jenis barcode & QR. Bila kamera live terblokir di browser/preview, tekan <span className="font-semibold text-slate-700">Foto Barcode</span> untuk memotret langsung dengan kamera bawaan HP.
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

      {/* Persistent last-scan notification card below camera */}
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

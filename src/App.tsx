import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Camera,
  ClipboardList,
  ExternalLink,
  FileSpreadsheet,
  Loader2,
  LogOut,
} from 'lucide-react';
import {
  ConfirmDialogState,
  MobileTab,
  ScanFeedback,
  ScanRecord,
  SpreadsheetConfig,
} from './types';
import {
  clearAccessToken,
  formatAuthError,
  googleSignIn,
  initAuth,
  logout,
} from './lib/auth';
import {
  appendScanRow,
  deleteScanRow,
  fetchScanRows,
  initHeaderRow,
  SheetsAuthError,
} from './lib/sheets';
import {
  formatDisplayDate,
  getNowTimeLabel,
  getTodayIso,
  playToneFeedback,
} from './lib/dateAndAudio';
import { SignedOutLanding } from './components/SignedOutLanding';
import { SpreadsheetSetup } from './components/SpreadsheetSetup';
import { BarcodeScanner } from './components/BarcodeScanner';
import { ScanHistory } from './components/ScanHistory';
import { ConfirmModal } from './components/ConfirmModal';

const STORAGE_CONFIG_KEY = 'scan_resi_sheet_config_v1';
const STORAGE_SOUND_KEY = 'scan_resi_sound_enabled_v1';

function readStoredConfig(): SpreadsheetConfig | null {
  try {
    const raw = localStorage.getItem(STORAGE_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SpreadsheetConfig;
    if (parsed?.spreadsheetId && parsed?.sheetTitle) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function readStoredSound(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_SOUND_KEY);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

export default function App() {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [sheetConfig, setSheetConfig] = useState<SpreadsheetConfig | null>(() =>
    readStoredConfig()
  );
  const [autoConnectEnabled, setAutoConnectEnabled] = useState(true);
  const [records, setRecords] = useState<ScanRecord[]>([]);
  const [hasHeader, setHasHeader] = useState(true);
  const [isEmptySheet, setIsEmptySheet] = useState(false);
  const [isLoadingRows, setIsLoadingRows] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [todayIso, setTodayIso] = useState(() => getTodayIso());
  const [selectedDate, setSelectedDate] = useState(() => getTodayIso());
  const [mobileTab, setMobileTab] = useState<MobileTab>('scan');
  const [desktopSection, setDesktopSection] = useState<'workspace' | 'sheet'>(
    'workspace'
  );
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() =>
    readStoredSound()
  );
  const [lastFeedback, setLastFeedback] = useState<ScanFeedback | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(
    null
  );

  // Track in-flight codes so rapid duplicate scans never double-write
  const inFlightCodesRef = useRef<Set<string>>(new Set());
  const recordsRef = useRef<ScanRecord[]>(records);
  recordsRef.current = records;

  // Keep todayIso fresh if the phone stays open past midnight
  useEffect(() => {
    const id = window.setInterval(() => {
      const current = getTodayIso();
      setTodayIso((prev) => {
        if (prev !== current) {
          setSelectedDate((sel) => (sel === prev ? current : sel));
          return current;
        }
        return prev;
      });
    }, 60_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser, accessToken) => {
        setUser(signedInUser);
        setToken(accessToken);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
      },
      () => {
        setUser(null);
        setToken(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    );
    return unsubscribe;
  }, []);

  const handleAuthExpired = useCallback(() => {
    clearAccessToken();
    setToken(null);
    setNeedsAuth(true);
    setAuthNotice(
      'Sesi Google telah berakhir. Silakan masuk kembali untuk melanjutkan scan ke spreadsheet.'
    );
  }, []);

  const loadRows = useCallback(
    async (activeToken: string, config: SpreadsheetConfig) => {
      setIsLoadingRows(true);
      setLoadError(null);
      try {
        const result = await fetchScanRows(
          activeToken,
          config.spreadsheetId,
          config.sheetTitle
        );
        setRecords(result.records);
        setHasHeader(result.hasHeader);
        setIsEmptySheet(result.isEmptySheet);
      } catch (err) {
        if (err instanceof SheetsAuthError) {
          handleAuthExpired();
          return;
        }
        setLoadError(
          err instanceof Error
            ? err.message
            : 'Gagal memuat data dari Google Sheets.'
        );
      } finally {
        setIsLoadingRows(false);
      }
    },
    [handleAuthExpired]
  );

  // Automatically fetch live records whenever authenticated with a linked spreadsheet
  useEffect(() => {
    if (!needsAuth && token && sheetConfig) {
      void loadRows(token, sheetConfig);
    }
  }, [needsAuth, token, sheetConfig, loadRows]);

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    try {
      const result = await googleSignIn();
      setToken(result.accessToken);
      setUser(result.user);
      setNeedsAuth(false);
    } catch (err) {
      setAuthNotice(formatAuthError(err));
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    setUser(null);
    setToken(null);
    setRecords([]);
    setLastFeedback(null);
    setNeedsAuth(true);
    setAuthNotice(null);
  };

  const handleSelectConfig = (config: SpreadsheetConfig) => {
    setSheetConfig(config);
    setRecords([]);
    setLastFeedback(null);
    try {
      localStorage.setItem(STORAGE_CONFIG_KEY, JSON.stringify(config));
    } catch {
      // Storage may be full or disabled
    }
    setDesktopSection('workspace');
    setMobileTab('scan');
  };

  const handleDisconnectSheet = () => {
    setAutoConnectEnabled(false);
    setSheetConfig(null);
    setRecords([]);
    setLoadError(null);
    setLastFeedback(null);
    try {
      localStorage.removeItem(STORAGE_CONFIG_KEY);
    } catch {
      // Ignore
    }
  };

  const handleToggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(STORAGE_SOUND_KEY, String(next));
      } catch {
        // Ignore
      }
      return next;
    });
  };

  const handleResiDetected = useCallback(
    async (rawCode: string, formatLabel?: string) => {
      if (!token || !sheetConfig) return;
      const cleanResi = rawCode.trim();
      if (!cleanResi) return;

      const normalizedKey = cleanResi.toUpperCase();
      const timeLabel = getNowTimeLabel();
      const formatTag =
        formatLabel && formatLabel !== 'MANUAL' ? ` · ${formatLabel}` : '';

      // 1. Check in-flight guard and existing spreadsheet records for duplicates
      if (inFlightCodesRef.current.has(normalizedKey)) {
        return;
      }

      const existing = recordsRef.current.find(
        (r) => r.resi.trim().toUpperCase() === normalizedKey
      );
      if (existing) {
        playToneFeedback('duplicate', soundEnabled);
        setLastFeedback({
          id: Date.now(),
          kind: 'duplicate',
          resi: existing.resi,
          message: 'Resi sudah pernah discan!',
          detail: `Tercatat ${formatDisplayDate(existing.dateIso)} · Baris ${existing.rowNumber}`,
          timestamp: timeLabel,
        });
        return;
      }

      // 2. Append automatically to Google Sheets with today's automatic date
      const scanDate = getTodayIso();
      inFlightCodesRef.current.add(normalizedKey);
      setLastFeedback({
        id: Date.now(),
        kind: 'saving',
        resi: cleanResi,
        message: 'Menyimpan ke Google Sheets...',
        detail: formatDisplayDate(scanDate),
        timestamp: timeLabel,
      });

      try {
        const insertedRow = await appendScanRow(
          token,
          sheetConfig.spreadsheetId,
          sheetConfig.sheetTitle,
          scanDate,
          cleanResi
        );

        const nextRowNumber =
          insertedRow > 0
            ? insertedRow
            : recordsRef.current.reduce(
                (max, item) => Math.max(max, item.rowNumber),
                hasHeader ? 1 : 0
              ) + 1;

        const newRecord: ScanRecord = {
          rowNumber: nextRowNumber,
          dateIso: scanDate,
          rawDate: scanDate,
          resi: cleanResi,
        };

        setRecords((prev) => [...prev, newRecord]);
        setIsEmptySheet(false);
        playToneFeedback('saved', soundEnabled);
        setLastFeedback({
          id: Date.now(),
          kind: 'saved',
          resi: cleanResi,
          message: 'Berhasil disimpan ke Google Sheets',
          detail: `${formatDisplayDate(scanDate)} · Baris ${nextRowNumber}${formatTag}`,
          timestamp: timeLabel,
        });
      } catch (err) {
        if (err instanceof SheetsAuthError) {
          handleAuthExpired();
          return;
        }
        playToneFeedback('error', soundEnabled);
        setLastFeedback({
          id: Date.now(),
          kind: 'error',
          resi: cleanResi,
          message: 'Gagal menyimpan ke spreadsheet',
          detail:
            err instanceof Error
              ? err.message
              : 'Periksa koneksi dan izin edit Google Sheets.',
          timestamp: timeLabel,
        });
      } finally {
        inFlightCodesRef.current.delete(normalizedKey);
      }
    },
    [token, sheetConfig, soundEnabled, hasHeader, handleAuthExpired]
  );

  const handleRequestInitHeader = () => {
    if (!token || !sheetConfig) return;
    setConfirmDialog({
      open: true,
      title: 'Pasang judul kolom TANGGAL dan RESI?',
      description: `Baris pertama (A1:B1) pada tab "${sheetConfig.sheetTitle}" akan ditulis menjadi "TANGGAL" dan "RESI".`,
      confirmLabel: 'Pasang Header',
      tone: 'primary',
      onConfirm: async () => {
        try {
          await initHeaderRow(
            token,
            sheetConfig.spreadsheetId,
            sheetConfig.sheetTitle
          );
          await loadRows(token, sheetConfig);
        } catch (err) {
          if (err instanceof SheetsAuthError) {
            handleAuthExpired();
            return;
          }
          setLoadError(
            err instanceof Error ? err.message : 'Gagal menulis header kolom.'
          );
        }
      },
    });
  };

  const handleRequestDelete = (record: ScanRecord) => {
    if (!token || !sheetConfig) return;
    setConfirmDialog({
      open: true,
      title: 'Hapus resi dari Google Sheets?',
      description: `Resi "${record.resi}" (${formatDisplayDate(
        record.dateIso
      )}, baris ke-${record.rowNumber}) akan dihapus permanen dari tab "${
        sheetConfig.sheetTitle
      }".`,
      confirmLabel: 'Hapus Resi',
      tone: 'danger',
      onConfirm: async () => {
        try {
          await deleteScanRow(
            token,
            sheetConfig.spreadsheetId,
            sheetConfig.sheetId,
            record.rowNumber
          );
          await loadRows(token, sheetConfig);
        } catch (err) {
          if (err instanceof SheetsAuthError) {
            handleAuthExpired();
            return;
          }
          setLoadError(
            err instanceof Error
              ? err.message
              : 'Gagal menghapus baris di spreadsheet.'
          );
        }
      },
    });
  };

  const todayCount = useMemo(
    () => records.filter((r) => r.dateIso === todayIso).length,
    [records, todayIso]
  );

  if (isCheckingAuth) {
    return (
      <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center p-6">
        <div className="flex items-center gap-3 text-sm text-slate-600">
          <Loader2 className="w-5 h-5 animate-spin text-teal-700" />
          <span>Memeriksa sesi Google...</span>
        </div>
      </div>
    );
  }

  if (needsAuth || !token) {
    return (
      <SignedOutLanding
        onSignIn={() => void handleLogin()}
        isSigningIn={isLoggingIn}
        notice={authNotice}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-slate-900 flex flex-col">
      {/* Compact sticky top bar (48px mobile / 56px desktop, 3 zones) */}
      <header className="sticky top-0 z-30 h-12 lg:h-14 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4 lg:gap-8">
          {/* Zone 1: Brand wordmark */}
          <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            Scan Resi Sheets
          </span>

          {/* Zone 2: Desktop single-line nav */}
          {sheetConfig && (
            <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-600">
              <button
                type="button"
                onClick={() => setDesktopSection('workspace')}
                className={`whitespace-nowrap shrink-0 transition-colors ${
                  desktopSection === 'workspace'
                    ? 'text-slate-900 underline underline-offset-8 decoration-teal-700 decoration-2'
                    : 'hover:text-slate-900'
                }`}
              >
                Scan & Riwayat
              </button>
              <button
                type="button"
                onClick={() => setDesktopSection('sheet')}
                className={`whitespace-nowrap shrink-0 transition-colors ${
                  desktopSection === 'sheet'
                    ? 'text-slate-900 underline underline-offset-8 decoration-teal-700 decoration-2'
                    : 'hover:text-slate-900'
                }`}
              >
                Spreadsheet
              </button>
              <a
                href={sheetConfig.spreadsheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
              >
                <span>Buka Sheet</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </nav>
          )}

          {/* Zone 3: Single action */}
          <div className="flex items-center gap-2 shrink-0">
            {user?.email && (
              <span className="hidden sm:inline text-xs text-slate-500 max-w-[180px] truncate">
                {user.email}
              </span>
            )}
            <button
              type="button"
              onClick={() => void handleLogout()}
              aria-label="Keluar dari akun Google"
              className="min-h-[36px] lg:min-h-[40px] px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Keluar</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main content */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 pt-4 sm:pt-6 pb-20 lg:pb-10">
        {!sheetConfig ? (
          <div className="py-4 sm:py-8">
            <SpreadsheetSetup
              token={token}
              currentConfig={null}
              hasHeader={true}
              isEmptySheet={false}
              totalRows={0}
              autoConnect={autoConnectEnabled}
              onSelectConfig={handleSelectConfig}
              onInitHeader={handleRequestInitHeader}
              onAuthExpired={handleAuthExpired}
              onDisconnect={handleDisconnectSheet}
            />
          </div>
        ) : (
          <>
            {/* Desktop view */}
            <div className="hidden lg:block">
              {desktopSection === 'sheet' ? (
                <div className="max-w-2xl">
                  <SpreadsheetSetup
                    token={token}
                    currentConfig={sheetConfig}
                    hasHeader={hasHeader}
                    isEmptySheet={isEmptySheet}
                    totalRows={records.length}
                    onSelectConfig={handleSelectConfig}
                    onInitHeader={handleRequestInitHeader}
                    onAuthExpired={handleAuthExpired}
                    onDisconnect={handleDisconnectSheet}
                    compact
                  />
                </div>
              ) : (
                <div className="grid grid-cols-12 gap-6 items-start">
                  <div className="col-span-5 space-y-4">
                    <BarcodeScanner
                      todayIso={todayIso}
                      todayCount={todayCount}
                      totalCount={records.length}
                      soundEnabled={soundEnabled}
                      onToggleSound={handleToggleSound}
                      onResiDetected={handleResiDetected}
                      lastFeedback={lastFeedback}
                      onDismissFeedback={() => setLastFeedback(null)}
                      isActiveView={desktopSection === 'workspace'}
                      isSyncingRows={isLoadingRows}
                    />
                  </div>
                  <div className="col-span-7">
                    <ScanHistory
                      records={records}
                      selectedDate={selectedDate}
                      onSelectDate={setSelectedDate}
                      isLoading={isLoadingRows}
                      loadError={loadError}
                      onRefresh={() => void loadRows(token, sheetConfig)}
                      onRequestDelete={handleRequestDelete}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Mobile view (tabbed for ergonomic one-handed phone scanning) */}
            <div className="lg:hidden">
              {mobileTab === 'scan' && (
                <BarcodeScanner
                  todayIso={todayIso}
                  todayCount={todayCount}
                  totalCount={records.length}
                  soundEnabled={soundEnabled}
                  onToggleSound={handleToggleSound}
                  onResiDetected={handleResiDetected}
                  lastFeedback={lastFeedback}
                  onDismissFeedback={() => setLastFeedback(null)}
                  isActiveView={mobileTab === 'scan'}
                  isSyncingRows={isLoadingRows}
                />
              )}

              {mobileTab === 'riwayat' && (
                <ScanHistory
                  records={records}
                  selectedDate={selectedDate}
                  onSelectDate={setSelectedDate}
                  isLoading={isLoadingRows}
                  loadError={loadError}
                  onRefresh={() => void loadRows(token, sheetConfig)}
                  onRequestDelete={handleRequestDelete}
                />
              )}

              {mobileTab === 'sheet' && (
                <SpreadsheetSetup
                  token={token}
                  currentConfig={sheetConfig}
                  hasHeader={hasHeader}
                  isEmptySheet={isEmptySheet}
                  totalRows={records.length}
                  onSelectConfig={handleSelectConfig}
                  onInitHeader={handleRequestInitHeader}
                  onAuthExpired={handleAuthExpired}
                  onDisconnect={handleDisconnectSheet}
                  compact
                />
              )}
            </div>
          </>
        )}
      </main>

      {/* Mobile bottom tab navigation (56px + safe area) */}
      {sheetConfig && (
        <nav
          aria-label="Navigasi utama"
          className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe"
        >
          <div className="grid grid-cols-3 h-14">
            <button
              type="button"
              onClick={() => setMobileTab('scan')}
              className={`flex flex-col items-center justify-center gap-0.5 transition-colors ${
                mobileTab === 'scan' ? 'text-teal-700' : 'text-slate-500'
              }`}
            >
              <Camera
                className="w-5 h-5"
                strokeWidth={mobileTab === 'scan' ? 2.25 : 1.75}
              />
              <span className="text-[11px] font-semibold leading-none">
                Scan
              </span>
            </button>

            <button
              type="button"
              onClick={() => setMobileTab('riwayat')}
              className={`flex flex-col items-center justify-center gap-0.5 transition-colors ${
                mobileTab === 'riwayat' ? 'text-teal-700' : 'text-slate-500'
              }`}
            >
              <ClipboardList
                className="w-5 h-5"
                strokeWidth={mobileTab === 'riwayat' ? 2.25 : 1.75}
              />
              <span className="text-[11px] font-semibold leading-none">
                Riwayat
              </span>
            </button>

            <button
              type="button"
              onClick={() => setMobileTab('sheet')}
              className={`flex flex-col items-center justify-center gap-0.5 transition-colors ${
                mobileTab === 'sheet' ? 'text-teal-700' : 'text-slate-500'
              }`}
            >
              <FileSpreadsheet
                className="w-5 h-5"
                strokeWidth={mobileTab === 'sheet' ? 2.25 : 1.75}
              />
              <span className="text-[11px] font-semibold leading-none">
                Sheet
              </span>
            </button>
          </div>
        </nav>
      )}

      <ConfirmModal
        dialog={confirmDialog}
        onClose={() => setConfirmDialog(null)}
      />
    </div>
  );
}

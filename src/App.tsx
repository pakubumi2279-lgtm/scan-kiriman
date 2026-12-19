import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Camera, ClipboardList, FileSpreadsheet } from 'lucide-react';
import {
  ConfirmDialogState,
  CourierRule,
  MobileTab,
  ScanFeedback,
  ScanRecord,
} from './types';
import {
  addScriptRow,
  deleteScriptRow,
  listScriptRows,
  ScriptConnectionInfo,
  updateScriptEkspedisi,
} from './lib/appsScript';
import { detectEkspedisi } from './lib/courier';
import {
  formatDisplayDate,
  getNowTimeLabel,
  getTodayIso,
  playToneFeedback,
  unlockAudio,
} from './lib/dateAndAudio';
import { ScriptSetup } from './components/ScriptSetup';
import { BarcodeScanner } from './components/BarcodeScanner';
import { ScanHistory } from './components/ScanHistory';
import { ConfirmModal } from './components/ConfirmModal';

const STORAGE_CONNECTION_KEY = 'scan_resi_apps_script_v1';
const STORAGE_SOUND_KEY = 'scan_resi_sound_enabled_v1';

function readStoredConnection(): ScriptConnectionInfo | null {
  try {
    const raw = localStorage.getItem(STORAGE_CONNECTION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ScriptConnectionInfo;
    if (parsed?.scriptUrl) {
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
  const [connection, setConnection] = useState<ScriptConnectionInfo | null>(() =>
    readStoredConnection()
  );
  const [records, setRecords] = useState<ScanRecord[]>([]);
  const [courierRules, setCourierRules] = useState<CourierRule[]>([]);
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

  const loadRows = useCallback(async (info: ScriptConnectionInfo) => {
    setIsLoadingRows(true);
    setLoadError(null);
    try {
      const result = await listScriptRows(info.scriptUrl);
      const enriched = result.records.map((r) => ({
        ...r,
        ekspedisi:
          (r.ekspedisi || '').trim() ||
          detectEkspedisi(r.resi, result.courierRules),
      }));
      setRecords(enriched);
      setCourierRules(result.courierRules);
      if (
        result.spreadsheetTitle !== info.spreadsheetTitle ||
        result.sheetTitle !== info.sheetTitle
      ) {
        const updated: ScriptConnectionInfo = {
          scriptUrl: info.scriptUrl,
          spreadsheetTitle: result.spreadsheetTitle,
          sheetTitle: result.sheetTitle,
        };
        setConnection(updated);
        try {
          localStorage.setItem(STORAGE_CONNECTION_KEY, JSON.stringify(updated));
        } catch {
          // Ignore storage error
        }
      }
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Gagal memuat data dari Google Sheets.'
      );
    } finally {
      setIsLoadingRows(false);
    }
  }, []);

  // Automatically fetch live rows when app opens with a saved link
  useEffect(() => {
    if (connection) {
      void loadRows(connection);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection?.scriptUrl, loadRows]);

  const handleConnected = (
    info: ScriptConnectionInfo,
    initialRecords: ScanRecord[],
    initialRules: CourierRule[]
  ) => {
    const enriched = initialRecords.map((r) => ({
      ...r,
      ekspedisi:
        (r.ekspedisi || '').trim() || detectEkspedisi(r.resi, initialRules),
    }));
    setConnection(info);
    setRecords(enriched);
    setCourierRules(initialRules);
    setLoadError(null);
    setLastFeedback(null);
    try {
      localStorage.setItem(STORAGE_CONNECTION_KEY, JSON.stringify(info));
    } catch {
      // Ignore storage error
    }
    setDesktopSection('workspace');
    setMobileTab('scan');
  };

  const handleDisconnect = () => {
    setConnection(null);
    setRecords([]);
    setCourierRules([]);
    setLoadError(null);
    setLastFeedback(null);
    try {
      localStorage.removeItem(STORAGE_CONNECTION_KEY);
    } catch {
      // Ignore
    }
  };

  const handleToggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      if (next) {
        unlockAudio();
        playToneFeedback('saved', true);
      }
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
      if (!connection) return;
      const cleanResi = rawCode.trim();
      if (!cleanResi) return;

      const normalizedKey = cleanResi.toUpperCase();
      const timeLabel = getNowTimeLabel();
      const formatTag =
        formatLabel && formatLabel !== 'MANUAL' ? ` · ${formatLabel}` : '';

      if (inFlightCodesRef.current.has(normalizedKey)) {
        return;
      }

      // Fast client-side duplicate check (server Apps Script also double-checks with LockService!)
      const existing = recordsRef.current.find(
        (r) => r.resi.trim().toUpperCase() === normalizedKey
      );
      if (existing) {
        const existingEkspedisi = existing.ekspedisi
          ? ` · ${existing.ekspedisi}`
          : '';
        playToneFeedback('duplicate', soundEnabled);
        setLastFeedback({
          id: Date.now(),
          kind: 'duplicate',
          resi: existing.resi,
          message: 'Resi sudah pernah discan!',
          detail: `Tercatat ${formatDisplayDate(existing.dateIso)} · Baris ${existing.rowNumber}${existingEkspedisi}`,
          timestamp: timeLabel,
        });
        return;
      }

      const scanDate = getTodayIso();
      const scanDateDmy = formatDisplayDate(scanDate);
      const detectedEkspedisi = detectEkspedisi(cleanResi, courierRules);
      const ekspedisiTag = detectedEkspedisi ? ` · ${detectedEkspedisi}` : '';
      inFlightCodesRef.current.add(normalizedKey);
      // Instant barcode-gun feedback: sharp "TIT!" beep + immediate green flash on camera
      playToneFeedback('saved', soundEnabled);
      setLastFeedback({
        id: Date.now(),
        kind: 'saving',
        resi: cleanResi,
        message: 'SUKSES terbaca · menyimpan ke Sheets...',
        detail: `${scanDateDmy}${ekspedisiTag}${formatTag}`,
        timestamp: timeLabel,
      });

      try {
        const result = await addScriptRow(
          connection.scriptUrl,
          scanDateDmy,
          cleanResi,
          detectedEkspedisi
        );

        if (result.status === 'duplicate') {
          // Ensure local list includes the server record
          setRecords((prev) => {
            const has = prev.some(
              (item) =>
                item.resi.trim().toUpperCase() ===
                result.existing.resi.toUpperCase()
            );
            return has ? prev : [...prev, result.existing];
          });
          const existingEkspedisi = result.existing.ekspedisi
            ? ` · ${result.existing.ekspedisi}`
            : '';
          playToneFeedback('duplicate', soundEnabled);
          setLastFeedback({
            id: Date.now(),
            kind: 'duplicate',
            resi: result.existing.resi,
            message: 'Resi sudah pernah discan!',
            detail: `Tercatat ${formatDisplayDate(result.existing.dateIso)} · Baris ${result.existing.rowNumber}${existingEkspedisi}`,
            timestamp: timeLabel,
          });
          return;
        }

        const savedEkspedisi = result.record.ekspedisi || detectedEkspedisi;
        const savedEkspedisiTag = savedEkspedisi ? ` · ${savedEkspedisi}` : '';
        setRecords((prev) => [...prev, { ...result.record, ekspedisi: savedEkspedisi }]);
        setLastFeedback({
          id: Date.now(),
          kind: 'saved',
          resi: result.record.resi,
          message: 'Berhasil disimpan ke Google Sheets',
          detail: `${formatDisplayDate(result.record.dateIso)} · Baris ${result.record.rowNumber}${savedEkspedisiTag}${formatTag}`,
          timestamp: timeLabel,
        });
      } catch (err) {
        playToneFeedback('error', soundEnabled);
        setLastFeedback({
          id: Date.now(),
          kind: 'error',
          resi: cleanResi,
          message: 'Gagal menyimpan ke spreadsheet',
          detail:
            err instanceof Error
              ? err.message
              : 'Periksa koneksi internet Anda lalu coba scan ulang.',
          timestamp: timeLabel,
        });
      } finally {
        inFlightCodesRef.current.delete(normalizedKey);
      }
    },
    [connection, soundEnabled, courierRules]
  );

  const handleUpdateEkspedisi = useCallback(
    async (record: ScanRecord, nextEkspedisi: string) => {
      if (!connection) return;
      const cleanNext = nextEkspedisi.trim().toUpperCase();
      const prevEkspedisi = record.ekspedisi || '';

      setRecords((prev) =>
        prev.map((item) =>
          item.rowNumber === record.rowNumber && item.resi === record.resi
            ? { ...item, ekspedisi: cleanNext }
            : item
        )
      );

      try {
        await updateScriptEkspedisi(
          connection.scriptUrl,
          record.rowNumber,
          cleanNext
        );
      } catch (err) {
        setRecords((prev) =>
          prev.map((item) =>
            item.rowNumber === record.rowNumber && item.resi === record.resi
              ? { ...item, ekspedisi: prevEkspedisi }
              : item
          )
        );
        setLoadError(
          err instanceof Error
            ? err.message
            : 'Gagal mengubah ekspedisi di spreadsheet.'
        );
      }
    },
    [connection]
  );

  const handleRequestDelete = (record: ScanRecord) => {
    if (!connection) return;
    setConfirmDialog({
      open: true,
      title: 'Hapus resi dari Google Sheets?',
      description: `Resi "${record.resi}" (${formatDisplayDate(
        record.dateIso
      )}, baris ke-${record.rowNumber}) akan dihapus permanen dari tab "${
        connection.sheetTitle
      }".`,
      confirmLabel: 'Hapus Resi',
      tone: 'danger',
      onConfirm: async () => {
        try {
          await deleteScriptRow(connection.scriptUrl, record.rowNumber);
          await loadRows(connection);
        } catch (err) {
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

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-slate-900 flex flex-col">
      {/* Compact sticky top bar (48px mobile / 56px desktop) */}
      <header className="sticky top-0 z-30 h-12 lg:h-14 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4 lg:gap-8">
          <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            Scan Resi Sheets
          </span>

          {connection && (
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
            </nav>
          )}

          <div className="text-xs text-slate-500 whitespace-nowrap shrink-0 truncate max-w-[160px] sm:max-w-[240px]">
            {connection ? connection.spreadsheetTitle : 'Belum terhubung'}
          </div>
        </div>
      </header>

      {/* Main content */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 pt-4 sm:pt-6 pb-20 lg:pb-10">
        {!connection ? (
          <div className="py-2 sm:py-6">
            <ScriptSetup
              currentConnection={null}
              totalRows={0}
              onConnected={handleConnected}
              onDisconnect={handleDisconnect}
            />
          </div>
        ) : (
          <>
            {/* Desktop view */}
            <div className="hidden lg:block">
              {desktopSection === 'sheet' ? (
                <div className="max-w-2xl">
                  <ScriptSetup
                    currentConnection={connection}
                    totalRows={records.length}
                    rulesCount={courierRules.length}
                    onConnected={handleConnected}
                    onDisconnect={handleDisconnect}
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
                      courierRules={courierRules}
                      selectedDate={selectedDate}
                      onSelectDate={setSelectedDate}
                      isLoading={isLoadingRows}
                      loadError={loadError}
                      onRefresh={() => void loadRows(connection)}
                      onUpdateEkspedisi={handleUpdateEkspedisi}
                      onRequestDelete={handleRequestDelete}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Mobile view (Android thumb-zone tabbed layout) */}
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
                  courierRules={courierRules}
                  selectedDate={selectedDate}
                  onSelectDate={setSelectedDate}
                  isLoading={isLoadingRows}
                  loadError={loadError}
                  onRefresh={() => void loadRows(connection)}
                  onUpdateEkspedisi={handleUpdateEkspedisi}
                  onRequestDelete={handleRequestDelete}
                />
              )}

              {mobileTab === 'sheet' && (
                <ScriptSetup
                  currentConnection={connection}
                  totalRows={records.length}
                  rulesCount={courierRules.length}
                  onConnected={handleConnected}
                  onDisconnect={handleDisconnect}
                  compact
                />
              )}
            </div>
          </>
        )}
      </main>

      {/* Mobile bottom tab navigation (56px + safe area) */}
      {connection && (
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

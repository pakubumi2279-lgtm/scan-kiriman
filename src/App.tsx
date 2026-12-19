import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { Camera, ClipboardList, Layers, LogIn, ShieldCheck } from 'lucide-react';
import {
  ConfirmDialogState,
  CourierRule,
  DeleteRequest,
  MobileTab,
  ScanFeedback,
  ScanRecord,
} from './types';
import {
  addScriptRow,
  deleteScriptRow,
  ScriptConnectionInfo,
  updateScriptEkspedisi,
} from './lib/appsScript';
import {
  approveDeleteRequest,
  auth,
  createScanInFirestore,
  deleteScanInFirestore,
  isVerifiedOwner,
  OWNER_EMAIL,
  rejectDeleteRequest,
  signInOwnerWithGoogle,
  signOutAccount,
  submitDeleteRequest,
  subscribeCourierRules,
  subscribeDeleteRequests,
  subscribeScans,
  updateScanEkspedisiInFirestore,
  updateScanSheetRowInFirestore,
} from './lib/firebase';
import { detectEkspedisi } from './lib/courier';
import {
  formatDisplayDate,
  getNowTimeLabel,
  getTodayIso,
  playToneFeedback,
  unlockAudio,
} from './lib/dateAndAudio';
import { ScriptSetup } from './components/ScriptSetup';
import { CourierRulesManager } from './components/CourierRulesManager';
import { BarcodeScanner } from './components/BarcodeScanner';
import { ScanHistory } from './components/ScanHistory';
import { ConfirmModal } from './components/ConfirmModal';
import { DeleteRequestModal } from './components/DeleteRequestModal';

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
  const [authReady, setAuthReady] = useState(false);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const isOwner = useMemo(() => isVerifiedOwner(currentUser), [currentUser]);

  const [connection, setConnection] = useState<ScriptConnectionInfo | null>(() =>
    readStoredConnection()
  );
  const [records, setRecords] = useState<ScanRecord[]>([]);
  const [courierRules, setCourierRules] = useState<CourierRule[]>([]);
  const [deleteRequests, setDeleteRequests] = useState<DeleteRequest[]>([]);
  const [requestModalRecord, setRequestModalRecord] =
    useState<ScanRecord | null>(null);
  const [isLoadingRules, setIsLoadingRules] = useState(true);
  const [isLoadingScans, setIsLoadingScans] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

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

  // Refs for instant, non-blocking barcode-gun workflow
  const inFlightCodesRef = useRef<Set<string>>(new Set());
  const writeQueueRef = useRef<Promise<void>>(Promise.resolve());
  const latestScanIdRef = useRef<number>(0);
  const recordsRef = useRef<ScanRecord[]>(records);
  recordsRef.current = records;
  const courierRulesRef = useRef<CourierRule[]>(courierRules);
  courierRulesRef.current = courierRules;
  const connectionRef = useRef<ScriptConnectionInfo | null>(connection);
  connectionRef.current = connection;
  const isOwnerRef = useRef<boolean>(isOwner);
  isOwnerRef.current = isOwner;

  // Keep todayIso fresh past midnight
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

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Live subscription to app-owned courier keyword database (fast across all devices)
  useEffect(() => {
    setIsLoadingRules(true);
    const unsub = subscribeCourierRules(
      (rules) => {
        setCourierRules(rules);
        setIsLoadingRules(false);
      },
      () => {
        setIsLoadingRules(false);
      }
    );
    return unsub;
  }, [refreshTick]);

  // Live subscription to shared scan history in Firestore
  useEffect(() => {
    setIsLoadingScans(true);
    setLoadError(null);
    const unsub = subscribeScans(
      (rows) => {
        setRecords(rows);
        setIsLoadingScans(false);
      },
      () => {
        setIsLoadingScans(false);
        setLoadError('Gagal memuat riwayat scan dari database aplikasi.');
      }
    );
    return unsub;
  }, [refreshTick]);

  // Live subscription to employee delete-approval requests
  useEffect(() => {
    const unsub = subscribeDeleteRequests(
      (list) => setDeleteRequests(list),
      () => {}
    );
    return unsub;
  }, [refreshTick]);

  const enrichedRecords = useMemo(
    () =>
      records.map((r) => ({
        ...r,
        ekspedisi:
          (r.ekspedisi || '').trim() || detectEkspedisi(r.resi, courierRules),
      })),
    [records, courierRules]
  );

  const handleSignIn = useCallback(async () => {
    await signInOwnerWithGoogle();
  }, []);

  const handleSignOut = useCallback(async () => {
    await signOutAccount();
  }, []);

  const handleConnectedSheet = (info: ScriptConnectionInfo) => {
    setConnection(info);
    try {
      localStorage.setItem(STORAGE_CONNECTION_KEY, JSON.stringify(info));
    } catch {
      // Ignore storage error
    }
  };

  const handleDisconnectSheet = () => {
    setConnection(null);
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
      const cleanResi = rawCode.trim();
      if (!cleanResi) return;

      const normalizedKey = cleanResi.toUpperCase();
      const timeLabel = getNowTimeLabel();
      const formatTag =
        formatLabel && formatLabel !== 'MANUAL' ? ` · ${formatLabel}` : '';

      if (inFlightCodesRef.current.has(normalizedKey)) {
        return;
      }

      // Fast local duplicate check against live Firestore mirror
      const existing = recordsRef.current.find(
        (r) => r.resi.trim().toUpperCase() === normalizedKey
      );
      if (existing) {
        const exp =
          (existing.ekspedisi || '').trim() ||
          detectEkspedisi(existing.resi, courierRulesRef.current);
        const expTag = exp ? ` · ${exp}` : '';
        playToneFeedback('duplicate', soundEnabled);
        setLastFeedback({
          id: Date.now(),
          kind: 'duplicate',
          resi: existing.resi,
          message: 'Resi sudah pernah discan!',
          detail: `Tercatat ${formatDisplayDate(existing.dateIso)}${expTag}`,
          timestamp: timeLabel,
        });
        return;
      }

      const scanDate = getTodayIso();
      const scanDateDmy = formatDisplayDate(scanDate);
      const detectedEkspedisi = detectEkspedisi(
        cleanResi,
        courierRulesRef.current
      );
      const ekspedisiTag = detectedEkspedisi ? ` · ${detectedEkspedisi}` : '';
      const scanId = Date.now() + Math.floor(Math.random() * 1000);
      latestScanIdRef.current = scanId;

      inFlightCodesRef.current.add(normalizedKey);

      // Instant barcode-gun feedback: loud "TIT!" + green flash (does NOT wait for network!)
      playToneFeedback('saved', soundEnabled);
      setLastFeedback({
        id: scanId,
        kind: 'saving',
        resi: cleanResi,
        message: 'SUKSES terbaca · menyimpan...',
        detail: `${scanDateDmy}${ekspedisiTag}${formatTag}`,
        timestamp: timeLabel,
      });

      const activeConnection = connectionRef.current;
      // FIFO background write to Firestore (and optional Google Sheets mirror)
      writeQueueRef.current = writeQueueRef.current
        .then(async () => {
          try {
            const fsResult = await createScanInFirestore({
              resi: cleanResi,
              dateIso: scanDate,
              rawDate: scanDateDmy,
              ekspedisi: detectedEkspedisi,
            });

            if (fsResult.status === 'duplicate') {
              const expTag = fsResult.existing.ekspedisi
                ? ` · ${fsResult.existing.ekspedisi}`
                : '';
              playToneFeedback('duplicate', soundEnabled);
              setLastFeedback({
                id: Date.now(),
                kind: 'duplicate',
                resi: fsResult.existing.resi,
                message: 'Resi sudah pernah discan!',
                detail: `Tercatat ${formatDisplayDate(fsResult.existing.dateIso)}${expTag}`,
                timestamp: timeLabel,
              });
              return;
            }

            if (latestScanIdRef.current === scanId) {
              setLastFeedback({
                id: Date.now(),
                kind: 'saved',
                resi: cleanResi,
                message: 'Berhasil disimpan ke database aplikasi',
                detail: `${scanDateDmy}${ekspedisiTag}${formatTag}`,
                timestamp: timeLabel,
              });
            }

            // Optional background sync to connected Google Sheets /exec URL
            if (activeConnection) {
              try {
                const sheetRes = await addScriptRow(
                  activeConnection.scriptUrl,
                  scanDateDmy,
                  cleanResi,
                  detectedEkspedisi
                );
                if (
                  sheetRes.status === 'saved' &&
                  sheetRes.record.rowNumber > 0 &&
                  isOwnerRef.current
                ) {
                  await updateScanSheetRowInFirestore(
                    fsResult.docId,
                    sheetRes.record.rowNumber
                  );
                }
              } catch (sheetErr) {
                console.warn('Google Sheets mirror sync skipped:', sheetErr);
              }
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            const isDupError = /already-exists/i.test(msg);
            if (isDupError) {
              playToneFeedback('duplicate', soundEnabled);
              setLastFeedback({
                id: Date.now(),
                kind: 'duplicate',
                resi: cleanResi,
                message: 'Resi sudah pernah discan!',
                detail: `${scanDateDmy}${ekspedisiTag}`,
                timestamp: timeLabel,
              });
            } else {
              playToneFeedback('error', soundEnabled);
              setLastFeedback({
                id: Date.now(),
                kind: 'error',
                resi: cleanResi,
                message: 'Gagal menyimpan resi',
                detail: 'Periksa koneksi internet Anda lalu scan ulang.',
                timestamp: timeLabel,
              });
            }
          } finally {
            inFlightCodesRef.current.delete(normalizedKey);
          }
        })
        .catch(() => {
          inFlightCodesRef.current.delete(normalizedKey);
        });
    },
    [soundEnabled]
  );

  const handleUpdateEkspedisi = useCallback(
    async (record: ScanRecord, nextEkspedisi: string) => {
      if (!isOwner || !record.docId) return;
      const cleanNext = nextEkspedisi.trim().toUpperCase();
      try {
        await updateScanEkspedisiInFirestore(record.docId, cleanNext);
        if (connection && record.sheetRowNumber && record.sheetRowNumber > 0) {
          void updateScriptEkspedisi(
            connection.scriptUrl,
            record.sheetRowNumber,
            cleanNext
          ).catch(() => {});
        }
      } catch {
        setLoadError(
          `Gagal mengubah ekspedisi. Pastikan Anda masuk sebagai pemilik (${OWNER_EMAIL}).`
        );
      }
    },
    [connection, isOwner]
  );

  const handleRequestDelete = useCallback(
    (record: ScanRecord) => {
      if (!isOwner || !record.docId) return;
      setConfirmDialog({
        open: true,
        title: 'Hapus data scan?',
        description: `Resi "${record.resi}" (${formatDisplayDate(
          record.dateIso
        )}${record.ekspedisi ? ` · ${record.ekspedisi}` : ''}) akan dihapus permanen oleh pemilik (${OWNER_EMAIL}).`,
        confirmLabel: 'Hapus Data',
        tone: 'danger',
        onConfirm: async () => {
          try {
            await deleteScanInFirestore(record.docId!);
            if (
              connection &&
              record.sheetRowNumber &&
              record.sheetRowNumber > 0
            ) {
              void deleteScriptRow(
                connection.scriptUrl,
                record.sheetRowNumber
              ).catch(() => {});
            }
          } catch {
            setLoadError(
              `Gagal menghapus data. Hanya pemilik (${OWNER_EMAIL}) yang dapat menghapus data scan.`
            );
          }
        },
      });
    },
    [connection, isOwner]
  );

  const handleSubmitDeleteRequest = useCallback(
    async (record: ScanRecord, reason: string) => {
      try {
        await submitDeleteRequest(record, reason);
      } catch {
        setLoadError('Gagal mengirim permintaan hapus. Coba beberapa saat lagi.');
      }
    },
    []
  );

  const handleApproveDelete = useCallback(
    async (request: DeleteRequest) => {
      if (!isOwner) return;
      try {
        const targetRecord = recordsRef.current.find(
          (r) => r.docId === request.scanId
        );
        await approveDeleteRequest(request.scanId);
        if (
          connection &&
          targetRecord?.sheetRowNumber &&
          targetRecord.sheetRowNumber > 0
        ) {
          void deleteScriptRow(
            connection.scriptUrl,
            targetRecord.sheetRowNumber
          ).catch(() => {});
        }
      } catch {
        setLoadError(
          `Gagal menyetujui penghapusan. Pastikan Anda masuk sebagai pemilik (${OWNER_EMAIL}).`
        );
      }
    },
    [connection, isOwner]
  );

  const handleRejectDelete = useCallback(
    async (request: DeleteRequest) => {
      if (!isOwner) return;
      try {
        await rejectDeleteRequest(request.scanId);
      } catch {
        setLoadError(
          `Gagal menolak permintaan hapus. Pastikan Anda masuk sebagai pemilik (${OWNER_EMAIL}).`
        );
      }
    },
    [isOwner]
  );

  const todayCount = useMemo(
    () => enrichedRecords.filter((r) => r.dateIso === todayIso).length,
    [enrichedRecords, todayIso]
  );

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-slate-900 flex flex-col">
      {/* Compact sticky top bar */}
      <header className="sticky top-0 z-30 h-12 lg:h-14 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4 lg:gap-8">
          <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            Scan Resi Sheets
          </span>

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
              Scan &amp; Riwayat
              {isOwner && deleteRequests.length > 0 && (
                <span className="ml-1.5 text-amber-700 font-bold tabular-nums">
                  ({deleteRequests.length})
                </span>
              )}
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
              Ekspedisi &amp; Sheet
            </button>
          </nav>

          {authReady && (
            <button
              type="button"
              onClick={() => {
                if (isOwner) {
                  setDesktopSection('sheet');
                  setMobileTab('sheet');
                } else {
                  void handleSignIn().catch(() => {
                    setDesktopSection('sheet');
                    setMobileTab('sheet');
                  });
                }
              }}
              className={`min-h-[34px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                isOwner
                  ? 'text-teal-800 bg-teal-50'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              {isOwner ? (
                <>
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Pemilik</span>
                </>
              ) : (
                <>
                  <LogIn className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Masuk Pemilik</span>
                </>
              )}
            </button>
          )}
        </div>
      </header>

      {/* Main content */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 pt-4 sm:pt-6 pb-20 lg:pb-10">
        {/* Desktop view */}
        <div className="hidden lg:block">
          {desktopSection === 'sheet' ? (
            <div className="max-w-2xl space-y-5">
              <CourierRulesManager
                rules={courierRules}
                isLoading={isLoadingRules}
                isOwner={isOwner}
                userEmail={currentUser?.email || null}
                authReady={authReady}
                onSignIn={handleSignIn}
                onSignOut={handleSignOut}
              />
              <ScriptSetup
                currentConnection={connection}
                totalRows={enrichedRecords.length}
                onConnected={handleConnectedSheet}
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
                  totalCount={enrichedRecords.length}
                  soundEnabled={soundEnabled}
                  onToggleSound={handleToggleSound}
                  onResiDetected={handleResiDetected}
                  lastFeedback={lastFeedback}
                  onDismissFeedback={() => setLastFeedback(null)}
                  isActiveView={desktopSection === 'workspace'}
                  isSyncingRows={isLoadingScans}
                />
              </div>
              <div className="col-span-7">
                <ScanHistory
                  records={enrichedRecords}
                  courierRules={courierRules}
                  deleteRequests={deleteRequests}
                  isOwner={isOwner}
                  selectedDate={selectedDate}
                  onSelectDate={setSelectedDate}
                  isLoading={isLoadingScans}
                  loadError={loadError}
                  onRefresh={() => setRefreshTick((n) => n + 1)}
                  onUpdateEkspedisi={handleUpdateEkspedisi}
                  onRequestDelete={handleRequestDelete}
                  onRequestEmployeeDelete={(record) =>
                    setRequestModalRecord(record)
                  }
                  onApproveDelete={handleApproveDelete}
                  onRejectDelete={handleRejectDelete}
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
              totalCount={enrichedRecords.length}
              soundEnabled={soundEnabled}
              onToggleSound={handleToggleSound}
              onResiDetected={handleResiDetected}
              lastFeedback={lastFeedback}
              onDismissFeedback={() => setLastFeedback(null)}
              isActiveView={mobileTab === 'scan'}
              isSyncingRows={isLoadingScans}
            />
          )}

          {mobileTab === 'riwayat' && (
            <ScanHistory
              records={enrichedRecords}
              courierRules={courierRules}
              deleteRequests={deleteRequests}
              isOwner={isOwner}
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
              isLoading={isLoadingScans}
              loadError={loadError}
              onRefresh={() => setRefreshTick((n) => n + 1)}
              onUpdateEkspedisi={handleUpdateEkspedisi}
              onRequestDelete={handleRequestDelete}
              onRequestEmployeeDelete={(record) =>
                setRequestModalRecord(record)
              }
              onApproveDelete={handleApproveDelete}
              onRejectDelete={handleRejectDelete}
            />
          )}

          {mobileTab === 'sheet' && (
            <div className="space-y-4">
              <CourierRulesManager
                rules={courierRules}
                isLoading={isLoadingRules}
                isOwner={isOwner}
                userEmail={currentUser?.email || null}
                authReady={authReady}
                onSignIn={handleSignIn}
                onSignOut={handleSignOut}
              />
              <ScriptSetup
                currentConnection={connection}
                totalRows={enrichedRecords.length}
                onConnected={handleConnectedSheet}
                onDisconnect={handleDisconnectSheet}
                compact
              />
            </div>
          )}
        </div>
      </main>

      {/* Mobile bottom tab navigation (56px + safe area) */}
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
            <span className="text-[11px] font-semibold leading-none">Scan</span>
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
            <span className="text-[11px] font-semibold leading-none tabular-nums">
              Riwayat
              {isOwner && deleteRequests.length > 0
                ? ` (${deleteRequests.length})`
                : ''}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setMobileTab('sheet')}
            className={`flex flex-col items-center justify-center gap-0.5 transition-colors ${
              mobileTab === 'sheet' ? 'text-teal-700' : 'text-slate-500'
            }`}
          >
            <Layers
              className="w-5 h-5"
              strokeWidth={mobileTab === 'sheet' ? 2.25 : 1.75}
            />
            <span className="text-[11px] font-semibold leading-none">
              Ekspedisi
            </span>
          </button>
        </div>
      </nav>

      <ConfirmModal
        dialog={confirmDialog}
        onClose={() => setConfirmDialog(null)}
      />

      <DeleteRequestModal
        record={requestModalRecord}
        onClose={() => setRequestModalRecord(null)}
        onSubmit={handleSubmitDeleteRequest}
      />
    </div>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { Camera, ClipboardList, Layers, LogIn, Palette, ShieldCheck } from 'lucide-react';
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
  deleteManyScriptRows,
  deleteScriptRow,
  listScriptRows,
  ScriptConnectionInfo,
  ScriptListResponse,
  updateScriptEkspedisi,
} from './lib/appsScript';
import {
  approveDeleteRequest,
  auth,
  backfillScanSheetRowsInFirestore,
  createScanInFirestore,
  deleteScanInFirestore,
  deleteScansBatchInFirestore,
  isOwnerEmailUnverified,
  isVerifiedOwner,
  OWNER_EMAIL,
  rejectDeleteRequest,
  rejectDeleteRequestsBatch,
  reloadOwnerVerificationStatus,
  sendOwnerVerificationEmail,
  signInOwnerWithEmailPassword,
  signInOwnerWithGoogle,
  signOutAccount,
  submitDeleteRequest,
  submitDeleteRequestsBatch,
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
import { PWAInstallButton } from './components/PWAInstallButton';
import { ThemeModal } from './components/ThemeModal';
import {
  applyThemeToDocument,
  loadThemeSettings,
  saveThemeSettings,
  ThemeSettings,
} from './lib/theme';

const STORAGE_CONNECTION_KEY = 'scan_resi_apps_script_v1';
const STORAGE_SOUND_KEY = 'scan_resi_sound_enabled_v1';
const STORAGE_KNOWN_SHEET_PREFIX = 'scan_resi_known_sheet_v1_';
const MAX_KNOWN_SHEET_RESIS = 5000;
const FRESH_SCAN_GRACE_MS = 60_000;
const SHEET_POLL_INTERVAL_MS = 25_000;
const AUTO_SYNC_MIN_GAP_MS = 5_000;

function hashScriptUrl(url: string): string {
  let hash = 5381;
  const clean = url.trim();
  for (let i = 0; i < clean.length; i++) {
    hash = ((hash << 5) + hash + clean.charCodeAt(i)) >>> 0;
  }
  return hash.toString(36);
}

function readKnownSheetResis(scriptUrl: string): Set<string> {
  try {
    const raw = localStorage.getItem(
      `${STORAGE_KNOWN_SHEET_PREFIX}${hashScriptUrl(scriptUrl)}`
    );
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return new Set();
    return new Set(
      arr
        .map((v) => String(v || '').trim().toUpperCase())
        .filter((v) => v.length > 0)
    );
  } catch {
    return new Set();
  }
}

function writeKnownSheetResis(scriptUrl: string, resis: Set<string>): void {
  try {
    const list = Array.from(resis);
    const trimmed =
      list.length > MAX_KNOWN_SHEET_RESIS
        ? list.slice(list.length - MAX_KNOWN_SHEET_RESIS)
        : list;
    localStorage.setItem(
      `${STORAGE_KNOWN_SHEET_PREFIX}${hashScriptUrl(scriptUrl)}`,
      JSON.stringify(trimmed)
    );
  } catch {
    // Ignore quota errors
  }
}

function addKnownSheetResi(scriptUrl: string, rawResi: string): void {
  const key = rawResi.trim().toUpperCase();
  if (!key) return;
  const current = readKnownSheetResis(scriptUrl);
  if (!current.has(key)) {
    current.add(key);
    writeKnownSheetResis(scriptUrl, current);
  }
}

function removeKnownSheetResi(scriptUrl: string, rawResi: string): void {
  const key = rawResi.trim().toUpperCase();
  if (!key) return;
  const current = readKnownSheetResis(scriptUrl);
  if (current.delete(key)) {
    writeKnownSheetResis(scriptUrl, current);
  }
}

function removeKnownSheetResis(scriptUrl: string, rawResis: string[]): void {
  if (rawResis.length === 0) return;
  const current = readKnownSheetResis(scriptUrl);
  let changed = false;
  for (const raw of rawResis) {
    const key = raw.trim().toUpperCase();
    if (key && current.delete(key)) {
      changed = true;
    }
  }
  if (changed) {
    writeKnownSheetResis(scriptUrl, current);
  }
}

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
  const [authTick, setAuthTick] = useState(0);
  const isOwner = useMemo(
    () => isVerifiedOwner(currentUser),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currentUser, authTick]
  );
  const isOwnerUnverified = useMemo(
    () => isOwnerEmailUnverified(currentUser),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currentUser, authTick]
  );

  const [connection, setConnection] = useState<ScriptConnectionInfo | null>(() =>
    readStoredConnection()
  );
  const [records, setRecords] = useState<ScanRecord[]>([]);
  const [courierRules, setCourierRules] = useState<CourierRule[]>([]);
  const [deleteRequests, setDeleteRequests] = useState<DeleteRequest[]>([]);
  const [requestModalRecords, setRequestModalRecords] = useState<ScanRecord[]>(
    []
  );
  const [isLoadingRules, setIsLoadingRules] = useState(true);
  const [isLoadingScans, setIsLoadingScans] = useState(true);
  const [isSyncingSheet, setIsSyncingSheet] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [theme, setTheme] = useState<ThemeSettings>(() => loadThemeSettings());
  const [isThemeModalOpen, setIsThemeModalOpen] = useState(false);
  const [themeStorageWarning, setThemeStorageWarning] = useState<string | null>(
    null
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<{
    tone: 'ok' | 'info' | 'warn';
    message: string;
  } | null>(null);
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

  // Refs for instant, non-blocking barcode-gun workflow & safe two-way sync
  const inFlightCodesRef = useRef<Set<string>>(new Set());
  const writeQueueRef = useRef<Promise<void>>(Promise.resolve());
  const latestScanIdRef = useRef<number>(0);
  const isSyncingSheetRef = useRef<boolean>(false);
  const lastSheetSyncAtRef = useRef<number>(0);
  const recordsRef = useRef<ScanRecord[]>(records);
  recordsRef.current = records;
  const courierRulesRef = useRef<CourierRule[]>(courierRules);
  courierRulesRef.current = courierRules;
  const connectionRef = useRef<ScriptConnectionInfo | null>(connection);
  connectionRef.current = connection;
  const isOwnerRef = useRef<boolean>(isOwner);
  isOwnerRef.current = isOwner;
  const bulkRequestDoneRef = useRef<(() => void) | null>(null);

  // Apply saved theme immediately and keep CSS vars & theme-color meta synced
  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  const handleThemeChange = useCallback((next: ThemeSettings) => {
    setTheme(next);
    const saved = saveThemeSettings(next);
    setThemeStorageWarning(
      saved
        ? null
        : 'Gambar terlalu besar untuk disimpan permanen di browser HP ini. Tampilan aktif sekarang, atau pilih gambar yang lebih kecil.'
    );
  }, []);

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

  const handleSignInGoogle = useCallback(async () => {
    setAuthError(null);
    const user = await signInOwnerWithGoogle();
    setCurrentUser(user);
    setAuthTick((n) => n + 1);
    if (!isVerifiedOwner(user)) {
      setDesktopSection('sheet');
      setMobileTab('sheet');
    }
  }, []);

  const handleSignInEmailPassword = useCallback(
    async (email: string, password: string) => {
      setAuthError(null);
      const user = await signInOwnerWithEmailPassword(email, password);
      setCurrentUser(user);
      setAuthTick((n) => n + 1);
    },
    []
  );

  const handleSendVerificationEmail = useCallback(async () => {
    await sendOwnerVerificationEmail();
  }, []);

  const handleReloadVerification = useCallback(async (): Promise<boolean> => {
    const refreshed = await reloadOwnerVerificationStatus();
    setCurrentUser(refreshed);
    setAuthTick((n) => n + 1);
    return isVerifiedOwner(refreshed);
  }, []);

  const handleSignOut = useCallback(async () => {
    setAuthError(null);
    await signOutAccount();
    setAuthTick((n) => n + 1);
  }, []);

  const syncWithSpreadsheet = useCallback(
    async (
      reason: 'connect' | 'manual' | 'auto',
      overrideConnection?: ScriptConnectionInfo,
      initialData?: ScriptListResponse
    ) => {
      const activeConn = overrideConnection ?? connectionRef.current;
      if (!activeConn) return;
      if (isSyncingSheetRef.current) return;

      const now = Date.now();
      if (
        reason === 'auto' &&
        now - lastSheetSyncAtRef.current < AUTO_SYNC_MIN_GAP_MS
      ) {
        return;
      }

      isSyncingSheetRef.current = true;
      lastSheetSyncAtRef.current = now;
      setIsSyncingSheet(true);

      try {
        const res = initialData ?? (await listScriptRows(activeConn.scriptUrl));

        // Keep stored scriptVersion fresh so outdated v1-v3 warning stays accurate
        if (
          res.scriptVersion !== null &&
          res.scriptVersion !== activeConn.scriptVersion
        ) {
          const updatedConn: ScriptConnectionInfo = {
            ...activeConn,
            spreadsheetTitle: res.spreadsheetTitle || activeConn.spreadsheetTitle,
            sheetTitle: res.sheetTitle || activeConn.sheetTitle,
            scriptVersion: res.scriptVersion,
          };
          setConnection(updatedConn);
          try {
            localStorage.setItem(
              STORAGE_CONNECTION_KEY,
              JSON.stringify(updatedConn)
            );
          } catch {
            // Ignore storage error
          }
        }

        const sheetRowByKey = new Map<string, number>();
        for (const r of res.records) {
          const key = r.resi.trim().toUpperCase();
          if (key) {
            sheetRowByKey.set(key, r.rowNumber);
          }
        }

        const knownSet = readKnownSheetResis(activeConn.scriptUrl);
        const rowBackfills: Array<{ docId: string; sheetRowNumber: number }> = [];
        const toDelete: ScanRecord[] = [];
        const checkTime = Date.now();

        for (const rec of recordsRef.current) {
          const key = rec.resi.trim().toUpperCase();
          if (!key) continue;

          if (sheetRowByKey.has(key)) {
            const actualRow = sheetRowByKey.get(key)!;
            knownSet.add(key);
            if (
              isOwnerRef.current &&
              rec.docId &&
              rec.sheetRowNumber !== actualRow
            ) {
              rowBackfills.push({ docId: rec.docId, sheetRowNumber: actualRow });
            }
            continue;
          }

          // Only the verified owner can commit deletions from Google Sheets -> Firestore
          if (!isOwnerRef.current) continue;
          // Protect in-flight and freshly scanned rows that may still be writing to Sheets
          if (inFlightCodesRef.current.has(key)) continue;
          if (rec.createdAtMs && checkTime - rec.createdAtMs < FRESH_SCAN_GRACE_MS) {
            continue;
          }

          const wasConfirmedInSheet =
            Boolean(rec.sheetRowNumber && rec.sheetRowNumber > 0) ||
            knownSet.has(key);
          if (wasConfirmedInSheet && rec.docId) {
            toDelete.push(rec);
          }
        }

        // Remember every row currently present in Google Sheets
        for (const key of sheetRowByKey.keys()) {
          knownSet.add(key);
        }

        // Safety guard against accidentally wiping many rows when a blank tab is read
        if (
          reason === 'auto' &&
          res.records.length === 0 &&
          toDelete.length >= 10
        ) {
          setSyncNotice({
            tone: 'warn',
            message:
              'Google Sheets tampak kosong. Hapus otomatis massal ditunda agar data aman — periksa tab utama lalu tekan Sinkronkan 2 Arah.',
          });
          writeKnownSheetResis(activeConn.scriptUrl, knownSet);
          return;
        }

        if (rowBackfills.length > 0 && isOwnerRef.current) {
          await backfillScanSheetRowsInFirestore(rowBackfills).catch(() => {});
        }

        if (toDelete.length > 0 && isOwnerRef.current) {
          await deleteScansBatchInFirestore(
            toDelete.map((r) => r.docId!)
          );
          for (const rec of toDelete) {
            knownSet.delete(rec.resi.trim().toUpperCase());
          }
          setSyncNotice({
            tone: 'info',
            message: `${toDelete.length} resi ikut dihapus dari riwayat karena sudah dihapus di Google Sheets.`,
          });
        } else if (reason === 'manual') {
          setSyncNotice({
            tone: 'ok',
            message: isOwnerRef.current
              ? `Riwayat & Google Sheets sudah sinkron (${res.records.length} baris di Sheet).`
              : `Terhubung ke Google Sheets (${res.records.length} baris). Masuk sebagai pemilik untuk sinkron hapus otomatis.`,
          });
        }

        writeKnownSheetResis(activeConn.scriptUrl, knownSet);
      } catch (err) {
        if (reason === 'manual') {
          setSyncNotice({
            tone: 'warn',
            message:
              err instanceof Error
                ? err.message
                : 'Gagal menyinkronkan dengan Google Sheets.',
          });
        }
      } finally {
        isSyncingSheetRef.current = false;
        setIsSyncingSheet(false);
      }
    },
    []
  );

  // Automatic Sheet -> Firestore deletion sync for verified owner
  useEffect(() => {
    if (!isOwner || !connection || isLoadingScans) return;

    void syncWithSpreadsheet('auto');

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void syncWithSpreadsheet('auto');
      }
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void syncWithSpreadsheet('auto');
      }
    }, SHEET_POLL_INTERVAL_MS);

    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [isOwner, connection, isLoadingScans, syncWithSpreadsheet]);

  const handleRefreshAll = useCallback(() => {
    setRefreshTick((n) => n + 1);
    if (connectionRef.current) {
      void syncWithSpreadsheet('manual');
    }
  }, [syncWithSpreadsheet]);

  const handleConnectedSheet = (
    info: ScriptConnectionInfo,
    initialData?: ScriptListResponse
  ) => {
    setConnection(info);
    try {
      localStorage.setItem(STORAGE_CONNECTION_KEY, JSON.stringify(info));
    } catch {
      // Ignore storage error
    }
    void syncWithSpreadsheet('connect', info, initialData);
  };

  const handleDisconnectSheet = () => {
    setConnection(null);
    setSyncNotice(null);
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
                addKnownSheetResi(activeConnection.scriptUrl, cleanResi);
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
        if (connection) {
          void updateScriptEkspedisi(
            connection.scriptUrl,
            record.sheetRowNumber || 0,
            cleanNext,
            record.resi
          ).catch((sheetErr) => {
            setSyncNotice({
              tone: 'warn',
              message:
                sheetErr instanceof Error
                  ? `Ekspedisi tersimpan di aplikasi, tetapi gagal diubah di Google Sheets: ${sheetErr.message}`
                  : 'Ekspedisi tersimpan di aplikasi, tetapi gagal diubah di Google Sheets.',
            });
          });
        }
      } catch {
        setLoadError(
          `Gagal mengubah ekspedisi. Pastikan Anda masuk sebagai pemilik (${OWNER_EMAIL}).`
        );
      }
    },
    [connection, isOwner]
  );

  const deleteFromSheetAndNotify = useCallback(
    async (resi: string, rowNumber?: number) => {
      const activeConn = connectionRef.current;
      if (!activeConn) return;
      try {
        await deleteScriptRow(activeConn.scriptUrl, rowNumber || 0, resi);
        removeKnownSheetResi(activeConn.scriptUrl, resi);
        setSyncNotice({
          tone: 'info',
          message: `Resi "${resi}" dihapus dari riwayat & Google Sheets.`,
        });
      } catch (sheetErr) {
        const detail =
          sheetErr instanceof Error ? sheetErr.message : String(sheetErr);
        setSyncNotice({
          tone: 'warn',
          message: `Resi "${resi}" terhapus di aplikasi, tetapi gagal dihapus di Google Sheets (${detail}). Pastikan kode Apps Script terbaru (v4) sudah di-Deploy ulang.`,
        });
      }
    },
    []
  );

  const deleteManyFromSheetAndNotify = useCallback(
    async (items: Array<{ resi: string; rowNumber?: number }>) => {
      const activeConn = connectionRef.current;
      if (!activeConn || items.length === 0) return;
      try {
        const result = await deleteManyScriptRows(activeConn.scriptUrl, items);
        removeKnownSheetResis(
          activeConn.scriptUrl,
          items.map((i) => i.resi)
        );
        setSyncNotice({
          tone: 'info',
          message: result.usedFallback
            ? `${items.length} resi dihapus dari riwayat & Google Sheets. Perbarui Apps Script ke v5 agar hapus massal lebih cepat.`
            : `${items.length} resi dihapus dari riwayat & Google Sheets sekaligus.`,
        });
      } catch (sheetErr) {
        const detail =
          sheetErr instanceof Error ? sheetErr.message : String(sheetErr);
        setSyncNotice({
          tone: 'warn',
          message: `${items.length} resi terhapus di aplikasi, tetapi gagal dihapus di Google Sheets (${detail}). Pastikan kode Apps Script terbaru (v5) sudah di-Deploy ulang.`,
        });
      }
    },
    []
  );

  const handleRequestDelete = useCallback(
    (record: ScanRecord) => {
      if (!isOwner || !record.docId) return;
      setConfirmDialog({
        open: true,
        title: 'Hapus data scan?',
        description: `Resi "${record.resi}" (${formatDisplayDate(
          record.dateIso
        )}${record.ekspedisi ? ` · ${record.ekspedisi}` : ''}) akan dihapus permanen${
          connection ? ' dari aplikasi dan Google Sheets' : ''
        } oleh pemilik (${OWNER_EMAIL}).`,
        confirmLabel: 'Hapus Data',
        tone: 'danger',
        onConfirm: async () => {
          try {
            await deleteScanInFirestore(record.docId!);
            if (connection) {
              removeKnownSheetResi(connection.scriptUrl, record.resi);
              await deleteFromSheetAndNotify(record.resi, record.sheetRowNumber);
            }
          } catch {
            setLoadError(
              `Gagal menghapus data. Hanya pemilik (${OWNER_EMAIL}) yang dapat menghapus data scan.`
            );
          }
        },
      });
    },
    [connection, deleteFromSheetAndNotify, isOwner]
  );

  const handleRequestBulkDelete = useCallback(
    (selected: ScanRecord[], onDone: () => void) => {
      const valid = selected.filter((r) => Boolean(r.docId));
      if (!isOwner || valid.length === 0) return;
      const preview = valid
        .slice(0, 4)
        .map((r) => r.resi)
        .join(', ');
      const extra = valid.length > 4 ? `, +${valid.length - 4} lainnya` : '';
      setConfirmDialog({
        open: true,
        title: `Hapus ${valid.length} resi yang ditandai?`,
        description: `Resi (${preview}${extra}) akan dihapus permanen${
          connection ? ' dari aplikasi dan Google Sheets' : ''
        } oleh pemilik (${OWNER_EMAIL}).`,
        confirmLabel: `Hapus ${valid.length} Resi`,
        tone: 'danger',
        onConfirm: async () => {
          try {
            await deleteScansBatchInFirestore(valid.map((r) => r.docId!));
            if (connection) {
              removeKnownSheetResis(
                connection.scriptUrl,
                valid.map((r) => r.resi)
              );
              await deleteManyFromSheetAndNotify(
                valid.map((r) => ({
                  resi: r.resi,
                  rowNumber: r.sheetRowNumber,
                }))
              );
            }
            onDone();
          } catch {
            setLoadError(
              `Gagal menghapus banyak data. Hanya pemilik (${OWNER_EMAIL}) yang dapat menghapus data scan.`
            );
          }
        },
      });
    },
    [connection, deleteManyFromSheetAndNotify, isOwner]
  );

  const handleSubmitDeleteRequests = useCallback(
    async (targetRecords: ScanRecord[], reason: string) => {
      if (targetRecords.length === 0) return;
      try {
        if (targetRecords.length === 1) {
          await submitDeleteRequest(targetRecords[0], reason);
        } else {
          const sentCount = await submitDeleteRequestsBatch(
            targetRecords,
            reason
          );
          setSyncNotice({
            tone: 'info',
            message: `Permintaan hapus ${sentCount} resi terkirim. Menunggu persetujuan pemilik.`,
          });
        }
        bulkRequestDoneRef.current?.();
        bulkRequestDoneRef.current = null;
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
        if (connection) {
          removeKnownSheetResi(connection.scriptUrl, request.resi);
          await deleteFromSheetAndNotify(
            request.resi,
            targetRecord?.sheetRowNumber
          );
        }
      } catch {
        setLoadError(
          `Gagal menyetujui penghapusan. Pastikan Anda masuk sebagai pemilik (${OWNER_EMAIL}).`
        );
      }
    },
    [connection, deleteFromSheetAndNotify, isOwner]
  );

  const handleApproveBulkDelete = useCallback(
    async (requests: DeleteRequest[]) => {
      if (!isOwner || requests.length === 0) return;
      try {
        const rowByScanId = new Map<string, number | undefined>();
        for (const rec of recordsRef.current) {
          if (rec.docId) {
            rowByScanId.set(rec.docId, rec.sheetRowNumber);
          }
        }
        await deleteScansBatchInFirestore(requests.map((r) => r.scanId));
        if (connection) {
          removeKnownSheetResis(
            connection.scriptUrl,
            requests.map((r) => r.resi)
          );
          await deleteManyFromSheetAndNotify(
            requests.map((r) => ({
              resi: r.resi,
              rowNumber: rowByScanId.get(r.scanId),
            }))
          );
        }
      } catch {
        setLoadError(
          `Gagal menyetujui penghapusan massal. Pastikan Anda masuk sebagai pemilik (${OWNER_EMAIL}).`
        );
      }
    },
    [connection, deleteManyFromSheetAndNotify, isOwner]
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

  const handleRejectBulkDelete = useCallback(
    async (requests: DeleteRequest[]) => {
      if (!isOwner || requests.length === 0) return;
      try {
        await rejectDeleteRequestsBatch(requests.map((r) => r.scanId));
      } catch {
        setLoadError(
          `Gagal menolak permintaan hapus massal. Pastikan Anda masuk sebagai pemilik (${OWNER_EMAIL}).`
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
    <div className="min-h-screen relative isolate text-slate-900 flex flex-col">
      {/* Live customizable color / gradient / image background layers */}
      <div
        aria-hidden="true"
        className="fixed inset-0 z-0 overflow-hidden pointer-events-none app-bg-layer"
      >
        {theme.mode === 'image' && theme.imageDataUrl && (
          <div className="absolute inset-0 app-bg-photo" />
        )}
        <div className="absolute inset-0 app-bg-veil" />
      </div>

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

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setIsThemeModalOpen(true)}
              aria-label="Ubah warna dan background"
              title="Ubah warna & background"
              className="min-h-[34px] min-w-[34px] px-2 rounded-lg text-slate-700 hover:bg-slate-100 inline-flex items-center justify-center transition-colors shrink-0"
            >
              <Palette className="w-4 h-4" />
            </button>
            <PWAInstallButton />
            {authReady && (
              <button
                type="button"
                onClick={() => {
                  setDesktopSection('sheet');
                  setMobileTab('sheet');
                }}
                className={`min-h-[34px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                  isOwner
                    ? 'text-teal-800 bg-teal-50'
                    : isOwnerUnverified
                      ? 'text-amber-800 bg-amber-50'
                      : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                {isOwner ? (
                  <>
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Pemilik</span>
                  </>
                ) : isOwnerUnverified ? (
                  <>
                    <LogIn className="w-3.5 h-3.5" />
                    <span>Verifikasi</span>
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
        </div>
      </header>

      {/* Main content */}
      <main className="relative z-10 flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 pt-4 sm:pt-6 pb-20 lg:pb-10">
        {/* Desktop view */}
        <div className="hidden lg:block">
          {desktopSection === 'sheet' ? (
            <div className="max-w-2xl space-y-5">
              <CourierRulesManager
                rules={courierRules}
                isLoading={isLoadingRules}
                isOwner={isOwner}
                isOwnerUnverified={isOwnerUnverified}
                userEmail={currentUser?.email || null}
                authReady={authReady}
                externalAuthError={authError}
                onClearExternalAuthError={() => setAuthError(null)}
                onSignInGoogle={handleSignInGoogle}
                onSignInEmailPassword={handleSignInEmailPassword}
                onSendVerificationEmail={handleSendVerificationEmail}
                onReloadVerification={handleReloadVerification}
                onSignOut={handleSignOut}
              />
              <ScriptSetup
                currentConnection={connection}
                totalRows={enrichedRecords.length}
                isOwner={isOwner}
                isSyncingSheet={isSyncingSheet}
                syncNotice={syncNotice}
                onSyncNow={() => syncWithSpreadsheet('manual')}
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
                  isSyncingSheet={isSyncingSheet}
                  loadError={loadError}
                  syncNotice={syncNotice}
                  onDismissSyncNotice={() => setSyncNotice(null)}
                  onRefresh={handleRefreshAll}
                  onUpdateEkspedisi={handleUpdateEkspedisi}
                  onRequestDelete={handleRequestDelete}
                  onRequestBulkDelete={handleRequestBulkDelete}
                  onRequestEmployeeDelete={(record) => {
                    bulkRequestDoneRef.current = null;
                    setRequestModalRecords([record]);
                  }}
                  onRequestEmployeeBulkDelete={(selected, onDone) => {
                    bulkRequestDoneRef.current = onDone;
                    setRequestModalRecords(selected);
                  }}
                  onApproveDelete={handleApproveDelete}
                  onApproveBulkDelete={handleApproveBulkDelete}
                  onRejectDelete={handleRejectDelete}
                  onRejectBulkDelete={handleRejectBulkDelete}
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
              isSyncingSheet={isSyncingSheet}
              loadError={loadError}
              syncNotice={syncNotice}
              onDismissSyncNotice={() => setSyncNotice(null)}
              onRefresh={handleRefreshAll}
              onUpdateEkspedisi={handleUpdateEkspedisi}
              onRequestDelete={handleRequestDelete}
              onRequestBulkDelete={handleRequestBulkDelete}
              onRequestEmployeeDelete={(record) => {
                bulkRequestDoneRef.current = null;
                setRequestModalRecords([record]);
              }}
              onRequestEmployeeBulkDelete={(selected, onDone) => {
                bulkRequestDoneRef.current = onDone;
                setRequestModalRecords(selected);
              }}
              onApproveDelete={handleApproveDelete}
              onApproveBulkDelete={handleApproveBulkDelete}
              onRejectDelete={handleRejectDelete}
              onRejectBulkDelete={handleRejectBulkDelete}
            />
          )}

          {mobileTab === 'sheet' && (
            <div className="space-y-4">
              <CourierRulesManager
                rules={courierRules}
                isLoading={isLoadingRules}
                isOwner={isOwner}
                isOwnerUnverified={isOwnerUnverified}
                userEmail={currentUser?.email || null}
                authReady={authReady}
                externalAuthError={authError}
                onClearExternalAuthError={() => setAuthError(null)}
                onSignInGoogle={handleSignInGoogle}
                onSignInEmailPassword={handleSignInEmailPassword}
                onSendVerificationEmail={handleSendVerificationEmail}
                onReloadVerification={handleReloadVerification}
                onSignOut={handleSignOut}
              />
              <ScriptSetup
                currentConnection={connection}
                totalRows={enrichedRecords.length}
                isOwner={isOwner}
                isSyncingSheet={isSyncingSheet}
                syncNotice={syncNotice}
                onSyncNow={() => syncWithSpreadsheet('manual')}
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
        records={requestModalRecords}
        onClose={() => {
          setRequestModalRecords([]);
          bulkRequestDoneRef.current = null;
        }}
        onSubmit={handleSubmitDeleteRequests}
      />

      <ThemeModal
        open={isThemeModalOpen}
        theme={theme}
        storageWarning={themeStorageWarning}
        onChange={handleThemeChange}
        onClose={() => setIsThemeModalOpen(false)}
      />
    </div>
  );
}

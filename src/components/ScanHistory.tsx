import { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  ChevronDown,
  ChevronUp,
  CloudUpload,
  Copy,
  Check,
  CheckSquare,
  Download,
  RefreshCw,
  Search,
  Square,
  Trash2,
  AlertCircle,
  Truck,
  WifiOff,
  X,
} from 'lucide-react';
import { CourierRule, DeleteRequest, ScanRecord } from '../types';
import { getAllEkspedisiNames } from '../lib/courier';
import { OfflineScanItem } from '../lib/offlineQueue';
import {
  buildCsvDownload,
  formatDisplayDate,
  getDateChipParts,
  getTodayIso,
} from '../lib/dateAndAudio';

const UNASSIGNED_FILTER = '__BELUM__';

interface ScanHistoryProps {
  records: ScanRecord[];
  courierRules: CourierRule[];
  deleteRequests: DeleteRequest[];
  isOwner: boolean;
  selectedDate: string;
  onSelectDate: (dateIso: string) => void;
  isLoading: boolean;
  isSyncingSheet?: boolean;
  loadError: string | null;
  syncNotice?: { tone: 'ok' | 'info' | 'warn'; message: string } | null;
  onDismissSyncNotice?: () => void;
  onRefresh: () => void;
  onUpdateEkspedisi: (record: ScanRecord, nextEkspedisi: string) => Promise<void>;
  onRequestDelete: (record: ScanRecord) => void;
  onRequestBulkDelete: (records: ScanRecord[], onDone: () => void) => void;
  onRequestEmployeeDelete: (record: ScanRecord) => void;
  onRequestEmployeeBulkDelete: (records: ScanRecord[], onDone: () => void) => void;
  onApproveDelete: (request: DeleteRequest) => Promise<void>;
  onApproveBulkDelete: (requests: DeleteRequest[]) => Promise<void>;
  onRejectDelete: (request: DeleteRequest) => Promise<void>;
  onRejectBulkDelete: (requests: DeleteRequest[]) => Promise<void>;
  onDeleteLocalQueued?: (resi: string) => void;
  pendingItems?: OfflineScanItem[];
  isOnline?: boolean;
  isFlushingQueue?: boolean;
  hasSheetConnection?: boolean;
  onFlushQueue?: () => void;
  onOpenSheetSetup?: () => void;
}

export function ScanHistory({
  records,
  courierRules,
  deleteRequests,
  isOwner,
  selectedDate,
  onSelectDate,
  isLoading,
  isSyncingSheet = false,
  loadError,
  syncNotice = null,
  onDismissSyncNotice,
  onRefresh,
  onUpdateEkspedisi,
  onRequestDelete,
  onRequestBulkDelete,
  onRequestEmployeeDelete,
  onRequestEmployeeBulkDelete,
  onApproveDelete,
  onApproveBulkDelete,
  onRejectDelete,
  onRejectBulkDelete,
  onDeleteLocalQueued,
  pendingItems = [],
  isOnline = true,
  isFlushingQueue = false,
  hasSheetConnection = false,
  onFlushQueue,
  onOpenSheetSetup,
}: ScanHistoryProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchAllDates, setSearchAllDates] = useState(false);
  const [selectedEkspedisi, setSelectedEkspedisi] = useState<string>('');
  const [editingRowKey, setEditingRowKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);
  const [isSelectMode, setIsSelectMode] = useState(false);
  const [selectedDocIds, setSelectedDocIds] = useState<Set<string>>(new Set());
  const [selectedRequestIds, setSelectedRequestIds] = useState<Set<string>>(
    new Set()
  );
  const [isBulkRequestBusy, setIsBulkRequestBusy] = useState(false);
  const [isPendingExpanded, setIsPendingExpanded] = useState(true);

  const sortedPendingItems = useMemo(
    () => [...pendingItems].sort((a, b) => b.createdAtMs - a.createdAtMs),
    [pendingItems]
  );
  const pendingOfflineCount = useMemo(
    () => sortedPendingItems.filter((item) => !item.syncedToFirestore).length,
    [sortedPendingItems]
  );
  const pendingSheetOnlyCount = useMemo(
    () =>
      sortedPendingItems.filter(
        (item) => item.syncedToFirestore && !item.syncedToSheet
      ).length,
    [sortedPendingItems]
  );

  const pendingRequestIds = useMemo(
    () => new Set(deleteRequests.map((req) => req.scanId)),
    [deleteRequests]
  );

  // Drop stale selections whenever records or pending requests change
  useEffect(() => {
    const validIds = new Set(
      records.map((r) => r.docId).filter((id): id is string => Boolean(id))
    );
    setSelectedDocIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id) && (isOwner || !pendingRequestIds.has(id))) {
          next.add(id);
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [records, pendingRequestIds, isOwner]);

  useEffect(() => {
    setSelectedRequestIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (pendingRequestIds.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [pendingRequestIds]);

  const todayIso = getTodayIso();

  // Compute unique dates sorted newest first with counts
  const dateSummaries = useMemo(() => {
    const map = new Map<string, number>();
    map.set(todayIso, 0);
    for (const r of records) {
      const key = r.dateIso || 'tanpa-tanggal';
      map.set(key, (map.get(key) || 0) + 1);
    }
    return Array.from(map.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([iso, count]) => ({ iso, count }));
  }, [records, todayIso]);

  const dateScopedRecords = useMemo(
    () =>
      searchAllDates
        ? records
        : records.filter((r) => !selectedDate || r.dateIso === selectedDate),
    [records, selectedDate, searchAllDates]
  );

  const ekspedisiSummary = useMemo(() => {
    const counts = new Map<string, number>();
    let blankCount = 0;
    for (const r of dateScopedRecords) {
      const label = (r.ekspedisi || '').trim().toUpperCase();
      if (!label) {
        blankCount += 1;
        continue;
      }
      counts.set(label, (counts.get(label) || 0) + 1);
    }
    return {
      list: Array.from(counts.entries()).sort((a, b) => b[1] - a[1]),
      blankCount,
    };
  }, [dateScopedRecords]);

  const allEkspedisiChoices = useMemo(
    () =>
      getAllEkspedisiNames(
        courierRules,
        records.map((r) => r.ekspedisi || '')
      ),
    [courierRules, records]
  );

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return dateScopedRecords
      .filter((r) => {
        const exp = (r.ekspedisi || '').trim().toUpperCase();
        if (selectedEkspedisi === UNASSIGNED_FILTER) {
          if (exp) return false;
        } else if (selectedEkspedisi && exp !== selectedEkspedisi) {
          return false;
        }
        if (q) {
          const matchesResi = r.resi.toLowerCase().includes(q);
          const matchesEkspedisi = exp.toLowerCase().includes(q);
          if (!matchesResi && !matchesEkspedisi) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => b.rowNumber - a.rowNumber);
  }, [dateScopedRecords, searchQuery, selectedEkspedisi]);

  const selectedDateCount = useMemo(
    () => records.filter((r) => r.dateIso === selectedDate).length,
    [records, selectedDate]
  );

  const selectableFilteredRecords = useMemo(
    () =>
      filteredRecords.filter((r) => {
        if (!r.docId) return false;
        if (!isOwner && pendingRequestIds.has(r.docId)) return false;
        return true;
      }),
    [filteredRecords, isOwner, pendingRequestIds]
  );

  const selectedRecords = useMemo(
    () =>
      records.filter((r) => r.docId && selectedDocIds.has(r.docId)),
    [records, selectedDocIds]
  );

  const allFilteredSelected =
    selectableFilteredRecords.length > 0 &&
    selectableFilteredRecords.every(
      (r) => r.docId && selectedDocIds.has(r.docId)
    );

  const toggleSelectMode = () => {
    setIsSelectMode((prev) => {
      if (prev) {
        setSelectedDocIds(new Set());
      }
      return !prev;
    });
  };

  const exitSelectMode = () => {
    setIsSelectMode(false);
    setSelectedDocIds(new Set());
  };

  const toggleRecordSelected = (record: ScanRecord) => {
    if (!record.docId) return;
    if (!isOwner && pendingRequestIds.has(record.docId)) return;
    const id = record.docId;
    setSelectedDocIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    setSelectedDocIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        for (const r of selectableFilteredRecords) {
          if (r.docId) next.delete(r.docId);
        }
      } else {
        for (const r of selectableFilteredRecords) {
          if (r.docId) next.add(r.docId);
        }
      }
      return next;
    });
  };

  const handleBulkAction = () => {
    if (selectedRecords.length === 0) return;
    if (isOwner) {
      onRequestBulkDelete(selectedRecords, exitSelectMode);
    } else {
      onRequestEmployeeBulkDelete(selectedRecords, exitSelectMode);
    }
  };

  const toggleRequestSelected = (scanId: string) => {
    setSelectedRequestIds((prev) => {
      const next = new Set(prev);
      if (next.has(scanId)) {
        next.delete(scanId);
      } else {
        next.add(scanId);
      }
      return next;
    });
  };

  const allRequestsSelected =
    deleteRequests.length > 0 &&
    deleteRequests.every((req) => selectedRequestIds.has(req.scanId));

  const toggleSelectAllRequests = () => {
    if (allRequestsSelected) {
      setSelectedRequestIds(new Set());
    } else {
      setSelectedRequestIds(new Set(deleteRequests.map((r) => r.scanId)));
    }
  };

  const selectedRequestList = useMemo(
    () => deleteRequests.filter((r) => selectedRequestIds.has(r.scanId)),
    [deleteRequests, selectedRequestIds]
  );

  const handleCopy = async (resi: string, key: string) => {
    try {
      await navigator.clipboard.writeText(resi);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1500);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  };

  const handleExportCsv = () => {
    const dateSuffix = searchAllDates ? 'semua' : selectedDate || 'hasil';
    const expSuffix =
      selectedEkspedisi === UNASSIGNED_FILTER
        ? '-tanpa-ekspedisi'
        : selectedEkspedisi
          ? `-${selectedEkspedisi.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
          : '';
    buildCsvDownload(filteredRecords, `scan-resi-${dateSuffix}${expSuffix}.csv`);
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl flex flex-col min-h-[420px]">
      {/* Header row */}
      <div className="p-4 sm:p-5 border-b border-slate-100 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Cek hasil scan per tanggal
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {searchAllDates || selectedEkspedisi
                ? `Menampilkan ${filteredRecords.length} dari ${dateScopedRecords.length} resi`
                : `${formatDisplayDate(selectedDate)} · ${selectedDateCount} resi tersimpan`}
              {sortedPendingItems.length > 0 && (
                <span className="font-semibold text-amber-700">
                  {' '}
                  · {sortedPendingItems.length} pending
                </span>
              )}
            </p>
            {(ekspedisiSummary.list.length > 0 || ekspedisiSummary.blankCount > 0) && (
              <p className="text-xs mt-0.5 tabular-nums flex flex-wrap items-center gap-x-1">
                {ekspedisiSummary.list.map(([name, count], idx) => {
                  const isActive = selectedEkspedisi === name;
                  return (
                    <span key={name} className="inline-flex items-center">
                      {idx > 0 && (
                        <span className="text-slate-400 mr-1" aria-hidden="true">
                          ·
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedEkspedisi((prev) =>
                            prev === name ? '' : name
                          )
                        }
                        className={`transition-colors ${
                          isActive
                            ? 'font-bold text-teal-800 underline underline-offset-4'
                            : 'font-medium text-teal-800 hover:underline underline-offset-4'
                        }`}
                      >
                        {name}: {count}
                      </button>
                    </span>
                  );
                })}
                {ekspedisiSummary.blankCount > 0 && (
                  <span className="inline-flex items-center">
                    {ekspedisiSummary.list.length > 0 && (
                      <span className="text-slate-400 mr-1" aria-hidden="true">
                        ·
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedEkspedisi((prev) =>
                          prev === UNASSIGNED_FILTER ? '' : UNASSIGNED_FILTER
                        )
                      }
                      className={`transition-colors ${
                        selectedEkspedisi === UNASSIGNED_FILTER
                          ? 'font-bold text-amber-800 underline underline-offset-4'
                          : 'font-medium text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      Lainnya: {ekspedisiSummary.blankCount}
                    </button>
                  </span>
                )}
              </p>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={toggleSelectMode}
              disabled={filteredRecords.length === 0 && !isSelectMode}
              aria-label={
                isSelectMode ? 'Keluar mode pilih banyak' : 'Pilih banyak untuk dihapus'
              }
              title={
                isSelectMode ? 'Batal pilih banyak' : 'Tandai & hapus banyak sekaligus'
              }
              className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 whitespace-nowrap ${
                isSelectMode
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <CheckSquare className="w-4 h-4" />
              <span className="hidden sm:inline">
                {isSelectMode ? 'Selesai' : 'Pilih'}
              </span>
            </button>
            <button
              type="button"
              onClick={onRefresh}
              disabled={isLoading || isSyncingSheet}
              aria-label="Muat ulang dan sinkronkan data"
              title="Muat ulang & sinkronkan dengan Google Sheets"
              className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 flex items-center justify-center transition-colors disabled:opacity-50"
            >
              <RefreshCw
                className={`w-4 h-4 ${isLoading || isSyncingSheet ? 'animate-spin' : ''}`}
              />
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredRecords.length === 0 && !searchAllDates}
              aria-label="Unduh CSV"
              title="Unduh CSV"
              className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              <span className="hidden sm:inline">CSV</span>
            </button>
          </div>
        </div>

        {/* Date picker + horizontal quick date scroller */}
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <div className="relative sm:col-span-4">
              <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => {
                  if (e.target.value) {
                    onSelectDate(e.target.value);
                    setSearchAllDates(false);
                  }
                }}
                aria-label="Pilih tanggal cek hasil scan"
                className="w-full h-11 pl-9 pr-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
              />
            </div>

            <div className="relative sm:col-span-4">
              <Truck className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                value={selectedEkspedisi}
                onChange={(e) => setSelectedEkspedisi(e.target.value)}
                aria-label="Filter ekspedisi"
                className="w-full h-11 pl-9 pr-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
              >
                <option value="">Semua Ekspedisi ({dateScopedRecords.length})</option>
                {ekspedisiSummary.list.map(([name, count]) => (
                  <option key={name} value={name}>
                    {name} ({count})
                  </option>
                ))}
                {allEkspedisiChoices
                  .filter(
                    (name) => !ekspedisiSummary.list.some(([k]) => k === name)
                  )
                  .map((name) => (
                    <option key={name} value={name}>
                      {name} (0)
                    </option>
                  ))}
                {ekspedisiSummary.blankCount > 0 && (
                  <option value={UNASSIGNED_FILTER}>
                    Belum ditentukan ({ekspedisiSummary.blankCount})
                  </option>
                )}
              </select>
            </div>

            <div className="relative sm:col-span-4 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nomor resi..."
                className="w-full h-11 pl-9 pr-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
              />
            </div>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            <button
              type="button"
              onClick={() => setSearchAllDates(true)}
              className={`min-h-[44px] px-3.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                searchAllDates
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200/70'
              }`}
            >
              Semua ({records.length})
            </button>

            {dateSummaries.slice(0, 14).map(({ iso, count }) => {
              const parts = getDateChipParts(iso);
              const isActive = !searchAllDates && selectedDate === iso;
              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() => {
                    setSearchAllDates(false);
                    onSelectDate(iso);
                  }}
                  className={`min-h-[44px] px-3 py-1.5 rounded-xl text-left transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                    isActive
                      ? 'bg-teal-700 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200/70'
                  }`}
                >
                  <span className="block text-[10px] leading-tight opacity-85">
                    {parts.dayLabel}
                  </span>
                  <span className="block text-xs font-semibold leading-tight mt-0.5">
                    {parts.dateNum} {parts.monthShort} · {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Dedicated pending scan history (auto-hidden when all synced) */}
      {sortedPendingItems.length > 0 && (
        <section
          aria-label="Riwayat scan pending"
          className={`mx-4 mt-4 rounded-xl border p-3.5 space-y-2.5 ${
            pendingOfflineCount > 0 || !isOnline
              ? 'border-amber-300 bg-amber-50/90'
              : 'border-sky-300 bg-sky-50/90'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <button
              type="button"
              onClick={() => setIsPendingExpanded((prev) => !prev)}
              className="flex items-start gap-2 text-left min-w-0 flex-1"
            >
              {pendingOfflineCount > 0 || !isOnline ? (
                <WifiOff className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              ) : (
                <CloudUpload className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
              )}
              <div className="min-w-0">
                <p
                  className={`text-xs font-bold tabular-nums flex items-center gap-1 ${
                    pendingOfflineCount > 0 || !isOnline
                      ? 'text-amber-950'
                      : 'text-sky-950'
                  }`}
                >
                  <span>Riwayat pending ({sortedPendingItems.length})</span>
                  {isPendingExpanded ? (
                    <ChevronUp className="w-3.5 h-3.5 opacity-70" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 opacity-70" />
                  )}
                </p>
                <p
                  className={`text-[11px] mt-0.5 leading-snug tabular-nums ${
                    pendingOfflineCount > 0 || !isOnline
                      ? 'text-amber-900'
                      : 'text-sky-900'
                  }`}
                >
                  {pendingOfflineCount > 0 && pendingSheetOnlyCount > 0
                    ? `${pendingOfflineCount} menunggu internet · ${pendingSheetOnlyCount} menunggu link/kirim Sheet`
                    : pendingOfflineCount > 0
                      ? `${pendingOfflineCount} menunggu internet — otomatis hilang & masuk database saat online`
                      : hasSheetConnection
                        ? `${pendingSheetOnlyCount} menunggu terkirim ke Google Sheets`
                        : `${pendingSheetOnlyCount} menunggu link Google Sheets dikaitkan`}
                </p>
              </div>
            </button>

            <div className="flex items-center gap-1.5 shrink-0">
              {isOnline &&
              (pendingOfflineCount > 0 ||
                (pendingSheetOnlyCount > 0 && hasSheetConnection)) &&
              onFlushQueue ? (
                <button
                  type="button"
                  disabled={isFlushingQueue}
                  onClick={onFlushQueue}
                  className="min-h-[34px] px-3 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-900 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${isFlushingQueue ? 'animate-spin' : ''}`}
                  />
                  <span>{isFlushingQueue ? 'Mengirim...' : 'Sinkronkan'}</span>
                </button>
              ) : null}
              {isOnline &&
              pendingOfflineCount === 0 &&
              pendingSheetOnlyCount > 0 &&
              !hasSheetConnection &&
              onOpenSheetSetup ? (
                <button
                  type="button"
                  onClick={onOpenSheetSetup}
                  className="min-h-[34px] px-3 rounded-lg bg-white border border-sky-300 hover:bg-sky-100/70 text-sky-950 text-xs font-semibold"
                >
                  Kaitkan Link
                </button>
              ) : null}
            </div>
          </div>

          {isPendingExpanded && (
            <ul
              className={`max-h-72 overflow-y-auto divide-y pr-1 ${
                pendingOfflineCount > 0 || !isOnline
                  ? 'divide-amber-200/80'
                  : 'divide-sky-200/80'
              }`}
            >
              {sortedPendingItems.map((item) => {
                const isOfflinePending = !item.syncedToFirestore;
                const copyKey = `pending-${item.key}`;
                const isCopied = copiedKey === copyKey;
                return (
                  <li
                    key={item.key}
                    className="py-2 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-xs font-mono font-semibold break-all ${
                          isOfflinePending ? 'text-amber-950' : 'text-sky-950'
                        }`}
                      >
                        {item.resi}
                      </p>
                      <p
                        className={`text-[11px] mt-0.5 tabular-nums flex flex-wrap items-center gap-x-1 ${
                          isOfflinePending ? 'text-amber-900' : 'text-sky-900'
                        }`}
                      >
                        <span>
                          {item.rawDate || formatDisplayDate(item.dateIso)}
                        </span>
                        {item.ekspedisi && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold">
                              {item.ekspedisi}
                            </span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="font-medium">
                          {isOfflinePending
                            ? 'Menunggu internet'
                            : hasSheetConnection
                              ? 'Menunggu kirim Sheet'
                              : 'Link belum dikaitkan'}
                        </span>
                      </p>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleCopy(item.resi, copyKey)}
                        aria-label={`Salin resi pending ${item.resi}`}
                        title="Salin resi"
                        className="min-h-[36px] min-w-[36px] rounded-lg text-slate-600 hover:bg-white/70 flex items-center justify-center transition-colors"
                      >
                        {isCopied ? (
                          <Check className="w-3.5 h-3.5 text-teal-700" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                      {isOfflinePending && onDeleteLocalQueued && (
                        <button
                          type="button"
                          onClick={() => onDeleteLocalQueued(item.resi)}
                          aria-label={`Hapus resi pending ${item.resi}`}
                          title="Hapus dari antrean HP"
                          className="min-h-[36px] min-w-[36px] rounded-lg text-slate-500 hover:text-red-700 hover:bg-red-50 flex items-center justify-center transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {/* Owner approval queue for employee delete requests */}
      {isOwner && deleteRequests.length > 0 && (
        <div className="mx-4 mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-bold text-amber-950">
              Menunggu persetujuan hapus ({deleteRequests.length})
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={toggleSelectAllRequests}
                className="min-h-[32px] px-2.5 rounded-lg border border-amber-300 bg-white hover:bg-amber-100 text-amber-950 text-[11px] font-semibold inline-flex items-center gap-1 transition-colors"
              >
                {allRequestsSelected ? (
                  <CheckSquare className="w-3.5 h-3.5 text-amber-700" />
                ) : (
                  <Square className="w-3.5 h-3.5 text-amber-600" />
                )}
                <span>{allRequestsSelected ? 'Batal semua' : 'Pilih semua'}</span>
              </button>
              {selectedRequestList.length > 0 && (
                <>
                  <button
                    type="button"
                    disabled={isBulkRequestBusy}
                    onClick={() => {
                      setIsBulkRequestBusy(true);
                      void onRejectBulkDelete(selectedRequestList).finally(
                        () => {
                          setSelectedRequestIds(new Set());
                          setIsBulkRequestBusy(false);
                        }
                      );
                    }}
                    className="min-h-[32px] px-2.5 rounded-lg border border-amber-400 bg-white hover:bg-amber-100 text-amber-950 text-[11px] font-semibold disabled:opacity-50 tabular-nums"
                  >
                    Tolak ({selectedRequestList.length})
                  </button>
                  <button
                    type="button"
                    disabled={isBulkRequestBusy}
                    onClick={() => {
                      setIsBulkRequestBusy(true);
                      void onApproveBulkDelete(selectedRequestList).finally(
                        () => {
                          setSelectedRequestIds(new Set());
                          setIsBulkRequestBusy(false);
                        }
                      );
                    }}
                    className="min-h-[32px] px-2.5 rounded-lg bg-red-700 hover:bg-red-800 text-white text-[11px] font-semibold disabled:opacity-50 whitespace-nowrap tabular-nums"
                  >
                    Setujui ({selectedRequestList.length})
                  </button>
                </>
              )}
            </div>
          </div>
          <ul className="divide-y divide-amber-200/70">
            {deleteRequests.map((req) => {
              const isBusy = busyRequestId === req.scanId || isBulkRequestBusy;
              const isChecked = selectedRequestIds.has(req.scanId);
              return (
                <li
                  key={req.scanId}
                  className={`py-2 px-1.5 -mx-1.5 rounded-lg flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 transition-colors ${
                    isChecked ? 'bg-red-50/80' : ''
                  }`}
                >
                  <div className="min-w-0 flex-1 flex items-start gap-2.5">
                    <button
                      type="button"
                      onClick={() => toggleRequestSelected(req.scanId)}
                      aria-label={`Tandai permintaan hapus ${req.resi}`}
                      className="mt-0.5 text-amber-800 shrink-0"
                    >
                      {isChecked ? (
                        <CheckSquare className="w-4 h-4 text-red-700" />
                      ) : (
                        <Square className="w-4 h-4 text-amber-600" />
                      )}
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-mono font-semibold text-amber-950 break-all">
                        {req.resi}
                      </p>
                      <p className="text-[11px] text-amber-900 mt-0.5 tabular-nums">
                        {formatDisplayDate(req.dateIso)}
                        {req.ekspedisi ? ` · ${req.ekspedisi}` : ''}
                        {req.reason ? ` · Alasan: ${req.reason}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 pl-6 sm:pl-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setBusyRequestId(req.scanId);
                        void onRejectDelete(req).finally(() =>
                          setBusyRequestId(null)
                        );
                      }}
                      className="min-h-[38px] px-3 rounded-lg border border-amber-400 bg-white hover:bg-amber-100 text-amber-950 text-xs font-semibold transition-colors disabled:opacity-50"
                    >
                      Tolak
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setBusyRequestId(req.scanId);
                        void onApproveDelete(req).finally(() =>
                          setBusyRequestId(null)
                        );
                      }}
                      className="min-h-[38px] px-3 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-semibold transition-colors disabled:opacity-50 whitespace-nowrap"
                    >
                      Setujui &amp; Hapus
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Compact two-way sync notice */}
      {syncNotice && (
        <div
          role={syncNotice.tone === 'warn' ? 'alert' : 'status'}
          className={`mx-4 mt-3 rounded-xl border px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 ${
            syncNotice.tone === 'warn'
              ? 'border-amber-300 bg-amber-50 text-amber-950'
              : syncNotice.tone === 'info'
                ? 'border-teal-200 bg-teal-50 text-teal-900'
                : 'border-slate-200 bg-slate-50 text-slate-700'
          }`}
        >
          <span className="leading-relaxed">{syncNotice.message}</span>
          {onDismissSyncNotice && (
            <button
              type="button"
              onClick={onDismissSyncNotice}
              aria-label="Tutup pemberitahuan"
              className="min-h-[28px] min-w-[28px] rounded-lg hover:bg-black/5 flex items-center justify-center shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Body */}
      <div className="flex-1 overflow-y-auto">
        {loadError && (
          <div className="p-5">
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 p-4 flex items-start gap-3"
            >
              <AlertCircle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
              <div className="space-y-2">
                <p className="text-sm text-red-900 leading-relaxed">{loadError}</p>
                <button
                  type="button"
                  onClick={onRefresh}
                  className="min-h-[40px] px-4 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-semibold transition-colors"
                >
                  Coba lagi
                </button>
              </div>
            </div>
          </div>
        )}

        {isLoading && records.length === 0 && !loadError && (
          <div className="p-5 space-y-3" aria-label="Memuat data spreadsheet">
            {[1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className="h-14 rounded-xl bg-slate-100 animate-pulse"
              />
            ))}
          </div>
        )}

        {!isLoading && !loadError && filteredRecords.length === 0 && (
          <div className="px-6 py-14 text-center space-y-1.5">
            <p className="text-sm font-semibold text-slate-800">
              {searchQuery.trim()
                ? 'Nomor resi tidak ditemukan'
                : searchAllDates
                  ? 'Belum ada data resi di spreadsheet'
                  : `Belum ada scan pada ${formatDisplayDate(selectedDate)}`}
            </p>
            <p className="text-xs text-slate-500 max-w-xs mx-auto leading-relaxed">
              {searchQuery.trim()
                ? 'Coba periksa kata kunci atau aktifkan pilihan Semua tanggal.'
                : 'Arahkan kamera ke barcode resi atau pilih tanggal lain untuk memeriksa hasil scan sebelumnya.'}
            </p>
          </div>
        )}

        {/* Compact bulk selection toolbar */}
        {isSelectMode && !loadError && filteredRecords.length > 0 && (
          <div
            className={`sticky top-0 z-10 px-4 sm:px-5 py-2.5 border-b flex flex-wrap items-center justify-between gap-2 ${
              isOwner
                ? 'bg-red-50 border-red-200'
                : 'bg-amber-50 border-amber-200'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                disabled={selectableFilteredRecords.length === 0}
                onClick={toggleSelectAllFiltered}
                className="min-h-[36px] px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 disabled:opacity-40 whitespace-nowrap"
              >
                {allFilteredSelected ? (
                  <CheckSquare
                    className={`w-4 h-4 ${isOwner ? 'text-red-700' : 'text-amber-700'}`}
                  />
                ) : (
                  <Square className="w-4 h-4 text-slate-400" />
                )}
                <span>{allFilteredSelected ? 'Batal semua' : 'Pilih semua'}</span>
              </button>
              <span className="text-xs font-semibold text-slate-800 tabular-nums">
                {selectedRecords.length} ditandai
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={exitSelectMode}
                className="min-h-[36px] px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={selectedRecords.length === 0}
                onClick={handleBulkAction}
                className={`min-h-[36px] px-3.5 rounded-lg text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:bg-slate-300 whitespace-nowrap tabular-nums ${
                  isOwner
                    ? 'bg-red-700 hover:bg-red-800'
                    : 'bg-amber-600 hover:bg-amber-700'
                }`}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>
                  {isOwner
                    ? `Hapus (${selectedRecords.length})`
                    : `Minta Izin (${selectedRecords.length})`}
                </span>
              </button>
            </div>
          </div>
        )}

        {!loadError && filteredRecords.length > 0 && (
          <ul className="divide-y divide-slate-100">
            {filteredRecords.map((record) => {
              const rowKey = `${record.pendingSync === 'offline' ? 'local' : record.rowNumber}-${record.resi}`;
              const isLocalOnly = record.pendingSync === 'offline' && !record.docId;
              const isCopied = copiedKey === rowKey;
              const isPending = Boolean(
                record.docId && pendingRequestIds.has(record.docId)
              );
              const isSelectable = Boolean(
                record.docId && !isLocalOnly && (isOwner || !isPending)
              );
              const isMarked = Boolean(
                isSelectMode && record.docId && selectedDocIds.has(record.docId)
              );

              return (
                <li
                  key={rowKey}
                  onClick={() => {
                    if (isSelectMode && isSelectable) {
                      toggleRecordSelected(record);
                    }
                  }}
                  className={`px-4 sm:px-5 py-3 flex items-center justify-between gap-3 transition-colors ${
                    isMarked
                      ? isOwner
                        ? 'bg-red-50/85 border-l-4 border-l-red-600 pl-3 sm:pl-4'
                        : 'bg-amber-50/85 border-l-4 border-l-amber-600 pl-3 sm:pl-4'
                      : isSelectMode && isSelectable
                        ? 'hover:bg-slate-50 cursor-pointer'
                        : 'hover:bg-slate-50/70'
                  }`}
                >
                  {isSelectMode && (
                    <button
                      type="button"
                      disabled={!isSelectable}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleRecordSelected(record);
                      }}
                      aria-label={
                        isMarked
                          ? `Hapus tanda resi ${record.resi}`
                          : `Tandai resi ${record.resi} untuk dihapus`
                      }
                      className="min-h-[36px] min-w-[32px] flex items-center justify-center shrink-0 disabled:opacity-35"
                    >
                      {isMarked ? (
                        <CheckSquare
                          className={`w-5 h-5 ${
                            isOwner ? 'text-red-700' : 'text-amber-700'
                          }`}
                        />
                      ) : (
                        <Square className="w-5 h-5 text-slate-400" />
                      )}
                    </button>
                  )}

                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-sm font-mono font-medium break-all ${
                        isMarked
                          ? isOwner
                            ? 'text-red-950'
                            : 'text-amber-950'
                          : 'text-slate-900'
                      }`}
                    >
                      {record.resi}
                    </p>
                    <div className="text-xs text-slate-500 mt-0.5 tabular-nums flex flex-wrap items-center gap-x-1">
                      <span>{formatDisplayDate(record.dateIso)}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {isLocalOnly
                          ? 'Lokal HP'
                          : record.sheetRowNumber
                            ? `Baris ${record.sheetRowNumber}`
                            : record.rowNumber > 0
                              ? `#${record.rowNumber}`
                              : 'Menyimpan...'}
                      </span>
                      <span aria-hidden="true">·</span>
                      {!isSelectMode && isOwner && !isLocalOnly && editingRowKey === rowKey ? (
                        <select
                          autoFocus
                          value={(record.ekspedisi || '').toUpperCase()}
                          onBlur={() => setEditingRowKey(null)}
                          onChange={(e) => {
                            const next = e.target.value;
                            setEditingRowKey(null);
                            void onUpdateEkspedisi(record, next);
                          }}
                          aria-label={`Pilih ekspedisi untuk resi ${record.resi}`}
                          className="h-7 px-2 rounded-lg border border-teal-500 bg-white text-xs font-semibold text-teal-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
                        >
                          <option value="">— Belum diisi —</option>
                          {allEkspedisiChoices.map((name) => (
                            <option key={name} value={name}>
                              {name}
                            </option>
                          ))}
                        </select>
                      ) : !isSelectMode && isOwner && !isLocalOnly ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingRowKey(rowKey);
                          }}
                          title="Ketuk untuk ubah ekspedisi"
                          className={`font-semibold hover:underline underline-offset-2 ${
                            record.ekspedisi ? 'text-teal-800' : 'text-amber-700'
                          }`}
                        >
                          {record.ekspedisi || 'Pilih ekspedisi'}
                        </button>
                      ) : (
                        <span
                          className={`font-semibold ${
                            record.ekspedisi ? 'text-teal-800' : 'text-slate-400'
                          }`}
                        >
                          {record.ekspedisi || 'Belum ditentukan'}
                        </span>
                      )}
                      {isMarked && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span
                            className={`font-bold ${
                              isOwner ? 'text-red-700' : 'text-amber-700'
                            }`}
                          >
                            Ditandai hapus
                          </span>
                        </>
                      )}
                      {isPending && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-amber-700">
                            Menunggu izin hapus
                          </span>
                        </>
                      )}
                      {record.pendingSync === 'offline' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-amber-700">
                            Tersimpan di HP (menunggu internet)
                          </span>
                        </>
                      )}
                      {record.pendingSync === 'sheet' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-sky-700">
                            Belum masuk Sheet
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {!isSelectMode && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleCopy(record.resi, rowKey)}
                        aria-label={`Salin resi ${record.resi}`}
                        title="Salin resi"
                        className="min-h-[44px] min-w-[44px] rounded-xl text-slate-500 hover:text-teal-700 hover:bg-teal-50 flex items-center justify-center transition-colors"
                      >
                        {isCopied ? (
                          <Check className="w-4 h-4 text-teal-700" />
                        ) : (
                          <Copy className="w-4 h-4" />
                        )}
                      </button>
                      {isLocalOnly ? (
                        <button
                          type="button"
                          onClick={() => onDeleteLocalQueued?.(record.resi)}
                          aria-label={`Hapus resi lokal ${record.resi}`}
                          title="Hapus dari antrean HP"
                          className="min-h-[44px] min-w-[44px] rounded-xl text-slate-400 hover:text-red-700 hover:bg-red-50 flex items-center justify-center transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      ) : isOwner ? (
                        <button
                          type="button"
                          disabled={!record.docId && record.rowNumber <= 0}
                          onClick={() => onRequestDelete(record)}
                          aria-label={`Hapus resi ${record.resi}`}
                          title="Hapus data scan"
                          className="min-h-[44px] min-w-[44px] rounded-xl text-slate-400 hover:text-red-700 hover:bg-red-50 disabled:opacity-40 flex items-center justify-center transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={!record.docId || isPending}
                          onClick={() => onRequestEmployeeDelete(record)}
                          aria-label={`Minta izin hapus resi ${record.resi}`}
                          title={
                            isPending
                              ? 'Menunggu persetujuan pemilik'
                              : 'Minta persetujuan hapus ke pemilik'
                          }
                          className="min-h-[44px] min-w-[44px] rounded-xl text-slate-400 hover:text-amber-700 hover:bg-amber-50 disabled:opacity-40 flex items-center justify-center transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

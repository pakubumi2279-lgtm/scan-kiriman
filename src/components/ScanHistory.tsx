import { useMemo, useState } from 'react';
import {
  Calendar,
  Copy,
  Check,
  Download,
  RefreshCw,
  Search,
  Trash2,
  AlertCircle,
} from 'lucide-react';
import { ScanRecord } from '../types';
import {
  buildCsvDownload,
  formatDisplayDate,
  getDateChipParts,
  getTodayIso,
} from '../lib/dateAndAudio';

interface ScanHistoryProps {
  records: ScanRecord[];
  selectedDate: string;
  onSelectDate: (dateIso: string) => void;
  isLoading: boolean;
  loadError: string | null;
  onRefresh: () => void;
  onRequestDelete: (record: ScanRecord) => void;
}

export function ScanHistory({
  records,
  selectedDate,
  onSelectDate,
  isLoading,
  loadError,
  onRefresh,
  onRequestDelete,
}: ScanHistoryProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchAllDates, setSearchAllDates] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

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

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records
      .filter((r) => {
        if (!searchAllDates && selectedDate && r.dateIso !== selectedDate) {
          return false;
        }
        if (q) {
          const matchesResi = r.resi.toLowerCase().includes(q);
          const matchesEkspedisi = (r.ekspedisi || '').toLowerCase().includes(q);
          if (!matchesResi && !matchesEkspedisi) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => b.rowNumber - a.rowNumber);
  }, [records, selectedDate, searchQuery, searchAllDates]);

  const selectedDateCount = useMemo(
    () => records.filter((r) => r.dateIso === selectedDate).length,
    [records, selectedDate]
  );

  const ekspedisiSummary = useMemo(() => {
    const base = searchAllDates
      ? records
      : records.filter((r) => r.dateIso === selectedDate);
    const counts = new Map<string, number>();
    for (const r of base) {
      const label = (r.ekspedisi || '').trim();
      if (!label) continue;
      counts.set(label, (counts.get(label) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [records, selectedDate, searchAllDates]);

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
    const targetRecords = searchAllDates ? records : filteredRecords;
    const suffix = searchAllDates ? 'semua' : selectedDate || 'hasil';
    buildCsvDownload(targetRecords, `scan-resi-${suffix}.csv`);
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
              {searchAllDates
                ? `Menampilkan ${filteredRecords.length} dari ${records.length} resi`
                : `${formatDisplayDate(selectedDate)} · ${selectedDateCount} resi tersimpan`}
            </p>
            {ekspedisiSummary.length > 0 && (
              <p className="text-xs text-teal-800 font-medium mt-0.5 tabular-nums">
                {ekspedisiSummary.map(([name, count], idx) => (
                  <span key={name}>
                    {idx > 0 && (
                      <span className="text-slate-400 font-normal" aria-hidden="true">
                        {' · '}
                      </span>
                    )}
                    {name}: {count}
                  </span>
                ))}
              </p>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onRefresh}
              disabled={isLoading}
              aria-label="Muat ulang data spreadsheet"
              title="Muat ulang dari Google Sheets"
              className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 flex items-center justify-center transition-colors disabled:opacity-50"
            >
              <RefreshCw
                className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`}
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
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
            <div className="relative sm:w-52 shrink-0">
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

            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nomor resi atau ekspedisi..."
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

        {!loadError && filteredRecords.length > 0 && (
          <ul className="divide-y divide-slate-100">
            {filteredRecords.map((record) => {
              const rowKey = `${record.rowNumber}-${record.resi}`;
              const isCopied = copiedKey === rowKey;
              return (
                <li
                  key={rowKey}
                  className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-mono font-medium text-slate-900 break-all">
                      {record.resi}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                      {formatDisplayDate(record.dateIso)}
                      <span aria-hidden="true"> · </span>
                      Baris {record.rowNumber}
                      {record.ekspedisi && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span className="font-semibold text-teal-800">
                            {record.ekspedisi}
                          </span>
                        </>
                      )}
                    </p>
                  </div>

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
                    <button
                      type="button"
                      onClick={() => onRequestDelete(record)}
                      aria-label={`Hapus resi ${record.resi}`}
                      title="Hapus dari spreadsheet"
                      className="min-h-[44px] min-w-[44px] rounded-xl text-slate-400 hover:text-red-700 hover:bg-red-50 flex items-center justify-center transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

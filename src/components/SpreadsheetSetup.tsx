import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FileSpreadsheet,
  ExternalLink,
  Plus,
  Check,
  RefreshCw,
  Link2,
  AlertCircle,
  Search,
  ChevronDown,
  ChevronUp,
  Loader2,
} from 'lucide-react';
import {
  DriveSpreadsheetFile,
  SpreadsheetConfig,
  SpreadsheetMeta,
  SheetTabInfo,
} from '../types';
import {
  createResiSpreadsheet,
  extractSpreadsheetId,
  fetchSpreadsheetMeta,
  listDriveSpreadsheets,
  SheetsAuthError,
} from '../lib/sheets';
import { formatDisplayDate, normalizeSheetDate } from '../lib/dateAndAudio';

function normalizeFileName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function isPreferredNameMatch(name: string): boolean {
  const n = normalizeFileName(name);
  return (
    n === 'scan apklikasi kiriman hp' ||
    n === 'scan aplikasi kiriman hp' ||
    n.includes('scan apklikasi') ||
    n.includes('scan aplikasi')
  );
}

function relevanceScore(name: string): number {
  const n = normalizeFileName(name);
  if (isPreferredNameMatch(name)) return 3;
  if (n.includes('resi') && (n.includes('scan') || n.includes('kiriman'))) return 2;
  if (n.includes('resi') || n.includes('kiriman') || n.includes('scan')) return 1;
  return 0;
}

interface SpreadsheetSetupProps {
  token: string;
  currentConfig: SpreadsheetConfig | null;
  hasHeader: boolean;
  isEmptySheet: boolean;
  totalRows: number;
  autoConnect?: boolean;
  onSelectConfig: (config: SpreadsheetConfig) => void;
  onInitHeader: () => void;
  onAuthExpired: () => void;
  onDisconnect: () => void;
  compact?: boolean;
}

export function SpreadsheetSetup({
  token,
  currentConfig,
  hasHeader,
  isEmptySheet,
  totalRows,
  autoConnect = false,
  onSelectConfig,
  onInitHeader,
  onAuthExpired,
  onDisconnect,
  compact = false,
}: SpreadsheetSetupProps) {
  const [driveFiles, setDriveFiles] = useState<DriveSpreadsheetFile[]>([]);
  const [isLoadingDrive, setIsLoadingDrive] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectingFileId, setSelectingFileId] = useState<string | null>(null);

  const [showManualLink, setShowManualLink] = useState(false);
  const [urlInput, setUrlInput] = useState(currentConfig?.spreadsheetUrl || '');
  const [isLoadingMeta, setIsLoadingMeta] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingMeta, setPendingMeta] = useState<SpreadsheetMeta | null>(null);
  const [isAutoConnecting, setIsAutoConnecting] = useState(false);

  const didAttemptAutoConnectRef = useRef(false);

  const connectSpreadsheetId = useCallback(
    async (id: string, isAuto = false) => {
      setErrorMsg(null);
      if (isAuto) {
        setIsAutoConnecting(true);
      } else {
        setSelectingFileId(id);
      }
      try {
        const meta = await fetchSpreadsheetMeta(token, id);
        if (!meta.sheets.length) {
          setErrorMsg('Spreadsheet ini belum memiliki tab sheet.');
          return;
        }
        if (meta.sheets.length === 1) {
          const tab = meta.sheets[0];
          onSelectConfig({
            spreadsheetId: meta.spreadsheetId,
            spreadsheetTitle: meta.title,
            spreadsheetUrl: meta.spreadsheetUrl,
            sheetId: tab.sheetId,
            sheetTitle: tab.title,
          });
          setPendingMeta(null);
        } else {
          setPendingMeta(meta);
        }
      } catch (err) {
        if (err instanceof SheetsAuthError) {
          onAuthExpired();
          return;
        }
        setErrorMsg(
          err instanceof Error ? err.message : 'Gagal membuka spreadsheet tersebut.'
        );
      } finally {
        setSelectingFileId(null);
        setIsAutoConnecting(false);
      }
    },
    [token, onSelectConfig, onAuthExpired]
  );

  const loadDriveFiles = useCallback(
    async (allowAutoSelect = false) => {
      setIsLoadingDrive(true);
      setDriveError(null);
      try {
        const files = await listDriveSpreadsheets(token);
        const sorted = [...files].sort((a, b) => {
          const diff = relevanceScore(b.name) - relevanceScore(a.name);
          if (diff !== 0) return diff;
          return (b.modifiedTime || '').localeCompare(a.modifiedTime || '');
        });
        setDriveFiles(sorted);

        // Automatically link without asking user to paste a link when a clear match exists
        if (
          allowAutoSelect &&
          !didAttemptAutoConnectRef.current &&
          sorted.length > 0
        ) {
          didAttemptAutoConnectRef.current = true;
          const exactMatch = sorted.find((f) => isPreferredNameMatch(f.name));
          const target = exactMatch || (sorted.length === 1 ? sorted[0] : null);
          if (target) {
            await connectSpreadsheetId(target.id, true);
          }
        }
      } catch (err) {
        if (err instanceof SheetsAuthError) {
          onAuthExpired();
          return;
        }
        setDriveError(
          err instanceof Error
            ? err.message
            : 'Gagal memuat daftar spreadsheet dari Google Drive.'
        );
      } finally {
        setIsLoadingDrive(false);
      }
    },
    [token, onAuthExpired, connectSpreadsheetId]
  );

  useEffect(() => {
    void loadDriveFiles(autoConnect && !currentConfig);
  }, [loadDriveFiles, autoConnect, currentConfig]);

  const filteredFiles = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return driveFiles;
    return driveFiles.filter((f) => f.name.toLowerCase().includes(q));
  }, [driveFiles, searchTerm]);

  const handleLoadUrl = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const id = extractSpreadsheetId(urlInput);
    if (!id) {
      setErrorMsg(
        'Link Google Sheets tidak valid. Tempel tautan lengkap seperti https://docs.google.com/spreadsheets/d/...'
      );
      return;
    }
    setIsLoadingMeta(true);
    try {
      await connectSpreadsheetId(id, false);
    } finally {
      setIsLoadingMeta(false);
    }
  };

  const handleConfirmTab = (tab: SheetTabInfo) => {
    if (!pendingMeta) return;
    onSelectConfig({
      spreadsheetId: pendingMeta.spreadsheetId,
      spreadsheetTitle: pendingMeta.title,
      spreadsheetUrl: pendingMeta.spreadsheetUrl,
      sheetId: tab.sheetId,
      sheetTitle: tab.title,
    });
    setPendingMeta(null);
  };

  const handleCreateNew = async () => {
    setErrorMsg(null);
    setIsCreating(true);
    try {
      const { meta, defaultTab } = await createResiSpreadsheet(
        token,
        'Scan Resi Kiriman'
      );
      onSelectConfig({
        spreadsheetId: meta.spreadsheetId,
        spreadsheetTitle: meta.title,
        spreadsheetUrl: meta.spreadsheetUrl,
        sheetId: defaultTab.sheetId,
        sheetTitle: defaultTab.title,
      });
      setUrlInput(meta.spreadsheetUrl);
      setPendingMeta(null);
    } catch (err) {
      if (err instanceof SheetsAuthError) {
        onAuthExpired();
        return;
      }
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal membuat spreadsheet baru.'
      );
    } finally {
      setIsCreating(false);
    }
  };

  if (isAutoConnecting) {
    return (
      <div className="max-w-md mx-auto py-14 px-4 text-center space-y-3">
        <Loader2 className="w-7 h-7 animate-spin text-teal-700 mx-auto" />
        <p className="text-sm font-semibold text-slate-900">
          Menghubungkan spreadsheet otomatis dari Google Drive...
        </p>
        <p className="text-xs text-slate-500">
          Tidak perlu menempel link manual.
        </p>
      </div>
    );
  }

  return (
    <div className={compact ? 'space-y-4' : 'max-w-2xl mx-auto w-full space-y-5'}>
      {!compact && (
        <div className="space-y-1.5">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Pilih Spreadsheet dari Google Drive
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Daftar spreadsheet Anda dimuat otomatis tanpa perlu menempel link. Ketuk
            file berkolom <span className="font-mono text-slate-800">TANGGAL</span>{' '}
            dan <span className="font-mono text-slate-800">RESI</span> untuk langsung
            mulai scan.
          </p>
        </div>
      )}

      {currentConfig && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                <FileSpreadsheet className="w-5 h-5" strokeWidth={1.75} />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 truncate">
                  {currentConfig.spreadsheetTitle}
                </p>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  Tab: {currentConfig.sheetTitle}
                  <span aria-hidden="true"> · </span>
                  {totalRows} resi tersimpan
                </p>
              </div>
            </div>
            <a
              href={currentConfig.spreadsheetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] px-3 inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-50 rounded-xl transition-colors whitespace-nowrap shrink-0"
            >
              <span>Buka</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>

          {!hasHeader && (
            <div className="border border-amber-200 bg-amber-50 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-amber-900 leading-relaxed">
                {isEmptySheet
                  ? 'Tab ini masih kosong. Tambahkan judul kolom TANGGAL dan RESI di baris pertama?'
                  : 'Baris pertama belum terdeteksi sebagai judul TANGGAL, RESI.'}
              </p>
              <button
                type="button"
                onClick={onInitHeader}
                className="min-h-[40px] px-3.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
              >
                Pasang Header
              </button>
            </div>
          )}

          <div className="pt-1 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onDisconnect}
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              Ganti Spreadsheet
            </button>
          </div>
        </div>
      )}

      {/* Tab picker if chosen spreadsheet has multiple tabs */}
      {pendingMeta && (
        <div className="bg-white border border-teal-200 rounded-2xl p-5 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-slate-900">
                Pilih tab pada “{pendingMeta.title}”
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                File ini memiliki beberapa tab. Pilih tab tempat menyimpan TANGGAL dan RESI.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPendingMeta(null)}
              className="min-h-[36px] px-2.5 text-xs font-semibold text-slate-500 hover:text-slate-900 whitespace-nowrap"
            >
              Batal
            </button>
          </div>
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
            {pendingMeta.sheets.map((tab) => (
              <button
                key={tab.sheetId}
                type="button"
                onClick={() => handleConfirmTab(tab)}
                className="w-full min-h-[48px] px-4 py-2.5 flex items-center justify-between text-left bg-white hover:bg-teal-50/70 transition-colors"
              >
                <span className="text-sm font-medium text-slate-900 truncate">
                  {tab.title}
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 shrink-0">
                  <Check className="w-4 h-4" />
                  <span>Pakai tab ini</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Automatic Google Drive spreadsheet picker */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Spreadsheet di Google Drive Anda
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {isLoadingDrive
                  ? 'Mencari spreadsheet...'
                  : `${driveFiles.length} file ditemukan`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadDriveFiles(false)}
              disabled={isLoadingDrive}
              aria-label="Muat ulang daftar Google Drive"
              className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 flex items-center justify-center transition-colors disabled:opacity-50"
            >
              <RefreshCw
                className={`w-4 h-4 ${isLoadingDrive ? 'animate-spin' : ''}`}
              />
            </button>
          </div>

          {driveFiles.length > 4 && (
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Cari nama spreadsheet..."
                className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
              />
            </div>
          )}
        </div>

        <div className="max-h-[340px] overflow-y-auto">
          {driveError && (
            <div className="p-4">
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-xs text-red-800 leading-relaxed flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{driveError}</span>
              </div>
            </div>
          )}

          {isLoadingDrive && driveFiles.length === 0 && !driveError && (
            <div className="p-4 space-y-2.5">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-14 rounded-xl bg-slate-100 animate-pulse"
                />
              ))}
            </div>
          )}

          {!isLoadingDrive && !driveError && filteredFiles.length === 0 && (
            <div className="px-5 py-10 text-center space-y-1.5">
              <p className="text-sm font-semibold text-slate-800">
                {searchTerm.trim()
                  ? 'Spreadsheet tidak ditemukan'
                  : 'Belum ada file Google Sheets di akun ini'}
              </p>
              <p className="text-xs text-slate-500">
                Tekan Buat Sheet Baru di bawah untuk langsung membuat file berkolom TANGGAL dan RESI.
              </p>
            </div>
          )}

          {!driveError && filteredFiles.length > 0 && (
            <ul className="divide-y divide-slate-100">
              {filteredFiles.map((file) => {
                const isCurrent = currentConfig?.spreadsheetId === file.id;
                const isBusy = selectingFileId === file.id;
                const formattedMod = file.modifiedTime
                  ? formatDisplayDate(normalizeSheetDate(file.modifiedTime))
                  : '';
                return (
                  <li key={file.id}>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void connectSpreadsheetId(file.id, false)}
                      className={`w-full min-h-[60px] px-4 sm:px-5 py-3 flex items-center gap-3 text-left transition-colors disabled:opacity-60 ${
                        isCurrent
                          ? 'bg-teal-50/70 hover:bg-teal-50'
                          : 'bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                          isCurrent
                            ? 'bg-teal-700 text-white'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {isBusy ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <FileSpreadsheet className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {file.name}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                          {isCurrent ? 'Sedang terhubung' : 'Ketuk untuk hubungkan'}
                          {formattedMod ? ` · Diubah ${formattedMod}` : ''}
                        </p>
                      </div>
                      {isCurrent && (
                        <Check className="w-4 h-4 text-teal-700 shrink-0" />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Create new + optional manual link toggle */}
        <div className="border-t border-slate-100 p-4 sm:p-5 space-y-4 bg-slate-50/50">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-sm font-semibold text-slate-900">
                Belum punya spreadsheet?
              </p>
              <p className="text-xs text-slate-500">
                Buat file baru otomatis berkolom TANGGAL dan RESI.
              </p>
            </div>
            <button
              type="button"
              disabled={isCreating}
              onClick={handleCreateNew}
              className="min-h-[44px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {isCreating ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Plus className="w-4 h-4" />
              )}
              <span>{isCreating ? 'Membuat...' : 'Buat Sheet Baru'}</span>
            </button>
          </div>

          <div className="border-t border-slate-200/70 pt-3">
            <button
              type="button"
              onClick={() => setShowManualLink((prev) => !prev)}
              className="min-h-[36px] text-xs font-semibold text-slate-600 hover:text-slate-900 inline-flex items-center gap-1.5"
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>Atau tempel link manual (opsional)</span>
              {showManualLink ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>

            {showManualLink && (
              <form
                onSubmit={handleLoadUrl}
                className="mt-2.5 flex flex-col sm:flex-row gap-2"
              >
                <input
                  type="text"
                  inputMode="url"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://docs.google.com/spreadsheets/d/..."
                  className="flex-1 h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
                />
                <button
                  type="submit"
                  disabled={isLoadingMeta || !urlInput.trim()}
                  className="h-11 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  {isLoadingMeta ? 'Memeriksa...' : 'Sambungkan'}
                </button>
              </form>
            )}
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-xs text-red-800 leading-relaxed"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

import { FormEvent, useState } from 'react';
import {
  FileSpreadsheet,
  ExternalLink,
  Plus,
  Check,
  RefreshCw,
  Link2,
  ClipboardPaste,
  AlertCircle,
} from 'lucide-react';
import { SpreadsheetConfig, SpreadsheetMeta, SheetTabInfo } from '../types';
import {
  createResiSpreadsheet,
  extractSpreadsheetId,
  fetchSpreadsheetMeta,
  SheetsAuthError,
} from '../lib/sheets';

interface SpreadsheetSetupProps {
  token: string;
  currentConfig: SpreadsheetConfig | null;
  hasHeader: boolean;
  isEmptySheet: boolean;
  totalRows: number;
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
  onSelectConfig,
  onInitHeader,
  onAuthExpired,
  onDisconnect,
  compact = false,
}: SpreadsheetSetupProps) {
  const [urlInput, setUrlInput] = useState(currentConfig?.spreadsheetUrl || '');
  const [isLoadingMeta, setIsLoadingMeta] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);
  const [pendingMeta, setPendingMeta] = useState<SpreadsheetMeta | null>(null);

  const connectById = async (id: string) => {
    setErrorMsg(null);
    setPasteNotice(null);
    setIsLoadingMeta(true);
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
      setIsLoadingMeta(false);
    }
  };

  const handleLoadUrl = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setPasteNotice(null);
    const id = extractSpreadsheetId(urlInput);
    if (!id) {
      setErrorMsg(
        'Link Google Sheets tidak valid. Tempel link lengkap seperti https://docs.google.com/spreadsheets/d/...'
      );
      return;
    }
    await connectById(id);
  };

  const handlePasteClipboard = async () => {
    setErrorMsg(null);
    setPasteNotice(null);
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) {
        setPasteNotice('Clipboard kosong. Salin link Google Sheets terlebih dahulu.');
        return;
      }
      setUrlInput(text);
      const id = extractSpreadsheetId(text);
      if (id) {
        await connectById(id);
      } else {
        setPasteNotice(
          'Teks sudah ditempel, tetapi belum terlihat seperti link Google Sheets.'
        );
      }
    } catch {
      setPasteNotice(
        'Tidak bisa membaca clipboard otomatis. Tekan tahan kolom di bawah lalu pilih Tempel.'
      );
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
    setPasteNotice(null);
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

  return (
    <div className={compact ? 'space-y-4' : 'max-w-xl mx-auto w-full space-y-5'}>
      {!compact && (
        <div className="space-y-1.5">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Masukkan Link Spreadsheet
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Salin link Google Sheets Anda (kolom{' '}
            <span className="font-mono text-slate-800">TANGGAL</span> dan{' '}
            <span className="font-mono text-slate-800">RESI</span>), lalu tempel di
            bawah. Cukup sekali — otomatis tersimpan di HP Android Anda.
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
              Ganti Link Spreadsheet
            </button>
          </div>
        </div>
      )}

      {/* Main Copy/Paste Link Card */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
        <form onSubmit={handleLoadUrl} className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="sheet-url-input"
              className="block text-sm font-semibold text-slate-900"
            >
              Link Google Sheets Database
            </label>
            <button
              type="button"
              disabled={isLoadingMeta}
              onClick={() => void handlePasteClipboard()}
              className="min-h-[38px] px-3 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-800 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              <span>Tempel Link</span>
            </button>
          </div>

          <div className="relative">
            <Link2 className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="sheet-url-input"
              type="text"
              inputMode="url"
              autoComplete="off"
              value={urlInput}
              onChange={(e) => {
                setUrlInput(e.target.value);
                setErrorMsg(null);
                setPasteNotice(null);
              }}
              placeholder="https://docs.google.com/spreadsheets/d/..."
              className="w-full h-12 pl-10 pr-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
            />
          </div>

          <button
            type="submit"
            disabled={isLoadingMeta || !urlInput.trim()}
            className="w-full h-12 px-5 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            {isLoadingMeta ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>Menghubungkan...</span>
              </>
            ) : (
              <span>Sambungkan Spreadsheet</span>
            )}
          </button>

          <p className="text-xs text-slate-500 leading-relaxed">
            Cara salin link di HP Android: buka file di aplikasi Google Sheets → ketuk ikon <span className="font-semibold text-slate-700">Bagikan / Titik tiga</span> → <span className="font-semibold text-slate-700">Salin link</span>. Pastikan akun Google yang login punya akses <span className="font-semibold text-slate-700">Edit</span>.
          </p>
        </form>

        {pasteNotice && (
          <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5">
            {pasteNotice}
          </p>
        )}

        {pendingMeta && (
          <div className="border-t border-slate-100 pt-4 space-y-3">
            <p className="text-xs font-semibold text-slate-700">
              Pilih tab pada “{pendingMeta.title}”
            </p>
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

        {errorMsg && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-xs text-red-800 leading-relaxed"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="border-t border-slate-100 pt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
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
            className="min-h-[44px] px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-900 inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            {isCreating ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <Plus className="w-4 h-4" />
            )}
            <span>{isCreating ? 'Membuat...' : 'Buat Sheet Baru'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

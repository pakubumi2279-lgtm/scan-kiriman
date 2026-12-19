import { FormEvent, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  FileSpreadsheet,
  Link2,
  RefreshCw,
} from 'lucide-react';
import {
  APPS_SCRIPT_TEMPLATE,
  isValidAppsScriptUrl,
  listScriptRows,
  ScriptConnectionInfo,
  ScriptListResponse,
} from '../lib/appsScript';

interface ScriptSetupProps {
  currentConnection: ScriptConnectionInfo | null;
  totalRows: number;
  isOwner: boolean;
  isSyncingSheet?: boolean;
  syncNotice?: { tone: 'ok' | 'info' | 'warn'; message: string } | null;
  onSyncNow?: () => Promise<void>;
  onConnected: (info: ScriptConnectionInfo, initialData?: ScriptListResponse) => void;
  onDisconnect: () => void;
  compact?: boolean;
}

export function ScriptSetup({
  currentConnection,
  totalRows,
  isOwner,
  isSyncingSheet = false,
  syncNotice = null,
  onSyncNow,
  onConnected,
  onDisconnect,
  compact = false,
}: ScriptSetupProps) {
  const [urlInput, setUrlInput] = useState(currentConnection?.scriptUrl || '');
  const [isConnecting, setIsConnecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);
  const [showGuide, setShowGuide] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const connectUrl = async (rawUrl: string) => {
    const cleanUrl = rawUrl.trim();
    setErrorMsg(null);
    setPasteNotice(null);

    if (!isValidAppsScriptUrl(cleanUrl)) {
      setErrorMsg(
        'Format link belum sesuai. Pastikan link berasal dari Deploy Web App Google Apps Script dan berakhiran /exec (contoh: https://script.google.com/macros/s/.../exec).'
      );
      return;
    }

    setIsConnecting(true);
    try {
      const result = await listScriptRows(cleanUrl);
      onConnected(
        {
          scriptUrl: cleanUrl,
          spreadsheetTitle: result.spreadsheetTitle,
          sheetTitle: result.sheetTitle,
          scriptVersion: result.scriptVersion,
        },
        result
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Gagal terhubung ke spreadsheet. Periksa link dan pastikan akses diatur ke Anyone (Siapa saja).'
      );
    } finally {
      setIsConnecting(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await connectUrl(urlInput);
  };

  const handlePaste = async () => {
    setErrorMsg(null);
    setPasteNotice(null);
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) {
        setPasteNotice('Clipboard kosong. Salin link Web App (/exec) terlebih dahulu.');
        return;
      }
      setUrlInput(text);
      if (isValidAppsScriptUrl(text)) {
        await connectUrl(text);
      } else {
        setPasteNotice(
          'Teks sudah ditempel, tetapi belum berformat link https://script.google.com/macros/s/.../exec.'
        );
      }
    } catch {
      setPasteNotice(
        'Tidak bisa membaca clipboard otomatis. Tekan tahan kolom di bawah lalu pilih Tempel.'
      );
    }
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(APPS_SCRIPT_TEMPLATE);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2200);
    } catch {
      // Clipboard fallback unavailable
    }
  };

  return (
    <div className={compact ? 'space-y-4' : 'max-w-xl mx-auto w-full space-y-5'}>
      {currentConnection && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5" strokeWidth={1.75} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-900 truncate">
                {currentConnection.spreadsheetTitle}
              </p>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                Salinan otomatis ke tab {currentConnection.sheetTitle}
                <span aria-hidden="true"> · </span>
                {totalRows} resi di aplikasi
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onSyncNow && (
              <button
                type="button"
                disabled={isSyncingSheet}
                onClick={() => void onSyncNow()}
                className="min-h-[44px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isSyncingSheet ? 'animate-spin' : ''}`}
                />
                <span>{isSyncingSheet ? 'Menyinkronkan...' : 'Sinkronkan 2 Arah'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onDisconnect}
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              Putuskan Google Sheets
            </button>
          </div>

          {typeof currentConnection.scriptVersion === 'number' &&
            currentConnection.scriptVersion < 4 && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 leading-relaxed"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                <span>
                  Kode Apps Script di spreadsheet masih versi lama (v
                  {currentConnection.scriptVersion}). Buka panduan di bawah,
                  salin kode terbaru (v4), lalu{' '}
                  <span className="font-semibold">
                    Kelola deployment → Edit → Versi baru
                  </span>{' '}
                  agar hapus otomatis 2 arah tepat berdasarkan nomor resi.
                </span>
              </div>
            )}

          {!isOwner && (
            <p className="text-[11px] text-slate-500 leading-relaxed">
              Masuk sebagai pemilik untuk menyinkronkan penghapusan baris dari
              Google Sheets ke riwayat aplikasi secara otomatis.
            </p>
          )}

          {syncNotice && (
            <div
              role={syncNotice.tone === 'warn' ? 'alert' : 'status'}
              className={`rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${
                syncNotice.tone === 'warn'
                  ? 'border-amber-300 bg-amber-50 text-amber-950'
                  : syncNotice.tone === 'info'
                    ? 'border-teal-200 bg-teal-50 text-teal-900'
                    : 'border-slate-200 bg-slate-50 text-slate-700'
              }`}
            >
              {syncNotice.message}
            </div>
          )}
        </div>
      )}

      {/* Optional Google Sheets backup /exec URL card */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="space-y-1">
          <h2 className="text-sm font-bold text-slate-900">
            Sinkronisasi Google Sheets (Opsional)
          </h2>
          <p className="text-xs text-slate-500 leading-relaxed">
            Database kode ekspedisi &amp; riwayat scan sudah tersimpan cepat di aplikasi.
            Jika ingin setiap hasil scan juga ikut tercatat otomatis ke Google Sheets (
            <span className="font-mono text-slate-700">TANGGAL, RESI, EKPEDISI</span>),
            tempel link <span className="font-mono text-slate-700">/exec</span> di bawah.
          </p>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="script-url-input"
              className="block text-xs font-semibold text-slate-700"
            >
              Link Web App Apps Script
            </label>
            <button
              type="button"
              disabled={isConnecting}
              onClick={() => void handlePaste()}
              className="min-h-[38px] px-3 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-800 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              <span>Tempel Link</span>
            </button>
          </div>

          <div className="relative">
            <Link2 className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="script-url-input"
              type="text"
              inputMode="url"
              autoComplete="off"
              value={urlInput}
              onChange={(e) => {
                setUrlInput(e.target.value);
                setErrorMsg(null);
                setPasteNotice(null);
              }}
              placeholder="https://script.google.com/macros/s/.../exec"
              className="w-full h-12 pl-10 pr-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
            />
          </div>

          <button
            type="submit"
            disabled={isConnecting || !urlInput.trim()}
            className="w-full h-12 px-5 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            {isConnecting ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>Menghubungkan...</span>
              </>
            ) : (
              <span>{currentConnection ? 'Perbarui Link Sheet' : 'Hubungkan Google Sheets'}</span>
            )}
          </button>
        </form>

        {pasteNotice && (
          <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5">
            {pasteNotice}
          </p>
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

        <div className="border-t border-slate-100 pt-4">
          <button
            type="button"
            onClick={() => setShowGuide((prev) => !prev)}
            className="w-full min-h-[40px] flex items-center justify-between text-left text-xs font-semibold text-slate-800"
          >
            <span>Lihat kode &amp; panduan Apps Script (opsional)</span>
            {showGuide ? (
              <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
            )}
          </button>

          {showGuide && (
            <div className="mt-3 space-y-3 text-xs text-slate-600 leading-relaxed">
              <ol className="list-decimal list-inside space-y-1.5">
                <li>
                  Buka Google Sheets → <span className="font-semibold text-slate-800">Ekstensi → Apps Script</span>, tempel kode di bawah, lalu klik <span className="font-semibold text-slate-800">Simpan</span>.
                </li>
                <li>
                  Klik <span className="font-semibold text-slate-800">Terapkan → Deployment baru</span> (atau <span className="font-semibold text-slate-800">Kelola deployment → Edit → Versi baru</span>) → <span className="font-semibold text-slate-800">Aplikasi web</span>, akses <span className="font-semibold text-slate-800">Siapa saja (Anyone)</span>.
                </li>
                <li>
                  Salin link berakhiran <span className="font-mono text-slate-800">/exec</span> dan tempel di kolom atas.
                </li>
              </ol>

              <button
                type="button"
                onClick={() => void handleCopyCode()}
                className="min-h-[40px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                {copiedCode ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-400" />
                    <span>Kode Berhasil Disalin</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    <span>Salin Kode Apps Script</span>
                  </>
                )}
              </button>

              <pre className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-[11px] font-mono text-slate-700 overflow-x-auto max-h-48">
                {APPS_SCRIPT_TEMPLATE}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

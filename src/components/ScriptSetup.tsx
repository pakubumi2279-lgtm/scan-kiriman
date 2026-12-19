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
} from '../lib/appsScript';
import {
  SHEET_EKSPEDISI_FORMULA_EN,
  SHEET_EKSPEDISI_FORMULA_ID,
} from '../lib/courier';
import { CourierRule, ScanRecord } from '../types';

interface ScriptMeta {
  scriptVersion: number | null;
  hasDatabaseTab: boolean | null;
  sheetNames: string[];
}

interface ScriptSetupProps {
  currentConnection: ScriptConnectionInfo | null;
  totalRows: number;
  courierRules?: CourierRule[];
  scriptVersion?: number | null;
  hasDatabaseTab?: boolean | null;
  sheetNames?: string[];
  isRefreshing?: boolean;
  onRefresh?: () => void;
  onConnected: (
    info: ScriptConnectionInfo,
    records: ScanRecord[],
    courierRules: CourierRule[],
    meta?: ScriptMeta
  ) => void;
  onDisconnect: () => void;
  compact?: boolean;
}

export function ScriptSetup({
  currentConnection,
  totalRows,
  courierRules = [],
  scriptVersion = null,
  hasDatabaseTab = null,
  sheetNames = [],
  isRefreshing = false,
  onRefresh,
  onConnected,
  onDisconnect,
  compact = false,
}: ScriptSetupProps) {
  const [urlInput, setUrlInput] = useState(currentConnection?.scriptUrl || '');
  const [isConnecting, setIsConnecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);
  const [showGuide, setShowGuide] = useState(!currentConnection);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedFormulaKind, setCopiedFormulaKind] = useState<'id' | 'en' | null>(null);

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
        },
        result.records,
        result.courierRules,
        {
          scriptVersion: result.scriptVersion,
          hasDatabaseTab: result.hasDatabaseTab,
          sheetNames: result.sheetNames,
        }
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

  const handleCopyFormula = async (kind: 'id' | 'en') => {
    try {
      const text =
        kind === 'id' ? SHEET_EKSPEDISI_FORMULA_ID : SHEET_EKSPEDISI_FORMULA_EN;
      await navigator.clipboard.writeText(text);
      setCopiedFormulaKind(kind);
      window.setTimeout(() => setCopiedFormulaKind(null), 2200);
    } catch {
      // Clipboard fallback unavailable
    }
  };

  return (
    <div className={compact ? 'space-y-4' : 'max-w-xl mx-auto w-full space-y-5'}>
      {!compact && (
        <div className="space-y-1.5">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Hubungkan Google Sheets Langsung
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Tanpa login Google, tanpa Firebase, dan tanpa Google Cloud Console. Cukup
            pasang kode singkat di spreadsheet Anda sekali saja, lalu tempel link{' '}
            <span className="font-mono text-slate-800">/exec</span> di bawah.
          </p>
        </div>
      )}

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
                Tab: {currentConnection.sheetTitle}
                <span aria-hidden="true"> · </span>
                {totalRows} resi tersimpan
                {courierRules.length > 0 && (
                  <>
                    <span aria-hidden="true"> · </span>
                    {courierRules.length} kata kunci DATABASE
                  </>
                )}
              </p>
            </div>
          </div>

          {/* Live DATABASE diagnostic so user immediately knows if rules are loaded */}
          {!isRefreshing && scriptVersion === null && (
            <div
              role="alert"
              className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 leading-relaxed"
            >
              Apps Script di spreadsheet Anda masih <span className="font-semibold">versi lama</span> sehingga tab{' '}
              <span className="font-mono font-semibold">DATABASE</span> (misal kata kunci{' '}
              <span className="font-mono">C1 → LION</span>) belum terkirim ke aplikasi. Salin kode terbaru di bawah, lalu di Apps Script pilih{' '}
              <span className="font-semibold">Terapkan → Kelola deployment → Edit → Versi baru</span>.
            </div>
          )}

          {!isRefreshing && scriptVersion !== null && hasDatabaseTab === false && (
            <div
              role="alert"
              className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 leading-relaxed"
            >
              Tab bernama <span className="font-mono font-semibold">DATABASE</span> belum ditemukan di spreadsheet ini
              {sheetNames.length > 0 && (
                <> (tab yang ada: <span className="font-mono">{sheetNames.join(', ')}</span>)</>
              )}
              . Beri nama tab daftar kode kurir Anda <span className="font-mono font-semibold">DATABASE</span>.
            </div>
          )}

          {!isRefreshing &&
            scriptVersion !== null &&
            hasDatabaseTab === true &&
            courierRules.length === 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 leading-relaxed">
                Tab <span className="font-mono font-semibold">DATABASE</span> ditemukan, tetapi belum ada kata kunci yang terbaca. Isi Kolom A (kata kunci, contoh <span className="font-mono">C1</span>) dan Kolom B (ekspedisi, contoh <span className="font-mono">LION</span>).
              </div>
            )}

          {courierRules.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 space-y-1">
              <p className="text-[11px] font-semibold text-slate-700">
                Kata kunci aktif dari tab DATABASE ({courierRules.length}):
              </p>
              <p className="text-xs font-mono text-teal-900 leading-relaxed break-words">
                {courierRules.slice(0, 20).map((r, idx) => (
                  <span key={`${r.prefix}-${idx}`}>
                    {idx > 0 && (
                      <span className="text-slate-400" aria-hidden="true">
                        {' · '}
                      </span>
                    )}
                    {r.prefix}→{r.name}
                  </span>
                ))}
                {courierRules.length > 20 && (
                  <span className="text-slate-500"> · +{courierRules.length - 20} lainnya</span>
                )}
              </p>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {onRefresh && (
              <button
                type="button"
                disabled={isRefreshing}
                onClick={onRefresh}
                className="min-h-[44px] px-4 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap disabled:opacity-60"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
                />
                <span>Muat Ulang DATABASE</span>
              </button>
            )}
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

      {/* Paste /exec URL card */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="script-url-input"
              className="block text-sm font-semibold text-slate-900"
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
              <span>Sambungkan & Mulai Scan</span>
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

        {/* Step-by-step Apps Script guide */}
        <div className="border-t border-slate-100 pt-4">
          <button
            type="button"
            onClick={() => setShowGuide((prev) => !prev)}
            className="w-full min-h-[40px] flex items-center justify-between text-left text-sm font-semibold text-slate-900"
          >
            <span>Cara mendapatkan link (cukup sekali, ±1 menit)</span>
            {showGuide ? (
              <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
            )}
          </button>

          {showGuide && (
            <div className="mt-3 space-y-3.5 text-xs text-slate-600 leading-relaxed">
              <ol className="list-decimal list-inside space-y-1.5">
                <li>
                  <span className="font-semibold text-slate-800">Tidak wajib pakai rumus!</span>{' '}
                  Saat scan, aplikasi otomatis mengisi kolom{' '}
                  <span className="font-mono text-slate-800">EKPEDISI</span> (angka semua
                  → <span className="font-semibold text-slate-800">JNE</span>,{' '}
                  <span className="font-mono text-slate-800">SPX</span> →{' '}
                  <span className="font-semibold text-slate-800">SPX</span>, serta kurir
                  populer lain seperti J&amp;T, SiCepat, AnterAja, Ninja, ID Express). Jika
                  ada tab <span className="font-mono font-semibold text-slate-800">DATABASE</span>{' '}
                  (Kolom A = huruf depan, Kolom B = nama ekspedisi), aturan itu menjadi
                  prioritas utama.
                </li>
                <li>
                  Buka menu <span className="font-semibold text-slate-800">Ekstensi (Extensions)</span> →{' '}
                  <span className="font-semibold text-slate-800">Apps Script</span>, hapus kode
                  lama, tekan <span className="font-semibold text-slate-800">Salin Kode</span>,
                  tempel, lalu klik <span className="font-semibold text-slate-800">Simpan</span>.
                </li>
                <li>
                  Klik <span className="font-semibold text-slate-800">Terapkan (Deploy)</span> →{' '}
                  <span className="font-semibold text-slate-800">Deployment baru</span> (atau{' '}
                  <span className="font-semibold text-slate-800">Kelola deployment → Edit → Versi baru</span>{' '}
                  bila memperbarui kode) → jenis{' '}
                  <span className="font-semibold text-slate-800">Aplikasi web (Web app)</span>.
                </li>
                <li>
                  Atur <span className="font-semibold text-slate-800">Jalankan sebagai: Saya (Me)</span> dan{' '}
                  <span className="font-semibold text-slate-800">Yang memiliki akses: Siapa saja (Anyone)</span> → klik{' '}
                  <span className="font-semibold text-slate-800">Terapkan</span>, izinkan akses,
                  lalu tempel URL berakhiran{' '}
                  <span className="font-mono text-slate-800">/exec</span> di kolom atas.
                </li>
              </ol>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyCode()}
                    className="min-h-[42px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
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

                  <button
                    type="button"
                    onClick={() => void handleCopyFormula('id')}
                    className="min-h-[42px] px-4 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                  >
                    {copiedFormulaKind === 'id' ? (
                      <>
                        <Check className="w-4 h-4 text-teal-700" />
                        <span>Rumus ID Disalin</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4" />
                        <span>Salin Rumus (;) ID</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleCopyFormula('en')}
                    className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                  >
                    {copiedFormulaKind === 'en' ? (
                      <>
                        <Check className="w-4 h-4 text-teal-700" />
                        <span>Rumus EN Disalin</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4" />
                        <span>Salin Rumus (,) EN</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="space-y-1">
                  <p className="text-[11px] font-medium text-slate-500">
                    Rumus kolom <span className="font-mono text-slate-700">C2</span> (pakai <span className="font-mono text-slate-700">;</span> untuk Google Sheets Bahasa Indonesia):
                  </p>
                  <pre className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-[11px] font-mono text-slate-700 overflow-x-auto">
                    {SHEET_EKSPEDISI_FORMULA_ID}
                  </pre>
                </div>

                <pre className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-[11px] font-mono text-slate-700 overflow-x-auto max-h-48">
                  {APPS_SCRIPT_TEMPLATE}
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

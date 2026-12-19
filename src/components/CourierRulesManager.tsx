import { FormEvent, useState } from 'react';
import {
  AlertCircle,
  Check,
  Download,
  Plus,
  Trash2,
  ClipboardList,
  Link2,
  Loader2,
} from 'lucide-react';
import { CourierRule } from '../types';
import {
  fetchPublicDatabaseRules,
  parsePastedCourierRules,
} from '../lib/courier';

interface CourierRulesManagerProps {
  appRules: CourierRule[];
  sheetRules: CourierRule[];
  onSaveAppRules: (nextRules: CourierRule[]) => void;
}

export function CourierRulesManager({
  appRules,
  sheetRules,
  onSaveAppRules,
}: CourierRulesManagerProps) {
  const [prefixInput, setPrefixInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [showImport, setShowImport] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [sheetLink, setSheetLink] = useState('');
  const [isFetching, setIsFetching] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{
    kind: 'ok' | 'error';
    text: string;
  } | null>(null);

  const handleAddRule = (e: FormEvent) => {
    e.preventDefault();
    const cleanPrefix = prefixInput.replace(/[*%?]+/g, '').trim().toUpperCase();
    const cleanName = nameInput.trim().toUpperCase();
    if (!cleanPrefix || !cleanName) return;

    const filtered = appRules.filter(
      (r) => r.prefix.trim().toUpperCase() !== cleanPrefix
    );
    const next = [...filtered, { prefix: cleanPrefix, name: cleanName }].sort(
      (a, b) => b.prefix.length - a.prefix.length
    );
    onSaveAppRules(next);
    setPrefixInput('');
    setNameInput('');
    setStatusMsg({
      kind: 'ok',
      text: `Kata kunci ${cleanPrefix} → ${cleanName} aktif otomatis saat scan.`,
    });
  };

  const handleRemoveRule = (prefixToRemove: string) => {
    const next = appRules.filter(
      (r) => r.prefix.toUpperCase() !== prefixToRemove.toUpperCase()
    );
    onSaveAppRules(next);
  };

  const mergeAndSave = (incoming: CourierRule[], sourceLabel: string) => {
    const map = new Map<string, CourierRule>();
    for (const r of appRules) {
      map.set(r.prefix.trim().toUpperCase(), {
        prefix: r.prefix.trim().toUpperCase(),
        name: r.name.trim().toUpperCase(),
      });
    }
    for (const r of incoming) {
      map.set(r.prefix.trim().toUpperCase(), {
        prefix: r.prefix.trim().toUpperCase(),
        name: r.name.trim().toUpperCase(),
      });
    }
    const next = Array.from(map.values()).sort(
      (a, b) => b.prefix.length - a.prefix.length
    );
    onSaveAppRules(next);
    setStatusMsg({
      kind: 'ok',
      text: `${incoming.length} kata kunci berhasil dimuat ${sourceLabel}.`,
    });
  };

  const handleImportPaste = () => {
    setStatusMsg(null);
    const parsed = parsePastedCourierRules(pasteText);
    if (parsed.length === 0) {
      setStatusMsg({
        kind: 'error',
        text: 'Format belum terbaca. Contoh tiap baris: C1[TAB]LION atau C1, LION atau C1=LION.',
      });
      return;
    }
    mergeAndSave(parsed, 'dari teks tempelan');
    setPasteText('');
  };

  const handleFetchSheetDatabase = async () => {
    setStatusMsg(null);
    if (!sheetLink.trim()) return;
    setIsFetching(true);
    try {
      const fetched = await fetchPublicDatabaseRules(sheetLink, 'DATABASE');
      mergeAndSave(fetched, 'dari tab DATABASE Google Sheets');
      setSheetLink('');
    } catch (err) {
      setStatusMsg({
        kind: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal membaca tab DATABASE dari link spreadsheet.',
      });
    } finally {
      setIsFetching(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900">
            Aturan Kata Kunci Ekspedisi (Otomatis)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
            Berjalan langsung di aplikasi tanpa rumus Sheet &amp; tanpa update skrip.
            Contoh: kata kunci <span className="font-mono text-slate-800">C1</span> →{' '}
            <span className="font-semibold text-slate-800">LION</span> membuat{' '}
            <span className="font-mono text-slate-800">C1465585</span> otomatis terbaca{' '}
            <span className="font-semibold text-slate-800">LION</span>. Angka semua selalu{' '}
            <span className="font-semibold text-slate-800">JNE</span>.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowImport((prev) => !prev)}
          className="min-h-[38px] px-3 rounded-lg bg-slate-100 hover:bg-slate-200/70 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Impor DATABASE</span>
        </button>
      </div>

      {/* Add single rule directly */}
      <form onSubmit={handleAddRule} className="grid grid-cols-12 gap-2">
        <input
          type="text"
          value={prefixInput}
          onChange={(e) => setPrefixInput(e.target.value)}
          placeholder="Kata kunci (mis. C1)"
          aria-label="Kata kunci awal resi"
          className="col-span-5 h-11 px-3 rounded-xl border border-slate-300 bg-white text-sm font-mono text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
        />
        <input
          type="text"
          value={nameInput}
          onChange={(e) => setNameInput(e.target.value)}
          placeholder="Ekspedisi (mis. LION)"
          aria-label="Nama ekspedisi"
          className="col-span-5 h-11 px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
        />
        <button
          type="submit"
          disabled={!prefixInput.trim() || !nameInput.trim()}
          aria-label="Tambah kata kunci ekspedisi"
          className="col-span-2 h-11 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 text-white flex items-center justify-center transition-colors"
        >
          <Plus className="w-5 h-5" />
        </button>
      </form>

      {/* Optional bulk import from Google Sheets link or copy-paste */}
      {showImport && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3">
          <div className="space-y-1.5">
            <label
              htmlFor="public-db-link"
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-800"
            >
              <Link2 className="w-3.5 h-3.5 text-slate-500" />
              <span>Tarik langsung dari link Google Sheets (tab DATABASE)</span>
            </label>
            <div className="flex items-center gap-2">
              <input
                id="public-db-link"
                type="text"
                inputMode="url"
                value={sheetLink}
                onChange={(e) => setSheetLink(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/d/..."
                className="flex-1 min-w-0 h-10 px-3 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
              <button
                type="button"
                disabled={isFetching || !sheetLink.trim()}
                onClick={() => void handleFetchSheetDatabase()}
                className="h-10 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                {isFetching && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Ambil</span>
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              Syarat: izin berbagi spreadsheet diset ke <span className="font-medium text-slate-700">Siapa saja yang memiliki link (Viewer)</span>.
            </p>
          </div>

          <div className="border-t border-slate-200 pt-3 space-y-1.5">
            <label
              htmlFor="paste-db-rules"
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-800"
            >
              <ClipboardList className="w-3.5 h-3.5 text-slate-500" />
              <span>Atau copy-paste isi tab DATABASE langsung</span>
            </label>
            <textarea
              id="paste-db-rules"
              rows={3}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={'C1\tLION\nSPX\tSPX\nJX\tJ&T'}
              className="w-full p-2.5 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
            <button
              type="button"
              disabled={!pasteText.trim()}
              onClick={handleImportPaste}
              className="min-h-[38px] px-4 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 text-white text-xs font-semibold transition-colors"
            >
              Simpan Daftar Tempelan
            </button>
          </div>
        </div>
      )}

      {statusMsg && (
        <div
          role={statusMsg.kind === 'error' ? 'alert' : 'status'}
          className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-start gap-2 ${
            statusMsg.kind === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {statusMsg.kind === 'ok' ? (
            <Check className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{statusMsg.text}</span>
        </div>
      )}

      {/* List of user's custom in-app rules */}
      {appRules.length > 0 ? (
        <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
          {appRules.map((rule) => (
            <li
              key={rule.prefix}
              className="px-3.5 py-2 flex items-center justify-between gap-3 bg-white"
            >
              <p className="text-xs font-mono text-slate-900">
                <span className="font-bold text-teal-800">{rule.prefix}</span>
                <span className="text-slate-400 mx-2">→</span>
                <span className="font-semibold">{rule.name}</span>
              </p>
              <button
                type="button"
                onClick={() => handleRemoveRule(rule.prefix)}
                aria-label={`Hapus kata kunci ${rule.prefix}`}
                className="min-h-[36px] min-w-[36px] rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50 flex items-center justify-center transition-colors"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-slate-500">
          {sheetRules.length > 0
            ? `Belum ada kata kunci lokal tambahan. Saat ini memakai ${sheetRules.length} kata kunci dari tab DATABASE.`
            : 'Belum ada kata kunci khusus. Tambahkan misalnya C1 → LION di atas atau tekan "Impor DATABASE".'}
        </p>
      )}
    </div>
  );
}

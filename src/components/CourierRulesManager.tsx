import { FormEvent, useState } from 'react';
import {
  AlertCircle,
  Check,
  Eye,
  EyeOff,
  Lock,
  LogIn,
  LogOut,
  MailCheck,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { CourierRule } from '../types';
import { CORE_DEFAULT_RULES } from '../lib/courier';
import {
  formatAuthErrorMessage,
  normalizeRulePrefix,
  OWNER_EMAIL,
  removeCourierRule,
  saveCourierRule,
} from '../lib/firebase';

interface CourierRulesManagerProps {
  rules: CourierRule[];
  isLoading: boolean;
  isOwner: boolean;
  isOwnerUnverified?: boolean;
  userEmail: string | null;
  authReady: boolean;
  externalAuthError?: string | null;
  onClearExternalAuthError?: () => void;
  onSignInGoogle: () => Promise<void>;
  onSignInEmailPassword: (email: string, password: string) => Promise<void>;
  onSendVerificationEmail: () => Promise<void>;
  onReloadVerification: () => Promise<boolean>;
  onSignOut: () => Promise<void>;
}

export function CourierRulesManager({
  rules,
  isLoading,
  isOwner,
  isOwnerUnverified = false,
  userEmail,
  authReady,
  externalAuthError = null,
  onClearExternalAuthError,
  onSignInGoogle,
  onSignInEmailPassword,
  onSendVerificationEmail,
  onReloadVerification,
  onSignOut,
}: CourierRulesManagerProps) {
  const [prefixInput, setPrefixInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [emailInput, setEmailInput] = useState(OWNER_EMAIL);
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isSeedingCore, setIsSeedingCore] = useState(false);
  const [deletingPrefix, setDeletingPrefix] = useState<string | null>(null);
  const [isAuthBusy, setIsAuthBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{
    kind: 'ok' | 'error';
    text: string;
  } | null>(null);

  const missingCoreRules = CORE_DEFAULT_RULES.filter(
    (core) =>
      !rules.some((r) => r.prefix.trim().toUpperCase() === core.prefix)
  );

  const handleSeedCoreRules = async () => {
    if (!isOwner || missingCoreRules.length === 0) return;
    setStatusMsg(null);
    setIsSeedingCore(true);
    try {
      for (const rule of missingCoreRules) {
        await saveCourierRule(rule.prefix, rule.name);
      }
      setStatusMsg({
        kind: 'ok',
        text: `${missingCoreRules.length} aturan awal berhasil disimpan ke database aplikasi.`,
      });
    } catch {
      setStatusMsg({
        kind: 'error',
        text: 'Gagal menyimpan aturan awal. Pastikan Anda masuk sebagai pemilik.',
      });
    } finally {
      setIsSeedingCore(false);
    }
  };

  const handleAddRule = async (e: FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    setStatusMsg(null);
    const cleanPrefix = normalizeRulePrefix(prefixInput);
    const cleanName = nameInput.trim().toUpperCase();
    if (!cleanPrefix || !cleanName) {
      setStatusMsg({
        kind: 'error',
        text: 'Kata kunci (huruf/angka, contoh C1) dan nama ekspedisi (contoh LION) wajib diisi.',
      });
      return;
    }

    setIsSaving(true);
    try {
      await saveCourierRule(cleanPrefix, cleanName);
      setPrefixInput('');
      setNameInput('');
      setStatusMsg({
        kind: 'ok',
        text: `Tersimpan di database aplikasi: ${cleanPrefix} → ${cleanName}. Langsung aktif di semua HP.`,
      });
    } catch {
      setStatusMsg({
        kind: 'error',
        text: 'Gagal menyimpan kode ekspedisi. Pastikan Anda masuk sebagai email pemilik.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleRemoveRule = async (prefix: string) => {
    if (!isOwner) return;
    setStatusMsg(null);
    setDeletingPrefix(prefix);
    try {
      await removeCourierRule(prefix);
    } catch {
      setStatusMsg({
        kind: 'error',
        text: 'Gagal menghapus kode ekspedisi. Pastikan Anda masuk sebagai email pemilik.',
      });
    } finally {
      setDeletingPrefix(null);
    }
  };

  const handleEmailSignIn = async (e: FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    onClearExternalAuthError?.();
    const cleanEmail = emailInput.trim();
    if (!cleanEmail || !passwordInput) {
      setStatusMsg({
        kind: 'error',
        text: 'Masukkan email pemilik dan password terlebih dahulu.',
      });
      return;
    }
    setIsAuthBusy(true);
    try {
      await onSignInEmailPassword(cleanEmail, passwordInput);
      setPasswordInput('');
    } catch (err) {
      const text = formatAuthErrorMessage(err);
      if (text) {
        setStatusMsg({ kind: 'error', text });
      }
    } finally {
      setIsAuthBusy(false);
    }
  };

  const handleSendVerification = async () => {
    setStatusMsg(null);
    setIsAuthBusy(true);
    try {
      await onSendVerificationEmail();
      setStatusMsg({
        kind: 'ok',
        text: `Link verifikasi sudah dikirim ke ${OWNER_EMAIL}. Buka email lalu klik link verifikasi, kemudian tekan "Cek Status Verifikasi".`,
      });
    } catch (err) {
      const text = formatAuthErrorMessage(err);
      setStatusMsg({
        kind: 'error',
        text: text || 'Gagal mengirim email verifikasi. Coba beberapa saat lagi.',
      });
    } finally {
      setIsAuthBusy(false);
    }
  };

  const handleCheckVerification = async () => {
    setStatusMsg(null);
    setIsAuthBusy(true);
    try {
      const verified = await onReloadVerification();
      if (verified) {
        setStatusMsg({
          kind: 'ok',
          text: 'Email pemilik berhasil diverifikasi. Akses penuh pemilik sudah aktif.',
        });
      } else {
        setStatusMsg({
          kind: 'error',
          text: 'Email belum terverifikasi. Klik link yang dikirim ke kotak masuk/spam pakubumi2279@gmail.com lalu coba lagi.',
        });
      }
    } catch {
      setStatusMsg({
        kind: 'error',
        text: 'Gagal memeriksa status verifikasi. Periksa koneksi internet Anda.',
      });
    } finally {
      setIsAuthBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setStatusMsg(null);
    onClearExternalAuthError?.();
    setIsAuthBusy(true);
    try {
      await onSignInGoogle();
    } catch (err) {
      const text = formatAuthErrorMessage(err);
      if (text) {
        setStatusMsg({ kind: 'error', text });
      }
    } finally {
      setIsAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setStatusMsg(null);
    onClearExternalAuthError?.();
    setIsAuthBusy(true);
    try {
      await onSignOut();
    } finally {
      setIsAuthBusy(false);
    }
  };

  const handleSwitchToOwner = async () => {
    setStatusMsg(null);
    onClearExternalAuthError?.();
    setIsAuthBusy(true);
    try {
      await onSignOut();
      setEmailInput(OWNER_EMAIL);
      setPasswordInput('');
    } finally {
      setIsAuthBusy(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900">
            Database Kode Ekspedisi Aplikasi
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
            Langsung tersimpan di database aplikasi (tanpa impor dari Sheet) sehingga deteksi otomatis jauh lebih cepat. Contoh: kata kunci{' '}
            <span className="font-mono text-slate-800">C1</span> →{' '}
            <span className="font-semibold text-slate-800">LION</span> membaca{' '}
            <span className="font-mono text-slate-800">C1465585</span> sebagai{' '}
            <span className="font-semibold text-slate-800">LION</span>. Angka semua otomatis{' '}
            <span className="font-semibold text-slate-800">JNE</span>.
          </p>
        </div>

        {authReady && (isOwner || isOwnerUnverified) && (
          <button
            type="button"
            disabled={isAuthBusy}
            onClick={() => void handleSignOut()}
            className="min-h-[38px] px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Keluar</span>
          </button>
        )}
      </div>

      {/* Owner status / access gate */}
      {isOwner ? (
        <form onSubmit={(e) => void handleAddRule(e)} className="grid grid-cols-12 gap-2">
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
            disabled={isSaving || !prefixInput.trim() || !nameInput.trim()}
            aria-label="Simpan kode ekspedisi"
            className="col-span-2 h-11 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 text-white flex items-center justify-center transition-colors"
          >
            <Plus className="w-5 h-5" />
          </button>
        </form>
      ) : isOwnerUnverified ? (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-3 text-xs text-amber-950 leading-relaxed">
          <div className="flex items-start gap-2.5">
            <MailCheck className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <p>
              Akun <span className="font-mono font-semibold">{OWNER_EMAIL}</span> sudah masuk, tetapi emailnya belum diverifikasi. Lakukan verifikasi sekali saja agar akses hapus &amp; ubah aturan aktif penuh di database.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isAuthBusy}
              onClick={() => void handleSendVerification()}
              className="min-h-[40px] px-3.5 rounded-xl bg-amber-700 hover:bg-amber-800 disabled:opacity-50 text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              Kirim Link Verifikasi
            </button>
            <button
              type="button"
              disabled={isAuthBusy}
              onClick={() => void handleCheckVerification()}
              className="min-h-[40px] px-3.5 rounded-xl border border-amber-400 bg-white hover:bg-amber-100 disabled:opacity-50 text-amber-950 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isAuthBusy ? 'animate-spin' : ''}`} />
              <span>Cek Status Verifikasi</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
          <div className="flex items-start gap-2.5 text-xs text-slate-700 leading-relaxed">
            <Lock className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
            <p>
              {userEmail ? (
                <>
                  Saat ini masuk sebagai{' '}
                  <span className="font-mono font-semibold text-slate-900">{userEmail}</span>{' '}
                  (bukan pemilik). Masuk dengan email pemilik{' '}
                  <span className="font-mono font-semibold text-slate-900">{OWNER_EMAIL}</span>{' '}
                  untuk mengubah kode ekspedisi &amp; menghapus/menyetujui data scan.
                </>
              ) : (
                <>
                  Karyawan bisa langsung scan &amp; cek riwayat tanpa login. Masuk di bawah khusus pemilik ({OWNER_EMAIL}) untuk ubah kode ekspedisi &amp; hapus/setujui data scan.
                </>
              )}
            </p>
          </div>

          {userEmail ? (
            <button
              type="button"
              disabled={isAuthBusy}
              onClick={() => void handleSwitchToOwner()}
              className="min-h-[40px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold transition-colors"
            >
              Ganti ke {OWNER_EMAIL}
            </button>
          ) : (
            <form onSubmit={(e) => void handleEmailSignIn(e)} className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="email"
                  autoComplete="username"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder={OWNER_EMAIL}
                  aria-label="Email pemilik"
                  className="h-11 px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
                />
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    placeholder="Password pemilik"
                    aria-label="Password pemilik"
                    className="w-full h-11 pl-3 pr-10 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Sembunyikan password' : 'Lihat password'}
                    className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] rounded-lg text-slate-500 hover:text-slate-800 flex items-center justify-center"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={isAuthBusy || !emailInput.trim() || !passwordInput}
                  className="min-h-[42px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>{isAuthBusy ? 'Memproses...' : 'Masuk Pemilik'}</span>
                </button>
                <button
                  type="button"
                  disabled={isAuthBusy}
                  onClick={() => void handleGoogleSignIn()}
                  className="min-h-[42px] px-3.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-50 text-slate-800 text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  Atau masuk dengan Google
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {(statusMsg || externalAuthError) && (
        <div
          role={statusMsg?.kind === 'ok' && !externalAuthError ? 'status' : 'alert'}
          className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-start gap-2 leading-relaxed ${
            externalAuthError || statusMsg?.kind === 'error'
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          {!externalAuthError && statusMsg?.kind === 'ok' ? (
            <Check className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{externalAuthError || statusMsg?.text}</span>
        </div>
      )}

      {isLoading && rules.length === 0 ? (
        <div className="space-y-2" aria-label="Memuat database ekspedisi">
          <div className="h-10 rounded-xl bg-slate-100 animate-pulse" />
          <div className="h-10 rounded-xl bg-slate-100 animate-pulse" />
        </div>
      ) : rules.length > 0 ? (
        <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
          {rules.map((rule) => (
            <li
              key={rule.prefix}
              className="px-3.5 py-2 flex items-center justify-between gap-3 bg-white"
            >
              <p className="text-xs font-mono text-slate-900">
                <span className="font-bold text-teal-800">{rule.prefix}</span>
                <span className="text-slate-400 mx-2">→</span>
                <span className="font-semibold">{rule.name}</span>
              </p>
              {isOwner && (
                <button
                  type="button"
                  disabled={deletingPrefix === rule.prefix}
                  onClick={() => void handleRemoveRule(rule.prefix)}
                  aria-label={`Hapus kata kunci ${rule.prefix}`}
                  className="min-h-[36px] min-w-[36px] rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50 disabled:opacity-40 flex items-center justify-center transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      {/* Always-visible core built-in rules so user immediately sees all 6 mappings are active */}
      <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-semibold text-slate-700">
            Aturan bawaan aktif (otomatis di semua HP)
          </p>
          {isOwner && missingCoreRules.length > 0 && (
            <button
              type="button"
              disabled={isSeedingCore}
              onClick={() => void handleSeedCoreRules()}
              className="text-[11px] font-semibold text-teal-800 hover:underline underline-offset-2 whitespace-nowrap disabled:opacity-50"
            >
              {isSeedingCore ? 'Menyimpan...' : 'Simpan ke Database'}
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-1 text-xs font-mono text-slate-800">
          {CORE_DEFAULT_RULES.map((rule) => (
            <p key={rule.prefix} className="truncate">
              <span className="font-bold text-teal-800">{rule.prefix}</span>
              <span className="text-slate-400 mx-1">=</span>
              <span>{rule.name}</span>
            </p>
          ))}
          <p className="truncate">
            <span className="font-bold text-teal-800">ANGKA</span>
            <span className="text-slate-400 mx-1">=</span>
            <span>JNE</span>
          </p>
        </div>
      </div>
    </div>
  );
}

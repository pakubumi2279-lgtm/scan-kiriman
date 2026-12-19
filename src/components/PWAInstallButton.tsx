import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../lib/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        aria-label="Pasang aplikasi di HP"
        title="Pasang aplikasi di layar utama HP"
        className="min-h-[34px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 text-teal-800 bg-teal-50 hover:bg-teal-100 transition-colors"
      >
        <Download className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Pasang App</span>
      </button>

      {showGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="install-guide-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 shadow-xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <h3
                id="install-guide-title"
                className="text-base font-bold text-slate-900"
              >
                Pasang di Layar Utama HP
              </h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Tutup panduan"
                className="min-h-[32px] min-w-[32px] rounded-lg text-slate-500 hover:bg-slate-100 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="text-xs text-slate-700 leading-relaxed space-y-2 list-decimal list-inside">
                <li>
                  Pastikan aplikasi dibuka lewat browser <strong>Safari</strong>.
                </li>
                <li>
                  Tekan tombol{' '}
                  <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                    Bagikan <Share className="w-3.5 h-3.5" />
                  </span>{' '}
                  di bagian bawah layar.
                </li>
                <li>
                  Gulir lalu pilih <strong>Tambahkan ke Layar Utama</strong> →{' '}
                  <strong>Tambah</strong>.
                </li>
              </ol>
            ) : (
              <ol className="text-xs text-slate-700 leading-relaxed space-y-2 list-decimal list-inside">
                <li>
                  Buka link <strong>https://scan-kiriman.vercel.app</strong>{' '}
                  langsung di <strong>Google Chrome</strong>.
                </li>
                <li>
                  Tekan ikon <strong>titik tiga (⋮)</strong> di kanan atas Chrome.
                </li>
                <li>
                  Pilih <strong>Instal aplikasi</strong> atau{' '}
                  <strong>Tambahkan ke layar utama</strong> →{' '}
                  <strong>Instal</strong>.
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full min-h-[44px] rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold transition-colors"
            >
              Mengerti
            </button>
          </div>
        </div>
      )}
    </>
  );
}

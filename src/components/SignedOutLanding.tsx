import { Camera, FileSpreadsheet, ShieldAlert, CalendarCheck2 } from 'lucide-react';
import { GoogleSignInButton } from './GoogleSignInButton';

interface SignedOutLandingProps {
  onSignIn: () => void;
  isSigningIn: boolean;
  notice: string | null;
}

export function SignedOutLanding({
  onSignIn,
  isSigningIn,
  notice,
}: SignedOutLandingProps) {
  return (
    <div className="min-h-screen bg-[#F6F7F9] text-slate-900 flex flex-col">
      <header className="h-14 border-b border-slate-200 bg-white/90 backdrop-blur-md">
        <div className="max-w-5xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between">
          <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            Scan Resi Sheets
          </span>
          <span className="text-xs text-slate-500 whitespace-nowrap shrink-0">
            Google Sheets Sync
          </span>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-10 sm:py-16">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          <div className="lg:col-span-7 space-y-6">
            <div className="space-y-3">
              <p className="text-xs font-medium text-teal-700">
                Pencatatan resi pengiriman lewat kamera HP
              </p>
              <h1
                className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 leading-[1.15]"
                style={{ textWrap: 'balance' }}
              >
                Scan barcode resi langsung tersimpan otomatis ke Google Sheets
              </h1>
              <p className="text-[15px] leading-relaxed text-slate-600 max-w-xl">
                Masuk dengan akun Google untuk menghubungkan spreadsheet Anda. Setiap resi yang
                discan otomatis mencatat tanggal hari ini ke kolom <span className="font-mono text-slate-800">TANGGAL</span> dan <span className="font-mono text-slate-800">RESI</span>, menolak resi ganda, dan siap dicek kembali per tanggal dari HP.
              </p>
            </div>

            <div className="pt-1 space-y-3">
              <GoogleSignInButton onClick={onSignIn} disabled={isSigningIn} />
              {notice && (
                <div
                  role="alert"
                  className="text-sm text-red-900 bg-red-50 border border-red-200 rounded-xl px-4 py-3 max-w-md leading-relaxed"
                >
                  {notice}
                </div>
              )}
              <p className="text-xs text-slate-500 max-w-md leading-relaxed">
                Akses hanya digunakan untuk membaca dan menyimpan data resi pada Google Sheets pilihan Anda. Jika jendela login tertutup atau tidak muncul di tampilan preview, buka aplikasi di tab browser baru (Chrome/Safari).
              </p>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
              <h2 className="text-sm font-semibold text-slate-900">
                Alur kerja harian
              </h2>

              <ul className="divide-y divide-slate-100">
                <li className="py-3.5 first:pt-0 flex items-start gap-3.5">
                  <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                    <Camera className="w-[18px] h-[18px]" strokeWidth={1.75} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">
                      Kamera scan cepat di HP
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                      Membaca barcode 1D dan QR code resi kurir secara langsung lewat kamera belakang.
                    </p>
                  </div>
                </li>

                <li className="py-3.5 flex items-start gap-3.5">
                  <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                    <ShieldAlert className="w-[18px] h-[18px]" strokeWidth={1.75} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">
                      Notifikasi resi ganda
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                      Peringatan suara, getar, dan info tanggal scan sebelumnya bila resi sudah pernah masuk.
                    </p>
                  </div>
                </li>

                <li className="py-3.5 flex items-start gap-3.5">
                  <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                    <FileSpreadsheet className="w-[18px] h-[18px]" strokeWidth={1.75} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">
                      Otomatis terkait Google Drive & Sheets
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                      Spreadsheet ditemukan otomatis dari Google Drive tanpa perlu tempel link manual.
                    </p>
                  </div>
                </li>

                <li className="py-3.5 last:pb-0 flex items-start gap-3.5">
                  <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                    <CalendarCheck2 className="w-[18px] h-[18px]" strokeWidth={1.75} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">
                      Cek hasil per tanggal
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                      Pilih tanggal untuk melihat daftar resi, mencari nomor, atau mengunduh CSV.
                    </p>
                  </div>
                </li>
              </ul>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

import { initializeApp } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

const SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.readonly',
];

const provider = new GoogleAuthProvider();
for (const scope of SCOPES) {
  provider.addScope(scope);
}
provider.setCustomParameters({
  prompt: 'select_account consent',
  include_granted_scopes: 'true',
});

// Keep access token strictly in memory (never in localStorage or sessionStorage)
let isSigningIn = false;
let cachedAccessToken: string | null = null;

export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
};

export const googleSignIn = async (): Promise<{ user: User; accessToken: string }> => {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error(
        'Izin akses Google Sheets / Google Drive tidak diterima dari jendela login. Pastikan semua kotak centang izin dipilih lalu coba lagi.'
      );
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (error) {
    console.error('Google Sign-In failed:', error);
    throw error;
  } finally {
    isSigningIn = false;
  }
};

export function formatAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  const message = (err as { message?: string })?.message || '';

  switch (code) {
    case 'auth/popup-blocked':
      return 'Jendela masuk Google diblokir browser. Izinkan pop-up untuk situs ini atau buka link aplikasi di tab Chrome/Safari baru. (popup-blocked)';
    case 'auth/popup-closed-by-user':
      return 'Jendela masuk Google tertutup sebelum selesai. Silakan tekan Sign in with Google lagi dan tunggu hingga kembali otomatis. (popup-closed)';
    case 'auth/cancelled-popup-request':
      return 'Permintaan masuk sebelumnya dibatalkan. Silakan tekan Sign in with Google sekali lagi. (cancelled-popup)';
    case 'auth/unauthorized-domain':
      return `Domain ${window.location.hostname} belum didaftarkan untuk login Google. Tambahkan domain tersebut di Firebase Console (Authentication → Settings → Authorized domains) dan di Google Cloud Console (Credentials → Authorized JavaScript origins). (unauthorized-domain)`;
    case 'auth/operation-not-supported-in-this-environment':
      return 'Browser atau tampilan preview ini tidak mendukung pop-up login Google. Buka link aplikasi langsung di browser Chrome/Safari. (unsupported-env)';
    case 'auth/network-request-failed':
      return 'Koneksi jaringan terganggu saat menghubungi Google. Periksa internet Anda lalu coba lagi. (network-error)';
    case 'auth/internal-error':
      return 'Terjadi kendala sementara dari layanan login Google. Coba muat ulang halaman atau buka di tab browser baru. (internal-error)';
    case 'auth/configuration-not-found':
    case 'auth/invalid-api-key':
      return `Konfigurasi login Google belum aktif sepenuhnya. (${code.replace('auth/', '')})`;
    default:
      if (message) {
        return code ? `${message} (${code.replace('auth/', '')})` : message;
      }
      return 'Gagal masuk dengan Google. Coba buka link aplikasi di tab browser baru lalu ulangi.';
  }
}

export const getAccessToken = (): string | null => cachedAccessToken;

export const clearAccessToken = (): void => {
  cachedAccessToken = null;
};

export const logout = async (): Promise<void> => {
  await auth.signOut();
  cachedAccessToken = null;
};

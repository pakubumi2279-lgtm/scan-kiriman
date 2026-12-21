import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  sendEmailVerification,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Unsubscribe,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { CourierRule, DeleteRequest, ScanRecord } from '../types';

export const OWNER_EMAIL = 'pakubumi2279@gmail.com';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
void setPersistence(auth, browserLocalPersistence).catch(() => {});

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export function isVerifiedOwner(user: User | null): boolean {
  if (!user || !user.email) return false;
  return (
    user.emailVerified === true &&
    user.email.trim().toLowerCase() === OWNER_EMAIL
  );
}

export function formatAuthErrorMessage(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const msg = err instanceof Error ? err.message : String(err);
  const combined = `${code} ${msg}`;

  if (/popup-closed-by-user|cancelled-popup-request/i.test(combined)) {
    return '';
  }
  if (/unauthorized-domain/i.test(combined)) {
    const host =
      typeof window !== 'undefined' ? window.location.hostname : 'domain ini';
    return `Domain "${host}" belum didaftarkan di Firebase Console → Authentication → Settings → Authorized domains. Tambahkan "${host}" lalu coba masuk lagi.`;
  }
  if (/popup-blocked/i.test(combined)) {
    return 'Browser memblokir jendela login Google. Izinkan pop-up untuk situs ini (atau buka lewat Google Chrome), lalu tekan Masuk Pemilik lagi.';
  }
  if (/network-request-failed/i.test(combined)) {
    return 'Koneksi internet bermasalah saat menghubungi Google. Periksa jaringan lalu coba lagi.';
  }
  if (/operation-not-supported-in-this-environment/i.test(combined)) {
    return 'Browser ini tidak mendukung login pop-up Google. Buka link aplikasi langsung di Google Chrome.';
  }
  if (/operation-not-allowed/i.test(combined)) {
    return 'Metode login ini belum diaktifkan di Firebase Console → Authentication → Sign-in method. Aktifkan Email/Password lalu klik Simpan.';
  }
  if (/invalid-credential|wrong-password|user-not-found/i.test(combined)) {
    return 'Email atau password salah, atau akun pemilik belum ditambahkan di Firebase Console → Authentication → Users.';
  }
  if (/invalid-email/i.test(combined)) {
    return 'Format email tidak valid.';
  }
  if (/too-many-requests/i.test(combined)) {
    return 'Terlalu banyak percobaan gagal. Tunggu beberapa menit lalu coba lagi.';
  }
  return `Gagal masuk${code ? ` (${code})` : ''}. Periksa email/password lalu coba lagi.`;
}

export function isOwnerEmailUnverified(user: User | null): boolean {
  if (!user || !user.email) return false;
  return (
    user.email.trim().toLowerCase() === OWNER_EMAIL &&
    user.emailVerified !== true
  );
}

export async function signInOwnerWithEmailPassword(
  email: string,
  password: string
): Promise<User> {
  const cleanEmail = email.trim().toLowerCase();
  const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
  return cred.user;
}

export async function sendOwnerVerificationEmail(): Promise<void> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Silakan masuk terlebih dahulu.');
  }
  await sendEmailVerification(user);
}

export async function reloadOwnerVerificationStatus(): Promise<User | null> {
  const user = auth.currentUser;
  if (!user) return null;
  await user.reload();
  await user.getIdToken(true);
  return auth.currentUser;
}

export async function signInOwnerWithGoogle(): Promise<User> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({
    prompt: 'select_account',
    login_hint: OWNER_EMAIL,
  });
  const cred = await signInWithPopup(auth, provider);
  return cred.user;
}

export async function signOutAccount(): Promise<void> {
  await signOut(auth);
}

/**
 * Sanitizes a courier keyword into a Firestore rule document ID matching ^[A-Z0-9_-]{1,32}$.
 */
export function normalizeRulePrefix(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 32);
}

/**
 * Converts a tracking number (resi) into a deterministic, safe Firestore doc ID
 * matching ^[a-zA-Z0-9_-]{1,128}$. Prevents duplicate scans atomically across devices.
 */
export function resiToScanDocId(rawResi: string): string {
  const clean = rawResi.trim().toUpperCase();
  const safe = clean.replace(/[^A-Z0-9_-]/g, '_').replace(/_+/g, '_');
  const trimmed = safe.replace(/^_+|_+$/g, '') || 'RESI';
  if (trimmed.length <= 100 && safe === clean) {
    return trimmed;
  }
  // Append deterministic short hash whenever characters were sanitized or truncated
  let hash = 5381;
  for (let i = 0; i < clean.length; i++) {
    hash = ((hash << 5) + hash + clean.charCodeAt(i)) >>> 0;
  }
  const suffix = hash.toString(36).toUpperCase();
  return `${trimmed.slice(0, 90)}_${suffix}`.slice(0, 128);
}

export function subscribeCourierRules(
  onUpdate: (rules: CourierRule[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const colPath = 'courierRules';
  const q = query(collection(db, colPath), limit(200));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: CourierRule[] = [];
      snapshot.forEach((snap) => {
        const data = snap.data() as { prefix?: string; name?: string };
        const prefix = String(data.prefix || snap.id).trim().toUpperCase();
        const name = String(data.name || '').trim().toUpperCase();
        if (prefix && name) {
          list.push({ prefix, name });
        }
      });
      list.sort((a, b) => b.prefix.length - a.prefix.length || a.prefix.localeCompare(b.prefix));
      onUpdate(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, colPath);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function saveCourierRule(
  rawPrefix: string,
  rawName: string
): Promise<void> {
  const prefix = normalizeRulePrefix(rawPrefix);
  const name = rawName.trim().toUpperCase().slice(0, 60);
  if (!prefix) {
    throw new Error('Kata kunci hanya boleh berisi huruf, angka, "_" atau "-" (1–32 karakter).');
  }
  if (!name) {
    throw new Error('Nama ekspedisi wajib diisi.');
  }

  const path = `courierRules/${prefix}`;
  const ref = doc(db, 'courierRules', prefix);
  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        name,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        prefix,
        name,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      path
    );
  }
}

export async function removeCourierRule(rawPrefix: string): Promise<void> {
  const prefix = normalizeRulePrefix(rawPrefix);
  if (!prefix) return;
  const path = `courierRules/${prefix}`;
  try {
    await deleteDoc(doc(db, 'courierRules', prefix));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeScans(
  onUpdate: (records: ScanRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const colPath = 'scans';
  const q = query(
    collection(db, colPath),
    orderBy('createdAt', 'desc'),
    limit(500)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list: ScanRecord[] = [];
      let index = snapshot.size;
      snapshot.forEach((snap) => {
        const data = snap.data() as {
          resi?: string;
          dateIso?: string;
          rawDate?: string;
          ekspedisi?: string;
          sheetRowNumber?: number;
          createdAt?: { toMillis?: () => number };
        };
        const resi = String(data.resi || '').trim();
        if (!resi) {
          index -= 1;
          return;
        }
        const sheetRow =
          typeof data.sheetRowNumber === 'number' && data.sheetRowNumber > 0
            ? data.sheetRowNumber
            : 0;
        const createdAtMs =
          data.createdAt && typeof data.createdAt.toMillis === 'function'
            ? data.createdAt.toMillis()
            : undefined;
        list.push({
          docId: snap.id,
          rowNumber: sheetRow > 0 ? sheetRow : index,
          sheetRowNumber: sheetRow > 0 ? sheetRow : undefined,
          rawDate: String(data.rawDate || '').trim(),
          dateIso: String(data.dateIso || '').trim(),
          resi,
          ekspedisi: String(data.ekspedisi || '').trim().toUpperCase(),
          createdAtMs,
        });
        index -= 1;
      });
      onUpdate(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, colPath);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function createScanInFirestore(input: {
  resi: string;
  dateIso: string;
  rawDate: string;
  ekspedisi: string;
}): Promise<{ status: 'created'; docId: string } | { status: 'duplicate'; existing: ScanRecord }> {
  const cleanResi = input.resi.trim().slice(0, 120);
  const cleanExp = input.ekspedisi.trim().toUpperCase().slice(0, 60);
  const docId = resiToScanDocId(cleanResi);
  const path = `scans/${docId}`;
  const ref = doc(db, 'scans', docId);

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      const data = existingSnap.data() as {
        resi?: string;
        dateIso?: string;
        rawDate?: string;
        ekspedisi?: string;
        sheetRowNumber?: number;
      };
      return {
        status: 'duplicate',
        existing: {
          docId,
          rowNumber:
            typeof data.sheetRowNumber === 'number' && data.sheetRowNumber > 0
              ? data.sheetRowNumber
              : 1,
          sheetRowNumber: data.sheetRowNumber,
          resi: String(data.resi || cleanResi),
          dateIso: String(data.dateIso || input.dateIso),
          rawDate: String(data.rawDate || input.rawDate),
          ekspedisi: String(data.ekspedisi || '').toUpperCase(),
        },
      };
    }

    await setDoc(ref, {
      resi: cleanResi,
      dateIso: input.dateIso,
      rawDate: input.rawDate,
      ekspedisi: cleanExp,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { status: 'created', docId };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateScanEkspedisiInFirestore(
  docId: string,
  rawEkspedisi: string
): Promise<void> {
  const path = `scans/${docId}`;
  const cleanExp = rawEkspedisi.trim().toUpperCase().slice(0, 60);
  try {
    await updateDoc(doc(db, 'scans', docId), {
      ekspedisi: cleanExp,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateScanSheetRowInFirestore(
  docId: string,
  sheetRowNumber: number
): Promise<void> {
  const safeRow = Math.floor(sheetRowNumber);
  if (safeRow <= 0 || safeRow > 10_000_000) return;
  const path = `scans/${docId}`;
  try {
    await updateDoc(doc(db, 'scans', docId), {
      sheetRowNumber: safeRow,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    // Non-fatal if non-owner scanned without sheetRowNumber update privilege
    console.warn('Skip sheetRowNumber update:', path, error);
  }
}

export async function deleteScanInFirestore(docId: string): Promise<void> {
  const path = `scans/${docId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'scans', docId));
    batch.delete(doc(db, 'deleteRequests', docId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteScansBatchInFirestore(
  docIds: string[]
): Promise<void> {
  const uniqueIds = Array.from(new Set(docIds.filter(Boolean)));
  if (uniqueIds.length === 0) return;
  const CHUNK_SIZE = 200; // 2 deletes per scan = 400 ops (< 500 batch limit)
  try {
    for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
      const slice = uniqueIds.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const docId of slice) {
        batch.delete(doc(db, 'scans', docId));
        batch.delete(doc(db, 'deleteRequests', docId));
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'scans');
  }
}

export async function backfillScanSheetRowsInFirestore(
  updates: Array<{ docId: string; sheetRowNumber: number }>
): Promise<void> {
  const valid = updates.filter(
    (u) =>
      Boolean(u.docId) &&
      Number.isFinite(u.sheetRowNumber) &&
      Math.floor(u.sheetRowNumber) > 0 &&
      Math.floor(u.sheetRowNumber) <= 10_000_000
  );
  if (valid.length === 0) return;
  const CHUNK_SIZE = 400;
  try {
    for (let i = 0; i < valid.length; i += CHUNK_SIZE) {
      const slice = valid.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const item of slice) {
        batch.update(doc(db, 'scans', item.docId), {
          sheetRowNumber: Math.floor(item.sheetRowNumber),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'scans');
  }
}

export function subscribeDeleteRequests(
  onUpdate: (requests: DeleteRequest[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const colPath = 'deleteRequests';
  const q = query(
    collection(db, colPath),
    orderBy('createdAt', 'desc'),
    limit(100)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list: DeleteRequest[] = [];
      snapshot.forEach((snap) => {
        const data = snap.data() as Partial<DeleteRequest>;
        const scanId = String(data.scanId || snap.id).trim();
        const resi = String(data.resi || '').trim();
        if (!scanId || !resi) return;
        list.push({
          scanId,
          resi,
          dateIso: String(data.dateIso || '').trim(),
          rawDate: String(data.rawDate || '').trim(),
          ekspedisi: String(data.ekspedisi || '').trim().toUpperCase(),
          reason: String(data.reason || '').trim(),
          status: 'pending',
        });
      });
      onUpdate(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, colPath);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function submitDeleteRequest(
  record: ScanRecord,
  rawReason: string
): Promise<void> {
  const scanId = record.docId;
  if (!scanId) {
    throw new Error('Data resi belum selesai tersimpan. Coba sebentar lagi.');
  }
  const path = `deleteRequests/${scanId}`;
  const cleanReason = rawReason.trim().slice(0, 200);
  try {
    await setDoc(doc(db, 'deleteRequests', scanId), {
      scanId,
      resi: record.resi.trim().slice(0, 120),
      dateIso: record.dateIso,
      rawDate: record.rawDate,
      ekspedisi: (record.ekspedisi || '').trim().toUpperCase().slice(0, 60),
      reason: cleanReason,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function approveDeleteRequest(scanId: string): Promise<void> {
  const path = `scans/${scanId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'scans', scanId));
    batch.delete(doc(db, 'deleteRequests', scanId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function rejectDeleteRequest(scanId: string): Promise<void> {
  const path = `deleteRequests/${scanId}`;
  try {
    await deleteDoc(doc(db, 'deleteRequests', scanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function submitDeleteRequestsBatch(
  records: ScanRecord[],
  rawReason: string
): Promise<number> {
  const valid = records.filter((r) => Boolean(r.docId));
  if (valid.length === 0) return 0;
  const cleanReason = rawReason.trim().slice(0, 200);
  const CHUNK_SIZE = 400;
  try {
    for (let i = 0; i < valid.length; i += CHUNK_SIZE) {
      const slice = valid.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const record of slice) {
        const scanId = record.docId!;
        batch.set(doc(db, 'deleteRequests', scanId), {
          scanId,
          resi: record.resi.trim().slice(0, 120),
          dateIso: record.dateIso,
          rawDate: record.rawDate,
          ekspedisi: (record.ekspedisi || '').trim().toUpperCase().slice(0, 60),
          reason: cleanReason,
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
    return valid.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'deleteRequests');
  }
}

export async function rejectDeleteRequestsBatch(
  scanIds: string[]
): Promise<void> {
  const uniqueIds = Array.from(new Set(scanIds.filter(Boolean)));
  if (uniqueIds.length === 0) return;
  const CHUNK_SIZE = 400;
  try {
    for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
      const slice = uniqueIds.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const scanId of slice) {
        batch.delete(doc(db, 'deleteRequests', scanId));
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'deleteRequests');
  }
}

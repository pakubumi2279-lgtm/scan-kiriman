export const STORAGE_OFFLINE_QUEUE_KEY = 'scan_resi_offline_queue_v1';
const MAX_OFFLINE_QUEUE_ITEMS = 2000;

export interface OfflineScanItem {
  /** Uppercase trimmed resi key for deduplication */
  key: string;
  resi: string;
  /** YYYY-MM-DD */
  dateIso: string;
  /** dd/mm/yyyy */
  rawDate: string;
  ekspedisi: string;
  createdAtMs: number;
  syncedToFirestore: boolean;
  firestoreDocId?: string;
  syncedToSheet: boolean;
}

export function loadOfflineQueue(): OfflineScanItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const result: OfflineScanItem[] = [];
    const seen = new Set<string>();
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const resi = String((item as Partial<OfflineScanItem>).resi || '').trim();
      if (!resi) continue;
      const key = resi.toUpperCase();
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({
        key,
        resi,
        dateIso: String((item as Partial<OfflineScanItem>).dateIso || '').trim(),
        rawDate: String((item as Partial<OfflineScanItem>).rawDate || '').trim(),
        ekspedisi: String((item as Partial<OfflineScanItem>).ekspedisi || '')
          .trim()
          .toUpperCase(),
        createdAtMs: Number((item as Partial<OfflineScanItem>).createdAtMs || Date.now()),
        syncedToFirestore: Boolean((item as Partial<OfflineScanItem>).syncedToFirestore),
        firestoreDocId: (item as Partial<OfflineScanItem>).firestoreDocId
          ? String((item as Partial<OfflineScanItem>).firestoreDocId)
          : undefined,
        syncedToSheet: Boolean((item as Partial<OfflineScanItem>).syncedToSheet),
      });
    }
    return result;
  } catch {
    return [];
  }
}

export function saveOfflineQueue(items: OfflineScanItem[]): void {
  try {
    const pruned = items.filter(
      (item) => !(item.syncedToFirestore && item.syncedToSheet)
    );
    const trimmed =
      pruned.length > MAX_OFFLINE_QUEUE_ITEMS
        ? pruned.slice(pruned.length - MAX_OFFLINE_QUEUE_ITEMS)
        : pruned;
    if (trimmed.length === 0) {
      localStorage.removeItem(STORAGE_OFFLINE_QUEUE_KEY);
    } else {
      localStorage.setItem(STORAGE_OFFLINE_QUEUE_KEY, JSON.stringify(trimmed));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function isLikelyNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  const msg = err instanceof Error ? err.message : String(err || '');
  return /offline|network|failed to fetch|unavailable|timeout|timed out|deadline|connection|err_internet|load failed|client is offline/i.test(
    msg
  );
}

export async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: number | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => {
          reject(new Error('Request timed out'));
        }, ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      window.clearTimeout(timer);
    }
  }
}

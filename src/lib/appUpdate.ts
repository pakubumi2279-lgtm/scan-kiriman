export const CURRENT_APP_VERSION: string =
  typeof __APP_BUILD_VERSION__ !== 'undefined' ? __APP_BUILD_VERSION__ : 'dev';

interface VersionManifest {
  version?: string;
}

export async function checkForAppUpdate(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
  if (!CURRENT_APP_VERSION || CURRENT_APP_VERSION === 'dev') return false;

  try {
    const res = await fetch(`/version.json?t=${Date.now()}`, {
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache',
      },
    });
    if (!res.ok) return false;
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) return false;

    const data = (await res.json()) as VersionManifest;
    const remoteVersion = String(data?.version || '').trim();
    if (!remoteVersion || remoteVersion === 'dev') return false;
    return remoteVersion !== CURRENT_APP_VERSION;
  } catch {
    return false;
  }
}

export function subscribeServiceWorkerUpdate(
  onUpdateAvailable: () => void
): () => void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return () => {};
  }

  let disposed = false;
  let activeReg: ServiceWorkerRegistration | null = null;
  let activeInstalling: ServiceWorker | null = null;

  const handleStateChange = () => {
    if (
      !disposed &&
      activeInstalling &&
      activeInstalling.state === 'installed' &&
      navigator.serviceWorker.controller
    ) {
      onUpdateAvailable();
    }
  };

  const handleUpdateFound = () => {
    if (!activeReg) return;
    if (activeInstalling) {
      activeInstalling.removeEventListener('statechange', handleStateChange);
    }
    activeInstalling = activeReg.installing;
    if (activeInstalling) {
      activeInstalling.addEventListener('statechange', handleStateChange);
    }
  };

  navigator.serviceWorker
    .getRegistration()
    .then((reg) => {
      if (disposed || !reg) return;
      activeReg = reg;
      if (reg.waiting && navigator.serviceWorker.controller) {
        onUpdateAvailable();
      }
      reg.addEventListener('updatefound', handleUpdateFound);
      reg.update().catch(() => {});
    })
    .catch(() => {});

  return () => {
    disposed = true;
    if (activeReg) {
      activeReg.removeEventListener('updatefound', handleUpdateFound);
    }
    if (activeInstalling) {
      activeInstalling.removeEventListener('statechange', handleStateChange);
    }
  };
}

export async function reloadAppToLatest(): Promise<void> {
  // Never clear localStorage — offline pending scans, Sheet link, and theme stay safe.
  try {
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      const reg = await Promise.race([
        navigator.serviceWorker.getRegistration(),
        new Promise<undefined>((resolve) =>
          window.setTimeout(() => resolve(undefined), 1500)
        ),
      ]);
      if (reg) {
        if (reg.waiting) {
          reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        }
        await Promise.race([
          reg.update().catch(() => {}),
          new Promise<void>((resolve) => window.setTimeout(resolve, 1500)),
        ]);
      }
    }
  } catch {
    // Ignore service worker update errors and proceed to reload
  }

  try {
    if (typeof window !== 'undefined' && 'caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
    }
  } catch {
    // Ignore cache API errors and proceed to reload
  }

  window.location.reload();
}

export type BackgroundMode = 'default' | 'color' | 'gradient' | 'image';

export interface ThemeSettings {
  mode: BackgroundMode;
  color: string;
  gradientId: string;
  imageDataUrl: string | null;
  overlayOpacity: number;
  overlayTone: 'light' | 'dark';
  blurPx: number;
}

export interface ColorPreset {
  id: string;
  label: string;
  hex: string;
}

export interface GradientPreset {
  id: string;
  label: string;
  css: string;
  themeColor: string;
}

export const THEME_STORAGE_KEY = 'scan_resi_theme_v1';

export const DEFAULT_THEME: ThemeSettings = {
  mode: 'default',
  color: '#F6F7F9',
  gradientId: 'mint',
  imageDataUrl: null,
  overlayOpacity: 0.25,
  overlayTone: 'light',
  blurPx: 0,
};

export const COLOR_PRESETS: ColorPreset[] = [
  { id: 'default', label: 'Abu Terang', hex: '#F6F7F9' },
  { id: 'mint', label: 'Mint Lembut', hex: '#ECFDF5' },
  { id: 'sky', label: 'Biru Langit', hex: '#EFF6FF' },
  { id: 'warm', label: 'Krem Hangat', hex: '#FFFBEB' },
  { id: 'rose', label: 'Merah Muda', hex: '#FFF1F2' },
  { id: 'lavender', label: 'Ungu Muda', hex: '#F5F3FF' },
  { id: 'teal-deep', label: 'Teal Tua', hex: '#115E59' },
  { id: 'slate-dark', label: 'Gelap', hex: '#1E293B' },
];

export const GRADIENT_PRESETS: GradientPreset[] = [
  {
    id: 'mint',
    label: 'Mint Segar',
    css: 'linear-gradient(135deg, #d1fae5 0%, #e0f2fe 50%, #f0fdfa 100%)',
    themeColor: '#0F766E',
  },
  {
    id: 'ocean',
    label: 'Samudra',
    css: 'linear-gradient(135deg, #0f766e 0%, #0369a1 55%, #1e3a8a 100%)',
    themeColor: '#0F766E',
  },
  {
    id: 'sunset',
    label: 'Senja',
    css: 'linear-gradient(135deg, #ffedd5 0%, #fecdd3 50%, #ede9fe 100%)',
    themeColor: '#BE123C',
  },
  {
    id: 'forest',
    label: 'Hutan',
    css: 'linear-gradient(135deg, #064e3b 0%, #0f766e 50%, #134e4a 100%)',
    themeColor: '#064E3B',
  },
  {
    id: 'sand',
    label: 'Pasir',
    css: 'linear-gradient(135deg, #fef3c7 0%, #f5f5f4 55%, #e2e8f0 100%)',
    themeColor: '#0F766E',
  },
  {
    id: 'night',
    label: 'Malam',
    css: 'linear-gradient(135deg, #0f172a 0%, #1e293b 55%, #134e4a 100%)',
    themeColor: '#0F172A',
  },
];

export function loadThemeSettings(): ThemeSettings {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (!raw) return DEFAULT_THEME;
    const parsed = JSON.parse(raw) as Partial<ThemeSettings>;
    const validModes: BackgroundMode[] = ['default', 'color', 'gradient', 'image'];
    const mode: BackgroundMode =
      parsed.mode && validModes.includes(parsed.mode)
        ? parsed.mode
        : 'default';
    const color =
      typeof parsed.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.color)
        ? parsed.color
        : DEFAULT_THEME.color;
    const gradientId =
      typeof parsed.gradientId === 'string' &&
      GRADIENT_PRESETS.some((g) => g.id === parsed.gradientId)
        ? parsed.gradientId
        : DEFAULT_THEME.gradientId;
    const imageDataUrl =
      typeof parsed.imageDataUrl === 'string' &&
      parsed.imageDataUrl.startsWith('data:image/')
        ? parsed.imageDataUrl
        : null;
    const overlayOpacity =
      typeof parsed.overlayOpacity === 'number' &&
      Number.isFinite(parsed.overlayOpacity)
        ? Math.min(0.8, Math.max(0, parsed.overlayOpacity))
        : DEFAULT_THEME.overlayOpacity;
    const overlayTone: 'light' | 'dark' =
      parsed.overlayTone === 'dark' ? 'dark' : 'light';
    const blurPx =
      typeof parsed.blurPx === 'number' && Number.isFinite(parsed.blurPx)
        ? Math.min(16, Math.max(0, Math.round(parsed.blurPx)))
        : 0;

    return {
      mode: mode === 'image' && !imageDataUrl ? 'default' : mode,
      color,
      gradientId,
      imageDataUrl,
      overlayOpacity,
      overlayTone,
      blurPx,
    };
  } catch {
    return DEFAULT_THEME;
  }
}

export function saveThemeSettings(theme: ThemeSettings): boolean {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(theme));
    return true;
  } catch {
    return false;
  }
}

export function applyThemeToDocument(theme: ThemeSettings): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const grad = GRADIENT_PRESETS.find((g) => g.id === theme.gradientId);

  let bgColor = DEFAULT_THEME.color;
  let bgGradient = 'none';
  let bgImage = 'none';
  let veil = 'rgba(255, 255, 255, 0)';
  let statusColor = '#0F766E';

  if (theme.mode === 'color') {
    bgColor = theme.color || DEFAULT_THEME.color;
    statusColor = theme.color || '#0F766E';
  } else if (theme.mode === 'gradient' && grad) {
    bgColor = grad.themeColor;
    bgGradient = grad.css;
    statusColor = grad.themeColor;
  } else if (theme.mode === 'image' && theme.imageDataUrl) {
    bgColor = theme.overlayTone === 'dark' ? '#0f172a' : '#f6f7f9';
    bgImage = `url("${theme.imageDataUrl}")`;
    const rgb = theme.overlayTone === 'dark' ? '15, 23, 42' : '255, 255, 255';
    veil = `rgba(${rgb}, ${theme.overlayOpacity.toFixed(2)})`;
    statusColor = theme.overlayTone === 'dark' ? '#0F172A' : '#0F766E';
  }

  root.style.setProperty('--app-bg-color', bgColor);
  root.style.setProperty('--app-bg-gradient', bgGradient);
  root.style.setProperty('--app-bg-image', bgImage);
  root.style.setProperty('--app-bg-blur', `${theme.blurPx}px`);
  root.style.setProperty('--app-bg-veil', veil);

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', statusColor);
  }
}

/**
 * Compresses any uploaded photo/image into a compact JPEG data URL (max 1280px)
 * so it fits reliably inside browser localStorage on Android phones.
 */
export async function compressBackgroundImage(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Pilih file gambar (JPG, PNG, atau WebP).');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gambar gagal dibaca.'));
      el.src = objectUrl;
    });

    const MAX_DIM = 1280;
    const scale = Math.min(1, MAX_DIM / Math.max(img.naturalWidth, img.naturalHeight));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Perangkat tidak mendukung pengolahan gambar.');
    }
    ctx.drawImage(img, 0, 0, width, height);

    let dataUrl = canvas.toDataURL('image/jpeg', 0.8);
    if (dataUrl.length > 1_800_000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.62);
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

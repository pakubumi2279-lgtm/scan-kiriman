import { ChangeEvent, useRef, useState } from 'react';
import { Check, ImagePlus, RotateCcw, Trash2, X } from 'lucide-react';
import {
  COLOR_PRESETS,
  compressBackgroundImage,
  DEFAULT_THEME,
  GRADIENT_PRESETS,
  ThemeSettings,
} from '../lib/theme';

interface ThemeModalProps {
  open: boolean;
  theme: ThemeSettings;
  storageWarning?: string | null;
  onChange: (next: ThemeSettings) => void;
  onClose: () => void;
}

type ThemeTab = 'color' | 'gradient' | 'image';

export function ThemeModal({
  open,
  theme,
  storageWarning = null,
  onChange,
  onClose,
}: ThemeModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [activeTab, setActiveTab] = useState<ThemeTab>(() =>
    theme.mode === 'gradient'
      ? 'gradient'
      : theme.mode === 'image'
        ? 'image'
        : 'color'
  );
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!open) return null;

  const handleUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    setIsProcessing(true);
    try {
      const dataUrl = await compressBackgroundImage(file);
      onChange({
        ...theme,
        mode: 'image',
        imageDataUrl: dataUrl,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal memuat gambar.'
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const handleRemoveImage = () => {
    onChange({
      ...theme,
      mode: 'default',
      imageDataUrl: null,
    });
  };

  const handleReset = () => {
    setErrorMsg(null);
    onChange(DEFAULT_THEME);
    setActiveTab('color');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="theme-modal-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/45 backdrop-blur-[2px] p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-md max-h-[88vh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
          <div>
            <h2
              id="theme-modal-title"
              className="text-base font-bold text-slate-900"
            >
              Warna &amp; Background
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Tersimpan otomatis di HP / perangkat ini
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pengaturan tampilan"
            className="min-h-[36px] min-w-[36px] rounded-xl text-slate-500 hover:bg-slate-100 flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode tabs */}
        <div className="px-5 pt-3.5">
          <div className="grid grid-cols-3 gap-1.5 bg-slate-100 p-1 rounded-xl">
            {(
              [
                { id: 'color', label: 'Warna' },
                { id: 'gradient', label: 'Gradien' },
                { id: 'image', label: 'Gambar' },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {activeTab === 'color' && (
            <div className="space-y-4">
              <div className="grid grid-cols-4 gap-2.5">
                {COLOR_PRESETS.map((preset) => {
                  const selected =
                    (theme.mode === 'default' && preset.id === 'default') ||
                    (theme.mode === 'color' &&
                      theme.color.toUpperCase() === preset.hex.toUpperCase());
                  const isDark =
                    preset.id === 'teal-deep' || preset.id === 'slate-dark';
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() =>
                        onChange({
                          ...theme,
                          mode: preset.id === 'default' ? 'default' : 'color',
                          color: preset.hex,
                        })
                      }
                      className={`rounded-xl p-1.5 border text-left transition-all ${
                        selected
                          ? 'border-teal-700 ring-2 ring-teal-700/20'
                          : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div
                        className="h-10 rounded-lg border border-black/10 flex items-center justify-center theme-swatch"
                        data-swatch={preset.id}
                      >
                        {selected && (
                          <Check
                            className={`w-4 h-4 ${isDark ? 'text-white' : 'text-teal-800'}`}
                          />
                        )}
                      </div>
                      <span className="block text-[10px] font-medium text-slate-700 mt-1 truncate text-center">
                        {preset.label}
                      </span>
                    </button>
                  );
                })}
              </div>

              <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 cursor-pointer">
                <div>
                  <span className="block text-xs font-semibold text-slate-800">
                    Pilih warna bebas
                  </span>
                  <span className="block text-[11px] text-slate-500 font-mono uppercase">
                    {theme.mode === 'color' ? theme.color : '#F6F7F9'}
                  </span>
                </div>
                <input
                  type="color"
                  aria-label="Pilih warna background bebas"
                  value={theme.mode === 'color' ? theme.color : '#F6F7F9'}
                  onChange={(e) =>
                    onChange({
                      ...theme,
                      mode: 'color',
                      color: e.target.value,
                    })
                  }
                  className="w-11 h-9 rounded-lg border border-slate-300 bg-white cursor-pointer p-0.5"
                />
              </label>
            </div>
          )}

          {activeTab === 'gradient' && (
            <div className="grid grid-cols-2 gap-2.5">
              {GRADIENT_PRESETS.map((grad) => {
                const selected =
                  theme.mode === 'gradient' && theme.gradientId === grad.id;
                const isLight =
                  grad.id === 'mint' ||
                  grad.id === 'sunset' ||
                  grad.id === 'sand';
                return (
                  <button
                    key={grad.id}
                    type="button"
                    onClick={() =>
                      onChange({
                        ...theme,
                        mode: 'gradient',
                        gradientId: grad.id,
                      })
                    }
                    className={`rounded-xl p-1.5 border transition-all ${
                      selected
                        ? 'border-teal-700 ring-2 ring-teal-700/20'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div
                      className="h-14 rounded-lg border border-black/10 flex items-center justify-center theme-gradient-swatch"
                      data-gradient={grad.id}
                    >
                      {selected && (
                        <Check
                          className={`w-4 h-4 ${isLight ? 'text-slate-900' : 'text-white'}`}
                        />
                      )}
                    </div>
                    <span className="block text-xs font-medium text-slate-700 mt-1.5 text-center">
                      {grad.label}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {activeTab === 'image' && (
            <div className="space-y-4">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={(e) => void handleUpload(e)}
                className="hidden"
              />

              <button
                type="button"
                disabled={isProcessing}
                onClick={() => fileInputRef.current?.click()}
                className="w-full min-h-[48px] px-4 rounded-xl border border-dashed border-teal-500 bg-teal-50/70 hover:bg-teal-50 text-teal-900 text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
              >
                <ImagePlus className="w-4 h-4" />
                <span>
                  {isProcessing
                    ? 'Memproses gambar...'
                    : theme.imageDataUrl
                      ? 'Ganti Gambar Background'
                      : 'Pilih Gambar dari Galeri / File'}
                </span>
              </button>

              {theme.imageDataUrl && (
                <div className="space-y-3">
                  <div className="relative rounded-xl overflow-hidden border border-slate-200 h-28 bg-slate-100">
                    <img
                      src={theme.imageDataUrl}
                      alt="Pratinjau background"
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={handleRemoveImage}
                      className="absolute top-2 right-2 min-h-[34px] px-2.5 rounded-lg bg-slate-900/75 hover:bg-slate-900 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Hapus</span>
                    </button>
                  </div>

                  {theme.mode !== 'image' && (
                    <button
                      type="button"
                      onClick={() => onChange({ ...theme, mode: 'image' })}
                      className="w-full min-h-[40px] rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold transition-colors"
                    >
                      Gunakan Gambar Ini
                    </button>
                  )}

                  <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-800">
                        Lapisan baca
                      </span>
                      <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-lg p-0.5">
                        <button
                          type="button"
                          onClick={() =>
                            onChange({
                              ...theme,
                              mode: 'image',
                              overlayTone: 'light',
                            })
                          }
                          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                            theme.overlayTone === 'light'
                              ? 'bg-slate-900 text-white'
                              : 'text-slate-600'
                          }`}
                        >
                          Terang
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onChange({
                              ...theme,
                              mode: 'image',
                              overlayTone: 'dark',
                            })
                          }
                          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                            theme.overlayTone === 'dark'
                              ? 'bg-slate-900 text-white'
                              : 'text-slate-600'
                          }`}
                        >
                          Gelap
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] text-slate-600 tabular-nums">
                        <span>Kepekatan lapisan</span>
                        <span>{Math.round(theme.overlayOpacity * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={80}
                        step={5}
                        value={Math.round(theme.overlayOpacity * 100)}
                        onChange={(e) =>
                          onChange({
                            ...theme,
                            mode: 'image',
                            overlayOpacity: Number(e.target.value) / 100,
                          })
                        }
                        className="w-full accent-teal-700"
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] text-slate-600 tabular-nums">
                        <span>Blur foto</span>
                        <span>{theme.blurPx}px</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={16}
                        step={1}
                        value={theme.blurPx}
                        onChange={(e) =>
                          onChange({
                            ...theme,
                            mode: 'image',
                            blurPx: Number(e.target.value),
                          })
                        }
                        className="w-full accent-teal-700"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {(errorMsg || storageWarning) && (
            <p
              role="alert"
              className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950"
            >
              {errorMsg || storageWarning}
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-100 flex items-center justify-between gap-2 pb-safe">
          <button
            type="button"
            onClick={handleReset}
            className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Standar</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold transition-colors"
          >
            Selesai
          </button>
        </div>
      </div>
    </div>
  );
}

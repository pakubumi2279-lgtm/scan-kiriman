import { useState } from 'react';
import { ConfirmDialogState } from '../types';

interface ConfirmModalProps {
  dialog: ConfirmDialogState | null;
  onClose: () => void;
}

export function ConfirmModal({ dialog, onClose }: ConfirmModalProps) {
  const [isBusy, setIsBusy] = useState(false);

  if (!dialog || !dialog.open) return null;

  const isDanger = dialog.tone === 'danger';

  const handleConfirm = async () => {
    setIsBusy(true);
    try {
      await dialog.onConfirm();
    } finally {
      setIsBusy(false);
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 p-6 pb-8 sm:pb-6 shadow-xl">
        <div className="w-10 h-1 bg-slate-200 rounded-full mx-auto mb-4 sm:hidden" />
        <h3
          id="confirm-dialog-title"
          className="text-base font-bold text-slate-900"
        >
          {dialog.title}
        </h3>
        <p className="mt-2 text-sm text-slate-600 leading-relaxed">
          {dialog.description}
        </p>

        <div className="mt-6 flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5">
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            className="min-h-[44px] px-5 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors disabled:opacity-60 whitespace-nowrap"
          >
            {dialog.cancelLabel || 'Batal'}
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={handleConfirm}
            className={`min-h-[44px] px-5 rounded-xl text-sm font-semibold text-white transition-colors disabled:opacity-60 whitespace-nowrap ${
              isDanger
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-teal-700 hover:bg-teal-800'
            }`}
          >
            {isBusy ? 'Memproses...' : dialog.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

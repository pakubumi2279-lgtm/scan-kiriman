import { FormEvent, useState } from 'react';
import { ShieldAlert, X } from 'lucide-react';
import { ScanRecord } from '../types';
import { formatDisplayDate } from '../lib/dateAndAudio';
import { OWNER_EMAIL } from '../lib/firebase';

interface DeleteRequestModalProps {
  record: ScanRecord | null;
  onClose: () => void;
  onSubmit: (record: ScanRecord, reason: string) => Promise<void>;
}

export function DeleteRequestModal({
  record,
  onClose,
  onSubmit,
}: DeleteRequestModalProps) {
  const [reason, setReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!record) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      await onSubmit(record, reason);
      setReason('');
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-request-title"
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-xl p-5 sm:p-6 space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="delete-request-title"
                className="text-base font-bold text-slate-900"
              >
                Minta persetujuan hapus
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                Resi <span className="font-mono font-semibold text-slate-800">{record.resi}</span> ({formatDisplayDate(record.dateIso)}
                {record.ekspedisi ? ` · ${record.ekspedisi}` : ''}) belum dihapus sampai disetujui oleh pemilik{' '}
                <span className="font-mono text-slate-800">{OWNER_EMAIL}</span>.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="min-h-[36px] min-w-[36px] rounded-lg text-slate-400 hover:bg-slate-100 flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="delete-reason-input"
            className="block text-xs font-semibold text-slate-700"
          >
            Alasan hapus (opsional)
          </label>
          <input
            id="delete-reason-input"
            type="text"
            maxLength={200}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Contoh: Salah scan / paket dibatalkan"
            className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500"
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="min-h-[44px] px-4 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:bg-slate-300 text-white text-xs font-semibold transition-colors"
          >
            {isSubmitting ? 'Mengirim...' : 'Kirim Permintaan'}
          </button>
        </div>
      </form>
    </div>
  );
}

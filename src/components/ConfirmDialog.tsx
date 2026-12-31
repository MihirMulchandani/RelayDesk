import { X } from 'lucide-react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  details?: Array<{ label: string; value: string }>;
  confirmLabel: string;
  destructive?: boolean;
  isBusy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  details,
  confirmLabel,
  destructive = false,
  isBusy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full max-w-md bg-white border border-[#E7E3DC] p-6 md:p-7">
        <div className="flex items-start justify-between gap-4 mb-4">
          <h2
            id="confirm-dialog-title"
            className="font-serif text-xl font-medium text-[#1C1917]"
          >
            {title}
          </h2>
          <button
            type="button"
            onClick={onCancel}
            disabled={isBusy}
            aria-label="Close dialog"
            className="p-1 text-[#78716C] hover:text-[#1C1917] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-sm text-[#57534E] leading-relaxed mb-5">
          {description}
        </p>

        {details && details.length > 0 && (
          <dl className="border-t border-b border-[#E7E3DC] divide-y divide-[#E7E3DC] mb-6 text-sm">
            {details.map((row) => (
              <div key={row.label} className="py-2.5 flex items-baseline justify-between gap-4">
                <dt className="text-[#78716C] shrink-0">{row.label}</dt>
                <dd className="text-[#1C1917] text-right font-medium truncate">
                  {row.value}
                </dd>
              </div>
            ))}
          </dl>
        )}

        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={isBusy}
            className="px-4 py-2 text-sm font-medium text-[#57534E] border border-[#E7E3DC] rounded-md hover:border-[#1C1917] hover:text-[#1C1917] transition-colors whitespace-nowrap"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isBusy}
            className={`px-4 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap disabled:opacity-60 ${
              destructive
                ? 'bg-[#991B1B] text-white hover:bg-[#7F1D1D]'
                : 'bg-[#1C1917] text-[#FBF9F5] hover:bg-[#292524]'
            }`}
          >
            {isBusy ? 'Working…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

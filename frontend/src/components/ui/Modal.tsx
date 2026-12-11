import { useId, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useDialogFocus } from './useDialogFocus';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
}

export function Modal({ open, onClose, title, description, children, footer }: ModalProps) {
  const id = useId();
  const overlay = useDialogFocus(open, onClose);

  if (!open) return null;

  return createPortal(
    <div
      ref={overlay}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#080808]/65 p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={id}
      aria-describedby={description ? id + '-description' : undefined}
      onClick={onClose}
    >
      <div
        data-dialog-panel
        tabIndex={-1}
        className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-[#D9D9D6] bg-[#FFFFFF] shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[#D9D9D6] px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="min-w-0">
            <h2 id={id} className="font-display text-base font-semibold text-[#080808] sm:text-lg">
              {title}
            </h2>
            {description && <p id={id + '-description'} className="mt-0.5 text-xs text-[#525252]">{description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#525252] transition-colors hover:bg-[#F2F2EF] hover:text-[#080808]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 text-sm text-[#080808] sm:px-5">
          {children}
        </div>
        {footer && (
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2.5 border-t border-[#D9D9D6] bg-[#F2F2EF] px-4 py-3 sm:px-5 sm:py-3.5">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

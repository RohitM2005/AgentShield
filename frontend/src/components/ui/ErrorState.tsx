import { AlertCircle } from 'lucide-react';
import { Button } from './Button';

interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
}

export function ErrorState({ title = 'Request failed', message, onRetry }: ErrorStateProps) {
  return (
    <div
      role="alert"
      className="flex min-w-0 flex-col items-start justify-between gap-4 rounded-xl border border-[#EF4444]/35 bg-[#EF4444]/5 p-4 sm:flex-row sm:items-center sm:p-5"
    >
      <div className="flex min-w-0 items-start gap-3">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#B91C1C]" aria-hidden="true" />
        <div className="min-w-0">
          <h3 className="font-display text-sm font-semibold text-[#080808]">{title}</h3>
          <p className="mt-0.5 text-sm text-[#525252] break-words">{message}</p>
        </div>
      </div>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry} className="shrink-0">
          Retry
        </Button>
      )}
    </div>
  );
}

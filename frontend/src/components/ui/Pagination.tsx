import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from './Button';

interface PaginationProps {
  page: number;
  size: number;
  total: number;
  onPageChange: (nextPage: number) => void;
  disabled?: boolean;
}

export function Pagination({
  page,
  size,
  total,
  onPageChange,
  disabled = false,
}: PaginationProps) {
  const totalPages = Math.max(1, Math.ceil(total / size));
  const startItem = total === 0 ? 0 : page * size + 1;
  const endItem = Math.min(total, (page + 1) * size);

  return (
    <div className="mt-4 flex flex-col items-start justify-between gap-3 rounded-xl border border-[#D9D9D6] bg-[#FFFFFF] px-4 py-3 text-xs text-[#525252] sm:flex-row sm:items-center">
      <div className="font-mono tabular-nums">
        Showing <span className="font-semibold text-[#080808]">{startItem}–{endItem}</span> of{' '}
        <span className="font-semibold text-[#080808]">{total}</span> records · Page{' '}
        <span className="font-semibold text-[#080808]">{page + 1}</span> of {totalPages}
      </div>
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={disabled || page <= 0}
          onClick={() => onPageChange(page - 1)}
        >
          <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Previous
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={disabled || page + 1 >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          Next
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

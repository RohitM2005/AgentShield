import type { ReactNode } from 'react';
import { Search } from 'lucide-react';

interface FilterBarProps {
  searchValue: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder?: string;
  filters?: ReactNode;
}

export function FilterBar({
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Search records...',
  filters,
}: FilterBarProps) {
  return (
    <div className="mb-4 flex w-full min-w-0 flex-col gap-3 rounded-xl border border-[#D9D9D6] bg-[#FFFFFF] p-3.5 sm:flex-row sm:items-center sm:justify-between">
      <div className="relative min-w-0 flex-1 sm:max-w-sm">
        <Search
          className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#737373]"
          aria-hidden="true"
        />
        <input
          type="search"
          value={searchValue}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={searchPlaceholder}
          aria-label={searchPlaceholder}
          className="h-10 w-full rounded-lg border border-[#D9D9D6] bg-[#F2F2EF] pl-9 pr-3 text-sm text-[#080808] placeholder:text-[#737373] focus:border-[#080808] focus:bg-[#FFFFFF] focus:outline-none"
        />
      </div>
      {filters && <div className="flex min-w-0 flex-wrap items-center gap-2.5">{filters}</div>}
    </div>
  );
}

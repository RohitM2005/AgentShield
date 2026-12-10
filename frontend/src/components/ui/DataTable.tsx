import type { ReactNode } from 'react';
import { EmptyState } from './EmptyState';
import { SkeletonLine } from './Skeleton';

export interface TableColumn<T> {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
  align?: 'left' | 'right';
}

interface DataTableProps<T> {
  columns: TableColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading = false,
  emptyTitle = 'No records available',
  emptyDescription = 'Records will appear once connected to the Phase 02+ API.',
}: DataTableProps<T>) {
  if (loading) {
    return (
      <div className="w-full min-w-0 space-y-3 rounded-xl border border-[#D9D9D6] bg-[#FFFFFF] p-5">
        <SkeletonLine className="h-8 w-full" />
        <SkeletonLine className="h-10 w-full" />
        <SkeletonLine className="h-10 w-full" />
      </div>
    );
  }

  if (rows.length === 0) {
    return <EmptyState title={emptyTitle} description={emptyDescription} />;
  }

  return (
    <div className="w-full min-w-0 max-w-full overflow-hidden rounded-xl border border-[#D9D9D6] bg-[#FFFFFF]">
      <div className="w-full overflow-x-auto">
        <table className="w-full min-w-max border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-[#D9D9D6] bg-[#F2F2EF]">
              {columns.map((col) => (
                <th
                  key={col.key}
                  className={`px-4 py-3 font-mono text-[11px] font-medium uppercase tracking-[0.06em] whitespace-nowrap text-[#525252] ${
                    col.align === 'right' ? 'text-right' : 'text-left'
                  }`}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#D9D9D6]">
            {rows.map((row) => (
              <tr key={rowKey(row)} className="transition-colors hover:bg-[#F2F2EF]/60">
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={`px-4 py-3.5 text-sm whitespace-nowrap text-[#080808] ${
                      col.align === 'right' ? 'text-right' : 'text-left'
                    }`}
                  >
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function SkeletonLine({ className = 'h-4 w-full' }: { className?: string }) {
  return <div className={`animate-shimmer rounded bg-[#D9D9D6] ${className}`} aria-hidden="true" />;
}

export function SkeletonCard() {
  return (
    <div className="rounded-xl border border-[#D9D9D6] bg-[#FFFFFF] p-5" aria-hidden="true">
      <SkeletonLine className="h-3 w-28" />
      <SkeletonLine className="mt-3 h-8 w-20" />
      <SkeletonLine className="mt-3 h-3 w-40" />
    </div>
  );
}

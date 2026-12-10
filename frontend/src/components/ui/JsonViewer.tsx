import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

interface JsonViewerProps {
  title?: string;
  data: unknown;
  className?: string;
}

export function JsonViewer({ title = 'JSON Payload', data, className = '' }: JsonViewerProps) {
  const [copied, setCopied] = useState(false);
  const formatted = typeof data === 'string' ? data : JSON.stringify(data, null, 2);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(formatted);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div
      className={`dark-surface w-full min-w-0 max-w-full overflow-hidden rounded-lg border border-[#303030] bg-[#171717] text-[#FFFFFF] ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#303030] bg-[#080808] px-3.5 py-2.5 sm:px-4">
        <span className="min-w-0 truncate font-mono text-[11px] uppercase tracking-[0.08em] text-[#B8B8B8]">
          {title}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-md border border-[#303030] bg-[#171717] px-2.5 py-1 font-mono text-[11px] text-[#B8B8B8] transition-colors hover:border-[#737373] hover:text-[#FFFFFF]"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-[#22C55E]" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="max-h-80 w-full max-w-full overflow-x-auto overflow-y-auto p-3.5 font-mono text-xs leading-relaxed text-[#F2F2EF] sm:p-4">
        <code>{formatted}</code>
      </pre>
    </div>
  );
}

interface AgentShieldMarkProps {
  className?: string;
  variant?: 'light' | 'dark';
}

export function AgentShieldMark({ className = 'h-7 w-7', variant = 'light' }: AgentShieldMarkProps) {
  const stroke = variant === 'light' ? '#FFFFFF' : '#080808';
  const fillInner = variant === 'light' ? '#FFFFFF' : '#080808';

  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M16 3L27 7.5V15.4C27 22.1 22.3 27.6 16 29.4C9.7 27.6 5 22.1 5 15.4V7.5L16 3Z"
        stroke={stroke}
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <circle cx="16" cy="15.5" r="4.25" stroke={stroke} strokeWidth="1.5" />
      <circle cx="16" cy="15.5" r="1.5" fill={fillInner} />
    </svg>
  );
}

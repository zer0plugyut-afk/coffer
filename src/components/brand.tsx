/** Coffer mark: a strongbox with a lid seam and an amber clasp. Body follows the theme, clasp stays amber. */
export function CofferMark({ size = 32, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className}>
      <rect x="6" y="14" width="52" height="38" rx="11" stroke="currentColor" strokeWidth="5" />
      <path d="M6 30h52" stroke="currentColor" strokeWidth="5" />
      <rect x="23" y="22" width="18" height="17" rx="6" fill="var(--color-tail)" />
      <rect x="30" y="28" width="4" height="6.5" rx="2" fill="#0b0c0f" />
    </svg>
  );
}

export function Wordmark({ className = "", size = 30 }: { className?: string; size?: number }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <CofferMark size={size} />
      <span className="font-extrabold leading-none tracking-[-0.06em]">Coffer</span>
    </span>
  );
}

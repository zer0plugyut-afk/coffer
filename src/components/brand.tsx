/** Coffer mark: the light-mode 3D Coffer vault icon (same as the favicon, DoraHacks and X profile). */
export function CofferMark({ size = 32, className = "" }: { size?: number; className?: string }) {
  return (
    <img
      src="/coffer-icon.png"
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      draggable={false}
      decoding="async"
      className={`inline-block shrink-0 object-contain ${className}`}
      style={{ width: size, height: size }}
    />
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

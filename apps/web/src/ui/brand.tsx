/** The GoDevsFlow mark and wordmark, shared by the homepage, sign-in screens and the app shell. */
export function Wordmark({ className, inverted = false }: { className?: string; inverted?: boolean }) {
  return (
    <span className={`flex items-center gap-2 ${className ?? ''}`}>
      <svg viewBox="0 0 32 32" className="size-8 drop-shadow-[0_6px_14px_rgb(81_70_229/0.45)]" aria-hidden>
        <defs>
          <linearGradient id="gdf-mark" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#5146e5" /><stop offset="0.6" stopColor="#7c4dff" /><stop offset="1" stopColor="#0ea5a0" /></linearGradient>
        </defs>
        <rect width="32" height="32" rx="9" fill="url(#gdf-mark)" />
        <path d="M9 11h14M9 16h9M9 21h14" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
      <span className={`text-[16px] font-semibold tracking-[-0.01em] ${inverted ? 'text-white' : ''}`}>GoDevs<span className="text-gradient">Flow</span></span>
    </span>
  );
}

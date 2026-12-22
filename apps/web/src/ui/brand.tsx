/**
 * GoDevsFlow identity, from the brand kit (docs/Utils-Images/GoDevsFlow-Brand-Kit).
 *
 * - `Wordmark`: the symbol plus live text. Used in compact places (headers, sidebar, sign-in) where the full
 *   horizontal logo's tagline would be too small to read, and on dark surfaces, where the raster logo's dark
 *   "GoDevs" lettering would disappear.
 * - `BrandLogo`: the full horizontal logo with "Run • Manage • Grow", for light surfaces at a readable size.
 */
export function Wordmark({ className, inverted = false, tagline = false }: { className?: string; inverted?: boolean; tagline?: boolean }) {
  return (
    <span className={`flex items-center gap-2 ${className ?? ''}`}>
      <img src="/brand/icon-128.png" alt="" width={36} height={36} className="size-9 shrink-0" draggable={false} />
      <span className="flex flex-col leading-none">
        <span className={`text-[17px] font-extrabold tracking-[-0.02em] ${inverted ? 'text-white' : 'text-night'}`}>
          GoDevs<span className={inverted ? 'text-brand-mint' : 'text-brand-bright'}>Flow</span>
        </span>
        {tagline && <span className={`mt-1 text-[9.5px] font-medium tracking-[0.16em] uppercase ${inverted ? 'text-white/50' : 'text-ink-3'}`}>Run · Manage · Grow</span>}
      </span>
    </span>
  );
}

export function BrandLogo({ className }: { className?: string }) {
  return <img src="/brand/logo-horizontal-480.png" srcSet="/brand/logo-horizontal-480.png 480w, /brand/logo-horizontal-960.png 960w" sizes="240px" width={240} height={65} alt="GoDevsFlow — Run, Manage, Grow" className={className} draggable={false} />;
}

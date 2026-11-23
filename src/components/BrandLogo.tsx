/* eslint-disable @next/next/no-img-element -- small static brand assets; both theme variants are swapped via CSS. */

export function BrandMark({ className = '' }: { className?: string }) {
  return <img src="/icon-big.png" alt="" aria-hidden="true" width={500} height={500} className={`brand-mark ${className}`} decoding="async" />;
}

export default function BrandLogo({ large = false }: { large?: boolean }) {
  return <span className={`brand-logo${large ? ' brand-logo-large' : ''}`} role="img" aria-label="Arcsync">
    {/* White wordmark for the dark theme, blue wordmark for the light theme. */}
    <img src="/logo-small.png" alt="" width={488} height={100} className="brand-logo-img brand-logo-on-dark" decoding="async" fetchPriority="high" />
    <img src="/logo-smal-bluel.png" alt="" width={488} height={100} className="brand-logo-img brand-logo-on-light" decoding="async" fetchPriority="high" />
  </span>;
}

export function BrandMark({ className = '' }: { className?: string }) {
  return <span className={`brand-mark ${className}`} aria-hidden="true" />;
}

export default function BrandLogo({ large = false }: { large?: boolean }) {
  return <span className={`brand-logo${large ? ' brand-logo-large' : ''}`} role="img" aria-label="Arcsync">
    <BrandMark />
    <span className="brand-wordmark" aria-hidden="true">Arc<span>Sync</span></span>
  </span>;
}

import { useState } from 'react';
import { Package } from 'lucide-react';

interface SafeImageProps {
  src: string;
  alt: string;
  className?: string;
}

/**
 * Resilient image component enforcing the Zero-Broken-Image policy.
 * Renders a calm warm-stone fallback container if an asset fails to load.
 */
export function SafeImage({ src, alt, className = '' }: SafeImageProps) {
  const [failed, setFailed] = useState(false);

  if (failed || !src) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`flex flex-col items-center justify-center gap-2 bg-[#EFE9DD] dark:bg-[#24201A] text-[#6B675F] dark:text-[#A7A094] p-6 text-center ${className}`}
      >
        <Package className="w-7 h-7 opacity-60" aria-hidden="true" />
        <span className="text-xs font-medium line-clamp-2 max-w-[180px]">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

import { useState } from 'react';

interface MirrorImageProps {
  src: string;
  /** Second source tried once when the primary fails (CDN mirror fallthrough). */
  fallbackSrc?: string;
  alt: string;
  className?: string;
}

/**
 * Thumbnail with mirror fallthrough: KVS thumbs come from multiple CDN
 * hosts over the run of a catalog, and any one can 404/expire. On load
 * failure the fallback source is tried exactly once, then the broken
 * state is left to the element's own styling. `data-thumb` opts the image
 * into the global SFW blur rule (`[data-sfw]` on the shell root).
 */
export default function MirrorImage({ src, fallbackSrc, alt, className }: MirrorImageProps) {
  const [currentSrc, setCurrentSrc] = useState(src);
  const [usingFallback, setUsingFallback] = useState(false);

  // New card identity (new src) resets to the primary source.
  const [seenSrc, setSeenSrc] = useState(src);
  if (src !== seenSrc) {
    setSeenSrc(src);
    setCurrentSrc(src);
    setUsingFallback(false);
  }

  return (
    <img
      data-thumb
      src={currentSrc}
      alt={alt}
      className={className}
      loading="lazy"
      onError={() => {
        if (!usingFallback && fallbackSrc && fallbackSrc !== currentSrc) {
          setUsingFallback(true);
          setCurrentSrc(fallbackSrc);
        }
      }}
    />
  );
}

import { useState, type CSSProperties } from 'react';

interface MirrorImageProps {
  src: string;
  /** Second source tried once when the primary fails (CDN mirror fallthrough). */
  fallbackSrc?: string;
  alt: string;
  className?: string;
  style?: CSSProperties;
}

/** 1×1 transparent GIF swapped in after the fallback fails too (or none was
 *  given / src is empty) so surfaces never render the broken-image glyph —
 *  container backgrounds carry the visual instead. */
const TRANSPARENT_PIXEL =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';

/**
 * Thumbnail with mirror fallthrough: KVS thumbs come from multiple CDN
 * hosts over the run of a catalog, and any one can 404/expire. On load
 * failure the fallback source is tried exactly once; final failure swaps
 * in a transparent pixel (themed container background shows through — no
 * broken-image glyph). `data-thumb` opts the image into the global SFW
 * blur rule (`[data-sfw]` on the shell root).
 */
export default function MirrorImage({ src, fallbackSrc, alt, className, style }: MirrorImageProps) {
  const [currentSrc, setCurrentSrc] = useState(src);
  const [usingFallback, setUsingFallback] = useState(false);
  const [failed, setFailed] = useState(false);

  // New card identity (new src) resets to the primary source.
  const [seenSrc, setSeenSrc] = useState(src);
  if (src !== seenSrc) {
    setSeenSrc(src);
    setCurrentSrc(src);
    setUsingFallback(false);
    setFailed(false);
  }

  return (
    <img
      data-thumb
      src={failed || !currentSrc ? TRANSPARENT_PIXEL : currentSrc}
      alt={alt}
      className={className}
      style={style}
      loading="lazy"
      onError={() => {
        if (!usingFallback && fallbackSrc && fallbackSrc !== currentSrc) {
          setUsingFallback(true);
          setCurrentSrc(fallbackSrc);
        } else {
          setFailed(true);
        }
      }}
    />
  );
}

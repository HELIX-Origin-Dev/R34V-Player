import { useEffect, useState } from 'react';

/**
 * Dynamic grid sizing at every screen shape: columns-per-row and max
 * items-per-page derive from the actual available width, mirroring the
 * CSS `repeat(auto-fill, minmax(min(13rem, 100%), 1fr))` video card grid
 * (208px min card + 0.65rem / 10.4px gap).
 *
 * Rows per page stays 4; pageSize = cols × 4, clamped to device bounds
 * (max 16 cols, max 64 items/page).
 */

export const GRID_ROWS = 4;
export const GRID_MAX_COLS = 16;
export const GRID_MAX_PAGE_SIZE = 64;

const MOBILE_QUERY = '(max-width: 640px)';
const CARD_MIN_PX = 208; // 13rem
const GAP_PX = 10.4; // 0.65rem

export function gridColumnsFor(contentWidth: number): number {
  return Math.min(GRID_MAX_COLS, Math.max(1, Math.floor((contentWidth + GAP_PX) / (CARD_MIN_PX + GAP_PX))));
}

function contentBoxWidth(): number {
  const main = document.querySelector('main');
  if (main) {
    const cs = getComputedStyle(main);
    const width =
      main.clientWidth - (Number.parseFloat(cs.paddingLeft) || 0) - (Number.parseFloat(cs.paddingRight) || 0);
    if (width > 0) return width;
  }
  const width = document.documentElement.clientWidth || window.innerWidth;
  return Math.max(0, width - (width <= 640 ? 32 : 64));
}

export interface GridSize {
  cols: number;
  pageSize: number;
  isMobile: boolean;
}

function readGridSize(rowsPerPage: number): GridSize {
  const cols = gridColumnsFor(contentBoxWidth());
  return {
    cols,
    pageSize: Math.min(GRID_MAX_PAGE_SIZE, cols * rowsPerPage),
    isMobile: window.matchMedia(MOBILE_QUERY).matches,
  };
}

export function useGridColumns(rowsPerPage: number = GRID_ROWS): GridSize {
  const [size, setSize] = useState<GridSize>(() =>
    typeof window === 'undefined'
      ? { cols: 5, pageSize: Math.min(GRID_MAX_PAGE_SIZE, 5 * rowsPerPage), isMobile: false }
      : readGridSize(rowsPerPage)
  );

  useEffect(() => {
    const onResize = () => setSize(readGridSize(rowsPerPage));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [rowsPerPage]);

  return size;
}

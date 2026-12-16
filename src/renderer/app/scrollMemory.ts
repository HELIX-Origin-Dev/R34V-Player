/**
 * Per-route scroll memory: Back from a video returns to the exact scroll
 * position the list was left at. Keyed by `routeKey`; positions are plain
 * numbers so the shell can save/restore without knowing page internals.
 */
const positions = new Map<string, number>();

export function saveScrollPosition(key: string, scrollTop: number): void {
  positions.set(key, scrollTop);
}

export function restoreScrollPosition(key: string): number {
  return positions.get(key) ?? 0;
}

export function clearScrollMemory(): void {
  positions.clear();
}

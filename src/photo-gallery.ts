/** A visit's photo order stays fixed as the viewer wraps through retained images. */
export function adjacentPhotoId(ids: readonly string[], current: string, direction: -1 | 1): string | null {
  if (!ids.length) return null;
  const index = ids.indexOf(current);
  if (index < 0) return direction === 1 ? ids[0] : ids[ids.length - 1];
  return ids[(index + direction + ids.length) % ids.length];
}

/** Ignore taps and vertical scrolling; only deliberate lateral swipes turn a photo. */
export function photoSwipeDirection(dx: number, dy: number): -1 | 0 | 1 {
  if (Math.abs(dx) < 55 || Math.abs(dx) < Math.abs(dy) * 1.5) return 0;
  return dx < 0 ? 1 : -1;
}

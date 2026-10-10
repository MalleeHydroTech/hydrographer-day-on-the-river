import { describe, expect, it } from 'vitest';
import { adjacentPhotoId, photoSwipeDirection } from '../src/photo-gallery';

describe('retained photo navigation', () => {
  const ids = ['gauge-arrival', 'control-before', 'control-after'];
  it('wraps in both directions without altering evidence order', () => {
    expect(adjacentPhotoId(ids, 'control-after', 1)).toBe('gauge-arrival');
    expect(adjacentPhotoId(ids, 'gauge-arrival', -1)).toBe('control-after');
    expect(adjacentPhotoId(ids, 'control-before', 1)).toBe('control-after');
    expect(ids).toEqual(['gauge-arrival', 'control-before', 'control-after']);
  });
  it('handles an empty, single or replaced selection', () => {
    expect(adjacentPhotoId([], 'missing', 1)).toBeNull();
    expect(adjacentPhotoId(['gauge'], 'gauge', -1)).toBe('gauge');
    expect(adjacentPhotoId(ids, 'missing', 1)).toBe('gauge-arrival');
    expect(adjacentPhotoId(ids, 'missing', -1)).toBe('control-after');
  });
  it('maps a deliberate swipe to the expected photo direction', () => {
    expect(photoSwipeDirection(-100, 8)).toBe(1);
    expect(photoSwipeDirection(100, -8)).toBe(-1);
  });
  it('does not turn photos for taps, short drags or vertical gestures', () => {
    expect(photoSwipeDirection(0, 0)).toBe(0);
    expect(photoSwipeDirection(-54, 4)).toBe(0);
    expect(photoSwipeDirection(60, 100)).toBe(0);
    expect(photoSwipeDirection(-65, 55)).toBe(0);
  });
});

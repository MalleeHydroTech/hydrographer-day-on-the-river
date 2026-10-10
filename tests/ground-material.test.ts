import { describe, expect, it } from 'vitest';
import { groundSurfaceResponse } from '../src/ground-surfaces';

describe('ground material response', () => {
  it('distinguishes damp alluvium from dry litter and compacted soil', () => {
    const dry = groundSurfaceResponse([0, 1, 0, 0], 1);
    const wet = groundSurfaceResponse([1, 0, 0, 0], 1);
    const track = groundSurfaceResponse([0, 0, 1, 0], 1);
    expect(dry.roughness).toBe(.96);
    expect(wet.roughness).toBeCloseTo(.57, 9);
    expect(wet.colourScale).toBe(.84);
    expect(track.roughness).toBeCloseTo(.86, 9);
    expect(track.damp).toBe(0);
    expect(track.colourScale).toBe(1);
  });

  it('feathers the damp bank response without mirror-like mud or changing geometry', () => {
    const edge = groundSurfaceResponse([.75, .1, 0, .05], .8);
    const shoulder = groundSurfaceResponse([.25, .1, 0, .05], .8);
    expect(edge.damp).toBeGreaterThan(shoulder.damp * 8);
    expect(edge.roughness).toBeLessThan(shoulder.roughness);
    for (const moisture of [-1, 0, .54, .8, 1, 2]) {
      const response = groundSurfaceResponse([1, 1, 1, 1], moisture);
      expect(response.roughness).toBeGreaterThanOrEqual(.52);
      expect(response.roughness).toBeLessThanOrEqual(.98);
      expect(response.colourScale).toBeGreaterThanOrEqual(.84);
      expect(response.colourScale).toBeLessThanOrEqual(1);
    }
  });
});

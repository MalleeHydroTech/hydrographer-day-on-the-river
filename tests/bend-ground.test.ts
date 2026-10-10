import { describe, expect, it } from 'vitest';
import { groundBlendAt } from '../src/ground-surfaces';
import { centre, halfWidth } from '../src/site';

describe('bend ground', () => {
  it('keeps the wet edge and track while reducing dry-bank gravel', () => {
    const z = -41;
    for (const side of [-1, 1]) {
      const at = (distance: number, trailDistance = 100) =>
        groundBlendAt(centre(z) + side * (halfWidth(z) + distance), z, trailDistance);
      expect(at(0)[0]).toBeGreaterThan(.9);
      expect(at(1.5)[0]).toBeLessThan(at(1.5, 0)[0] * .6);
      expect(at(2)[0]).toBeLessThan(.22);
      expect(at(2, 0)[2]).toBeGreaterThan(.99);
      expect(at(2, 0)[0]).toBeGreaterThan(at(2)[0]);
      for (const outsideZ of [-56, -55, -27, -26]) {
        const x = centre(outsideZ) + side * (halfWidth(outsideZ) + 2);
        expect(groundBlendAt(x, outsideZ, 100)[0]).toBeCloseTo(groundBlendAt(x, outsideZ, 0)[0], 12);
      }
    }
  });
});

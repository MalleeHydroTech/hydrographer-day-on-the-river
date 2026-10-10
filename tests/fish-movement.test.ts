import { describe, expect, it } from 'vitest';
import { fishPosition, initialFishMotion, stepFishMotion } from '../src/fish-movement';
import { centre, halfWidth, terrainHeight } from '../src/site';
import { redGumSnagSite } from '../src/river-snag-site';

const far = { x: -100, z: 100 };

describe('Murray cod movement', () => {
  it('starts each cod in water deep enough for a visible submerged pose', () => {
    for (let i = 0; i < 8; i++) {
      const p = fishPosition(initialFishMotion(-35 + i * 5.1, (i % 4 - 1.5) * .19));
      expect(.456 - terrainHeight(p.x, p.z)).toBeGreaterThan(.35);
    }
  });

  it('cruises through deeper channel water without repeating a tight orbit', () => {
    const fish = initialFishMotion(-19, .2, 0);
    let seed = 0;
    const random = () => [0.88, .65, .31, .72, .15, .93][seed++ % 6];
    const start = fishPosition(fish);
    const visited: number[] = [];
    for (let i = 1; i <= 400; i++) {
      const t = i * .1;
      stepFishMotion(fish, .1, t, far, null, false, random);
      const p = fishPosition(fish);
      if (i % 20 === 0) visited.push(p.z);
      expect(p.z).toBeGreaterThanOrEqual(-38);
      expect(p.z).toBeLessThanOrEqual(6);
      expect(Math.abs(p.x - centre(p.z))).toBeLessThan(halfWidth(p.z) * .49);
      expect(terrainHeight(p.x, p.z)).toBeLessThan(.09);
    }
    expect(Math.max(...visited) - Math.min(...visited)).toBeGreaterThan(5);
    expect(Math.hypot(fishPosition(fish).x - start.x, fishPosition(fish).z - start.z)).toBeGreaterThan(3);
  });

  it('moves away from a player at the water edge and has a startle cooldown', () => {
    const fish = initialFishMotion(-15, .2, 100);
    const start = fishPosition(fish);
    const player = { x: start.x + 2, z: start.z + 1 };
    stepFishMotion(fish, .1, 1, player, null, false, () => .5);
    expect(fish.fleeUntil).toBeGreaterThan(1);
    expect(fish.targetZ).toBeLessThan(start.z - 5);
    expect(fish.targetFraction).toBeLessThan(0);
    const alertEnd = fish.startledUntil;
    for (let i = 2; i < 30; i++) stepFishMotion(fish, .1, i * .1, player, null, false, () => .5);
    expect(fish.startledUntil).toBe(alertEnd);
    expect(fishPosition(fish).z).toBeLessThan(start.z - 1.5);
  });

  it('reacts to a fishing cast, then respects reduced movement', () => {
    const fish = initialFishMotion(-2, -.2, 100);
    const p = fishPosition(fish);
    const cast = { x: p.x, z: p.z, from: 2.7, until: 3.6 };
    stepFishMotion(fish, .1, 2, far, cast, false, () => .45);
    expect(fish.fleeUntil).toBe(-Infinity);
    stepFishMotion(fish, .1, 2.8, far, cast, false, () => .45);
    expect(fish.fleeUntil).toBeGreaterThan(2.8);
    const moved = fishPosition(fish);
    stepFishMotion(fish, .1, 2.9, far, null, true, () => .45);
    expect(fishPosition(fish)).toEqual(moved);
  });

  it('sends the one cod near the snag under the wood, then allows later cruising', () => {
    const refuge = redGumSnagSite().refuge;
    const fish = initialFishMotion(1.5, .27, 100, refuge);
    const start = fishPosition(fish);
    const player = { x: start.x - 3, z: start.z };
    stepFishMotion(fish, .1, 1, player, null, false, () => .5);
    expect(fish.targetZ).toBe(refuge.z);
    expect(fish.targetFraction).toBeCloseTo(refuge.fraction, 6);
    const distance = Math.hypot(start.x - (centre(refuge.z) + refuge.fraction * halfWidth(refuge.z)), start.z - refuge.z);
    for (let i = 2; i < 80; i++) stepFishMotion(fish, .1, 1 + i * .1, far, null, false, () => .5);
    expect(Math.hypot(fishPosition(fish).x - (centre(refuge.z) + refuge.fraction * halfWidth(refuge.z)),
      fish.z - refuge.z)).toBeLessThan(distance * .25);
    expect(fish.nextCruiseAt).toBeGreaterThan(20);
    fish.nextCruiseAt = 0;
    stepFishMotion(fish, .1, 30, far, null, false, () => .9);
    expect(fish.nextCruiseAt).toBeGreaterThan(30);
  });
});

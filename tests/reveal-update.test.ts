import { describe, expect, it } from 'vitest';
import * as T from 'three';
import { RiverWorld } from '../src/world3d';
import { REVEAL_HALF, SITE, centre, sightCost } from '../src/site';

type RevealWorld = {
  player: T.Group; fogSize: number; discovery: Uint8Array; fogBytes: Uint8Array;
  sightCosts: Float32Array; revealTexture: T.DataTexture; elapsed: number; lastReveal: number;
  revealRevision: number; lastRevealInputs: unknown; updateReveal(force?: boolean): void;
};
function fixture(): RevealWorld {
  const world = Object.create(RiverWorld.prototype) as RevealWorld;
  const size = 192, bytes = new Uint8Array(size * size * 4), costs = new Float32Array(size * size);
  for (let z = 0; z < size; z++) for (let x = 0; x < size; x++) {
    costs[z * size + x] = sightCost(x / size * REVEAL_HALF * 2 - REVEAL_HALF, z / size * REVEAL_HALF * 2 - REVEAL_HALF);
  }
  Object.assign(world, { player: new T.Group(), fogSize: size, discovery: new Uint8Array(size * size), fogBytes: bytes,
    sightCosts: costs, revealTexture: new T.DataTexture(bytes, size, size), elapsed: 0, lastReveal: -100,
    revealRevision: 0, lastRevealInputs: null });
  world.player.position.set(SITE.gauge.x, 0, SITE.gauge.z);
  return world;
}

describe('stationary reveal update guard', () => {
  it('skips the full grid and upload at idle ticks while advancing their schedule', () => {
    const world = fixture(); world.updateReveal();
    const version = world.revealTexture.version;
    // Any grid access on the second tick throws, proving this avoids the loop,
    // not just its final texture upload. The cached input references are intact.
    const bytes = world.fogBytes;
    world.fogBytes = new Proxy(bytes, { set: () => { throw new Error('Unexpected idle fog write'); } });
    world.elapsed = .33; world.updateReveal();
    expect(world.lastReveal).toBe(.33);
    expect(world.revealRevision).toBe(1);
    expect(world.revealTexture.version).toBe(version);
    world.elapsed = .66; world.updateReveal();
    expect(world.lastReveal).toBe(.66);
    expect(world.revealRevision).toBe(1);
    world.revealTexture.dispose();
  });

  it('keeps movement and graphics-review teleports identical to a forced recalculation', () => {
    const world = fixture(); world.updateReveal();
    const previous = world.discovery.slice();
    world.player.position.set(SITE.control.x, 0, SITE.control.z); world.elapsed = 1; world.updateReveal();
    const moved = world.fogBytes.slice(), discovered = world.discovery.slice();
    expect(discovered.some((value, index) => value > previous[index])).toBe(true);
    const ix = Math.round((centre(12) + REVEAL_HALF) / (REVEAL_HALF * 2) * world.fogSize);
    const iz = Math.round((12 + REVEAL_HALF) / (REVEAL_HALF * 2) * world.fogSize);
    expect(world.discovery[iz * world.fogSize + ix]).toBe(255);
    world.updateReveal(true);
    expect(world.fogBytes).toEqual(moved);
    expect(world.discovery).toEqual(discovered);
    world.revealTexture.dispose();
  });

  it('restores the current view after discovery reset even at the same player position', () => {
    const world = fixture(); world.updateReveal();
    const expected = world.fogBytes.slice();
    world.discovery.fill(0); world.fogBytes.fill(0); world.lastRevealInputs = null;
    world.elapsed = 2; world.updateReveal();
    expect(world.fogBytes).toEqual(expected);
    expect(world.revealRevision).toBe(2);
    world.revealTexture.dispose();
  });

  it('supports explicit refresh and replaced sight costs without treating rotation as movement', () => {
    const world = fixture(); world.updateReveal();
    world.player.rotation.y = 1.7; world.player.position.y = 3; world.updateReveal();
    expect(world.revealRevision).toBe(1);
    world.updateReveal(true);
    expect(world.revealRevision).toBe(2);
    world.sightCosts = world.sightCosts.slice(); world.updateReveal();
    expect(world.revealRevision).toBe(3);
    world.revealTexture.dispose();
  });
});

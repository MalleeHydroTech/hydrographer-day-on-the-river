import { describe, expect, it } from 'vitest';
import { SITE, START, WORLD_HALF, WALKABLE_HALF, beyondWorkingSite, walkable, findPath, centre } from '../src/site';
import { soundAt, soundPan } from '../src/soundscape';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

describe('extended working landscape', () => {
  it('keeps every visit location and the permanent benchmark route outside the encounter', () => {
    for (const p of Object.values(SITE)) expect(beyondWorkingSite(p.x, p.z)).toBe(false);
    const route = findPath(START, SITE.benchmark, false);
    expect(route.length).toBeGreaterThan(30);
    expect(route.every(p => !beyondWorkingSite(p.x, p.z))).toBe(true);
  });
  it('allows exploration beyond the old west boundary and catches players before scenery ends', () => {
    expect(walkable(-70, 0, false)).toBe(true);
    expect(beyondWorkingSite(-70, 0)).toBe(false);
    expect(beyondWorkingSite(SITE['shallow-section'].x,SITE['shallow-section'].z)).toBe(false);
    expect(walkable(-86, 0, false)).toBe(true);
    expect(WALKABLE_HALF).toBeGreaterThan(94);
    for (let i = 0; i < 32; i++) {
      const a = i / 32 * Math.PI * 2;
      expect(beyondWorkingSite(Math.cos(a) * 94, Math.sin(a) * 94)).toBe(true);
      expect(WORLD_HALF - 94).toBeGreaterThan(30);
    }
  });
});

describe('bush soundscape', () => {
  it('brings out water near the control and distinguishes the walking surfaces', () => {
    expect(soundAt(SITE.control).water).toBeGreaterThan(soundAt({ x: -30, z: -20 }).water * 4);
    expect(soundAt(SITE.control).surface).toBe('rock');
    expect(soundAt(START).surface).toBe('track');
    expect(soundAt({ x: -24, z: 18 }).surface).toBe('leaves');
    expect(soundPan({ x: 0, z: 0 }, { x: 8, z: -8 })).toBeGreaterThan(0);
    expect(soundPan({ x: 0, z: 0 }, { x: -8, z: 8 })).toBeLessThan(0);
    expect(Number.isFinite(soundAt({ x: centre(12), z: 12 }).water)).toBe(true);
  });
  it('ships the nine licensed Australian recordings recorded by the source manifest', () => {
    const manifest = JSON.parse(readFileSync(new URL('./assets/audio-manifest.json', import.meta.url), 'utf8'));
    expect(manifest.map((m: { name: string }) => m.name).sort()).toEqual(['bush', 'cockatoo', 'currawong', 'frogs', 'galah', 'insects', 'kookaburra', 'lorikeet', 'magpie']);
    for (const entry of manifest) {
      const data = readFileSync(new URL(`../public/audio/${entry.name}.mp3`, import.meta.url));
      expect(data.length).toBe(entry.bytes);
      expect(createHash('sha256').update(data).digest('hex')).toBe(entry.sha256);
      expect(entry.licence).toBe('CC0-1.0');
    }
  });
});

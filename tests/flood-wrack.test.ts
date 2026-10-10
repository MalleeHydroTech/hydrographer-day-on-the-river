import { describe, expect, it } from 'vitest';
import * as T from 'three';
import { createFloodWrack, wrackLineIsClear, wrackLineSite } from '../src/flood-wrack';
import { waterSurfaceLevel } from '../src/scenery';
import { SITE, terrainHeight } from '../src/site';

describe('past-flood wrack clue', () => {
  it('sits above present water and clear of active measurement locations', () => {
    expect(wrackLineIsClear(waterSurfaceLevel)).toBe(true);
    for (let z = 22.6; z <= 29.4; z += .35) {
      const p = wrackLineSite(z);
      expect(p.y).toBeCloseTo(terrainHeight(p.x, z), 6);
      expect(p.y - waterSurfaceLevel(z, .456)).toBeGreaterThan(.55);
      for (const id of ['control', 'gauge', 'fishing', 'deep-section', 'shallow-section'] as const)
        expect(Math.hypot(p.x - SITE[id].x, z - SITE[id].z)).toBeGreaterThan(id === 'control' ? 8 : 5);
    }
  });

  it('builds sparse silt, leaf and twig meshes without touching the bed or score', () => {
    const scene = new T.Scene();
    const before = terrainHeight(wrackLineSite(26).x, 26);
    const layer = createFloodWrack(scene, waterSurfaceLevel);
    expect(scene.children).toContain(layer.root);
    expect(layer.root.userData.inspectionHidden).toBe(true);
    expect(layer.silt.name).toContain('fine-silt');
    expect(layer.leaves.count).toBe(46);
    expect(layer.twigs.count).toBe(29);
    expect(layer.stats.drawCalls).toBe(3);
    expect(layer.stats.triangles).toBeLessThan(1000);
    const matrix = new T.Matrix4(), p = new T.Vector3();
    for (const instanced of [layer.leaves, layer.twigs]) {
      for (let i = 0; i < instanced.count; i++) {
        instanced.getMatrixAt(i, matrix); p.setFromMatrixPosition(matrix);
        expect(p.y - waterSurfaceLevel(p.z, .456)).toBeGreaterThan(.5);
      }
    }
    expect(terrainHeight(wrackLineSite(26).x, 26)).toBe(before);
    layer.dispose();
    expect(scene.children).toHaveLength(0);
  });
});

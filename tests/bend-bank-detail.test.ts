import { describe, expect, it } from 'vitest';
import * as T from 'three';
import { bendBankPieces, createBendBankDetail } from '../src/bend-bank-detail';
import { SITE, eastBank, terrainHeight, trackDistance, westBank } from '../src/site';

describe('bend bank detail', () => {
  it('uses disconnected drifts above the river and clear of the path and working objects', () => {
    const pieces = bendBankPieces();
    expect(pieces).toEqual(bendBankPieces());
    expect(pieces.length).toBeGreaterThan(200);
    expect(pieces.some(piece => piece.side === 'west')).toBe(true);
    expect(pieces.some(piece => piece.side === 'east')).toBe(true);
    for (const piece of pieces) {
      expect(piece.z).toBeGreaterThan(-53);
      expect(piece.z).toBeLessThan(-25);
      expect(terrainHeight(piece.x, piece.z)).toBeGreaterThanOrEqual(.70);
      expect(trackDistance(piece.x, piece.z)).toBeGreaterThanOrEqual(.9);
      expect(piece.side === 'east' ? piece.x - eastBank(piece.z) : westBank(piece.z) - piece.x).toBeGreaterThan(1);
      for (const site of Object.values(SITE))
        expect(Math.hypot(piece.x - site.x, piece.z - site.z)).toBeGreaterThanOrEqual(site.radius + .7);
    }
    const eastOffsets = pieces.filter(piece => piece.side === 'east').map(piece => piece.x - eastBank(piece.z));
    expect(Math.max(...eastOffsets) - Math.min(...eastOffsets)).toBeGreaterThan(4);
    const occupiedMetres = new Set(pieces.map(piece => Math.floor(piece.z)));
    expect(occupiedMetres.size).toBeGreaterThan(14);
  });

  it('adds only two bounded instanced meshes and leaves terrain height intact', () => {
    const scene = new T.Scene(), before = terrainHeight(westBank(-41) - 4, -41);
    const layer = createBendBankDetail(scene);
    expect(scene.children).toContain(layer.root);
    expect(layer.root.userData.inspectionHidden).toBe(true);
    expect(layer.root.children).toHaveLength(2);
    expect(layer.stats.drawCalls).toBe(2);
    expect(layer.stats.triangles).toBeLessThan(5000);
    expect(layer.stats.leaves).toBeGreaterThan(layer.stats.twigs);
    expect(terrainHeight(westBank(-41) - 4, -41)).toBe(before);
  });
});

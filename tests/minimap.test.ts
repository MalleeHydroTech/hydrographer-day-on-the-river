import { describe, expect, it } from 'vitest';
import { mapPoint, mapHeading, shadeExploredTerrain } from '../src/minimap';

describe('field minimap', () => {
  it('keeps the player and explored terrain on the same north-up coordinate system', () => {
    expect(mapPoint(-96, -96, 96, 384)).toEqual({x:0,y:0});
    expect(mapPoint(0, 0, 96, 384)).toEqual({x:192,y:192});
    expect(mapPoint(96, 96, 96, 384)).toEqual({x:384,y:384});
    // A northward step moves upwards without rotating or recentering the map.
    expect(mapPoint(4, -58, 96, 384).y).toBeLessThan(mapPoint(4, -25, 96, 384).y);
    for (const [heading, dx, dy] of [[0,0,1],[Math.PI/2,1,0],[Math.PI,0,-1],[-Math.PI/2,-1,0]]) {
      const angle=mapHeading(heading);
      expect(Math.sin(angle)).toBeCloseTo(dx);
      expect(-Math.cos(angle)).toBeCloseTo(dy);
    }
  });

  it('shows only explored ground and clears it on a fresh visit', () => {
    const terrain = new Uint8ClampedArray([100,150,90,255,70,130,125,255]);
    const output = new Uint8ClampedArray(8);
    const discovery = new Uint8Array([255,0]);
    shadeExploredTerrain(terrain, discovery, output);
    expect([...output]).toEqual([100,150,90,255,25,39,35,255]);
    discovery.fill(0);
    shadeExploredTerrain(terrain, discovery, output);
    expect([...output]).toEqual([25,39,35,255,25,39,35,255]);
    expect([...terrain]).toEqual([100,150,90,255,70,130,125,255]);
  });
});

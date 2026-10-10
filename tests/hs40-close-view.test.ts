import { describe, expect, it } from 'vitest';
import * as T from 'three';
import { loadGeometryModel } from './load-model';
import { prepareStation } from '../src/station-inspection';

describe('HS40 close-view anchor', () => {
  it('locates the installed instrument at the station, not the world origin', async () => {
    const scene = await loadGeometryModel('station-cabinet.glb');
    const station = prepareStation(scene);
    station.model.position.set(-9, 2, -13);
    station.model.updateMatrixWorld(true);
    const hs40 = station.model.getObjectByName('hs40_bubbler');
    expect(hs40).toBeDefined();
    const centre = new T.Box3().setFromObject(hs40!).getCenter(new T.Vector3());
    expect(centre.x).toBeLessThan(-8);
    expect(centre.x).toBeGreaterThan(-10);
    expect(centre.y).toBeGreaterThan(3);
    expect(centre.z).toBeLessThan(-12);
    expect(centre.z).toBeGreaterThan(-14);
  });
});

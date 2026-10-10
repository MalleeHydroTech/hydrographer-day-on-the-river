import { describe, expect, it } from 'vitest';
import * as T from 'three';
import { CABLEWAY, cablewayPoint, cablewayApproachPoint, createCableway } from '../src/cableway-model';
import { SITE, START, beyondWorkingSite, findPath, nearestSite, terrainHeight, walkable } from '../src/site';

describe('optional old cableway model', () => {
  it('fits its upstream banks, maintains the sag and remains inside the encounter perimeter', () => {
    const model = createCableway(); model.updateMatrixWorld(true);
    expect(model.userData.operable).toBe(false);
    for (const point of [...model.userData.supports, ...model.userData.anchors, CABLEWAY.inspection]) {
      expect(walkable(point.x, point.z, true)).toBe(true);
      expect(beyondWorkingSite(point.x, point.z)).toBe(false);
    }
    const supports = model.userData.supports;
    expect(Math.hypot(supports[1].x - supports[0].x, supports[1].z - supports[0].z)).toBeCloseTo(20);
    expect((supports[0].cableElevation + supports[1].cableElevation) / 2 - model.userData.cableMidpoint.elevation).toBeCloseTo(.35);
    const a = cablewayPoint(-10), b = cablewayPoint(10);
    expect((b.x - a.x) * -.8 + b.z - a.z).toBeCloseTo(0);
    expect(model.position.x).toBeCloseTo(CABLEWAY.centre.x);
  });
  it('has finite shaded geometry and detailed surfaces within the field rendering budget', () => {
    const model = createCableway(); let triangles = 0, draws = 0, textured = 0;
    model.traverse(o => {
      if (!(o instanceof T.Mesh)) return;
      draws++; triangles += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3;
      expect(Array.from(o.geometry.attributes.position.array).every(Number.isFinite)).toBe(true);
      expect(o.geometry.attributes.normal.count).toBe(o.geometry.attributes.position.count);
      const material = o.material as T.MeshStandardMaterial;
      if (material.bumpMap && material.roughnessMap) textured++;
      expect(o.castShadow && o.receiveShadow).toBe(true);
    });
    expect(triangles).toBeLessThan(25000); expect(draws).toBeLessThanOrEqual(8); expect(textured).toBe(7);
    const size = new T.Box3().setFromObject(model).getSize(new T.Vector3());
    expect(size.y).toBeGreaterThan(3.5); expect(size.y).toBeLessThan(5);
    expect(model.getObjectByName('cableway service tag')).toBeDefined();
  });
  it('puts the actual central pulley treads on the top of the cable', () => {
    const model = createCableway(), supports = model.userData.supports;
    const mesh = model.getObjectByName('cableway worn galvanised steel') as T.Mesh;
    const positions = mesh.geometry.attributes.position;
    for (const x of [CABLEWAY.carAlongSpan - .28, CABLEWAY.carAlongSpan + .28]) {
      const t = (x + 10) / 20;
      const cableY = T.MathUtils.lerp(supports[0].cableElevation, supports[1].cableElevation, t) - 4 * CABLEWAY.cableSag * t * (1 - t);
      const tread: number[] = [];
      for (let i = 0; i < positions.count; i++) {
        if (Math.abs(positions.getX(i) - x) < .000001 && Math.abs(positions.getZ(i)) < .000001 && positions.getY(i) > cableY - .02 && positions.getY(i) < cableY + .106) tread.push(positions.getY(i));
      }
      expect(tread.length).toBeGreaterThan(0);
      expect(Math.min(...tread)).toBeCloseTo(cableY + .010, 5);
    }
  });
  it('keeps the wood grain low contrast and varies board texture coordinates', () => {
    const model = createCableway(), mesh = model.getObjectByName('cableway silvered timber') as T.Mesh;
    const map = (mesh.material as T.MeshStandardMaterial).map as T.DataTexture;
    const pixels = map.image.data!, rowMeans: number[] = [];
    for (let y = 0; y < 256; y++) {
      let red = 0; for (let x = 0; x < 256; x++) red += pixels[(y * 256 + x) * 4];
      rowMeans.push(red / 256);
    }
    expect(Math.max(...rowMeans) - Math.min(...rowMeans)).toBeLessThan(9);
    const uv = mesh.geometry.attributes.uv;
    const coordinates = Array.from({ length: uv.count }, (_, i) => uv.getX(i));
    expect(Math.max(...coordinates) - Math.min(...coordinates)).toBeGreaterThan(2);
  });
  it('puts the interaction at the dry stair approach rather than the concrete stay', () => {
    const model = createCableway(), foot = model.userData.stairFoot, approach = cablewayApproachPoint(), site = SITE['old-cableway'];
    expect(Math.hypot(site.x - approach.x, site.z - approach.z)).toBeLessThan(.000001);
    expect(Math.hypot(site.x - foot.x, site.z - foot.z)).toBeCloseTo(.55);
    expect(nearestSite(foot.x, foot.z)?.id).toBe('old-cableway');
    for (const stay of model.userData.anchors) expect(Math.hypot(site.x - stay.x, site.z - stay.z)).toBeGreaterThan(site.radius + 1);
    expect(walkable(site.x, site.z, true)).toBe(true);
    expect(terrainHeight(site.x, site.z)).toBeGreaterThan(.526);
    expect(beyondWorkingSite(site.x, site.z)).toBe(false);
    const path = findPath(START, site, true);
    expect(path.length).toBeGreaterThan(0);
    expect(path.every(point => walkable(point.x, point.z, true) && !beyondWorkingSite(point.x, point.z))).toBe(true);
    const target = model.userData.inspectionTarget;
    expect(target.x).toBeCloseTo(27.497515, 5); expect(target.y).toBeCloseTo(4.390952, 5); expect(target.z).toBeCloseTo(-62.783796, 5);
  });
});

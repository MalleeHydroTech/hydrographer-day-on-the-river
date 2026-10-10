import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createFishingNook, createLostCurrentMeter, createFloodBoot } from '../src/discovery-models';

let instrument: T.Group, distantInstrument: T.Group;
beforeAll(async () => {
  const bytes = readFileSync(new URL('../public/models/oss-pc1-field.glb', import.meta.url));
  instrument = (await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')).scene;
  const low = readFileSync(new URL('../public/models/oss-pc1-field-lod.glb', import.meta.url));
  distantInstrument = (await new GLTFLoader().parseAsync(low.buffer.slice(low.byteOffset, low.byteOffset + low.byteLength), '')).scene;
});

describe('original field discoveries', () => {
  for (const [name, make, maxWidth, maxHeight] of [
    ['fishing nook', createFishingNook, 1.5, 1.7],
    ['current meter', () => createLostCurrentMeter(instrument, distantInstrument), .28, .22],
    ['flood boot', createFloodBoot, .3, .65],
  ] as const) {
    it(`${name} has finite metric geometry, textured surfaces and a bounded rendering cost`, () => {
      const root = make(); root.updateMatrixWorld(true);
      const bounds = new T.Box3().setFromObject(root), size = bounds.getSize(new T.Vector3());
      expect(bounds.min.y).toBeGreaterThanOrEqual(-.002);
      expect(size.x).toBeLessThan(maxWidth); expect(size.y).toBeLessThan(maxHeight);
      expect(size.y).toBeGreaterThan(.15);
      let draws = 0, triangles = 0, textured = 0;
      root.traverse(object => {
        if (!(object instanceof T.Mesh)) return;
        draws++; const g = object.geometry;
        triangles += (g.index?.count ?? g.attributes.position.count) / 3;
        expect(Array.from(g.attributes.position.array).every(Number.isFinite)).toBe(true);
        expect(g.attributes.normal.count).toBe(g.attributes.position.count);
        const material = object.material as T.MeshStandardMaterial;
        if (material.bumpMap && material.roughnessMap) textured++;
      });
      // This traversal counts both LODs, although only one renders at a time.
      expect(draws).toBeLessThanOrEqual(name === 'current meter' ? 42 : 30); expect(triangles).toBeLessThan(name === 'current meter' ? 302000 : 22000); expect(textured).toBeGreaterThan(2);
    });
  }
  it('keeps fishing and mechanical animation pivots separate from static merged meshes', () => {
    const fishing = createFishingNook(), meter = createLostCurrentMeter(instrument, distantInstrument);
    const rod = fishing.getObjectByName('fishing_rod')!, line = fishing.getObjectByName('fishing_line')!;
    expect(line.parent).toBe(rod);
    const rotor = meter.getObjectByName('meter_propeller')!;
    expect(rotor.parent?.name).toBe('oss_pc1_instrument');
    expect(meter.userData.instrumentLengthMetres).toBeCloseTo(.1803);
    expect(meter.getObjectByName("MICK'S METER")).toBeDefined();
    const before = new T.Box3().setFromObject(meter).getSize(new T.Vector3());
    rotor.rotation.x = Math.PI / 3;
    const after = new T.Box3().setFromObject(meter).getSize(new T.Vector3());
    expect(after.x).toBeCloseTo(before.x); expect(after.y).toBeLessThan(.35);
  });
  it('loads the authored two-blade OSS-PC1 at its real size with a working axial rotor', () => {
    const receipt = JSON.parse(readFileSync(new URL('./assets/oss-pc1-field-export.json', import.meta.url), 'utf8'));
    const bytes = readFileSync(new URL('../public/models/oss-pc1-field.glb', import.meta.url));
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(receipt.output_sha256);
    const size = new T.Box3().setFromObject(instrument).getSize(new T.Vector3());
    expect(size.x).toBeCloseTo(.1803, 5);
    expect(size.y).toBeCloseTo(.049743, 5);
    expect(size.z).toBeCloseTo(.046248, 5);
    const meter = createLostCurrentMeter(instrument, distantInstrument), head = meter.getObjectByName('oss_pc1_instrument')!;
    const rotor = head.getObjectByName('meter_propeller')!;
    expect(rotor.children.length).toBe(4);
    expect(rotor.children.some(o => o.name.includes('integral_helical_rotor'))).toBe(true);
    const point = new T.Vector3(.003, .02, .014);
    head.updateMatrixWorld(true);
    const initial = rotor.localToWorld(point.clone());
    rotor.rotation.x = Math.PI / 2; head.updateMatrixWorld(true);
    const turned = rotor.localToWorld(point.clone());
    expect(turned.x).toBeCloseTo(initial.x, 6);
    expect(turned.distanceTo(initial)).toBeGreaterThan(.02);
    expect(receipt.knurl_tessellation_check.maximum_sampled_surface_error_metres).toBeLessThan(.00004);
    expect(head.scale.toArray()).toEqual([1, 1, 1]);
  });
  it('keeps the authored 4 mm spindle across the fan-to-axle gap in both exports and on the rotor axis',()=>{
    const shaftBounds:T.Box3[]=[];
    for(const original of [instrument,distantInstrument]){
      const model=original.clone(true);model.updateMatrixWorld(true);
      const rotor=model.getObjectByName('meter_propeller')!;
      const shaft=rotor.children.find(o=>o.name.includes('stepped_4_mm_shaft'))!;
      expect(shaft).toBeDefined();expect(shaft.parent).toBe(rotor);
      const before=new T.Box3().setFromObject(shaft);shaftBounds.push(before);
      const size=before.getSize(new T.Vector3());
      expect(size.x).toBeCloseTo(.110,4);expect(size.y).toBeCloseTo(.004,4);expect(size.z).toBeCloseTo(.004,4);
      // Source X24 mm is the exposed span just ahead of the axle's X24.8 mm face.
      const connector=rotor.localToWorld(new T.Vector3(.024,0,0));
      expect(before.containsPoint(connector)).toBe(true);
      const centre=before.getCenter(new T.Vector3());
      expect(Math.abs(centre.y)).toBeLessThan(.00002);expect(Math.abs(centre.z)).toBeLessThan(.00002);
      rotor.rotation.x=Math.PI/2;model.updateMatrixWorld(true);
      const after=new T.Box3().setFromObject(shaft);
      expect(rotor.localToWorld(new T.Vector3(.024,0,0)).distanceTo(connector)).toBeLessThan(.0000001);
      expect(after.min.x).toBeCloseTo(before.min.x,6);expect(after.max.x).toBeCloseTo(before.max.x,6);
      expect(after.getCenter(new T.Vector3()).distanceTo(centre)).toBeLessThan(.00002);
    }
    expect(shaftBounds[0].min.distanceTo(shaftBounds[1].min)).toBeLessThan(.00005);
    expect(shaftBounds[0].max.distanceTo(shaftBounds[1].max)).toBeLessThan(.00005);
  });
  it('uses a bounded distant model in play and the full authored head for inspection', () => {
    const lowReceipt = JSON.parse(readFileSync(new URL('./assets/oss-pc1-field-lod-export.json', import.meta.url), 'utf8'));
    const lowBytes = readFileSync(new URL('../public/models/oss-pc1-field-lod.glb', import.meta.url));
    expect(createHash('sha256').update(lowBytes).digest('hex')).toBe(lowReceipt.output_sha256);
    const meter = createLostCurrentMeter(instrument, distantInstrument);
    const lod = meter.getObjectByName('oss_pc1_detail') as T.LOD;
    const camera = new T.PerspectiveCamera();
    camera.position.set(20, 26, 24); camera.updateMatrixWorld(); lod.update(camera);
    expect(lod.getCurrentLevel()).toBe(1);
    camera.position.set(.8, 1, 1.2); camera.updateMatrixWorld(); lod.update(camera);
    expect(lod.getCurrentLevel()).toBe(0);
    const high = new T.Box3().setFromObject(instrument), low = new T.Box3().setFromObject(distantInstrument);
    expect(high.min.distanceTo(low.min)).toBeLessThan(.0005);
    expect(high.max.distanceTo(low.max)).toBeLessThan(.0005);
    let triangles = 0;
    distantInstrument.traverse(o => { if (o instanceof T.Mesh) triangles += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3; });
    expect(triangles).toBeLessThan(30000);
  });
});

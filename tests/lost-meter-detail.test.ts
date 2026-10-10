import { beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createLostCurrentMeter, replaceLostCurrentMeterDetail } from '../src/discovery-models';

let full: T.Group, low: T.Group;
beforeAll(async () => {
  const load = async (name: string) => {
    const bytes = readFileSync(new URL(`../public/models/${name}`, import.meta.url));
    return (await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')).scene;
  };
  [full, low] = await Promise.all([load('oss-pc1-field.glb'), load('oss-pc1-field-lod.glb')]);
});

function triangles(root: T.Object3D): number {
  let total = 0;
  root.traverse(object => { if (object instanceof T.Mesh) total += (object.geometry.index?.count ?? object.geometry.attributes.position.count) / 3; });
  return total;
}

function shaft(root: T.Object3D): T.Object3D {
  return root.getObjectByName('meter_propeller')!.children.find(child => child.name.includes('stepped_4_mm_shaft'))!;
}

describe('deferred OSS-PC1 detail replacement', () => {
  it('starts with an authored low head, preserving the full export bounds and exposed spindle', () => {
    const prop = createLostCurrentMeter(null, low);
    const head = prop.getObjectByName('oss_pc1_instrument')!;
    const expected = full.clone(true); expected.position.set(0, .080, 0);
    const actualBounds = new T.Box3().setFromObject(head), expectedBounds = new T.Box3().setFromObject(expected);
    expect(actualBounds.min.distanceTo(expectedBounds.min)).toBeLessThan(.0005);
    expect(actualBounds.max.distanceTo(expectedBounds.max)).toBeLessThan(.0005);
    expect(triangles(head)).toBe(triangles(low));
    expect(triangles(head)).toBeLessThan(30000);
    const spindle = new T.Box3().setFromObject(shaft(head)).getSize(new T.Vector3());
    expect(spindle.x).toBeCloseTo(.110, 4);
    expect(spindle.y).toBeCloseTo(.004, 4);
    expect(spindle.z).toBeCloseTo(.004, 4);
    expect(head.scale.toArray()).toEqual([1, 1, 1]);
    expect(prop.getObjectByName('meter_propeller_distant')).toBeDefined();
    expect(prop.userData.instrumentDetail).toBe('placeholder');
  });

  it('replaces the whole near head without disturbing the case, far LOD, rotor pose or metric scale', () => {
    const prop = createLostCurrentMeter(null, low), lod = prop.getObjectByName('oss_pc1_detail') as T.LOD;
    const previous = lod.levels[0].object, distant = lod.levels[1].object;
    const caseMeshes = prop.children.filter(child => child instanceof T.Mesh);
    const pose = new T.Quaternion().setFromEuler(new T.Euler(1.12, .02, -.01));
    previous.getObjectByName('meter_propeller')!.quaternion.copy(pose);
    const camera = new T.PerspectiveCamera(); camera.position.set(20, 26, 24); camera.updateMatrixWorld(); lod.update(camera);
    const sourceTransform = full.matrix.clone(), sourceRotorPose = full.getObjectByName('meter_propeller')!.quaternion.clone();
    const replacement = replaceLostCurrentMeterDetail(prop, full);
    expect(previous.parent).toBeNull();
    expect(lod.levels[0].object).toBe(replacement);
    expect(lod.levels[1].object).toBe(distant);
    expect(lod.levels.map(level => [level.distance, level.hysteresis])).toEqual([[0, 0], [4, .1]]);
    expect(prop.children.filter(child => child instanceof T.Mesh)).toEqual(caseMeshes);
    expect(replacement.name).toBe('oss_pc1_instrument');
    expect(replacement.scale.toArray()).toEqual([1, 1, 1]);
    expect(replacement.position.toArray()).toEqual([0, .080, 0]);
    expect(replacement.getObjectByName('meter_propeller')!.quaternion.equals(pose)).toBe(true);
    expect(triangles(replacement)).toBe(triangles(full));
    expect(triangles(replacement)).toBeGreaterThan(260000);
    expect(shaft(replacement)).toBeDefined();
    expect(replacement.visible).toBe(false);
    expect(full.matrix.equals(sourceTransform)).toBe(true);
    expect(full.getObjectByName('meter_propeller')!.quaternion.equals(sourceRotorPose)).toBe(true);
    expect(prop.userData.instrumentDetail).toBe('full');
    lod.update(camera); expect(lod.getCurrentLevel()).toBe(1);
    camera.position.set(.8, 1, 1.2); camera.updateMatrixWorld(); lod.update(camera);
    expect(lod.getCurrentLevel()).toBe(0); expect(replacement.visible).toBe(true);
    replacement.getObjectByName('meter_propeller')!.quaternion.copy(sourceRotorPose);
    const expected = full.clone(true); expected.position.copy(replacement.position);
    const bounds = new T.Box3().setFromObject(replacement), expectedBounds = new T.Box3().setFromObject(expected);
    expect(bounds.min.distanceTo(expectedBounds.min)).toBeLessThan(1e-7);
    expect(bounds.max.distanceTo(expectedBounds.max)).toBeLessThan(1e-7);
  });

  it('detaches clones without disposing the low source resources still used by the far model', () => {
    const prop = createLostCurrentMeter(null, low), lod = prop.getObjectByName('oss_pc1_detail') as T.LOD;
    const previous = lod.levels[0].object, distant = lod.levels[1].object;
    const disposed = vi.fn();
    const resources = new Set<T.BufferGeometry | T.Material>();
    low.traverse(object => {
      if (!(object instanceof T.Mesh)) return;
      resources.add(object.geometry);
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) resources.add(material);
    });
    for (const resource of resources) resource.addEventListener('dispose', disposed);
    try {
      replaceLostCurrentMeterDetail(prop, full);
      expect(disposed).not.toHaveBeenCalled();
      expect(previous.parent).toBeNull();
      distant.traverse(object => { if (object instanceof T.Mesh) expect(resources.has(object.geometry)).toBe(true); });
      expect(triangles(distant)).toBe(triangles(low));
    } finally {
      for (const resource of resources) resource.removeEventListener('dispose', disposed);
    }
  });

  it.each(['pivot', 'spindle', 'scale'] as const)('rejects malformed %s detail before changing the live model', fault => {
    const prop = createLostCurrentMeter(null, low), lod = prop.getObjectByName('oss_pc1_detail') as T.LOD;
    const previous = lod.levels[0].object, far = lod.levels[1].object, bad = full.clone(true);
    if (fault === 'pivot') bad.getObjectByName('meter_propeller')!.name = 'broken_pivot';
    if (fault === 'spindle') shaft(bad).removeFromParent();
    if (fault === 'scale') bad.scale.setScalar(10);
    expect(() => replaceLostCurrentMeterDetail(prop, bad)).toThrow(/OSS-PC1 model/);
    expect(lod.levels.map(level => level.object)).toEqual([previous, far]);
    expect(previous.parent).toBe(lod);
    expect(prop.userData.instrumentDetail).toBe('placeholder');
  });

  it('rejects a missing case LOD without taking ownership of the full source', () => {
    const parent = full.parent;
    expect(() => replaceLostCurrentMeterDetail(new T.Group(), full)).toThrow(/detail levels/);
    expect(full.parent).toBe(parent);
  });
});

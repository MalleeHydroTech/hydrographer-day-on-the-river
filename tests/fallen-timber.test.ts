import { describe, expect, it } from 'vitest';
import * as T from 'three';
import { fallenTimberBarkMaterial, fallenTimberBarkUvs } from '../src/fallen-timber';
import { loadGeometryModel } from './load-model';

describe('fallen gum timber surface', () => {
  it('unwraps the long bark faces without a cylinder seam crossing a triangle', () => {
    const source = new T.CylinderGeometry(.12, .11, 2, 18, 8);
    source.rotateZ(Math.PI / 2);
    source.translate(0, .13, 0); // Matches the authored eucalypt_log shaft centre.
    const geometry = fallenTimberBarkUvs(source);
    expect(geometry).not.toBe(source);
    expect(geometry.index).toBeNull();
    const positions = geometry.attributes.position, normals = geometry.attributes.normal, uv = geometry.attributes.uv;
    const colour = geometry.attributes.color;
    const sideV: number[] = [];
    let warmerEnds = 0;
    for (let i = 0; i < positions.count; i += 3) {
      if ([0, 1, 2].every(j => Math.abs(normals.getX(i + j)) > .7)) {
        expect(colour.getX(i)).toBeGreaterThan(colour.getZ(i));
        warmerEnds++;
        continue;
      }
      if (![0, 1, 2].every(j => Math.abs(normals.getX(i + j)) < .7)) continue;
      const u = [0, 1, 2].map(j => uv.getX(i + j));
      expect(Math.max(...u) - Math.min(...u)).toBeLessThan(.15);
      for (let j = 0; j < 3; j++) {
        sideV.push(uv.getY(i + j));
        expect(colour.getX(i + j)).toBeGreaterThan(.5);
      }
    }
    expect(warmerEnds).toBeGreaterThan(0);
    expect(Math.max(...sideV) - Math.min(...sideV)).toBeGreaterThan(1.5);
    expect(source.index).not.toBeNull();
  });

  it('reuses the standing gum maps in one bark material for all log instances', () => {
    const tree = new T.Group(), map = new T.Texture(), normalMap = new T.Texture(), roughnessMap = new T.Texture();
    const bark = new T.MeshStandardMaterial({ map, normalMap, roughnessMap });
    bark.name = 'Kit palette - bark';
    tree.add(new T.Mesh(new T.BoxGeometry(), bark));
    const fallen = fallenTimberBarkMaterial(tree);
    expect(fallen).not.toBe(bark);
    expect(fallen.map).toBe(map);
    expect(fallen.normalMap).toBe(normalMap);
    expect(fallen.roughnessMap).toBe(roughnessMap);
    expect(fallen.vertexColors).toBe(true);
    expect(fallen.side).toBe(T.DoubleSide);
    expect(fallen.normalScale.x).toBe(1.45);
  });

  it('unwraps the exported swept log without losing its geometry or metric bounds', async () => {
    const scene = await loadGeometryModel('river-understorey.glb');
    const root = scene.getObjectByName('eucalypt_log');
    let mesh: T.Mesh | undefined;
    root?.traverse(object => { if (object instanceof T.Mesh) mesh = object; });
    expect(mesh).toBeDefined();
    const source = mesh!.geometry;
    const original = new T.Box3().setFromBufferAttribute(source.attributes.position as T.BufferAttribute);
    const textured = fallenTimberBarkUvs(source);
    const result = new T.Box3().setFromBufferAttribute(textured.attributes.position as T.BufferAttribute);
    expect(result.min.distanceTo(original.min)).toBeLessThan(1e-6);
    expect(result.max.distanceTo(original.max)).toBeLessThan(1e-6);
    expect(textured.attributes.position.count / 3).toBeGreaterThan(500);
    const uv = textured.attributes.uv;
    for (let i = 0; i < uv.count; i++) expect(Number.isFinite(uv.getX(i) + uv.getY(i))).toBe(true);
  });
});

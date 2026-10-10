import {describe, expect, it} from 'vitest';
import * as T from 'three';
import {compactTreeColourAttribute} from '../src/compact-tree-colours';
import {soilStainedTreeGeometry} from '../src/tree-base-detail';
import {loadGeometryModel} from './load-model';

describe('compact tree colour buffers', () => {
  it('preserves black, white and linear midtones with bounded 16-bit error and no input mutation', () => {
    const source = new T.Float32BufferAttribute([0, 1, .5, .174329, .793443, .331072], 3);
    source.name = 'Authored gum colours'; source.setUsage(T.DynamicDrawUsage);
    const original = [...source.array], packed = compactTreeColourAttribute(source);
    expect(packed.array).toBeInstanceOf(Uint16Array); expect(packed.normalized).toBe(true);
    expect(packed.name).toBe(source.name); expect(packed.usage).toBe(source.usage);
    expect(packed.getX(0)).toBe(0); expect(packed.getY(0)).toBe(1);
    expect([...source.array]).toEqual(original); expect(source.version).toBe(0);
    for (let i = 0; i < source.count; i++) for (const get of ['getX', 'getY', 'getZ'] as const)
      expect(Math.abs(packed[get](i) - source[get](i))).toBeLessThanOrEqual(1 / (2 * 65535));
    expect(packed.array.byteLength).toBe(source.array.byteLength / 2);
  });

  it.each([-.001, 1.001, NaN, Infinity, -Infinity])('retains unsupported channel %s without clamping or repacking', value => {
    const source = new T.Float32BufferAttribute([.2, value, .8], 3);
    expect(compactTreeColourAttribute(source)).toBe(source);
    expect(Object.is(source.getY(0), Math.fround(value))).toBe(true);
  });

  it('handles an empty buffer and rejects non-RGB input', () => {
    expect(compactTreeColourAttribute(new T.Float32BufferAttribute([], 3)).count).toBe(0);
    expect(() => compactTreeColourAttribute(new T.Float32BufferAttribute([1, 1, 1, 1], 4))).toThrow('RGB');
  });

  it('halves all actual canopy colour buffers while retaining exact geometry and bounded stain error', async () => {
    const kit = await loadGeometryModel('eucalypt-canopy.glb');
    let oldBytes = 0, newBytes = 0, maxError = 0, vertices = 0, parts = 0;
    for (let variant = 0; variant < 3; variant++) for (const suffix of ['', '_far']) {
      const root = kit.getObjectByName(`eucalypt_${variant}${suffix}`)!;
      root.updateMatrixWorld(true);
      for (const family of ['bark', 'foliage']) {
        const mesh = root.getObjectByName(`eucalypt_${variant}${suffix}_${family}`) as T.Mesh;
        const toRoot = root.matrixWorld.clone().invert().multiply(mesh.matrixWorld);
        const reference = soilStainedTreeGeometry(mesh.geometry, toRoot, false);
        const candidate = soilStainedTreeGeometry(mesh.geometry, toRoot);
        const previous = reference.getAttribute('color'), current = candidate.getAttribute('color');
        expect(current.array).toBeInstanceOf(Uint16Array); expect(current.normalized).toBe(true);
        oldBytes += previous.array.byteLength; newBytes += current.array.byteLength; vertices += current.count; parts++;
        for (let i = 0; i < current.count; i++) for (const get of ['getX', 'getY', 'getZ'] as const) {
          const value = current[get](i);
          expect(Number.isFinite(value) && value >= 0 && value <= 1).toBe(true);
          maxError = Math.max(maxError, Math.abs(value - previous[get](i)));
        }
        for (const name of Object.keys(mesh.geometry.attributes).filter(name => name !== 'color')) {
          expect(candidate.getAttribute(name).array).toEqual(mesh.geometry.getAttribute(name).array);
          expect(candidate.getAttribute(name).normalized).toBe(mesh.geometry.getAttribute(name).normalized);
        }
        expect(candidate.index!.array).toEqual(mesh.geometry.index!.array);
        expect(candidate.groups).toEqual(mesh.geometry.groups);
        expect(candidate.boundingBox).toEqual(reference.boundingBox);
        expect(candidate.boundingSphere).toEqual(reference.boundingSphere);
        reference.dispose(); candidate.dispose();
      }
    }
    expect(parts).toBe(12); expect(vertices).toBe(89071);
    expect(oldBytes).toBe(1068852); expect(newBytes).toBe(534426);
    expect(maxError).toBeLessThanOrEqual(1 / (2 * 65535));
    console.log('TREE_COLOUR_PACKING_EVIDENCE ' + JSON.stringify({parts, vertices, oldBytes, newBytes,
      savedBytes: oldBytes - newBytes, maxLinearChannelError: maxError,
      limits: 'Actual exported geometry and CPU buffer bytes. No FPS or rendered pixel acceptance is claimed.'}));
  });
});

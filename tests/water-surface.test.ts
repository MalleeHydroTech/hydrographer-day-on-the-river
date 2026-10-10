import { afterEach, describe, expect, it, vi } from 'vitest';
import * as T from 'three';
import { createWaterSurfaceMaterial, waterWaveOffset } from '../src/water-surface';
import { water, waterSurfaceLevel } from '../src/scenery';

afterEach(() => vi.unstubAllGlobals());

describe('water surface budget and datum', () => {
  it('keeps the complete reading band still and caps decorative waves elsewhere', () => {
    for (const z of [-3.59, -1.1, 1.39]) for (const x of [-20, 0, 20]) {
      expect(waterWaveOffset(x, z, 7, 1.45)).toBe(0);
    }
    for (const time of [0, 1, 20, 120]) for (const z of [-58, -41, -9, 12, 20]) {
      expect(Math.abs(waterWaveOffset(2, z, time, 1.45))).toBeLessThanOrEqual(.00725);
      expect(waterWaveOffset(2, z, time, 1.45, true)).toBe(0);
    }
  });

  it('updates uniforms without adding a reflection pass or texture', () => {
    const texture = new T.DataTexture(new Uint8Array([128]), 1, 1, T.RedFormat);
    const surface = createWaterSurfaceMaterial(texture);
    const shader = {
      vertexShader: T.ShaderLib.standard.vertexShader,
      fragmentShader: T.ShaderLib.standard.fragmentShader,
      uniforms: T.UniformsUtils.clone(T.ShaderLib.standard.uniforms),
    };
    surface.material.onBeforeCompile(shader as Parameters<typeof surface.material.onBeforeCompile>[0], {} as T.WebGLRenderer);
    surface.update(5.5, false);
    expect(shader.uniforms.rdWaterTime.value).toBe(5.5);
    expect(shader.uniforms.rdWaterMotion.value).toBe(1);
    surface.update(6, true);
    expect(shader.uniforms.rdWaterMotion.value).toBe(0);
    expect(shader.vertexShader).toContain('abs(position.z + 1.1) < 2.5');
    expect(shader.fragmentShader).toContain('rdSkyReflect');
    expect(shader.fragmentShader.match(/uniform sampler2D/g)?.length)
      .toBe(T.ShaderLib.standard.fragmentShader.match(/uniform sampler2D/g)?.length);
    expect(surface.material.metalness).toBe(0);
    texture.dispose(); surface.material.dispose();
  });

  it('uploads water vertices once per stage rather than once per frame', () => {
    vi.stubGlobal('document', { createElement: () => ({
      width: 0, height: 0,
      getContext: () => ({ createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: () => {} }),
    }) });
    const scene = new T.Scene(), river = water(scene);
    river.update(0, .456, false);
    const positions = river.mesh.geometry.attributes.position as T.BufferAttribute;
    const version = positions.version;
    river.update(1, .456, false);
    river.update(2, .456, true);
    expect(positions.version).toBe(version);
    river.update(3, .406, false);
    expect(positions.version).toBe(version + 1);
    for (let i = 0; i < positions.count; i++) {
      expect(positions.getY(i)).toBeCloseTo(waterSurfaceLevel(positions.getZ(i), .406), 6);
    }
    expect(scene.children).toHaveLength(3);
    expect(positions.count).toBe(8721);
    river.mesh.material.bumpMap?.dispose();
    scene.traverse(object => {
      if (object instanceof T.Mesh) {
        object.geometry.dispose();
        if (Array.isArray(object.material)) object.material.forEach(material => material.dispose());
        else object.material.dispose();
      }
    });
  });
});

import { describe, expect, it, vi } from 'vitest';
import * as T from 'three';
import { getRiverFlow, type RiverFlowEntry } from '../src/river-flow';
import { centre, halfWidth, terrainHeight } from '../src/site';
import { waterSurfaceLevel } from '../src/scenery';

const entry: RiverFlowEntry = { fromZ: -48, spanZ: 12, offsetZ: 4, speed: .4, fraction: -.2,
  width: .025, length: .4, angle: .05, heightOffset: .01, alignFlow: true, fadeM: .65 };
function cue(material: T.Material = new T.MeshBasicMaterial()) {
  return new T.InstancedMesh(new T.PlaneGeometry(1, 1), material, 1);
}

describe('shared decorative river flow', () => {
  it('matches every original Float32 field value, including terrain fallbacks, at both authored stages', () => {
    const flow = getRiverFlow(new T.Scene(), waterSurfaceLevel), binding = flow.bind(cue(), [entry]);
    const { width, height, data } = flow.texture.image;
    const field = data as Float32Array;
    for (const stage of [.456, .406]) {
      flow.update(0, stage, false);
      let mismatch: { row: number; col: number; channel: number; actual: number; expected: number } | null = null;
      for (let row = 0; row < height; row++) {
        const z = -128 + row * 256 / (height - 1), c = centre(z), w = halfWidth(z);
        const dc = (centre(z + .1) - centre(z - .1)) / .2, dw = (halfWidth(z + .1) - halfWidth(z - .1)) / .2;
        const level = waterSurfaceLevel(z, stage);
        for (let col = 0; col < width; col++) {
          const fraction = col / (width - 1) * 2 - 1, x = c + fraction * w;
          // Original construction stores the bed as Float32 before subtracting
          // it from the stage. Use the canonical function for every sample.
          const original = [x, level, level - Math.fround(terrainHeight(x, z)), Math.atan2(dc + fraction * dw, 1)];
          for (let channel = 0; channel < 4; channel++) {
            const actual = field[(row * width + col) * 4 + channel], expected = Math.fround(original[channel]);
            if (!Object.is(actual, expected) && !mismatch) mismatch = { row, col, channel, actual, expected };
          }
        }
      }
      expect(mismatch).toBeNull();
    }
    expect(flow.stats).toMatchObject({ bedSamples: 133120, fullTerrainCalls: 53005, rowCopiedSamples: 80115 });
    expect(flow.texture.userData.riverFlowPreparation).toEqual({ width: 65, height: 2048,
      bedSamples: 133120, fullTerrainCalls: 53005, rowCopiedSamples: 80115, textureBytes: 2129920, cpuCacheBytes: 2662400 });
    binding.dispose();
  });

  it('follows channel bends and calibrated stage while retaining a conservative dry-rock mask', () => {
    const flow = getRiverFlow(new T.Scene(), waterSurfaceLevel), mesh = cue(), binding = flow.bind(mesh, [entry]);
    const initial = flow.sample(-43.75, -.2);
    // The fixed-size lookup interpolates this location between rows. A 0.2 mm
    // lateral bound is well below the smallest visible fleck width.
    expect(Math.abs(initial.x - (centre(-43.75) - .2 * halfWidth(-43.75)))).toBeLessThan(.0002);
    expect(initial.y).toBeCloseTo(waterSurfaceLevel(-43.75, .456), 6);
    for (const stage of [.456, .406]) {
      flow.update(0, stage, false);
      for (const z of [-95, -65, -43.75, -1.1, 12.1, 12.75, 13.8, 22.5]) for (const fraction of [-.75, -.2, 0, .7]) {
        const field = flow.sample(z, fraction), x = centre(z) + fraction * halfWidth(z);
        expect(Math.abs(field.x - x)).toBeLessThan(.004);
        expect(Math.abs(field.y - waterSurfaceLevel(z, stage))).toBeLessThan(.005);
        // The conservative cell minimum can hide a marginal fleck sooner; it
        // must not paint a clearly dry sample as wet.
        if (terrainHeight(x, z) >= waterSurfaceLevel(z, stage)) expect(field.depth).toBeLessThan(.01);
      }
    }
    const high = (() => { flow.update(0, .456, false); return flow.sampleEntry({ ...entry, fromZ: 12.1, offsetZ: 0, fraction: 0, fadeM: 0 }); })();
    flow.update(0, .406, false);
    const low = flow.sampleEntry({ ...entry, fromZ: 12.1, offsetZ: 0, fraction: 0, fadeM: 0 });
    expect(high.alpha).toBeGreaterThan(0); expect(low.alpha).toBe(0);
    expect(high.y - low.y).toBeGreaterThan(.04);
    binding.dispose();
  });

  it('advects a glint along a longer path and fades both sides of its wrap', () => {
    const flow = getRiverFlow(new T.Scene(), waterSurfaceLevel), binding = flow.bind(cue(), [entry]);
    const a = binding.sample(0, 0), b = binding.sample(0, 10);
    expect(b.z - a.z).toBeCloseTo(4, 6);
    expect(b.x).toBeCloseTo(centre(b.z) + entry.fraction * halfWidth(b.z), 3);
    const starts = { ...entry, offsetZ: 0, fraction: 0, fromZ: -32 };
    expect(flow.sampleEntry(starts, 0).alpha).toBe(0);
    expect(flow.sampleEntry(starts, (starts.spanZ - .001) / starts.speed).alpha).toBeLessThan(.001);
    expect(flow.sampleEntry(starts, .001 / starts.speed).alpha).toBeLessThan(.001);
    for (const time of [0, 10, 100, 10000]) {
      const pose = binding.sample(0, time);
      expect(pose.z).toBeGreaterThanOrEqual(entry.fromZ);
      expect(pose.z).toBeLessThan(entry.fromZ + entry.spanZ);
    }
    binding.dispose();
  });

  it('moves lee leaves around a bounded orbit, including an upstream return', () => {
    const flow = getRiverFlow(new T.Scene(), waterSurfaceLevel);
    const orbitEntry = { ...entry, angle: 0, orbit: { x: centre(-32), z: -32, radiusX: .7, radiusZ: .5, phase: 0, angularSpeed: .2 } };
    const binding = flow.bind(cue(), [orbitEntry]);
    const east = binding.sample(0, 0), eastAfter = binding.sample(0, .1);
    const west = binding.sample(0, Math.PI / .2), westAfter = binding.sample(0, Math.PI / .2 + .1);
    expect(eastAfter.z).toBeGreaterThan(east.z);
    expect(westAfter.z).toBeLessThan(west.z);
    expect(east.angle).toBeCloseTo(0, 6);
    expect(Math.abs(west.angle)).toBeCloseTo(Math.PI, 6);
    for (let time = 0; time < 100; time += 1.37) {
      const pose = binding.sample(0, time);
      expect(Math.abs(pose.x - orbitEntry.orbit.x)).toBeLessThanOrEqual(.700001);
      expect(Math.abs(pose.z - orbitEntry.orbit.z)).toBeLessThanOrEqual(.500001);
    }
    binding.dispose();
  });

  it('shares a pausable clock and caches stage uploads without per-frame instance changes', () => {
    const scene = new T.Scene(), flow = getRiverFlow(scene, waterSurfaceLevel);
    expect(getRiverFlow(scene, waterSurfaceLevel)).toBe(flow);
    const mesh = cue(), binding = flow.bind(mesh, [entry]);
    const matrix = mesh.instanceMatrix.array.slice(), version = mesh.instanceMatrix.version;
    const attributes = Object.values(mesh.geometry.attributes).filter(a => a instanceof T.InstancedBufferAttribute) as T.InstancedBufferAttribute[];
    const versions = attributes.map(a => a.version), textureVersion = flow.texture.version, queries = flow.stats.fullTerrainCalls;
    flow.update(0, .456, false); flow.update(1, .456, false); flow.update(1, .456, false);
    expect(flow.clock.value).toBe(1);
    const pose = binding.sample(0);
    flow.update(2, .456, true); flow.update(30, .456, true);
    expect(binding.sample(0)).toEqual(pose);
    flow.update(30.1, .456, false);
    expect(flow.clock.value).toBeCloseTo(1.1, 8);
    expect(mesh.instanceMatrix.array).toEqual(matrix);
    expect(mesh.instanceMatrix.version).toBe(version);
    expect(attributes.map(a => a.version)).toEqual(versions);
    expect(flow.texture.version).toBe(textureVersion);
    flow.update(31, .406, false); flow.update(31, .406, false);
    expect(flow.texture.version).toBe(textureVersion + 1);
    expect(flow.stats.fullTerrainCalls).toBe(queries);
    expect(flow.stats.stageUpdates).toBe(2);
    expect(flow.texture.image.width).toBeLessThanOrEqual(2048);
    expect(flow.texture.image.height).toBeLessThanOrEqual(2048);
    expect(flow.texture.image.data!.byteLength).toBe(2129920);
    binding.dispose();
  });

  it('keeps existing geometry, material maps and shader hooks, and releases the lookup after its last user', () => {
    const scene = new T.Scene(), flow = getRiverFlow(scene, waterSurfaceLevel), map = new T.Texture();
    const material = new T.MeshStandardMaterial({ map, transparent: true, opacity: .69, roughness: .9 });
    material.onBeforeCompile = shader => { shader.fragmentShader += '\n// existing material hook'; };
    const mesh = cue(material), positions = mesh.geometry.attributes.position.array.slice(), indices = mesh.geometry.index!.array.slice();
    const first = flow.bind(mesh, [entry]), second = flow.bind(cue(), [entry]);
    const shader = { vertexShader: T.ShaderLib.standard.vertexShader, fragmentShader: T.ShaderLib.standard.fragmentShader,
      uniforms: T.UniformsUtils.clone(T.ShaderLib.standard.uniforms) };
    material.onBeforeCompile(shader as Parameters<typeof material.onBeforeCompile>[0], {} as T.WebGLRenderer);
    expect(shader.uniforms.rdFlowTime).toBe(flow.clock);
    expect(shader.vertexShader).toContain('objectNormal = vec3(normal.x,normal.z,-normal.y)');
    expect(shader.vertexShader).toContain('#include <project_vertex>');
    expect(shader.fragmentShader).toContain('// existing material hook');
    expect(shader.fragmentShader).toContain('#include <map_fragment>');
    expect(mesh.geometry.attributes.position.array).toEqual(positions);
    expect(mesh.geometry.index!.array).toEqual(indices);
    expect(mesh.count).toBe(1); expect(mesh.material).toBe(material); expect(material.map).toBe(map);
    expect(material.opacity).toBe(.69); expect(material.roughness).toBe(.9);
    expect(mesh.boundingSphere!.center.z).toBeCloseTo(-42, 4);
    expect(mesh.boundingSphere!.containsPoint(new T.Vector3(centre(-48), .456, -48))).toBe(true);
    const dispose = vi.spyOn(flow.texture, 'dispose');
    first.dispose(); first.dispose(); expect(dispose).not.toHaveBeenCalled();
    second.dispose(); expect(dispose).toHaveBeenCalledOnce();
    expect(flow.stats.bindings).toBe(0);
  });
});

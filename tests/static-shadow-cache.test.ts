import { describe, expect, it, vi } from 'vitest';
import * as T from 'three';
import { WebGLShadowMap } from 'three/src/renderers/webgl/WebGLShadowMap.js';
import type { WebGLObjects } from 'three/src/renderers/webgl/WebGLObjects.js';
import { createStaticShadowCache } from '../src/static-shadow-cache';
import { prepareSceneryInstancePasses, setSceneryInstanceDrawBudget } from '../src/scenery-instance-passes';

type Fragment = [pixel: number, depth: number];
type Draw = { target: T.WebGLRenderTarget; object: T.Object3D; count: number; material: T.Material };

/** The installed Three shadow renderer performs its real traversal, grouping,
 * callbacks, target creation and dirty-flag scheduling. Only GPU raster/copy
 * operations are represented by a four-pixel depth buffer in this fixture.
 * Real depth-blit and visual equivalence remain separate browser gates. */
function fixture() {
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(45, 1, .1, 100);
  const sun = new T.DirectionalLight(), other = new T.SpotLight();
  sun.position.set(4, 10, 5); other.position.set(-3, 8, 6);
  sun.castShadow = other.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); other.shadow.mapSize.set(1024, 1024);
  scene.add(sun, sun.target, other, other.target);
  const parent = new T.Group(); scene.add(parent);
  const material = new T.MeshStandardMaterial(), geometry = new T.PlaneGeometry();
  const batch: T.InstancedMesh = new T.InstancedMesh(geometry, material, 3);
  batch.name = 'Prepared trees'; batch.castShadow = true; batch.frustumCulled = false;
  batch.userData.fragments = [[0, .5], [1, .4]] satisfies Fragment[];
  prepareSceneryInstancePasses(batch); setSceneryInstanceDrawBudget(batch, 1, 3); parent.add(batch);
  const dynamic = new T.Mesh(new T.PlaneGeometry(), new T.MeshStandardMaterial());
  dynamic.name = 'Moving animal'; dynamic.castShadow = true; dynamic.frustumCulled = false;
  dynamic.userData.fragments = [[0, .2], [2, .8]] satisfies Fragment[]; scene.add(dynamic);
  const output = new T.WebGLRenderTarget(32, 32);
  let target: T.WebGLRenderTarget | null = output, face = 2, mip = 1;
  let framebuffer: T.WebGLRenderTarget | null = output;
  const depths = new WeakMap<T.RenderTarget, number[]>(), properties = new WeakMap<object, Record<string, unknown>>();
  const draws: Draw[] = [], clearTargets: T.WebGLRenderTarget[] = [];
  const copies: [T.WebGLRenderTarget, T.WebGLRenderTarget][] = [], cacheTargets: T.WebGLRenderTarget[] = [];
  const disposals = new Map<T.WebGLRenderTarget, number>();
  const property = (object: object) => { let p = properties.get(object); if (!p) { p = {}; properties.set(object, p); } return p; };
  const faults = { copy: false, clear: false, draw: false };
  const renderer = {
    domElement: new EventTarget(),
    capabilities: { isWebGL2: true, reversedDepthBuffer: false, maxTextureSize: 4096 },
    localClippingEnabled: false, clippingPlanes: [],
    properties: { get: property },
    state: { setBlending() {}, setScissorTest() {}, viewport() {},
      buffers: { color: { setClear() {} }, depth: { getReversed: () => false, setTest() {} } } },
    getRenderTarget: () => target, getActiveCubeFace: () => face, getActiveMipmapLevel: () => mip,
    setRenderTarget(next: T.WebGLRenderTarget | null, nextFace = 0, nextMip = 0) {
      target = next; face = nextFace; mip = nextMip; framebuffer = next;
      if (next) renderer.initRenderTarget(next);
    },
    initRenderTarget(rt: T.WebGLRenderTarget) {
      if (rt.depthTexture) property(rt.depthTexture).__renderTarget = rt;
      if (!depths.has(rt)) depths.set(rt, [1, 1, 1, 1]);
      if (rt.texture.name.includes('Static sun') && !cacheTargets.includes(rt)) {
        cacheTargets.push(rt); disposals.set(rt, 0);
        rt.addEventListener('dispose', () => disposals.set(rt, disposals.get(rt)! + 1));
      }
    },
    clear() {
      if (faults.clear) { faults.clear = false; throw new Error('Synthetic clear failure'); }
      expect(framebuffer).toBe(target); if (!target) throw new Error('No depth target');
      clearTargets.push(target); depths.set(target, [1, 1, 1, 1]);
    },
    renderBufferDirect(_camera: T.Camera, _scene: T.Scene, _geometry: T.BufferGeometry, depthMaterial: T.Material, object: T.Object3D) {
      if (faults.draw) { faults.draw = false; throw new Error('Synthetic draw failure'); }
      expect(framebuffer).toBe(target); if (!target) throw new Error('No draw target');
      const count = object instanceof T.InstancedMesh ? object.count : 1;
      draws.push({ target, object, count, material: depthMaterial });
      if (count > 0) for (const [pixel, depth] of (object.userData.fragments ?? []) as Fragment[]) {
        const values = depths.get(target)!; values[pixel] = Math.min(values[pixel], depth);
      }
    },
    copyTextureToTexture(source: T.Texture, destination: T.Texture) {
      if (faults.copy) { faults.copy = false; throw new Error('Synthetic depth-copy failure'); }
      const from = property(source).__renderTarget as T.WebGLRenderTarget;
      const to = property(destination).__renderTarget as T.WebGLRenderTarget;
      expect(from?.depthTexture).toBe(source); expect(to?.depthTexture).toBe(destination);
      copies.push([from, to]); depths.set(to, [...depths.get(from)!]);
      framebuffer = null; // Installed depth copy unbinds READ/DRAW_FRAMEBUFFER.
    },
  } as unknown as T.WebGLRenderer;
  const shadowMap = new WebGLShadowMap(renderer, { update: (object: T.Mesh) => object.geometry } as WebGLObjects, renderer.capabilities);
  renderer.shadowMap = shadowMap; shadowMap.enabled = true; shadowMap.autoUpdate = false; shadowMap.needsUpdate = true;
  const original = shadowMap.render, originalClear = renderer.clear, originalDraw = renderer.renderBufferDirect;
  const render = (lights: T.Light[] = [sun, other]) => {
    scene.updateMatrixWorld(true); camera.updateMatrixWorld(true);
    shadowMap.needsUpdate = true; shadowMap.render(lights, scene, camera);
  };
  const values = (light: T.DirectionalLight | T.SpotLight = sun) => [...depths.get(light.shadow.map!)!];
  const assertRestored = () => {
    expect(renderer.clear).toBe(originalClear); expect(renderer.renderBufferDirect).toBe(originalDraw);
    expect(renderer.getRenderTarget()).toBe(output); expect(framebuffer).toBe(output);
    expect(renderer.getActiveCubeFace()).toBe(2); expect(renderer.getActiveMipmapLevel()).toBe(1);
    expect(batch.count).toBe(1);
  };
  return { scene, camera, sun, other, parent, batch, dynamic, material, geometry, renderer, shadowMap,
    original, render, values, draws, copies, clearTargets, cacheTargets, disposals, faults, assertRestored };
}

describe('static sun depth cache', () => {
  it('defaults to the unchanged renderer and does no work when no shadow refresh is requested', () => {
    const f = fixture(), cache = createStaticShadowCache(f.renderer, f.sun);
    f.render(); expect(f.values()).toEqual([.2, .4, .8, 1]); expect(cache.peek().builds).toBe(0);
    expect(f.cacheTargets).toHaveLength(0); expect(cache.peek().enabled).toBe(false);
    cache.setEnabled(true); f.shadowMap.needsUpdate = false;
    const traverse = vi.spyOn(f.scene, 'traverse'), drawCount = f.draws.length;
    f.shadowMap.render([f.sun], f.scene, f.camera);
    expect(traverse).not.toHaveBeenCalled(); expect(f.draws).toHaveLength(drawCount);
    expect(cache.peek().skippedRequests).toBe(1); f.assertRestored(); cache.dispose();
  });

  it('preserves the full depth union while reusing static depths and leaving other lights unchanged', () => {
    const f = fixture(); f.render(); const full = f.values(), otherFull = f.values(f.other);
    const cache = createStaticShadowCache(f.renderer, f.sun, { enabled: true }); f.draws.length = 0;
    f.render(); expect(f.values()).toEqual(full); expect(f.values(f.other)).toEqual(otherFull);
    expect(f.draws.filter(d => d.target === f.sun.shadow.map && d.object === f.batch)).toHaveLength(1);
    expect(f.draws.filter(d => d.object === f.batch).every(d => d.count === 3)).toBe(true);
    expect(cache.peek()).toMatchObject({ builds: 1, copies: 2, hits: 0, staticBatches: 1,
      depthBytes: 16 * 1024 ** 2, colourBytes: 16 * 1024 ** 2, allocatedBytes: 32 * 1024 ** 2 });
    f.draws.length = 0; f.dynamic.userData.fragments = [[0, .7], [3, .3]];
    f.render(); expect(f.values()).toEqual([.5, .4, 1, .3]); expect(f.values(f.other)).toEqual(f.values());
    expect(f.draws.filter(d => d.target === f.sun.shadow.map).map(d => d.object)).toEqual([f.dynamic]);
    expect(f.draws.filter(d => d.target === f.other.shadow.map).map(d => d.object)).toEqual([f.batch, f.dynamic]);
    expect(cache.peek()).toMatchObject({ builds: 1, hits: 1, copies: 3, skippedStaticDraws: 2 });
    f.dynamic.visible = false; f.render(); expect(f.values()).toEqual([.5, .4, 1, 1]);
    f.assertRestored(); cache.dispose();
  });

  it('preserves grouped callbacks and the shadow-only instance union when the main prefix is empty', () => {
    const f = fixture(), seen: number[] = [];
    f.batch.geometry = new T.BoxGeometry(); f.batch.material = Array.from({ length: 6 }, () => new T.MeshStandardMaterial());
    const before = f.batch.onBeforeShadow, after = f.batch.onAfterShadow;
    f.batch.onBeforeShadow = function (...args) { before.apply(this, args); seen.push(this.count); };
    f.batch.onAfterShadow = function (...args) { after.apply(this, args); };
    setSceneryInstanceDrawBudget(f.batch, 0, 3);
    const cache = createStaticShadowCache(f.renderer, f.sun, { enabled: true }); f.render([f.sun]); f.render([f.sun]);
    expect(seen).toHaveLength(18); expect(seen.every(count => count === 3)).toBe(true);
    expect(f.draws.filter(d => d.object === f.batch)).toHaveLength(6); expect(f.batch.count).toBe(0);
    expect(cache.peek()).toMatchObject({ builds: 1, hits: 1, staticDraws: 6, skippedStaticDraws: 12 });
    cache.dispose();
  });

  it('invalidates for relevant geometry, instance, material, hierarchy, light and camera changes', () => {
    const f = fixture(), cache = createStaticShadowCache(f.renderer, f.sun, { enabled: true }); f.render();
    let builds = 1;
    const change = (edit: () => void) => { edit(); f.render(); expect(cache.peek().builds).toBe(++builds); f.render(); expect(cache.peek().builds).toBe(builds); };
    change(() => { f.batch.position.x += 1; });
    change(() => { f.batch.instanceMatrix.needsUpdate = true; });
    change(() => { setSceneryInstanceDrawBudget(f.batch, 1, 2); });
    change(() => { f.geometry.getAttribute('position').needsUpdate = true; });
    change(() => { f.material.alphaMap = new T.Texture(); f.material.alphaTest = .3; });
    change(() => { f.material.alphaMap!.offset.x = .2; });
    change(() => { f.material.alphaMap!.needsUpdate = true; });
    change(() => { f.material.displacementMap = new T.Texture(); f.material.displacementScale = .2; });
    change(() => { f.material.needsUpdate = true; });
    change(() => { f.parent.visible = false; }); expect(f.values()).toEqual([.2, 1, .8, 1]);
    change(() => { f.parent.visible = true; });
    change(() => { f.batch.layers.set(1); }); expect(f.values()).toEqual([.2, 1, .8, 1]);
    change(() => { f.camera.layers.enable(1); });
    change(() => { f.sun.position.x += 1; });
    change(() => { f.sun.target.position.z += 2; });
    change(() => { f.sun.shadow.bias -= .0001; });
    change(() => { f.sun.shadow.camera.left -= 1; f.sun.shadow.camera.updateProjectionMatrix(); });
    f.camera.position.z += 1; f.camera.fov += 1; f.camera.updateProjectionMatrix(); f.render();
    expect(cache.peek().builds).toBe(builds); // Main-camera movement does not move the sun frustum.
    change(() => { const added = new T.InstancedMesh(new T.PlaneGeometry(), new T.MeshStandardMaterial(), 1);
      added.castShadow = true; added.frustumCulled = false; prepareSceneryInstancePasses(added);
      setSceneryInstanceDrawBudget(added, 1, 1); f.scene.add(added); });
    expect(cache.peek().staticBatches).toBe(2); f.assertRestored(); cache.dispose();
  });

  it('does not retain static pixels when a batch stops casting and treats custom depth meshes as dynamic', () => {
    const f = fixture(), cache = createStaticShadowCache(f.renderer, f.sun, { enabled: true }); f.render();
    f.batch.castShadow = false; f.render(); expect(f.values()).toEqual([.2, 1, .8, 1]);
    expect(cache.peek()).toMatchObject({ staticBatches: 0, allocatedBytes: 0 });
    expect(f.disposals.get(f.cacheTargets[0])).toBe(1);
    f.batch.castShadow = true; f.batch.customDepthMaterial = new T.MeshDepthMaterial();
    f.draws.length = 0; f.render(); f.render();
    expect(f.draws.filter(d => d.target === f.sun.shadow.map && d.object === f.batch)).toHaveLength(2);
    expect(cache.peek().builds).toBe(1); expect(cache.peek().allocatedBytes).toBe(0); cache.dispose();
  });

  it('respects per-light dirty gates and recreates sized storage only when needed', () => {
    const f = fixture(), cache = createStaticShadowCache(f.renderer, f.sun, { enabled: true }); f.render();
    f.sun.shadow.autoUpdate = false; f.sun.shadow.needsUpdate = false;
    f.draws.length = 0; f.render(); expect(f.draws.every(d => d.target === f.other.shadow.map)).toBe(true);
    expect(cache.peek().builds).toBe(1);
    f.sun.shadow.needsUpdate = true; f.sun.shadow.mapSize.set(1024, 1024); f.render();
    expect(cache.peek()).toMatchObject({ builds: 2, allocatedBytes: 8 * 1024 ** 2 });
    expect(f.cacheTargets).toHaveLength(2); expect(f.disposals.get(f.cacheTargets[0])).toBe(1);
    expect(f.sun.shadow.needsUpdate).toBe(false); expect(f.shadowMap.needsUpdate).toBe(false);
    f.assertRestored(); cache.dispose(); cache.dispose(); expect([...f.disposals.values()]).toEqual([1, 1]);
  });

  it.each(['copy', 'clear', 'draw'] as const)('restores hooks, counts and targets then falls back once after a %s failure', fault => {
    const f = fixture(), cache = createStaticShadowCache(f.renderer, f.sun, { enabled: true });
    f.faults[fault] = true; f.render();
    expect(f.values()).toEqual([.2, .4, .8, 1]); expect(f.values(f.other)).toEqual(f.values());
    expect(cache.peek()).toMatchObject({ supported: false, fallbacks: 1, allocatedBytes: 0 });
    expect(cache.peek().disabledReason).toContain('Synthetic'); f.assertRestored();
    f.render(); expect(cache.peek().fallbacks).toBe(1); cache.dispose();
    expect([...f.disposals.values()].every(count => count === 1)).toBe(true);
  });

  it('restores owned state even when a scene callback also fails in the full fallback', () => {
    const f = fixture(), cache = createStaticShadowCache(f.renderer, f.sun, { enabled: true });
    const after = f.batch.onAfterShadow;
    f.batch.onAfterShadow = function (...args) {
      if (args[3] === f.sun.shadow.camera) throw new Error('Scene callback failed');
      after.apply(this, args);
    };
    f.sun.shadow.autoUpdate = false; f.sun.shadow.needsUpdate = true;
    f.other.shadow.autoUpdate = false; f.other.shadow.needsUpdate = true;
    expect(() => f.render([f.other, f.sun])).toThrow('Scene callback failed'); f.assertRestored();
    expect(f.shadowMap.needsUpdate).toBe(true); expect(f.sun.shadow.needsUpdate).toBe(true);
    expect(f.other.shadow.needsUpdate).toBe(true);
    expect(cache.peek()).toMatchObject({ supported: false, fallbacks: 1 }); cache.dispose();
  });

  it('offers a reversible development baseline and idempotently releases only its owned target', () => {
    const f = fixture(), cache = createStaticShadowCache(f.renderer, f.sun, { enabled: true }); f.render();
    cache.setEnabled(false); f.draws.length = 0; f.render();
    expect(f.draws.filter(d => d.target === f.sun.shadow.map).map(d => d.object)).toEqual([f.batch, f.dynamic]);
    cache.setEnabled(true); f.render(); expect(cache.peek().builds).toBe(2);
    cache.invalidate(); f.render(); expect(cache.peek().builds).toBe(3);
    const snapshot = cache.peek(); snapshot.builds = 99; expect(cache.peek().builds).toBe(3);
    cache.dispose(); cache.dispose(); expect(f.shadowMap.render).toBe(f.original);
    expect([...f.disposals.values()]).toEqual([1]); expect(cache.peek().allocatedBytes).toBe(0);
    expect(f.sun.shadow.map).not.toBeNull(); f.assertRestored();
  });

  it('falls through safely without an allocation for unsupported renderer modes or an empty scene', () => {
    for (const unsupported of [true, false]) {
      const f = fixture(); if (unsupported) f.shadowMap.type = T.BasicShadowMap; else f.scene.remove(f.parent);
      const cache = createStaticShadowCache(f.renderer, f.sun, { enabled: true }); f.render();
      expect(f.cacheTargets).toHaveLength(0); expect(cache.peek().allocatedBytes).toBe(0);
      expect(cache.peek().supported).toBe(!unsupported); f.assertRestored(); cache.dispose();
    }
  });

  it('drops stale GPU data on context loss and removes its event listener on disposal', () => {
    const f = fixture(), cache = createStaticShadowCache(f.renderer, f.sun, { enabled: true }); f.render();
    f.renderer.domElement.dispatchEvent(new Event('webglcontextlost'));
    expect(cache.peek()).toMatchObject({ supported: false, allocatedBytes: 0 });
    expect(cache.peek().disabledReason).toContain('context was lost');
    expect([...f.disposals.values()]).toEqual([1]); f.render(); expect(f.values()).toEqual([.2, .4, .8, 1]);
    const remove = vi.spyOn(f.renderer.domElement, 'removeEventListener'); cache.dispose(); cache.dispose();
    expect(remove).toHaveBeenCalledTimes(1); f.assertRestored();
  });
});

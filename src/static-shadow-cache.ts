import * as T from 'three';
import { sceneryInstanceDrawBudget } from './scenery-instance-passes';

type ShadowMaterial = T.Material & {
  map?: T.Texture | null; alphaMap?: T.Texture | null; displacementMap?: T.Texture | null;
  displacementScale?: number; displacementBias?: number; wireframe?: boolean;
};
export interface StaticShadowCacheStats {
  enabled: boolean; supported: boolean; disabledReason: string | null;
  requests: number; skippedRequests: number; builds: number; hits: number; copies: number;
  staticDraws: number; skippedStaticDraws: number; dynamicDraws: number; otherLightDraws: number;
  fallbacks: number; staticBatches: number; depthBytes: number; colourBytes: number; allocatedBytes: number;
}

/** Prototype for the installed Three.js 0.186 PCF depth renderer. It caches only
 * prepared, static scenery batches. Default off until matched browser review. */
export function createStaticShadowCache(renderer: T.WebGLRenderer, sun: T.DirectionalLight, options: { enabled?: boolean } = {}) {
  const shadowMap = renderer.shadowMap, originalRender = shadowMap.render;
  const stats: StaticShadowCacheStats = {
    enabled: options.enabled ?? false, supported: true, disabledReason: null,
    requests: 0, skippedRequests: 0, builds: 0, hits: 0, copies: 0,
    staticDraws: 0, skippedStaticDraws: 0, dynamicDraws: 0, otherLightDraws: 0,
    fallbacks: 0, staticBatches: 0, depthBytes: 0, colourBytes: 0, allocatedBytes: 0,
  };
  let cache: T.WebGLRenderTarget | null = null, signature: string | null = null, disposed = false;
  const identities = new WeakMap<object, number>(); let nextIdentity = 1;
  const identity = (value: object | null | undefined) => {
    if (!value) return 0;
    let key = identities.get(value); if (!key) { key = nextIdentity++; identities.set(value, key); }
    return key;
  };
  const release = () => {
    cache?.dispose(); cache = null; signature = null;
    stats.depthBytes = stats.colourBytes = stats.allocatedBytes = 0;
  };
  const disable = (reason: string) => {
    stats.supported = false; stats.disabledReason = reason; release();
  };
  // Three replaces its shadow renderer when a lost context is restored. Let
  // that new renderer use its normal full path rather than trust old GPU data.
  const onContextLost = () => disable('WebGL context was lost; recreate the cache after recovery.');
  renderer.domElement?.addEventListener('webglcontextlost', onContextLost);
  const targetState = () => ({ target: renderer.getRenderTarget(), face: renderer.getActiveCubeFace(), mip: renderer.getActiveMipmapLevel() });
  const restoreTarget = (state: ReturnType<typeof targetState>) => renderer.setRenderTarget(state.target, state.face, state.mip);
  const sunTarget = () => {
    const target = sun.shadow.map as T.WebGLRenderTarget | null;
    if (!target?.isWebGLRenderTarget) throw new Error('The sun shadow target is not a WebGL render target.');
    return target;
  };

  function eligible(scene: T.Scene) {
    const batches: T.InstancedMesh[] = [];
    scene.traverse(object => {
      if (object instanceof T.InstancedMesh && object.castShadow && sceneryInstanceDrawBudget(object)
        && !object.customDepthMaterial && !object.morphTexture) batches.push(object);
    });
    return batches;
  }

  function snapshot(scene: T.Scene, camera: T.Camera, batches: T.InstancedMesh[]) {
    const values: unknown[] = [identity(scene), shadowMap.type, renderer.localClippingEnabled,
      renderer.capabilities.reversedDepthBuffer, identity(sun), sun.visible, sun.castShadow, sun.layers.mask,
      ...sun.matrixWorld.elements, identity(sun.target), ...sun.target.matrixWorld.elements,
      sun.shadow.bias, sun.shadow.normalBias, sun.shadow.radius,
      ...sun.shadow.mapSize.toArray(), ...sun.shadow.camera.projectionMatrix.elements,
      ...sun.shadow.camera.matrixWorld.elements, sun.shadow.camera.near, sun.shadow.camera.far,
      sun.shadow.camera.left, sun.shadow.camera.right, sun.shadow.camera.top, sun.shadow.camera.bottom,
      identity(sun.shadow.map), sun.shadow.map?.width, sun.shadow.map?.height,
      identity(sun.shadow.map?.depthTexture), sun.shadow.map?.depthTexture?.type, sun.shadow.map?.depthTexture?.format,
      // The installed directional shadow path uses the viewing camera only
      // for layer filtering. Its frustum comes from the sun's own camera.
      camera.layers.mask];
    const planes = (items: T.Plane[] | null) => { values.push(items?.length ?? 0); for (const p of items ?? []) values.push(...p.normal.toArray(), p.constant); };
    planes(renderer.clippingPlanes);
    const texture = (map?: T.Texture | null) => {
      values.push(identity(map));
      if (map) values.push(map.version, map.source.version, map.channel, map.flipY, map.wrapS, map.wrapT,
        ...map.offset.toArray(), ...map.repeat.toArray(), ...map.center.toArray(), map.rotation, ...map.matrix.elements);
    };
    const attribute = (a: T.BufferAttribute | T.InterleavedBufferAttribute | null) => {
      values.push(identity(a));
      if (a) values.push(a instanceof T.InterleavedBufferAttribute ? a.data.version : a.version,
        a.count, a.itemSize, a.normalized);
    };
    values.push(batches.length);
    for (const mesh of batches) {
      const budget = sceneryInstanceDrawBudget(mesh)!;
      values.push(identity(mesh), mesh.castShadow, mesh.frustumCulled, mesh.layers.mask,
        ...mesh.matrixWorld.elements, budget.shadowCount, identity(mesh.instanceMatrix), mesh.instanceMatrix.version,
        identity(mesh.onBeforeShadow), identity(mesh.onAfterShadow));
      for (let ancestor: T.Object3D | null = mesh; ancestor; ancestor = ancestor.parent)
        values.push(identity(ancestor), ancestor.visible, ancestor.layers.mask);
      values.push('ancestors-end');
      const geometry = mesh.geometry;
      values.push(identity(geometry), geometry.drawRange.start, geometry.drawRange.count);
      attribute(geometry.index);
      for (const name of Object.keys(geometry.attributes).sort()) { values.push(name); attribute(geometry.attributes[name]); }
      values.push('attributes-end');
      for (const group of geometry.groups) values.push(group.start, group.count, group.materialIndex);
      values.push('groups-end');
      if (mesh.boundingSphere) values.push(...mesh.boundingSphere.center.toArray(), mesh.boundingSphere.radius);
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials as ShadowMaterial[]) {
        values.push(identity(material), material.version, material.visible, material.side, material.shadowSide,
          material.alphaTest, material.alphaToCoverage, material.wireframe, material.clipShadows, material.clipIntersection,
          material.displacementScale, material.displacementBias);
        planes(material.clippingPlanes); texture(material.map); texture(material.alphaMap); texture(material.displacementMap);
      }
      values.push('materials-end');
    }
    return JSON.stringify(values);
  }

  function copyDepth(source: T.WebGLRenderTarget, destination: T.WebGLRenderTarget) {
    const saved = targetState();
    try {
      if (!source.depthTexture || !destination.depthTexture) throw new Error('Shadow depth texture is missing.');
      renderer.initRenderTarget(source); renderer.initRenderTarget(destination);
      // Three's depth-copy branch requires both owning render targets, then
      // unbinds read/draw framebuffers. Explicitly restore the current target.
      if ((renderer.properties.get(source.depthTexture) as { __renderTarget?: T.WebGLRenderTarget }).__renderTarget !== source
        || (renderer.properties.get(destination.depthTexture) as { __renderTarget?: T.WebGLRenderTarget }).__renderTarget !== destination)
        throw new Error('Depth textures are not attached to their render targets.');
      renderer.copyTextureToTexture(source.depthTexture, destination.depthTexture); stats.copies++;
    } finally { restoreTarget(saved); }
  }

  function ensureTarget(source: T.WebGLRenderTarget) {
    const depth = source.depthTexture;
    if (!depth || depth.format !== T.DepthFormat || depth.type !== T.UnsignedIntType || source.samples !== 0)
      throw new Error('The sun map is not a supported unsigned-integer PCF depth target.');
    if (cache && (cache.width !== source.width || cache.height !== source.height)) release();
    if (!cache) {
      const copy = new T.DepthTexture(source.width, source.height, depth.type);
      copy.format = depth.format; copy.compareFunction = depth.compareFunction;
      copy.minFilter = depth.minFilter; copy.magFilter = depth.magFilter;
      cache = new T.WebGLRenderTarget(source.width, source.height, {
        depthTexture: copy, depthBuffer: true, stencilBuffer: false,
        minFilter: T.NearestFilter, magFilter: T.NearestFilter, generateMipmaps: false,
      });
      cache.texture.name = 'Static sun depth cache colour attachment'; copy.name = 'Static sun depth cache';
      // Ordinary RGBA8 colour attachment is retained. Budget four bytes each
      // for colour and UInt depth, excluding framebuffer/driver overhead.
      stats.depthBytes = source.width * source.height * 4;
      stats.colourBytes = source.width * source.height * 4;
      stats.allocatedBytes = stats.depthBytes + stats.colourBytes;
    }
  }

  const wrapped: typeof originalRender = function (lights, scene, camera) {
    if (disposed || !stats.enabled || !stats.supported) return originalRender.call(shadowMap, lights, scene, camera);
    if (!shadowMap.enabled || (!shadowMap.autoUpdate && !shadowMap.needsUpdate)) {
      stats.skippedRequests++; return originalRender.call(shadowMap, lights, scene, camera);
    }
    if (!lights.includes(sun) || (!sun.shadow.autoUpdate && !sun.shadow.needsUpdate))
      return originalRender.call(shadowMap, lights, scene, camera);
    stats.requests++;
    if (!renderer.capabilities.isWebGL2 || shadowMap.type !== T.PCFShadowMap
      || typeof renderer.copyTextureToTexture !== 'function' || typeof renderer.initRenderTarget !== 'function') {
      disable('Static sun cache requires WebGL2 and the installed PCF depth-copy path.');
      return originalRender.call(shadowMap, lights, scene, camera);
    }
    const batches = eligible(scene); stats.staticBatches = batches.length;
    if (!batches.length) { release(); return originalRender.call(shadowMap, lights, scene, camera); }
    const cached = new Set<T.Object3D>(batches), savedCounts = batches.map(mesh => mesh.count);
    const savedTarget = targetState(), savedClear = renderer.clear, savedDraw = renderer.renderBufferDirect;
    const flags = { global: shadowMap.needsUpdate, lights: lights.map(light => {
      const shadow = (light as T.Light & { shadow?: T.LightShadow }).shadow;
      return { shadow, needsUpdate: shadow?.needsUpdate };
    }) };
    const restoreFlags = () => {
      shadowMap.needsUpdate = flags.global;
      for (const flag of flags.lights) if (flag.shadow) flag.shadow.needsUpdate = flag.needsUpdate!;
    };
    let phase: 'static' | 'combined' = 'static', successful = false;
    const restoreCounts = () => batches.forEach((mesh, i) => { mesh.count = savedCounts[i]; });
    const restoreHooks = () => { renderer.clear = savedClear; renderer.renderBufferDirect = savedDraw; };
    renderer.clear = function (...args) {
      savedClear.apply(renderer, args);
      if (phase === 'combined' && renderer.getRenderTarget() === sun.shadow.map) {
        if (!cache || !sun.shadow.map) throw new Error('Static sun cache is not ready.');
        copyDepth(cache, sunTarget());
      }
    };
    renderer.renderBufferDirect = function (...args) {
      const isSun = renderer.getRenderTarget() === sun.shadow.map, isStatic = cached.has(args[4]);
      if (phase === 'static') {
        if (!isSun || !isStatic) return;
        stats.staticDraws++;
      } else if (isSun && isStatic) { stats.skippedStaticDraws++; return; }
      else if (isSun) stats.dynamicDraws++;
      else stats.otherLightDraws++;
      savedDraw.apply(renderer, args);
    };
    try {
      const next = snapshot(scene, camera, batches);
      if (!cache || signature !== next) {
        shadowMap.needsUpdate = true; sun.shadow.needsUpdate = true;
        originalRender.call(shadowMap, [sun], scene, camera);
        if (!sun.shadow.map) throw new Error('The sun shadow target was not created.');
        const source = sunTarget(); ensureTarget(source); copyDepth(source, cache!);
        // Three updates the shadow camera/map inside its render. Capture those
        // final values, rather than making the next refresh invalidate again.
        signature = snapshot(scene, camera, batches); stats.builds++;
      } else stats.hits++;
      phase = 'combined'; shadowMap.needsUpdate = true; sun.shadow.needsUpdate = true;
      originalRender.call(shadowMap, lights, scene, camera); successful = true;
    } catch (error) {
      restoreHooks(); restoreCounts(); restoreTarget(savedTarget);
      restoreFlags();
      stats.fallbacks++; disable(error instanceof Error ? error.message : String(error));
      // Retry once with the original complete renderer. If the scene's own
      // callback also fails there, propagate it after restoring our state.
      originalRender.call(shadowMap, lights, scene, camera); successful = true;
    } finally {
      restoreHooks(); restoreCounts(); restoreTarget(savedTarget);
      if (!successful) restoreFlags();
    }
  };
  shadowMap.render = wrapped;
  return {
    setEnabled(enabled: boolean) {
      if (disposed || enabled === stats.enabled) return;
      stats.enabled = enabled; signature = null;
      shadowMap.needsUpdate = true; sun.shadow.needsUpdate = true;
    },
    invalidate() { if (disposed) return; signature = null; shadowMap.needsUpdate = true; sun.shadow.needsUpdate = true; },
    peek(): StaticShadowCacheStats { return { ...stats }; },
    dispose() {
      if (disposed) return; disposed = true;
      renderer.domElement?.removeEventListener('webglcontextlost', onContextLost);
      if (shadowMap.render === wrapped) shadowMap.render = originalRender;
      release();
    },
  };
}

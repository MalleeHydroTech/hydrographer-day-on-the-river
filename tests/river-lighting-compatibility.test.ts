import { describe, expect, it, vi } from 'vitest';
import * as T from 'three';
import { createRiverLighting,setRiverLightingReview } from '../src/river-lighting';

const pmrem = vi.hoisted(() => ({ create: vi.fn(), dispose: vi.fn(), targetDispose: vi.fn() }));
vi.mock('three', async importOriginal => {
  const actual = await importOriginal<typeof import('three')>();
  return { ...actual, PMREMGenerator: class {
    constructor() { pmrem.create(); }
    fromEquirectangular() { return { texture: new actual.Texture(), dispose: pmrem.targetDispose }; }
    dispose() { pmrem.dispose(); }
  } };
});

describe('river environment capability fallback', () => {
  it('allocates one standard PMREM, lazily creates original review and disposes both',()=>{
    pmrem.create.mockClear();pmrem.targetDispose.mockClear();
    const scene=new T.Scene(),renderer={extensions:{has:()=>true},domElement:{dataset:{graphicsProfile:'standard'}}} as unknown as T.WebGLRenderer;
    const lighting=createRiverLighting(scene,renderer),accepted=scene.environment;
    expect(pmrem.create).toHaveBeenCalledOnce();expect(scene.environmentIntensity).toBe(.64);
    const hemi=scene.children.find(child=>child instanceof T.HemisphereLight) as T.HemisphereLight;
    expect(hemi.intensity).toBeCloseTo(.855595,5);
    setRiverLightingReview(scene,true);expect(pmrem.create).toHaveBeenCalledOnce();
    expect(setRiverLightingReview(scene,false).restored).toBe(true);
    expect(pmrem.create).toHaveBeenCalledTimes(2);expect(hemi.intensity).toBe(1.45);
    const original=scene.environment;expect(original).not.toBe(accepted);
    expect(setRiverLightingReview(scene,true).restored).toBe(true);expect(scene.environment).toBe(accepted);
    setRiverLightingReview(scene,false);expect(scene.environment).toBe(original);expect(pmrem.create).toHaveBeenCalledTimes(2);
    lighting.dispose();expect(pmrem.targetDispose).toHaveBeenCalledTimes(2);
    expect(()=>setRiverLightingReview(scene,true)).toThrow();
  });
  it('uses the conservative profile even when floating targets are supported', () => {
    pmrem.create.mockClear();
    const scene = new T.Scene();
    const renderer = { extensions: { has: () => true } } as unknown as T.WebGLRenderer;
    const lighting = createRiverLighting(scene, renderer, { shadowMapSize: 1024, environment: false });
    expect(pmrem.create).not.toHaveBeenCalled();
    expect(lighting.sun.shadow.mapSize.x).toBe(1024);
    expect(scene.environment).toBeNull();
    expect((scene.children.find(child=>child instanceof T.HemisphereLight) as T.HemisphereLight).intensity).toBe(1.45);
    lighting.dispose();
  });
  it('keeps direct lights without creating unsupported floating-point render targets', () => {
    pmrem.create.mockClear();
    const scene = new T.Scene();
    const renderer = { extensions: { has: () => false } } as unknown as T.WebGLRenderer;
    const lighting = createRiverLighting(scene, renderer);
    expect(pmrem.create).not.toHaveBeenCalled();
    expect(scene.environment).toBeNull();
    expect(scene.children.filter(child => child instanceof T.Light)).toHaveLength(2);
    expect(lighting.update({ x: 0, z: 0 })).toBe(true);
    lighting.dispose();
    expect(scene.children).toHaveLength(0);
  });

  it.each(['EXT_color_buffer_float', 'EXT_color_buffer_half_float'])('retains the environment with %s', extension => {
    pmrem.create.mockClear(); pmrem.targetDispose.mockClear();
    const scene = new T.Scene();
    const renderer = { extensions: { has: (name: string) => name === extension } } as unknown as T.WebGLRenderer;
    const lighting = createRiverLighting(scene, renderer);
    expect(pmrem.create).toHaveBeenCalledOnce();
    expect(scene.environment).toBeInstanceOf(T.Texture);
    expect(scene.environmentIntensity).toBe(.38);
    lighting.dispose();
    expect(pmrem.targetDispose).toHaveBeenCalledOnce();
  });
});

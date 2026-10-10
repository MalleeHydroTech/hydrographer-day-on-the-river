import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { createLostCurrentMeter } from '../src/discovery-models';
import * as modelLoader from '../src/lossless-model-loader';
import { RiverWorld } from '../src/world3d';

let low: T.Group, full: T.Group;
beforeAll(async () => {
  const load = async (name: string) => {
    const bytes = readFileSync(new URL(`../public/models/${name}`, import.meta.url));
    return (await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')).scene;
  };
  [low, full] = await Promise.all([load('oss-pc1-field-lod.glb'), load('oss-pc1-field.glb')]);
});
afterEach(() => vi.restoreAllMocks());

type DeferredWorld = {
  disposed: boolean;
  abort: AbortController;
  currentMeter: T.Group | null;
  currentMeterLoad: Promise<void> | null;
  discoveryProps: Map<string, T.Group>;
  canvas: { dataset: Record<string, string> };
  renderer: { shadowMap: { needsUpdate: boolean } };
  applyDiscovery: ReturnType<typeof vi.fn>;
  inspectDiscovery: RiverWorld['inspectDiscovery'];
  dispose: RiverWorld['dispose'];
  loadCurrentMeterDetail(): Promise<void>;
};

function fixture(): DeferredWorld {
  // Exercise RiverWorld's real asynchronous methods, without constructing a renderer.
  return Object.assign(Object.create(RiverWorld.prototype), {
    disposed: false, abort: new AbortController(), currentMeter: null, currentMeterLoad: null,
    discoveryProps: new Map([['lost-meter', createLostCurrentMeter(null, low)]]),
    canvas: { dataset: {} }, renderer: { shadowMap: { needsUpdate: false }, setAnimationLoop: vi.fn(), dispose: vi.fn() },
    sound: { dispose: vi.fn() }, discoveryGlows: [],
    applyDiscovery: vi.fn(), endSurfbeeReview: vi.fn(), updateInspection: vi.fn(),
  });
}

function pendingLoad() {
  let resolve!: (value: GLTF) => void, reject!: (error: Error) => void;
  const promise = new Promise<GLTF>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

function loaded(scene: T.Group): GLTF { return { scene } as GLTF; }

function isolatedModel() {
  // A separate parse owns resources. Cloning the real fixture would share them.
  const geometry = new T.BoxGeometry(), image = { close: vi.fn() };
  const texture = new T.Texture(image), material = new T.MeshStandardMaterial({ map: texture, roughnessMap: texture });
  const disposed = { geometry: vi.fn(), material: vi.fn(), texture: vi.fn(), image: image.close };
  geometry.addEventListener('dispose', disposed.geometry);
  material.addEventListener('dispose', disposed.material);
  texture.addEventListener('dispose', disposed.texture);
  const scene = new T.Group();
  scene.add(new T.Mesh(geometry, material), new T.Mesh(geometry, material));
  return { scene, disposed };
}

describe('world current-meter deferred loading lifecycle', () => {
  it('deduplicates simultaneous inspections, attaches full detail and registers its shared materials once loaded', async () => {
    const pending = pendingLoad(), load = vi.spyOn(modelLoader, 'loadLosslessGltf').mockReturnValue(pending.promise);
    const world = fixture(), prop = world.discoveryProps.get('lost-meter')!;
    const before = prop.getObjectByName('oss_pc1_instrument')!;
    world.inspectDiscovery('lost-meter');
    const first = world.currentMeterLoad;
    world.inspectDiscovery('lost-meter');
    expect(world.currentMeterLoad).toBe(first);
    expect(world.loadCurrentMeterDetail()).toBe(first);
    expect(load).toHaveBeenCalledOnce();
    expect(load.mock.calls[0][0]).toMatch(/models\/oss-pc1-field\.glb$/);
    expect(load.mock.calls[0][1]).toBe(world.abort.signal);
    expect(world.abort.signal.aborted).toBe(false);
    expect(world.canvas.dataset.meterDetail).toBe('loading');
    // The player can still spin the low rotor while the full download is pending.
    before.getObjectByName('meter_propeller')!.rotation.x = 1.27;
    const pose = before.getObjectByName('meter_propeller')!.quaternion.clone();
    const source = full.clone(true); pending.resolve(loaded(source)); await first;
    const head = prop.getObjectByName('oss_pc1_instrument')!;
    expect(head).not.toBe(before);
    expect(head.getObjectByName('meter_propeller')!.quaternion.equals(pose)).toBe(true);
    expect(head.getObjectByName('meter_propeller')!.children.some(child => child.name.includes('stepped_4_mm_shaft'))).toBe(true);
    const materials = new Set<T.Material>();
    head.traverse(object => { if (object instanceof T.Mesh) for (const material of Array.isArray(object.material) ? object.material : [object.material]) materials.add(material); });
    expect(materials.size).toBeGreaterThan(0);
    for (const material of materials) expect(world.applyDiscovery).toHaveBeenCalledWith(material);
    expect(new Set(world.applyDiscovery.mock.calls.map(call => call[0]))).toEqual(materials);
    expect(world.currentMeter).toBe(source);
    expect(world.currentMeterLoad).toBeNull();
    expect(prop.userData.instrumentDetail).toBe('full');
    expect(world.canvas.dataset.meterDetail).toBe('ready');
    expect(world.renderer.shadowMap.needsUpdate).toBe(true);
    const registrations = world.applyDiscovery.mock.calls.length;
    world.inspectDiscovery('lost-meter'); await world.loadCurrentMeterDetail();
    expect(load).toHaveBeenCalledOnce();
    expect(world.applyDiscovery).toHaveBeenCalledTimes(registrations);
    expect(prop.getObjectByName('oss_pc1_instrument')).toBe(head);
  });

  it('keeps the complete low head after a failed load, then retries on a later inspection', async () => {
    const failed = pendingLoad(), retry = pendingLoad();
    const load = vi.spyOn(modelLoader, 'loadLosslessGltf').mockReturnValueOnce(failed.promise).mockReturnValueOnce(retry.promise);
    const world = fixture(), prop = world.discoveryProps.get('lost-meter')!;
    const original = prop.getObjectByName('oss_pc1_instrument')!;
    world.inspectDiscovery('lost-meter'); const first = world.currentMeterLoad;
    failed.reject(new Error('Temporary network failure')); await first;
    expect(world.canvas.dataset.meterDetail).toBe('unavailable');
    expect(world.currentMeter).toBeNull(); expect(world.currentMeterLoad).toBeNull();
    expect(prop.getObjectByName('oss_pc1_instrument')).toBe(original);
    expect(prop.userData.instrumentDetail).toBe('placeholder');
    expect(original.getObjectByName('meter_propeller')).toBeDefined();
    expect(world.applyDiscovery).not.toHaveBeenCalled();
    world.inspectDiscovery('lost-meter'); const second = world.currentMeterLoad;
    expect(second).not.toBe(first); expect(load).toHaveBeenCalledTimes(2);
    expect(world.canvas.dataset.meterDetail).toBe('loading');
    retry.resolve(loaded(full.clone(true))); await second;
    expect(world.canvas.dataset.meterDetail).toBe('ready');
    expect(prop.userData.instrumentDetail).toBe('full');
    expect(world.currentMeterLoad).toBeNull();
  });

  it('aborts loading and disposes a late parsed response without attaching or registering it', async () => {
    const pending = pendingLoad(), load = vi.spyOn(modelLoader, 'loadLosslessGltf').mockReturnValue(pending.promise);
    const model = isolatedModel();
    const world = fixture(), prop = world.discoveryProps.get('lost-meter')!;
    const original = prop.getObjectByName('oss_pc1_instrument')!;
    world.inspectDiscovery('lost-meter'); const waiting = world.currentMeterLoad;
    const signal = load.mock.calls[0][1]!;
    world.dispose();
    expect(signal).toBe(world.abort.signal);
    expect(signal.aborted).toBe(true);
    pending.resolve(loaded(model.scene)); await waiting;
    for (const disposed of Object.values(model.disposed)) expect(disposed).toHaveBeenCalledOnce();
    expect(prop.getObjectByName('oss_pc1_instrument')).toBe(original);
    expect(prop.userData.instrumentDetail).toBe('placeholder');
    expect(world.currentMeter).toBeNull(); expect(world.currentMeterLoad).toBeNull();
    expect(world.applyDiscovery).not.toHaveBeenCalled();
    expect(world.renderer.shadowMap.needsUpdate).toBe(false);
    expect(world.canvas.dataset.meterDetail).toBe('loading');
    await world.loadCurrentMeterDetail(); expect(load).toHaveBeenCalledOnce();
  });

  it('disposes a separately parsed result if its case disappears while loading', async () => {
    const pending = pendingLoad();
    vi.spyOn(modelLoader, 'loadLosslessGltf').mockReturnValue(pending.promise);
    const world = fixture(), model = isolatedModel();
    world.inspectDiscovery('lost-meter'); const waiting = world.currentMeterLoad;
    world.discoveryProps.delete('lost-meter');
    pending.resolve(loaded(model.scene)); await waiting;
    for (const disposed of Object.values(model.disposed)) expect(disposed).toHaveBeenCalledOnce();
    expect(world.currentMeter).toBeNull(); expect(world.currentMeterLoad).toBeNull();
    expect(world.canvas.dataset.meterDetail).toBe('unavailable');
    expect(world.applyDiscovery).not.toHaveBeenCalled();
    expect(world.renderer.shadowMap.needsUpdate).toBe(false);
  });

  it('settles an aborted download without changing the closed world or retrying', async () => {
    const pending = pendingLoad(), load = vi.spyOn(modelLoader, 'loadLosslessGltf').mockReturnValue(pending.promise);
    const world = fixture(), prop = world.discoveryProps.get('lost-meter')!;
    const original = prop.getObjectByName('oss_pc1_instrument');
    world.inspectDiscovery('lost-meter'); const waiting = world.currentMeterLoad;
    world.dispose();
    pending.reject(world.abort.signal.reason); await waiting;
    expect(world.currentMeter).toBeNull(); expect(world.currentMeterLoad).toBeNull();
    expect(prop.getObjectByName('oss_pc1_instrument')).toBe(original);
    expect(world.canvas.dataset.meterDetail).toBe('loading');
    expect(world.applyDiscovery).not.toHaveBeenCalled();
    expect(world.renderer.shadowMap.needsUpdate).toBe(false);
    await world.loadCurrentMeterDetail(); expect(load).toHaveBeenCalledOnce();
  });
});

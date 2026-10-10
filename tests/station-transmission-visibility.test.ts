import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { prepareStation, updateStationTransmissionVisibility } from '../src/station-inspection';

let source: T.Group;
beforeAll(async () => {
  // Retain the actual geometry, materials and transmission factors. Image maps
  // alone are omitted because the Node decoder has no browser image API.
  const bytes = readFileSync(new URL('../public/models/station-cabinet.glb', import.meta.url));
  const length = bytes.readUInt32LE(12), gltf = JSON.parse(bytes.subarray(20, 20 + length).toString());
  const stripTextures = (object: Record<string, unknown>) => {
    for (const [key, value] of Object.entries(object)) {
      if (key.endsWith('Texture')) delete object[key];
      else if (value && typeof value === 'object') stripTextures(value as Record<string, unknown>);
    }
  };
  for (const material of gltf.materials) stripTextures(material);
  delete gltf.images; delete gltf.textures; delete gltf.samplers;
  const json = JSON.stringify(gltf), padded = Buffer.from(json + ' '.repeat((4 - Buffer.byteLength(json) % 4) % 4));
  const result = Buffer.alloc(20 + padded.length + bytes.length - 20 - length);
  bytes.copy(result, 0, 0, 20); result.writeUInt32LE(result.length, 8); result.writeUInt32LE(padded.length, 12);
  padded.copy(result, 20); bytes.copy(result, 20 + padded.length, 20 + length);
  source = (await new GLTFLoader().parseAsync(result.buffer, '')).scene;
});

const names = ['Torus013_2', 'Cube122_8', 'Cube182_6', 'Cone046_11'];

describe('closed cabinet transmission visibility', () => {
  it('hides only the four verified interior parts without modifying source geometry, materials, screens or pivots', () => {
    const station = prepareStation(source), sourceRoot = source.getObjectByName('station_cabinet')!;
    expect(station.transmissionParts.map(part => part.mesh.name)).toEqual(names);
    for (const { mesh, originallyVisible } of station.transmissionParts) {
      const original = sourceRoot.getObjectByName(mesh.name) as T.Mesh;
      expect(originallyVisible).toBe(true); expect(mesh.visible).toBe(false); expect(original.visible).toBe(true);
      expect(mesh.geometry).toBe(original.geometry); expect(mesh.material).toBe(original.material);
      expect((mesh.material as T.MeshPhysicalMaterial).transmission).toBeCloseTo(.78);
      expect(mesh.matrix.equals(original.matrix)).toBe(true);
    }
    expect(station.door.rotation.y).toBe(0);
    expect(station.screen.visible).toBe(true); expect(station.pressureScreen.visible).toBe(true);
    expect(station.screen.geometry).toBe((sourceRoot.getObjectByName('logger_screen') as T.Mesh).geometry);
    expect(station.pressureScreen.geometry).toBe((sourceRoot.getObjectByName('wl3100_screen') as T.Mesh).geometry);
    expect(station.model.getObjectByName('hs40_river_valve_handle')!.position.equals(sourceRoot.getObjectByName('hs40_river_valve_handle')!.position)).toBe(true);
  });

  it('restores clear parts before opening, retains them while closing, and hides them only at the measured closed threshold', () => {
    const station = prepareStation(source), originalMaterials = station.transmissionParts.map(part => part.mesh.material);
    expect(updateStationTransmissionVisibility(station, true)).toBe(true);
    expect(station.door.rotation.y).toBe(0);
    expect(station.transmissionParts.every(part => part.mesh.visible)).toBe(true);
    expect(updateStationTransmissionVisibility(station, true)).toBe(false);
    for (const angle of [-1.95, -.2, -.0101]) {
      station.door.rotation.y = angle;
      expect(updateStationTransmissionVisibility(station, false)).toBe(false);
      expect(station.transmissionParts.every(part => part.mesh.visible)).toBe(true);
    }
    station.door.rotation.y = -.01;
    expect(updateStationTransmissionVisibility(station, false)).toBe(true);
    expect(station.transmissionParts.every(part => !part.mesh.visible)).toBe(true);
    station.door.rotation.y = 0;
    expect(updateStationTransmissionVisibility(station, false)).toBe(false);
    expect(station.transmissionParts.map(part => part.mesh.material)).toEqual(originalMaterials);
  });

  it('leaves unverified exterior glazing visible and preserves originally hidden interior parts', () => {
    const modified = source.clone(true), original = modified.getObjectByName(names[0])!; original.visible = false;
    const material = new T.MeshPhysicalMaterial({ transmission: .78 }); material.name = 'Station physical clear';
    const exterior = new T.Mesh(new T.PlaneGeometry(.1, .1), material); exterior.name = 'future_exterior_glazing';
    modified.getObjectByName('station_cabinet')!.add(exterior);
    const station = prepareStation(modified);
    expect(station.model.getObjectByName(exterior.name)!.visible).toBe(true);
    expect(station.transmissionParts).toHaveLength(4);
    updateStationTransmissionVisibility(station, true);
    expect(station.model.getObjectByName(original.name)!.visible).toBe(false);
    expect(station.transmissionParts.filter(part => part.originallyVisible).every(part => part.mesh.visible)).toBe(true);
    expect(station.model.getObjectByName(exterior.name)!.visible).toBe(true);
    exterior.geometry.dispose(); material.dispose();
  });

  it('covers actual clear-part bounds from the play and inspection directions when closed, with an open-door positive control', () => {
    const station = prepareStation(source), opaque: T.Mesh[] = [];
    station.model.traverse(object => {
      if (!(object instanceof T.Mesh)) return;
      const material = object.material as T.MeshPhysicalMaterial;
      if (!(material.transmission > 0)) opaque.push(object);
    });
    const directions = [new T.Vector3(0, 0, 1), new T.Vector3(.65, .26, 3.5).normalize(), new T.Vector3(20, 26, 24).normalize()];
    const targets: T.Vector3[] = [];
    station.model.updateMatrixWorld(true);
    for (const { mesh } of station.transmissionParts) {
      const bounds = new T.Box3().setFromObject(mesh);
      for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y, bounds.max.y]) for (const z of [bounds.min.z, bounds.max.z]) targets.push(new T.Vector3(x, y, z));
      targets.push(bounds.getCenter(new T.Vector3()));
    }
    for (const angle of [0, -.01]) {
      station.door.rotation.y = angle; station.model.updateMatrixWorld(true);
      for (const direction of directions) for (const target of targets) {
        const ray = new T.Raycaster(target.clone().addScaledVector(direction, 3), direction.clone().negate(), 0, 3 - .00002);
        expect(ray.intersectObjects(opaque, false).length, `${angle} radians, target ${target.toArray()}`).toBeGreaterThan(0);
      }
    }
    updateStationTransmissionVisibility(station, true);
    station.door.rotation.y = -1.95; station.model.updateMatrixWorld(true);
    let exposed = 0;
    for (const target of targets) {
      const ray = new T.Raycaster(target.clone().addScaledVector(directions[1], 3), directions[1].clone().negate(), 0, 3 - .00002);
      if (!ray.intersectObjects(opaque, false).length) exposed++;
    }
    expect(exposed).toBeGreaterThan(8);
    expect(station.transmissionParts.every(part => part.mesh.visible)).toBe(true);
  });
});

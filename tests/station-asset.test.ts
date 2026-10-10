import { beforeAll, describe, expect, it } from 'vitest';
import * as T from 'three';
import { loadGeometryModel } from './load-model';

let cabinet: T.Object3D, door: T.Object3D;
const front = new T.Vector3(0, 0, 1);
const inspectionDirection = new T.Vector3(.65, .26, 3.5).normalize();
const displays = [
  { name: 'logger_screen', centre: [.095, 2.0635, -.203], size: [.054, .026], canvas: [512, 256] },
  { name: 'wl3100_screen', centre: [-.220, 1.727, -.039], size: [.082, .022], canvas: [512, 128] },
] as const;

function lcdHits(screen: T.Mesh, direction: T.Vector3) {
  cabinet.updateMatrixWorld(true);
  const box = new T.Box3().setFromObject(screen), centre = box.getCenter(new T.Vector3()), size = box.getSize(new T.Vector3());
  const ray = new T.Raycaster();
  const samples: { x: number; y: number; hit: T.Intersection | undefined }[] = [];
  // Cover corners as well as the centre: a perimeter opening must expose all
  // labels and digits, not merely one pixel or an accidentally recessed strip.
  for (const x of [-size.x * .45, 0, size.x * .45]) for (const y of [-size.y * .45, 0, size.y * .45]) {
    const target = centre.clone().add(new T.Vector3(x, y, 0));
    ray.set(target.clone().addScaledVector(direction, 2), direction.clone().negate());
    samples.push({ x, y, hit: ray.intersectObject(cabinet, true)[0] });
  }
  return samples;
}

function belongsTo(object: T.Object3D | undefined, parent: T.Object3D) {
  for (let current = object; current; current = current.parent ?? undefined) if (current === parent) return true;
  return false;
}

describe('exported physical station cabinet', () => {
  beforeAll(async () => {
    const scene = await loadGeometryModel('station-cabinet.glb');
    cabinet = scene.getObjectByName('station_cabinet')!;
    expect(cabinet).toBeDefined();
    for (const { name } of displays) expect(cabinet.getObjectByName(name)).toBeInstanceOf(T.Mesh);
    door = cabinet.getObjectByName('cabinet_door_hinge')!; expect(door).toBeDefined();
    cabinet.updateMatrixWorld(true);
  });

  for (const contract of displays) describe(contract.name, () => {
  const display = () => cabinet.getObjectByName(contract.name) as T.Mesh;

  it('exports the physical LCD with unmirrored canvas UVs at its metric location', () => {
    const screen = display();
    const box = new T.Box3().setFromObject(screen), size = box.getSize(new T.Vector3()), centre = box.getCenter(new T.Vector3());
    centre.toArray().forEach((value, i) => expect(value).toBeCloseTo(contract.centre[i], 5));
    expect(size.x).toBeCloseTo(contract.size[0], 5); expect(size.y).toBeCloseTo(contract.size[1], 5); expect(size.z).toBeLessThan(1e-6);
    expect(screen.userData.canvasPixels).toEqual(contract.canvas);
    expect(screen.userData.physicalSizeMetres).toEqual(contract.size);
    expect(screen.userData.canvasFlipY).toBe(false);
    const positions = screen.geometry.attributes.position, normals = screen.geometry.attributes.normal, uv = screen.geometry.attributes.uv;
    expect(uv).toBeDefined(); expect(uv.count).toBe(positions.count);
    const normalMatrix = new T.Matrix3().getNormalMatrix(screen.matrixWorld);
    for (let i = 0; i < positions.count; i++) {
      const point = new T.Vector3().fromBufferAttribute(positions, i).applyMatrix4(screen.matrixWorld);
      const normal = new T.Vector3().fromBufferAttribute(normals, i).applyNormalMatrix(normalMatrix);
      expect(normal.dot(front)).toBeGreaterThan(.99999);
      expect(uv.getX(i)).toBeCloseTo((point.x - box.min.x) / size.x, 5);
      expect(uv.getY(i)).toBeCloseTo((box.max.y - point.y) / size.y, 5);
    }
    const indices = screen.geometry.index;
    for (let i = 0; i < (indices?.count ?? positions.count); i += 3) {
      const points = [0, 1, 2].map(offset => new T.Vector3().fromBufferAttribute(positions, indices ? indices.getX(i + offset) : i + offset).applyMatrix4(screen.matrixWorld));
      const winding = points[1].clone().sub(points[0]).cross(points[2].clone().sub(points[0])).normalize();
      expect(winding.dot(front)).toBeGreaterThan(.99999);
    }
  });

  it('conceals the LCD behind the closed door and exposes every sample after the physical hinge opens', () => {
    const screen = display();
    door.rotation.y = 0;
    for (const sample of lcdHits(screen, front)) {
      expect(belongsTo(sample.hit?.object, door), `Closed door at (${sample.x}, ${sample.y}) hit ${sample.hit?.object.name}`).toBe(true);
    }
    const screenMatrix = screen.matrixWorld.clone();
    const hingePosition = door.getWorldPosition(new T.Vector3());
    // The asset contract and the current runtime endpoint are both covered.
    for (const angle of [-1.9, -1.95]) {
      door.rotation.y = angle;
      for (const direction of [front, inspectionDirection]) for (const sample of lcdHits(screen, direction)) {
        expect(sample.hit?.object, `Open door ${angle} at (${sample.x}, ${sample.y}) hit ${sample.hit?.object.name}`).toBe(screen);
      }
      expect(screen.matrixWorld.equals(screenMatrix)).toBe(true);
      expect(door.getWorldPosition(new T.Vector3()).distanceTo(hingePosition)).toBeLessThan(1e-9);
    }
  });

  it('detects the former solid-bezel obstruction instead of mistaking screen presence for visibility', () => {
    const screen = display();
    door.rotation.y = -1.9;
    const centre = new T.Box3().setFromObject(screen).getCenter(new T.Vector3());
    const blocker = new T.Mesh(new T.BoxGeometry(contract.size[0] + .01, contract.size[1] + .01, .017), new T.MeshBasicMaterial());
    blocker.name = 'regression_solid_bezel'; blocker.position.copy(cabinet.worldToLocal(centre.clone().addScaledVector(front, .012)));
    cabinet.add(blocker);
    try {
      for (const sample of lcdHits(screen, front)) expect(sample.hit?.object).toBe(blocker);
    } finally {
      cabinet.remove(blocker); blocker.geometry.dispose(); (blocker.material as T.Material).dispose();
    }
    for (const sample of lcdHits(screen, front)) expect(sample.hit?.object).toBe(screen);
  });
  });
});

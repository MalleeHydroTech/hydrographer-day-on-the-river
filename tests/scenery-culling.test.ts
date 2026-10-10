import {describe, it, expect, vi} from 'vitest';
import * as T from 'three';
import {createStaticSphereCulling, selectStaticSphereInstances, type StaticCullingEntry} from '../src/scenery-culling';
import {canopyIsNear} from '../src/canopy-lod';
import {auditSceneryCulling, instanceChunks, random, updateSceneryVisibility} from '../src/scenery';
import {loadGeometryModel} from './load-model';

function cameraAt(x: number, z: number, width = 24) {
  const camera = new T.OrthographicCamera(-width, width, width * .625, -width * .625, .1, 180);
  camera.position.set(x + 20, 26, z + 24); camera.lookAt(x, 0, z); camera.updateMatrixWorld();
  return camera;
}
function frustumOf(camera: T.Camera) {
  return new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
}
function baseline(entries: readonly StaticCullingEntry[], frustum: T.Frustum, eligible?: (i: number) => boolean) {
  const sphere = new T.Sphere(), result: number[] = [];
  entries.forEach((entry, i) => {
    if (eligible && !eligible(i)) return;
    sphere.copy(entry.bounds); sphere.radius += 2 + entry.shadowReach;
    if (frustum.intersectsSphere(sphere)) result.push(i);
  });
  return result;
}
function selected(entries: readonly StaticCullingEntry[], frustum: T.Frustum, eligible?: (i: number) => boolean, useCells = true) {
  const index = createStaticSphereCulling(entries), slots = new Int32Array(entries.length);
  const count = selectStaticSphereInstances(index, frustum, slots, eligible, useCells);
  return [...slots.subarray(0, count)];
}
function planeCalls(action: () => void) {
  const spy = vi.spyOn(T.Plane.prototype, 'distanceToPoint');
  try { action(); return spy.mock.calls.length; } finally { spy.mockRestore(); }
}

describe('conservative static scenery cells', () => {
  it('preserves exact sphere membership and source order across camera views, large shadow reach and LOD switches', () => {
    const rnd = random(719), entries = Array.from({length: 1800}, (): StaticCullingEntry => ({
      bounds: new T.Sphere(new T.Vector3(-120 + rnd() * 240, rnd() * 15, -120 + rnd() * 240), .1 + rnd() * 12),
      shadowReach: rnd() < .5 ? 0 : 1 + rnd() * 17,
    }));
    const index = createStaticSphereCulling(entries), slots = new Int32Array(entries.length);
    for (const [x, z, width] of [[0, 0, 24], [-35, 20, 16], [45, -60, 34], [0, 0, 140]]) {
      const frustum = frustumOf(cameraAt(x, z, width)), focus = new T.Vector3(x, 0, z);
      for (const lod of ['all', 'near', 'far']) {
        const eligible = lod === 'all' ? undefined : (i: number) => canopyIsNear(focus, entries[i].bounds.center) === (lod === 'near');
        const count = selectStaticSphereInstances(index, frustum, slots, eligible, lod !== 'near');
        expect([...slots.subarray(0, count)]).toEqual(baseline(entries, frustum, eligible));
      }
    }
    const perspective = new T.PerspectiveCamera(48, 1.6, .1, 260);
    perspective.position.set(-60, 18, 34); perspective.lookAt(20, 5, -40); perspective.updateMatrixWorld();
    const perspectiveFrustum = frustumOf(perspective);
    const count = selectStaticSphereInstances(index, perspectiveFrustum, slots);
    expect([...slots.subarray(0, count)]).toEqual(baseline(entries, perspectiveFrustum));
  });

  it('retains tangency, extended offscreen shadows and enclosing spheres on boundary cells', () => {
    const planes = [new T.Plane(new T.Vector3(1, 0, 0), 10), new T.Plane(new T.Vector3(-1, 0, 0), 10),
      new T.Plane(new T.Vector3(0, 1, 0), 10), new T.Plane(new T.Vector3(0, -1, 0), 10),
      new T.Plane(new T.Vector3(0, 0, 1), 10), new T.Plane(new T.Vector3(0, 0, -1), 10)];
    const frustum = new T.Frustum(...planes);
    const entries = [
      {bounds: new T.Sphere(new T.Vector3(13, 0, 0), 1), shadowReach: 0},
      {bounds: new T.Sphere(new T.Vector3(13.00001, 0, 0), 1), shadowReach: 0},
      {bounds: new T.Sphere(new T.Vector3(25, 0, 0), 1), shadowReach: 15},
      {bounds: new T.Sphere(new T.Vector3(-40, 0, 0), 50), shadowReach: 0},
    ];
    expect(selected(entries, frustum)).toEqual([0, 2, 3]);
    expect(selected(entries, frustum)).toEqual(baseline(entries, frustum));
  });

  it('leaves near crown plane-test cost unchanged and skips cells without eligible entries', () => {
    const entries = Array.from({length: 200}, (_, i) => ({bounds: new T.Sphere(new T.Vector3(i * 4, 4, 0), 5), shadowReach: 8}));
    const frustum = frustumOf(cameraAt(0, 0)), focus = new T.Vector3();
    const eligible = (i: number) => canopyIsNear(focus, entries[i].bounds.center);
    const previous = planeCalls(() => baseline(entries, frustum, eligible));
    const current = planeCalls(() => selected(entries, frustum, eligible, false));
    expect(current).toBe(previous);
    expect(planeCalls(() => selected(entries, frustum, () => false))).toBe(0);
  });

  it('measures representative-camera plane-test savings using authored crown bounds and dense grass, without changing membership', async () => {
    const kit = await loadGeometryModel('eucalypt-canopy.glb');
    const mesh = kit.getObjectByName('eucalypt_0_far_foliage') as T.Mesh;
    mesh.geometry.computeBoundingSphere();
    const rnd = random(20261001), crown = mesh.geometry.boundingSphere!;
    const entries: StaticCullingEntry[] = Array.from({length: 520}, () => {
      const scale = .75 + rnd() * .65, sphere = crown.clone();
      sphere.center.multiplyScalar(scale).add(new T.Vector3(-105 + rnd() * 210, 0, -105 + rnd() * 210));
      sphere.radius *= scale; return {bounds: sphere, shadowReach: 0};
    });
    const grass: StaticCullingEntry[] = Array.from({length: 6000}, () => ({
      bounds: new T.Sphere(new T.Vector3(-105 + rnd() * 210, rnd(), -105 + rnd() * 210), .45), shadowReach: 0,
    }));
    const views = [[0, 0], [-22, -48], [18, 12], [45, -70]];
    let previous = 0, current = 0;
    const evidence = views.map(([x, z]) => {
      const frustum = frustumOf(cameraAt(x, z)); let oldCount = 0, newCount = 0;
      const batches = [entries, grass].map((placements, batchIndex) => {
        const expected = baseline(placements, frustum);
        const index = createStaticSphereCulling(placements), slots = new Int32Array(placements.length);
        const previousPlaneTests = planeCalls(() => baseline(placements, frustum));
        const currentPlaneTests = planeCalls(() => {
          const count = selectStaticSphereInstances(index, frustum, slots);
          expect([...slots.subarray(0, count)]).toEqual(expected);
        });
        oldCount += previousPlaneTests; newCount += currentPlaneTests;
        return {kind: batchIndex === 0 ? 'far foliage' : 'grass', cells: index.cells.length, previousPlaneTests, currentPlaneTests};
      });
      previous += oldCount; current += newCount;
      return {focus: [x, z], batches, previousPlaneTests: oldCount, currentPlaneTests: newCount};
    });
    expect(current).toBeLessThan(previous * .55);
    console.log('SCENERY_CELL_CULLING_EVIDENCE ' + JSON.stringify({trees: entries.length, grass: grass.length,
      views: evidence, previousPlaneTests: previous, currentPlaneTests: current,
      limits: 'Deterministic representative placements with authored crown bounds; CPU plane calls, not runtime world placements, GPU savings or FPS.'}));
  });

  it('preserves real instance compaction and upload versions when a camera moves inside the same visible set', () => {
    const entries = Array.from({length: 100}, (_, i) => ({matrix: new T.Matrix4().makeTranslation((i % 10) * .2, 0, Math.floor(i / 10) * .2)}));
    const scene = new T.Scene(), camera = cameraAt(0, 0, 40);
    const [mesh] = instanceChunks(scene, new T.BoxGeometry(), new T.MeshBasicMaterial(), entries, 'Cell regression');
    updateSceneryVisibility(scene, camera); mesh.instanceMatrix.clearUpdateRanges();
    const before = [...mesh.instanceMatrix.array], version = mesh.instanceMatrix.version;
    camera.position.x += .5; camera.updateMatrixWorld(); updateSceneryVisibility(scene, camera);
    expect(mesh.count).toBe(100); expect([...mesh.instanceMatrix.array]).toEqual(before);
    expect(mesh.instanceMatrix.version).toBe(version); expect(mesh.instanceMatrix.updateRanges).toEqual([]);
  });

  it('handles empty batches and rejects malformed preparation or insufficient output capacity', () => {
    expect(selected([], frustumOf(cameraAt(0, 0)))).toEqual([]);
    expect(() => createStaticSphereCulling([], 2, 0)).toThrow();
    expect(() => createStaticSphereCulling([{bounds: new T.Sphere(new T.Vector3(NaN, 0, 0), 1), shadowReach: 0}])).toThrow();
    const index = createStaticSphereCulling([{bounds: new T.Sphere(new T.Vector3(), 1), shadowReach: 0}]);
    expect(() => selectStaticSphereInstances(index, frustumOf(cameraAt(0, 0)), new Int32Array())).toThrow();
  });

  it('audits actual prepared scene batches without changing GPU data, visibility or Three.js plane methods', () => {
    const entries = Array.from({length: 800}, (_, i) => ({matrix: new T.Matrix4().makeTranslation((i % 40) * 4 - 80, 0, Math.floor(i / 40) * 4 - 40)}));
    const scene = new T.Scene(), camera = cameraAt(0, 0);
    const geometry = new T.BoxGeometry(.5, 3, .5), material = new T.MeshStandardMaterial();
    const near = instanceChunks(scene, geometry, material, entries, 'Audit near', true, 'near')[0];
    const far = instanceChunks(scene, geometry, material, entries, 'Audit far', false, 'far')[0];
    updateSceneryVisibility(scene, camera); near.visible = false;
    const before = [near, far].map(mesh => ({count: mesh.count, version: mesh.instanceMatrix.version,
      data: [...mesh.instanceMatrix.array], ranges: mesh.instanceMatrix.updateRanges.map(range => ({...range})),
      visible: mesh.visible, userData: {...mesh.userData}}));
    const originalDistanceMethod = T.Plane.prototype.distanceToPoint;
    const audit = auditSceneryCulling(scene, camera);
    expect(audit.totals.membershipMatches).toBe(true);
    expect(audit.totals.entries).toBe(1600);
    expect(audit.totals.visibleInstances).toBe(near.userData.shadowInstances + far.userData.shadowInstances);
    expect(audit.batches[0].currentPlaneCalls).toBe(audit.batches[0].previousPlaneCalls);
    expect(audit.batches[1].currentPlaneCalls).toBeLessThan(audit.batches[1].previousPlaneCalls);
    expect(audit.batches.every(batch => batch.firstMismatch === null)).toBe(true);
    expect(auditSceneryCulling(scene, camera)).toEqual(audit);
    expect(T.Plane.prototype.distanceToPoint).toBe(originalDistanceMethod);
    [near, far].forEach((mesh, i) => {
      expect({count: mesh.count, version: mesh.instanceMatrix.version, data: [...mesh.instanceMatrix.array],
        ranges: mesh.instanceMatrix.updateRanges, visible: mesh.visible, userData: mesh.userData}).toEqual(before[i]);
    });
    expect(auditSceneryCulling(new T.Scene(), camera).totals).toEqual({entries: 0, visibleInstances: 0,
      previousPlaneCalls: 0, currentPlaneCalls: 0, membershipMatches: true});
  });
});

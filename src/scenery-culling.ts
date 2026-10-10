import * as T from 'three';

export type StaticCullingEntry = { bounds: T.Sphere; shadowReach: number };
type Cell = { centre: T.Vector3; halfSize: T.Vector3 };
export type StaticSphereCulling = {
  entries: readonly StaticCullingEntry[];
  entryCells: Uint32Array;
  cells: readonly Cell[];
  classifications: Int8Array;
  padding: number;
  sphere: T.Sphere;
};

/** Bounds include every expanded sphere, including offscreen shadow casters.
 * Cells are a broad phase only. Boundary entries retain the exact sphere test. */
export function createStaticSphereCulling(entries: readonly StaticCullingEntry[], padding = 2, cellSize = 12): StaticSphereCulling {
  if (!Number.isFinite(cellSize) || cellSize <= 0 || !Number.isFinite(padding) || padding < 0) {
    throw new Error('Static culling needs positive cells and non-negative padding.');
  }
  const lookup = new Map<string, number>(), boxes: T.Box3[] = [];
  const entryCells = new Uint32Array(entries.length);
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i], centre = entry.bounds.center;
    const radius = entry.bounds.radius + padding + entry.shadowReach;
    if (!Number.isFinite(radius) || radius < 0 || ![centre.x, centre.y, centre.z].every(Number.isFinite)) {
      throw new Error('Static culling needs finite, non-negative sphere bounds.');
    }
    const key = `${Math.floor(centre.x / cellSize)},${Math.floor(centre.z / cellSize)}`;
    let cell = lookup.get(key);
    if (cell === undefined) { cell = boxes.length; lookup.set(key, cell); boxes.push(new T.Box3()); }
    entryCells[i] = cell;
    const box = boxes[cell];
    box.min.x = Math.min(box.min.x, centre.x - radius); box.max.x = Math.max(box.max.x, centre.x + radius);
    box.min.y = Math.min(box.min.y, centre.y - radius); box.max.y = Math.max(box.max.y, centre.y + radius);
    box.min.z = Math.min(box.min.z, centre.z - radius); box.max.z = Math.max(box.max.z, centre.z + radius);
  }
  const cells = boxes.map(box => ({ centre: box.getCenter(new T.Vector3()), halfSize: box.getSize(new T.Vector3()).multiplyScalar(.5) }));
  return { entries, entryCells, cells, classifications: new Int8Array(cells.length), padding, sphere: new T.Sphere() };
}

/** Preserve source order so cell traversal cannot reorder instance slots.
 * Small numerical slack sends borderline cells through the original test. */
export function selectStaticSphereInstances(index: StaticSphereCulling, frustum: T.Frustum, selected: Int32Array,
  eligible?: (sourceIndex: number) => boolean, useCells = true): number {
  if (selected.length < index.entries.length) throw new Error('Static culling selection is too small.');
  // Classify only cells containing eligible entries, especially the small near crown set.
  index.classifications.fill(2);
  let count = 0;
  for (let sourceIndex = 0; sourceIndex < index.entries.length; sourceIndex++) {
    if (eligible && !eligible(sourceIndex)) continue;
    const cellIndex = index.entryCells[sourceIndex];
    let classification = useCells ? index.classifications[cellIndex] : 0;
    if (classification === 2) {
      const cell = index.cells[cellIndex]; classification = 1;
      for (const plane of frustum.planes) {
        const distance = plane.distanceToPoint(cell.centre);
        const reach = Math.abs(plane.normal.x) * cell.halfSize.x + Math.abs(plane.normal.y) * cell.halfSize.y + Math.abs(plane.normal.z) * cell.halfSize.z;
        if (distance < -reach - 1e-6) { classification = -1; break; }
        if (distance < reach + 1e-6) classification = 0;
      }
      index.classifications[cellIndex] = classification;
    }
    if (classification < 0) continue;
    if (classification === 0) {
      const entry = index.entries[sourceIndex];
      index.sphere.copy(entry.bounds); index.sphere.radius += index.padding + entry.shadowReach;
      if (!frustum.intersectsSphere(index.sphere)) continue;
    }
    selected[count++] = sourceIndex;
  }
  return count;
}

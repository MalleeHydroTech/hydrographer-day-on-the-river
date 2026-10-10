import * as T from 'three';
import { eastBank, SITE, terrainHeight } from './site';
import { gumLitterGeometry, gumLitterMaterial } from './natural-materials';

type WaterLevel = (z: number, stage: number) => number;
const PRESENT_STAGE = .456;

function random(seed: number) {
  return () => {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/** A muted past-flow clue on the downstream east bank, away from this visit's working sections. */
export function wrackLineSite(z: number) {
  const x = eastBank(z) + 2.7 + .23 * Math.sin(z * .77) + .13 * Math.sin(z * 1.9);
  return { x, y: terrainHeight(x, z), z };
}

export function wrackLineIsClear(waterLevel: WaterLevel) {
  for (let i = 0; i <= 24; i++) {
    const point = wrackLineSite(22.6 + i * .28);
    if (point.y - waterLevel(point.z, PRESENT_STAGE) < .55) return false;
    if (Object.values(SITE).some(site => Math.hypot(point.x - site.x, point.z - site.z) <
      (site.id === 'control' ? 8 : site.id === 'gauge' ? 7 : site.id === 'fishing' ? 5 : 2.4))) return false;
  }
  return true;
}

function makeSilt() {
  const seed = random(425160);
  const positions: number[] = [], colours: number[] = [], indices: number[] = [];
  const tones = [new T.Color('#8d8168'), new T.Color('#9c9175'), new T.Color('#a49a80')];
  // Disconnected, irregular deposits. A continuous painted stripe would imply
  // much better flood-level evidence than a loose debris line really provides.
  for (let patch = 0; patch < 9; patch++) {
    const z = 22.8 + patch * .8 + (seed() - .5) * .28;
    const p = wrackLineSite(z), x = p.x + (seed() - .5) * .15;
    const start = positions.length / 3, tone = tones[patch % tones.length];
    positions.push(x, terrainHeight(x, z) + .012, z);
    colours.push(tone.r, tone.g, tone.b);
    for (let corner = 0; corner < 8; corner++) {
      const angle = corner * Math.PI / 4;
      const spread = .69 + seed() * .42;
      const px = x + Math.cos(angle) * (.18 + seed() * .17) * spread;
      const pz = z + Math.sin(angle) * (.22 + seed() * .22) * spread;
      positions.push(px, terrainHeight(px, pz) + .011, pz);
      const colour = tone.clone().multiplyScalar(.86 + seed() * .15);
      colours.push(colour.r, colour.g, colour.b);
      indices.push(start, start + 1 + corner, start + 1 + (corner + 1) % 8);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new T.Float32BufferAttribute(colours, 3));
  geometry.setIndex(indices); geometry.computeVertexNormals(); geometry.computeBoundingSphere();
  const material = new T.MeshStandardMaterial({
    color: '#b1a78e', vertexColors: true, roughness: 1,
    transparent: true, opacity: .42, depthWrite: false, side: T.DoubleSide,
  });
  const mesh = new T.Mesh(geometry, material);
  mesh.name = 'Sparse fine-silt patches from an earlier high flow';
  mesh.receiveShadow = true;
  return mesh;
}

/** Cosmetic only. Nothing here changes the channel, stage, survey, or visit score. */
export function createFloodWrack(scene: T.Scene, waterLevel: WaterLevel) {
  if (!wrackLineIsClear(waterLevel)) throw new Error('Flood debris must remain above present flow and clear of site work');
  const root = new T.Group(); root.name = 'Old flood wrack beside east bank';
  root.userData.inspectionHidden = true;
  const silt = makeSilt(); root.add(silt);
  const leaves = new T.InstancedMesh(gumLitterGeometry(), gumLitterMaterial(), 46);
  leaves.name = 'Dry flood-carried gum leaf packs';
  leaves.castShadow = false; leaves.receiveShadow = true;
  const twigMaterial = new T.MeshStandardMaterial({ color: '#76674d', roughness: 1 });
  const twigs = new T.InstancedMesh(new T.CylinderGeometry(.005, .009, 1, 5), twigMaterial, 29);
  twigs.name = 'Scattered flood-carried twigs';
  twigs.castShadow = false; twigs.receiveShadow = true;
  const seed = random(425161), pose = new T.Object3D();
  for (let i = 0; i < leaves.count; i++) {
    const cluster = Math.floor(seed() * 9), z = 22.8 + cluster * .8 + (seed() - .5) * .53;
    const x = wrackLineSite(z).x + (seed() - .5) * .58;
    pose.position.set(x, terrainHeight(x, z) + .022, z);
    pose.rotation.set(0, seed() * Math.PI * 2, 0);
    const length = .11 + seed() * .17;
    pose.scale.set(length, length * (.78 + seed() * .4), length);
    pose.updateMatrix(); leaves.setMatrixAt(i, pose.matrix);
    leaves.setColorAt(i, new T.Color().setHSL(.115 + seed() * .10, .12 + seed() * .13, .40 + seed() * .15));
  }
  for (let i = 0; i < twigs.count; i++) {
    const cluster = Math.floor(seed() * 9), z = 22.8 + cluster * .8 + (seed() - .5) * .57;
    const x = wrackLineSite(z).x + (seed() - .5) * .62;
    const length = .16 + seed() * .26;
    const angle = seed() * Math.PI * 2;
    pose.position.set(x, terrainHeight(x, z) + .015, z);
    pose.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0),
      new T.Vector3(Math.cos(angle), .025, Math.sin(angle)).normalize());
    pose.scale.set(1, length, 1); pose.updateMatrix(); twigs.setMatrixAt(i, pose.matrix);
    twigs.setColorAt(i, new T.Color().setHSL(.075 + seed() * .045, .19 + seed() * .12, .28 + seed() * .14));
  }
  leaves.computeBoundingSphere(); twigs.computeBoundingSphere();
  root.add(leaves, twigs); scene.add(root);
  return {
    root, silt, leaves, twigs,
    stats: { drawCalls: 3, triangles: (silt.geometry.index?.count ?? 0) / 3 +
      leaves.count * (leaves.geometry.index?.count ?? 0) / 3 +
      twigs.count * (twigs.geometry.index?.count ?? 0) / 3 },
    dispose() {
      scene.remove(root);
      for (const mesh of [silt, leaves, twigs]) {
        mesh.geometry.dispose();
        (mesh.material as T.Material).dispose();
      }
    },
  };
}

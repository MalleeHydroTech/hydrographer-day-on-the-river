import * as T from 'three';
import { gumLitterGeometry, gumLitterMaterial } from './natural-materials';
import { SITE, eastBank, terrainHeight, trackDistance, westBank } from './site';

type ScatterKind = 'leaf' | 'twig';
export interface BendBankPiece { kind: ScatterKind; x: number; z: number; heading: number; length: number; side: 'west' | 'east' }

function random(seed: number) {
  return () => {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/** Disconnected drifts on the dry bank. Coordinates never alter the channel or its wet edge. */
export function bendBankPieces(): BendBankPiece[] {
  const seed = random(425167), pieces: BendBankPiece[] = [];
  const clumps = Array.from({ length: 22 }, (_, i) => ({
    side: i < 13 ? 'east' as const : 'west' as const,
    z: -50 + seed() * 23,
    setback: 1.65 + seed() * 5.3,
    lateral: .48 + seed() * 1.16,
    longitudinal: .48 + seed() * 1.26,
  }));
  for (let i = 0; i < 700; i++) {
    const clump = clumps[Math.floor(seed() * clumps.length)];
    const theta = seed() * Math.PI * 2, radius = Math.sqrt(seed());
    const z = clump.z + Math.sin(theta) * radius * clump.longitudinal;
    const setback = clump.setback + Math.cos(theta) * radius * clump.lateral;
    const x = (clump.side === 'east' ? eastBank(z) + setback : westBank(z) - setback);
    if (terrainHeight(x, z) < .70 || trackDistance(x, z) < .9) continue;
    if (Object.values(SITE).some(site => Math.hypot(x - site.x, z - site.z) < site.radius + .7)) continue;
    const kind: ScatterKind = seed() < .19 ? 'twig' : 'leaf';
    pieces.push({ kind, x, z, side: clump.side, heading: seed() * Math.PI * 2,
      length: kind === 'leaf' ? .18 + seed() * .22 : .23 + seed() * (seed() < .13 ? .85 : .38) });
  }
  return pieces;
}

/** Two instanced draws, shared gum-leaf texture, no shadows or added terrain. */
export function createBendBankDetail(scene: T.Scene) {
  const pieces = bendBankPieces(), leafPieces = pieces.filter(p => p.kind === 'leaf');
  const twigPieces = pieces.filter(p => p.kind === 'twig');
  const root = new T.Group(); root.name = 'Irregular bend-bank gum litter and drift twigs';
  root.userData.inspectionHidden = true;
  const leaves = new T.InstancedMesh(gumLitterGeometry(), gumLitterMaterial(), leafPieces.length);
  leaves.name = 'Bend dry gum leaves'; leaves.castShadow = false; leaves.receiveShadow = true;
  const twigs = new T.InstancedMesh(new T.CylinderGeometry(.007, .011, 1, 5, 1, false),
    new T.MeshStandardMaterial({ color: '#817052', roughness: 1 }), twigPieces.length);
  twigs.name = 'Bend drift twigs'; twigs.castShadow = false; twigs.receiveShadow = true;
  const pose = new T.Object3D(), up = new T.Vector3(0, 1, 0), normal = new T.Vector3(), tangent = new T.Vector3();
  const colour = new T.Color();
  leafPieces.forEach((piece, i) => {
    const { x, z, heading, length } = piece, y = terrainHeight(x, z);
    normal.set(terrainHeight(x - .1, z) - terrainHeight(x + .1, z), .2,
      terrainHeight(x, z - .1) - terrainHeight(x, z + .1)).normalize();
    pose.position.set(x, y + .018, z);
    pose.quaternion.setFromUnitVectors(up, normal); pose.rotateY(heading);
    pose.scale.set(length, length, length); pose.updateMatrix();
    leaves.setMatrixAt(i, pose.matrix);
    const tone = (i * 47 % 29) / 29;
    leaves.setColorAt(i, colour.setHSL(.07 + tone * .065, .18 + tone * .12, .30 + tone * .14));
  });
  twigPieces.forEach((piece, i) => {
    const { x, z, heading, length } = piece;
    const dx = Math.cos(heading) * length * .5, dz = Math.sin(heading) * length * .5;
    tangent.set(dx, terrainHeight(x + dx, z + dz) - terrainHeight(x - dx, z - dz), dz).normalize();
    pose.position.set(x, terrainHeight(x, z) + .021, z);
    pose.quaternion.setFromUnitVectors(up, tangent);
    pose.scale.set(1, length, 1); pose.updateMatrix();
    twigs.setMatrixAt(i, pose.matrix);
    const tone = (i * 19 % 17) / 17;
    twigs.setColorAt(i, colour.setHSL(.07 + tone * .025, .23, .26 + tone * .10));
  });
  leaves.computeBoundingSphere(); twigs.computeBoundingSphere();
  root.add(leaves, twigs); scene.add(root);
  return { root, stats: { drawCalls: 2, triangles: leafPieces.length * 7 + twigPieces.length * 10,
    leaves: leafPieces.length, twigs: twigPieces.length } };
}

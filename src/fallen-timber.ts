import * as T from 'three';

/** The source log runs along local X. Repeat the existing gum-bark texture
 * around each side face and along the wood, with planar mapping at cut ends.
 * Triangle-local UVs avoid a seam across the bark where the cylinder closes.
 */
export function fallenTimberBarkUvs(source: T.BufferGeometry) {
  const geometry = source.index ? source.toNonIndexed() : source.clone();
  const position = geometry.attributes.position;
  const normal = geometry.attributes.normal;
  const originalColour = geometry.attributes.color;
  const uvs = new Float32Array(position.count * 2);
  const colours = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i += 3) {
    const endGrain = normal && [0, 1, 2].every(j => Math.abs(normal.getX(i + j)) > .7);
    const angle = [0, 1, 2].map(j => {
      const y = position.getY(i + j) - .13;
      const z = position.getZ(i + j);
      return (Math.atan2(z, y) / (Math.PI * 2) + 1) % 1;
    });
    const seam = Math.max(...angle) - Math.min(...angle) > .5;
    for (let j = 0; j < 3; j++) {
      const vertex = i + j;
      uvs[vertex * 2] = endGrain ? (position.getY(vertex) - .13) * 3.8 : angle[j] + (seam && angle[j] < .5 ? 1 : 0);
      uvs[vertex * 2 + 1] = endGrain ? position.getZ(vertex) * 3.8 : position.getX(vertex) / .82;
      // The older limb was dark and nearly uniform. Preserve the authored
      // shade differences beneath the shared gum texture so scars and lifted
      // sheets stay visible at normal play zoom. Cut wood remains warmer.
      if (endGrain) {
        colours[vertex * 3] = .56 + .30 * (originalColour?.getX(vertex) ?? .5);
        colours[vertex * 3 + 1] = .45 + .30 * (originalColour?.getY(vertex) ?? .4);
        colours[vertex * 3 + 2] = .32 + .30 * (originalColour?.getZ(vertex) ?? .3);
      } else {
        colours[vertex * 3] = Math.min(1, .08 + .84 * (originalColour?.getX(vertex) ?? .6));
        colours[vertex * 3 + 1] = Math.min(1, .09 + .83 * (originalColour?.getY(vertex) ?? .6));
        colours[vertex * 3 + 2] = Math.min(1, .10 + .81 * (originalColour?.getZ(vertex) ?? .6));
      }
    }
  }
  geometry.setAttribute('uv', new T.BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new T.BufferAttribute(colours, 3));
  geometry.computeBoundingSphere();
  return geometry;
}

/** Share the standing gums' embedded maps and shader state. This adds no
 * image request and keeps all fallen logs in one instanced draw batch.
 */
export function fallenTimberBarkMaterial(treeKit: T.Object3D) {
  let bark: T.MeshStandardMaterial | undefined;
  treeKit.traverse(object => {
    if (!(object instanceof T.Mesh) || bark) return;
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      if (material instanceof T.MeshStandardMaterial && material.name.toLowerCase().includes('bark')) {
        bark = material;
        break;
      }
    }
  });
  if (!bark) throw new Error('River gum bark material is missing from the tree asset.');
  const material = bark.clone();
  material.name = 'Weathered fallen river gum bark';
  material.vertexColors = true;
  material.roughness = .96;
  material.normalScale.set(1.45, 1.45);
  material.side = T.DoubleSide;
  material.transparent = false;
  material.depthWrite = true;
  return material;
}

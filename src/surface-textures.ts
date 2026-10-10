import * as T from 'three';

// Native 1254 px Image Gen albedos. Metres describe one repeat, not the whole site.
export const SURFACE_TILES = { earth: 2, bedrock: 2, 'gum-litter': 2.8, 'bank-gravel': 2.6, 'damp-silt': 2.5, 'compacted-track': 2.4, 'floodplain-silt': 2.6 } as const;
const loaded = new Map<string, Promise<T.Texture>>();

export function loadAlbedo(name: keyof typeof SURFACE_TILES) {
  const url = `${import.meta.env.BASE_URL}textures/${name}-albedo.jpg`;
  let pending = loaded.get(url);
  if (!pending) {
    pending = new Promise<T.Texture>((resolve, reject) => {
      new T.TextureLoader().load(url, texture => {
        texture.colorSpace = T.SRGBColorSpace;
        texture.wrapS = texture.wrapT = T.RepeatWrapping;
        texture.minFilter = T.LinearMipmapLinearFilter;
        texture.magFilter = T.LinearFilter;
        texture.generateMipmaps = true;
        // WebGLRenderer clamps this to the device's supported maximum.
        texture.anisotropy = 8;
        resolve(texture);
      }, undefined, reject);
    });
    loaded.set(url, pending);
  }
  return pending;
}

/** Keep the material's procedural map until its authored albedo has loaded.
 * UV extents are measured in metres, allowing a consistent physical tile size.
 */
export function applySurfaceAlbedo(material: T.MeshStandardMaterial, name: keyof typeof SURFACE_TILES,
  uvExtentMetres: readonly [number, number] = [1, 1]) {
  material.userData.albedoStatus = 'loading';
  material.userData.albedoAsset = `textures/${name}-albedo.jpg`;
  material.userData.albedoTileMetres = SURFACE_TILES[name];
  loadAlbedo(name).then(source => {
    const texture = source.clone();
    texture.repeat.set(uvExtentMetres[0] / SURFACE_TILES[name], uvExtentMetres[1] / SURFACE_TILES[name]);
    texture.needsUpdate = true;
    const fallback = material.map;
    material.map = texture;
    if (fallback && fallback !== material.bumpMap) fallback.dispose();
    // The source already contains its earth/stone colour; do not multiply ochre twice.
    material.color.set('#ffffff');
    material.userData.albedoStatus = 'ready';
    material.needsUpdate = true;
  }, () => {
    material.userData.albedoStatus = 'procedural-fallback';
  });
}

/** Planar metric UVs for the continuous horizontal shelf and RM1 outcrop. */
export function metricRockUvs(geometry: T.BufferGeometry) {
  const positions = geometry.attributes.position, uv = new Float32Array(positions.count * 2);
  for (let i = 0; i < positions.count; i++) {
    uv[i * 2] = positions.getX(i); uv[i * 2 + 1] = positions.getZ(i);
  }
  geometry.setAttribute('uv', new T.BufferAttribute(uv, 2));
  return geometry;
}

/** Dominant-face projection avoids stretched stripes down individual rock sides.
 * The modest per-instance size variation also varies the visible fracture scale.
 */
export function boulderUvs(geometry: T.BufferGeometry) {
  const result = geometry.index ? geometry.toNonIndexed() : geometry;
  const p = result.attributes.position, uv = new Float32Array(p.count * 2);
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3(), normal = new T.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    normal.crossVectors(b.sub(a), c.sub(a));
    const x = Math.abs(normal.x), y = Math.abs(normal.y), z = Math.abs(normal.z);
    for (let j = i; j < i + 3; j++) {
      uv[j * 2] = x > y && x > z ? p.getZ(j) : p.getX(j);
      uv[j * 2 + 1] = y >= x && y >= z ? p.getZ(j) : p.getY(j);
    }
  }
  result.setAttribute('uv', new T.BufferAttribute(uv, 2));
  return result;
}

import * as T from 'three';
import { GAUGING_REACHES, INITIAL_SECTION_STAGE, sectionWeights, channelCrossSection } from './section-geometry';
import { centre, halfWidth, terrainHeight, SITE } from './site';

const clamp = (value: number) => Math.max(0, Math.min(1, value));
const smooth = (value: number) => { const t = clamp(value); return t * t * (3 - 2 * t); };
const bankReflection = new T.Color('#697b65');
const skyReflection = new T.Color('#87aaa4');
const gravelReflection = new T.Color('#a0a08a');
const channelReflection = new T.Color('#477d79');
function lattice(x: number, z: number) {
  let n = Math.imul(x, 374761393) + Math.imul(z, 668265263);
  n = Math.imul(n ^ n >>> 13, 1274126177);
  return ((n ^ n >>> 16) >>> 0) / 4294967295;
}
function broadNoise(x: number, z: number) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = smooth(x - ix), fz = smooth(z - iz);
  const a = lattice(ix, iz) * (1 - fx) + lattice(ix + 1, iz) * fx;
  const b = lattice(ix, iz + 1) * (1 - fx) + lattice(ix + 1, iz + 1) * fx;
  return a * (1 - fz) + b * fz;
}
function seeded(seed: number) {
  return () => {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let value = Math.imul(seed ^ seed >>> 15, 1 | seed);
    value = value + Math.imul(value ^ value >>> 7, 61 | value) ^ value;
    return ((value ^ value >>> 14) >>> 0) / 4294967296;
  };
}

/** These are visible material cues, not instrument or hydraulic calculations. */
export function reachWaterAppearance(x: number, z: number, stage = INITIAL_SECTION_STAGE) {
  const weights = sectionWeights(z);
  const depth = Math.max(0, stage - terrainHeight(x, z));
  const side = clamp(Math.abs(x - centre(z)) / halfWidth(z));
  const colour = new T.Color('#285f62').lerp(new T.Color('#789884'), side * side);
  const depthTint = new T.Color('#a5af81').lerp(new T.Color('#637e69'), clamp(depth / .48));
  colour.lerp(depthTint, weights.shallow * .86);
  colour.lerp(new T.Color('#214d50'), weights.deep * (1 - side * .60));
  // Broad, bent patches break up the continuous teal surface without making
  // regular stripes or changing the water's depth-dependent transparency.
  const lateral = (x - centre(z)) / halfWidth(z);
  const patch = .5 + .25 * Math.sin(z * .24 + lateral * 2.1 + Math.sin(z * .065) * 1.25)
    + .25 * Math.sin(z * .48 - lateral * 1.35);
  const glint = .5 + .5 * Math.sin(z * .13 + x * .57);
  const wet = smooth(depth / .09);
  colour.multiplyScalar(1 + wet * (patch - .5) * .21);
  // Low-frequency, stream-aligned changes read as clear and sediment-tinted
  // patches rather than repeated cross-channel stripes. This is baked into the
  // existing vertices and rebuilt only when the water stage changes.
  const bend = smooth((z + 55) / 9) * (1 - smooth((z + 27) / 9));
  const focus = wet * Math.max(weights.shallow, bend * .88);
  const along = z + lateral * 2.1 + Math.sin(z * .085) * 1.4;
  const coarse = broadNoise(x * .17 + 19, along * .18 - 7);
  const finer = broadNoise(x * .40 - 29, along * .31 + 11);
  const variation = (coarse - .5) * .73 + (finer - .5) * .27;
  colour.multiplyScalar(1 + focus * variation * 1.12);
  colour.lerp(gravelReflection, focus * Math.max(0, variation) * .40);
  colour.lerp(channelReflection, focus * Math.max(0, -variation) * .29);
  colour.lerp(bankReflection, wet * (.025 + .14 * side * side) * (.35 + .65 * glint));
  colour.lerp(skyReflection, wet * weights.deep * (1 - side) * (.025 + .055 * patch));
  const absorption = 1 - Math.exp(-depth * 1.6);
  return {
    colour,
    depth,
    // Every bank contact stays transparent. Absorption grows with actual depth.
    opacity: .11 + absorption * (.76 - weights.shallow * .09 + weights.deep * .05) + focus * variation * .10,
    rippleScale: 1 + weights.shallow * .45 + bend * .25 - weights.deep * .48,
    roughness: .22 + weights.shallow * .055 - weights.deep * .055 + wet * (patch - .5) * .025
      + focus * variation * .15,
  };
}

/** A one-metre tile of original alluvial aggregate. No downloaded imagery. */
function gravelTextures() {
  const size = 1024, cells = 30, random = seeded(425090);
  const colour = new Uint8Array(size * size * 4), height = new Uint8Array(size * size);
  const seeds = Array.from({ length: cells * cells }, () => {
    const x = .18 + random() * .64, y = .18 + random() * .64;
    const scaleX = .32 + random() * .20, scaleY = .28 + random() * .20;
    const angle = random() * Math.PI;
    return { x, y, scaleX, scaleY, cos: Math.cos(angle), sin: Math.sin(angle), tone: random(), mineral: random() };
  });
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const px = x / size * cells, py = y / size * cells, cx = Math.floor(px), cy = Math.floor(py);
    let distance = Infinity, selected = seeds[0];
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const seed = seeds[((cy + oy + cells) % cells) * cells + (cx + ox + cells) % cells];
      const dx = px - cx - ox - seed.x, dy = py - cy - oy - seed.y;
      const u = (dx * seed.cos - dy * seed.sin) / seed.scaleX, v = (dx * seed.sin + dy * seed.cos) / seed.scaleY;
      const edge = u * u + v * v;
      if (edge < distance) { distance = edge; selected = seed; }
    }
    const aggregate = 1 - smooth((Math.sqrt(distance) - .67) / .33);
    const grain = random() - .5, fine = 118 + grain * 19;
    const tone = fine + aggregate * (35 + selected.tone * 52);
    const pale = selected.mineral > .72;
    const i = (y * size + x) * 4;
    colour[i] = tone + (pale ? 7 : 10);
    colour[i + 1] = tone + (pale ? 5 : 3);
    colour[i + 2] = tone - (pale ? 3 : 13);
    colour[i + 3] = 255;
    height[y * size + x] = 92 + aggregate * 80 + grain * 15;
  }
  const map = new T.DataTexture(colour, size, size, T.RGBAFormat);
  const bump = new T.DataTexture(height, size, size, T.RedFormat);
  for (const texture of [map, bump]) {
    texture.wrapS = texture.wrapT = T.RepeatWrapping;
    texture.magFilter = T.LinearFilter; texture.minFilter = T.LinearMipmapLinearFilter;
    texture.generateMipmaps = true; texture.anisotropy = 8; texture.needsUpdate = true;
  }
  map.colorSpace = T.SRGBColorSpace;
  return { map, bump };
}

function gravelSurface() {
  const across = 48, along = 48, reach = GAUGING_REACHES.shallow;
  const positions: number[] = [], colours: number[] = [], uvs: number[] = [], indices: number[] = [];
  for (let j = 0; j <= along; j++) {
    const z = reach.z + (j / along * 2 - 1) * reach.transitionHalfLength;
    const width = halfWidth(z), weight = sectionWeights(z).shallow;
    for (let i = 0; i <= across; i++) {
      const offset = (i / across * 2 - 1) * (width + .3), x = centre(z) + offset;
      const y = terrainHeight(x, z), wet = clamp((INITIAL_SECTION_STAGE - y) / .16);
      const tint = new T.Color('#c9c1a5').lerp(new T.Color('#a8aa8b'), wet * .37);
      const alpha = weight * smooth((width + .3 - Math.abs(offset)) / .65);
      positions.push(x, y, z); colours.push(tint.r, tint.g, tint.b, alpha);
      uvs.push(x / 1.2, z / 1.2);
      if (j < along && i < across) {
        const a = j * (across + 1) + i;
        indices.push(a, a + across + 1, a + 1, a + 1, a + across + 1, a + across + 2);
      }
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new T.Float32BufferAttribute(colours, 4));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices); geometry.computeVertexNormals(); geometry.computeBoundingSphere();
  const textures = gravelTextures();
  const material = new T.MeshStandardMaterial({
    vertexColors: true, map: textures.map, bumpMap: textures.bump, bumpScale: .0025,
    roughness: .93, transparent: true, opacity: 1, alphaTest: .025, depthWrite: false,
    // Keep the exact bed elevation. Offset the depth test, not the geometry.
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  const mesh = new T.Mesh(geometry, material);
  mesh.name = 'Shallow reach fine alluvial gravel'; mesh.renderOrder = 1;
  mesh.receiveShadow = true; mesh.userData.inspectionHidden = true;
  return mesh;
}

/** Low aggregate relief reads as a firm bed, not obstacles in the sample volume. */
function gravelInstances(kind: 'bed' | 'shoulder') {
  const random = seeded(kind === 'bed' ? 425091 : 425092), capacity = kind === 'bed' ? 640 : 420;
  const geometry = new T.IcosahedronGeometry(1, 0);
  const material = new T.MeshStandardMaterial({ color: '#ffffff', roughness: .94 });
  const mesh = new T.InstancedMesh(geometry, material, capacity), matrix = new T.Object3D();
  const up = new T.Vector3(0, 1, 0), normal = new T.Vector3();
  let count = 0;
  for (let attempt = 0; count < capacity && attempt < capacity * 12; attempt++) {
    const z = GAUGING_REACHES.shallow.z + (random() * 2 - 1) * 6.6;
    const weight = sectionWeights(z).shallow;
    if (random() > weight) continue;
    const side = random() < .5 ? -1 : 1;
    const offset = kind === 'bed'
      ? (random() * 2 - 1) * (halfWidth(z) - .25)
      : side * (halfWidth(z) + .35 + random() * 1.3);
    const x = centre(z) + offset, y = terrainHeight(x, z);
    if (kind === 'bed' && (y > INITIAL_SECTION_STAGE - .035 || Math.abs(z - GAUGING_REACHES.shallow.z) < .10)) continue;
    if (kind === 'shoulder' && (y < INITIAL_SECTION_STAGE + .035
      || Math.hypot(x - SITE['shallow-section'].x, z - SITE['shallow-section'].z) < .8)) continue;
    const size = kind === 'bed' ? .012 + random() * .026 : .02 + random() * .035;
    const relief = kind === 'bed' ? .0015 + random() * .0025 : .007 + random() * .014;
    normal.set(terrainHeight(x - .03, z) - terrainHeight(x + .03, z), .06,
      terrainHeight(x, z - .03) - terrainHeight(x, z + .03)).normalize();
    matrix.quaternion.setFromUnitVectors(up, normal); matrix.rotateY(random() * Math.PI * 2);
    matrix.scale.set(size * (1 + random() * .5), relief, size);
    // Aggregate is half embedded. The gap between grains remains the bed datum.
    matrix.position.set(x, y, z); matrix.updateMatrix(); mesh.setMatrixAt(count, matrix.matrix);
    mesh.setColorAt(count, new T.Color().setHSL(.09 + random() * .045, .08 + random() * .12, .38 + random() * .34));
    count++;
  }
  mesh.count = count; mesh.computeBoundingSphere();
  mesh.name = kind === 'bed' ? 'Fine submerged aggregate' : 'Dry gravel shoulders';
  mesh.receiveShadow = true; mesh.castShadow = false; mesh.userData.inspectionHidden = true;
  return mesh;
}

/** One mesh follows the existing point bars, with tapered, feathered boundaries. */
function pointBarSurface(reference: T.MeshStandardMaterial) {
  const across = 18, positions: number[] = [], colours: number[] = [], uvs: number[] = [], indices: number[] = [];
  let previous = -1, previousSide = 0;
  for (let z = -101; z <= 87; z += .5) {
    const section = channelCrossSection(z), bar = section.pointBar;
    if (!bar || bar.weight < .008) { previous = -1; continue; }
    const start = positions.length / 3;
    const axis = .78 + .035 * Math.sin(z * 1.27) + .018 * Math.cos(z * 2.61);
    const spread = (.46 + .028 * Math.sin(z * 1.8)) * Math.sqrt(bar.weight);
    for (let i = 0; i <= across; i++) {
      const u = i / across, fraction = axis + (u * 2 - 1) * spread;
      const x = section.centre + bar.side * fraction * section.halfWidth;
      const y = terrainHeight(x, z), depth = INITIAL_SECTION_STAGE - y;
      const damp = 1 - smooth((y - INITIAL_SECTION_STAGE + .025) / .20);
      const colour = new T.Color('#c4b79b').lerp(new T.Color('#8e9b84'), damp * .74);
      colour.multiplyScalar(.965 + .035 * Math.sin(x * 3.8 + z * 1.43));
      const edge = smooth(Math.min(u, 1 - u) / .15) * smooth(bar.weight / .12);
      // Let the underlying silt and litter show through the upper point bar.
      // The existing gravel cover remains strongest beside the wet edge.
      const dry = smooth((y - INITIAL_SECTION_STAGE - .02) / .20);
      const dryPatch = broadNoise(x * .24 + 13.2, z * .20 - 4.3);
      const dryCover = .12 + .34 * smooth((dryPatch - .34) / .32);
      const alpha = edge * (1 - smooth((depth - .025) / .26)) * (1 - dry * (1 - dryCover));
      positions.push(x, y, z); colours.push(colour.r, colour.g, colour.b, alpha);
      uvs.push(x / .80, z / .80);
      if (i < across && previous >= 0 && previousSide === bar.side) {
        const a = previous + i, b = start + i;
        if (bar.side === 1) indices.push(a, b, a + 1, a + 1, b, b + 1);
        else indices.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    previous = start; previousSide = bar.side;
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new T.Float32BufferAttribute(colours, 4));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices); geometry.computeVertexNormals(); geometry.computeBoundingSphere();
  const material = new T.MeshStandardMaterial({
    map: reference.map, bumpMap: reference.bumpMap, bumpScale: .0016, vertexColors: true,
    roughness: .96, transparent: true, depthWrite: false, alphaTest: .025,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  const mesh = new T.Mesh(geometry, material);
  mesh.name = 'Inner bend sand and fine gravel'; mesh.renderOrder = 1;
  mesh.receiveShadow = true; mesh.userData.inspectionHidden = true;
  return mesh;
}

/** Four static draw calls. Add before the world's discovery-material traversal. */
export function addGaugingReachDetail(scene: T.Scene) {
  const surface = gravelSurface(), bed = gravelInstances('bed'), shoulders = gravelInstances('shoulder');
  const pointBars = pointBarSurface(surface.material);
  scene.add(surface, bed, shoulders, pointBars);
  return { surface, bed, shoulders, pointBars, stats: {
    drawCalls: 4,
    triangles: (surface.geometry.index!.count + pointBars.geometry.index!.count) / 3 + (bed.count + shoulders.count) * 20,
    texturePixels: 1024 * 1024,
    textureBytes: 1024 * 1024 * 5,
    bedGrains: bed.count,
    shoulderGrains: shoulders.count,
  } };
}

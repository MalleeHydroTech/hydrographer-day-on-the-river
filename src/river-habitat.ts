import * as T from 'three';
import { centre, halfWidth, terrainHeight, SITE } from './site';
import { assetPart } from './scenery';
import { fallenTimberBarkMaterial, fallenTimberBarkUvs } from './fallen-timber';
import { redGumSnagSite } from './river-snag-site';
import { loadAlbedo, SURFACE_TILES } from './surface-textures';
import { getRiverFlow, type RiverFlowEntry } from './river-flow';

type WaterLevel = (z: number, stage: number) => number;
const clamp = (n: number) => Math.max(0, Math.min(1, n));
const smooth = (n: number) => { const t = clamp(n); return t * t * (3 - 2 * t); };

function random(seed: number) {
  return () => {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/** Find the first rising bed at a wet bank, without changing its elevation. */
export function wetMargin(z: number, side: -1 | 1, waterLevel: WaterLevel, stage: number) {
  const level = waterLevel(z, stage);
  for (let step = 0; step <= 32; step++) {
    const offset = -1.2 + step * .105;
    const x = centre(z) + side * (halfWidth(z) + offset);
    const bed = terrainHeight(x, z);
    if (bed >= level - .055 && bed <= level + .13) return { x, y: bed, z, depth: level - bed };
  }
  return null;
}

function ribbonClumpGeometry() {
  const vertices: number[] = [], normals: number[] = [];
  const seed=random(425154);
  // Water-ribbon and sedge-like blades are a visual habitat cue, not a species record.
  for (let blade = 0; blade < 7; blade++) {
    const a = blade * Math.PI * (2 / 7)+(seed()-.5)*.52;
    const directionX = Math.cos(a), directionZ = Math.sin(a);
    const sidewaysX = -directionZ, sidewaysZ = directionX;
    const height = .48 + seed()*.46, lean = .22 + seed()*.27;
    const width = .025 + seed()*.019;
    const tipHeight = .69 + seed()*.13;
    const curl = (seed()-.5)*.10;
    const append=(t:number,edge:number)=>{
      const u=1-t;
      // A narrow root rises into an arch, then hangs outwards. Three spans
      // preserve the curved silhouette without adding objects or textures.
      const distance=lean*(.12*3*u*u*t+.55*3*u*t*t+t*t*t);
      const y=height*(.76*3*u*u*t+1.03*3*u*t*t+tipHeight*t*t*t);
      const across=edge*width*(1-t**1.35)+curl*t*t;
      vertices.push(directionX*distance+sidewaysX*across,y,directionZ*distance+sidewaysZ*across);
      const dx=lean*(.36*u*u+2.58*u*t+1.35*t*t);
      const dy=height*(2.28*u*u+1.62*u*t+3*(tipHeight-1.03)*t*t);
      const normal=new T.Vector3(-directionX*dy,dx,-directionZ*dy).normalize();
      normals.push(normal.x,normal.y,normal.z);
    };
    for(let segment=0;segment<3;segment++){
      const t=segment/3,next=(segment+1)/3;
      append(t,-1);append(t,1);append(next,-1);
      if(segment<2){append(t,1);append(next,1);append(next,-1);}
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('normal',new T.Float32BufferAttribute(normals,3));
  geometry.computeBoundingSphere();
  return geometry;
}

export interface RiverHabitatStats {
  drawCalls: number;
  triangles: number;
  reedClumps: number;
  driftingLeaves: number;
  currentSeams: number;
  controlTongues: number;
  brokenWater: number;
  bendCobbles: number;
  submergedClumps: number;
  flowLenses: number;
  poolSiltLenses: number;
  poolCobbles: number;
  snagLogs: number;
  shallowEdgeLimbs: number;
  eddyArcs: number;
}

/** Place native-style emergent cover in separated wet-margin patches. */
function makeMarginPlants(waterLevel: WaterLevel) {
  const seed = random(425153), capacity = 250;
  const geometry = ribbonClumpGeometry();
  const material = new T.MeshStandardMaterial({
    color: '#b4c5a7', roughness: 1, side: T.DoubleSide, vertexColors: false,
  });
  const plants = new T.InstancedMesh(geometry, material, capacity);
  const pose = new T.Object3D();
  let count = 0;
  for (let attempt = 0; attempt < 2000 && count < capacity; attempt++) {
    const side: -1 | 1 = seed() < .5 ? -1 : 1;
    // Clusters leave long open stretches between established colonies. Offset
    // the two banks so neither reads as a mirrored ornamental border.
    const colony = Math.floor(seed() * 9);
    const centreZ = -101 + colony * 20 + side * 4 + Math.sin(colony * 2.3) * 3;
    const z = centreZ + (seed() + seed() - 1) * 6.5;
    // Keep the measured transects, gauge, cabinet approach and control face legible.
    if (Math.abs(z - SITE['shallow-section'].z) < 3.2 ||
        Math.abs(z - SITE['deep-section'].z) < 3 ||
        Math.abs(z - SITE.gauge.z) < 4.5 ||
        Math.abs(z - SITE.control.z) < 5.5) continue;
    const place = wetMargin(z, side, waterLevel, .456);
    if (!place) continue;
    const along = (seed() - .5) * .34;
    pose.position.set(place.x + side * (seed() - .5) * .12, place.y - .055, z + along);
    const scale = .70 + seed() * .55;
    pose.scale.set(scale * (.75 + seed() * .35), scale * (.85 + seed() * .40), scale);
    pose.rotation.set(0, seed() * Math.PI * 2, 0);
    pose.updateMatrix(); plants.setMatrixAt(count, pose.matrix);
    plants.setColorAt(count, new T.Color().setHSL(.21 + seed() * .055, .21 + seed() * .13, .35 + seed() * .12));
    count++;
  }
  plants.count = count;
  plants.computeBoundingSphere();
  plants.name = 'Wet-margin water ribbon and sedge';
  plants.castShadow = false; plants.receiveShadow = true;
  plants.userData.inspectionHidden = true;
  return plants;
}

function submergedRibbonGeometry() {
  const vertices: number[] = [];
  // Short flexible leaves lean with the flow. This is visual river habitat,
  // not a claim that a particular aquatic plant grows at this site.
  for (let blade = 0; blade < 6; blade++) {
    const angle = blade * Math.PI * (2 / 6);
    const rootX = Math.cos(angle) * .20;
    const rootZ = Math.sin(angle) * .20;
    const length = .66 + .17 * Math.sin(blade * 2.4);
    const width = .085 + .015 * Math.cos(blade * 2.1);
    const point = (step: number, edge: number) => {
      const t = step / 3;
      const taper = 1 - .81 * t;
      return [rootX + edge * width * taper,
        t * length,
        rootZ + .46 * t * t + .10 * Math.sin(angle) * t] as const;
    };
    for (let step = 0; step < 3; step++) {
      const a = point(step, -1), b = point(step, 1);
      const c = point(step + 1, -1), d = point(step + 1, 1);
      vertices.push(...a, ...b, ...c, ...b, ...d, ...c);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  geometry.computeVertexNormals(); geometry.computeBoundingSphere();
  return geometry;
}

/** Irregular low beds remain below the surface and outside the wading line. */
function makeSubmergedRibbons(waterLevel: WaterLevel) {
  const seed = random(425165), capacity = 48;
  const geometry = submergedRibbonGeometry();
  const material = new T.MeshStandardMaterial({
    color: '#a1a889', roughness: 1, side: T.DoubleSide,
    transparent: true, opacity: .72, depthWrite: false,
  });
  const plants = new T.InstancedMesh(geometry, material, capacity);
  const pose = new T.Object3D();
  let count = 0;
  for (let attempt = 0; attempt < capacity * 25 && count < capacity; attempt++) {
    const z = seed() < .7 ? -79 + seed() * 25 : -52 + seed() * 10;
    if (Math.abs(z - SITE['shallow-section'].z) < 4.4) continue;
    const side = seed() < .5 ? -1 : 1;
    const x = centre(z) + side * (.55 + seed() * .27) * halfWidth(z);
    const bed = terrainHeight(x, z), depth = waterLevel(z, .456) - bed;
    if (depth < .14 || depth > .75) continue;
    pose.position.set(x, bed + .015, z);
    pose.scale.set(.39 + seed() * .28, Math.min(depth * .75, .42), .48 + seed() * .31);
    pose.rotation.set(0, seed() * Math.PI * 2, 0);
    pose.updateMatrix(); plants.setMatrixAt(count, pose.matrix);
    plants.setColorAt(count, new T.Color().setHSL(.23 + seed() * .055, .15 + seed() * .12, .28 + seed() * .12));
    count++;
  }
  plants.count = count; plants.computeBoundingSphere();
  plants.name = 'Sparse submerged ribbon vegetation';
  plants.castShadow = false; plants.receiveShadow = true;
  plants.userData.inspectionHidden = true;
  return plants;
}

function leafGeometry() {
  const vertices = [
    -.045, -.105, 0, 0, -.12, 0, 0, 0, 0,
    0, -.12, 0, .045, -.105, 0, 0, 0, 0,
    -.045, -.105, 0, 0, 0, 0, -.055, .025, 0,
    .045, -.105, 0, .055, .025, 0, 0, 0, 0,
    -.055, .025, 0, 0, 0, 0, 0, .13, 0,
    0, 0, 0, .055, .025, 0, 0, .13, 0,
  ];
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  geometry.computeVertexNormals(); geometry.computeBoundingSphere();
  return geometry;
}

function makeDriftLeaves() {
  const seed = random(425154), count = 64;
  const snag = redGumSnagSite();
  const material = new T.MeshStandardMaterial({
    color: '#b8c0ad', transparent: true, opacity: .69, side: T.DoubleSide,
    roughness: .9, depthWrite: false,
  });
  const leaves = new T.InstancedMesh(leafGeometry(), material, count);
  const entries: RiverFlowEntry[] = [];
  for (let i = 0; i < count; i++) {
    const z = i < 7 ? snag.eddyZ - .55 + seed() * 1.05 : -107 + seed() * 169;
    const x = i < 7 ? snag.eddyX + (seed() - .5) * .55 : 0;
    const fraction = i < 7 ? (x - centre(z)) / halfWidth(z) : (seed() - .5) * 1.55;
    const speed = .18 + seed() * .19, angleSeed = seed(), size = .72 + seed() * .62;
    entries.push({
      fromZ: -107, spanZ: 169, offsetZ: z + 107, speed, fraction,
      width: size, length: size, angle: (angleSeed - .5) * .26,
      heightOffset: .018, alignFlow: true, sway: i < 7 ? .01 : .035, fadeM: 1.8,
      ...(i < 7 ? { orbit: {
        x: snag.eddyX, z: snag.eddyZ,
        radiusX: .22 + size * .075, radiusZ: .26 + size * .10,
        phase: i * Math.PI * 2 / 7 + angleSeed * .12,
        angularSpeed: .34 + speed * .45,
      } } : {}),
    });
    leaves.setColorAt(i, new T.Color().setHSL(.17 + seed() * .09, .13 + seed() * .12, .33 + seed() * .15));
  }
  leaves.frustumCulled = false;
  leaves.renderOrder = 3;
  leaves.name = 'Sparse drifting gum leaves';
  leaves.userData.inspectionHidden = true;
  return { leaves, entries };
}

interface SeamPoint { x: number; z: number }
interface LensPoint extends SeamPoint { alpha: number }
/** Feathered current patches, broken by gaps and tied to the existing surface. */
function makeFlowLenses(waterLevel: WaterLevel) {
  const paths = [
    { from: -75, to: -71, fraction: -.31, width: 1.08, phase: .4 },
    { from: -66, to: -63, fraction: .15, width: .86, phase: 1.7 },
    { from: -43, to: -37, fraction: -.42, width: 1.14, phase: 2.5 },
  ];
  const positions: number[] = [], colours: number[] = [], indices: number[] = [];
  const samples: LensPoint[] = [];
  const tint = new T.Color('#91aaa1');
  for (const path of paths) {
    const start = positions.length / 3, steps = 12, across = 4;
    for (let row = 0; row <= steps; row++) {
      const t = row / steps, z = path.from + (path.to - path.from) * t;
      const mid = centre(z) + path.fraction * halfWidth(z) + .17 * Math.sin(t * Math.PI * 1.6 + path.phase);
      const longitudinal = Math.sin(Math.PI * t) ** 2;
      for (let column = 0; column <= across; column++) {
        const u = column / across * 2 - 1;
        const x = mid + u * path.width * (.78 + .22 * Math.sin(Math.PI * t));
        const level = waterLevel(z, .456);
        const wet = smooth((level - terrainHeight(x, z) - .005) / .08);
        const alpha = longitudinal * (1 - Math.abs(u)) ** 1.6 * .38;
        positions.push(x, level + .018, z);
        colours.push(tint.r, tint.g, tint.b, alpha * wet);
        samples.push({ x, z, alpha });
        if (row < steps && column < across) {
          const a = start + row * (across + 1) + column;
          indices.push(a, a + across + 1, a + 1, a + 1, a + across + 1, a + across + 2);
        }
      }
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new T.Float32BufferAttribute(colours, 4));
  geometry.setIndex(indices); geometry.computeBoundingSphere();
  const material = new T.MeshBasicMaterial({
    color: '#ffffff', vertexColors: true, transparent: true, opacity: .30,
    depthWrite: false, side: T.DoubleSide,
  });
  const mesh = new T.Mesh(geometry, material);
  mesh.name = 'Feathered shallow and bend current lenses'; mesh.renderOrder = 3;
  mesh.userData.inspectionHidden = true;
  return { mesh, samples, count: paths.length };
}
function makeCurrentSeams(waterLevel: WaterLevel) {
  const seed = random(425155);
  const samples: SeamPoint[] = [];
  const vertices: number[] = [];
  const colors: number[] = [];
  let count = 0, controlTongues = 0, brokenWater = 0;
  const quad = (point: SeamPoint[], tone: number) => {
    for (const index of [0, 1, 2, 2, 1, 3]) {
      const p = point[index], surface = waterLevel(p.z, .456);
      vertices.push(p.x, surface + .014, p.z);
      samples.push(p);
      const wet = clamp((surface - terrainHeight(p.x, p.z) - .002) / .045);
      colors.push(tone, tone, tone * .94, wet);
    }
    count++;
  };
  // Short cross-current flashes remain in the shallow, gravelly reach.
  for (let i = 0; i < 56; i++) {
    const z = -66 + seed() * 15;
    const x = centre(z) + (seed() - .5) * halfWidth(z) * 1.55;
    if (terrainHeight(x, z) > waterLevel(z, .456) - .018) continue;
    const span = .18 + seed() * .47, thick = .012 + seed() * .018;
    const slant = (seed() - .5) * .075;
    quad([
      { x: x - span / 2, z: z - thick },
      { x: x + span / 2, z: z + slant - thick },
      { x: x - span / 2, z: z + thick },
      { x: x + span / 2, z: z + slant + thick },
    ], .70 + seed() * .25);
  }
  // In the rock-bar notch, stretched, broken tongues follow the flow, not
  // the cross-section. The bed test hides any mark on exposed rock.
  for (let tongue = 0; tongue < 11; tongue++) {
    const across = (tongue - 5) * .34 + (seed() - .5) * .15;
    const origin = 10.95 + seed() * .30;
    for (let piece = 0; piece < 3; piece++) {
      const z0 = origin + piece * .52 + seed() * .045;
      const z1 = z0 + .31 + seed() * .13;
      const curve = .055 * Math.sin(tongue * 1.7 + piece * .9);
      const x0 = centre(z0) + across + curve;
      const x1 = centre(z1) + across + .7 * curve;
      const width = .015 + seed() * .015;
      quad([
        { x: x0 - width, z: z0 }, { x: x1 - width * .45, z: z1 },
        { x: x0 + width, z: z0 }, { x: x1 + width * .45, z: z1 },
      ], .67 + seed() * .15);
      controlTongues++;
    }
  }
  // Small fragments after the lip break up the tongue without a broad white
  // stripe or a repeated line of circular particles.
  for (let i = 0; i < 34; i++) {
    const z = 13.55 + seed() * 1.8;
    const x = centre(z) + (seed() - .5) * 4.0;
    const length = .075 + seed() * .13, width = .017 + seed() * .026;
    const slant = (seed() - .5) * .085;
    quad([
      { x: x - width, z: z - length / 2 },
      { x: x + slant - width * .5, z: z + length / 2 },
      { x: x + width, z: z - length / 2 },
      { x: x + slant + width * .5, z: z + length / 2 },
    ], .59 + seed() * .15);
    brokenWater++;
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 4));
  geometry.computeBoundingSphere();
  const material = new T.MeshBasicMaterial({
    color: '#d8e7de', vertexColors: true, transparent: true, opacity: .45,
    depthWrite: false, side: T.DoubleSide,
  });
  const seams = new T.Mesh(geometry, material);
  seams.name = 'Shallow riffle and rock-bar flow traces';
  seams.renderOrder = 3;
  seams.userData.inspectionHidden = true;
  return { seams, samples, count, controlTongues, brokenWater };
}

/** Broken streamwise glints show slow recirculation on the lee of the timber. */
function makeBackEddy(waterLevel: WaterLevel) {
  const site = redGumSnagSite();
  const vertices: number[] = [];
  const samples: SeamPoint[] = [];
  const arcs = 2, steps = 9;
  for (let arc = 0; arc < arcs; arc++) {
    const radius = .44 + arc * .27;
    for (let step = 0; step < steps; step++) {
      const point = (part: number, across: number) => {
        const angle = (.04 + arc * .16 + (step + part) / steps * (.68 - arc * .10)) * Math.PI;
        const x = site.eddyX + Math.cos(angle) * (radius + across) + arc * .08;
        const z = site.eddyZ + Math.sin(angle) * (radius * 1.24 + across) + arc * .10;
        return { x, z };
      };
      const quad = [point(0, -.012), point(1, -.012), point(0, .012), point(1, .012)];
      for (const index of [0, 1, 2, 2, 1, 3]) {
        const p = quad[index];
        samples.push(p);
        vertices.push(p.x, waterLevel(p.z, .456) + .018, p.z);
      }
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  geometry.computeBoundingSphere();
  const material = new T.MeshBasicMaterial({
    color: '#c4d3c3', transparent: true, opacity: .31,
    depthWrite: false, side: T.DoubleSide,
  });
  const mesh = new T.Mesh(geometry, material);
  mesh.name = 'Quiet lee eddy beside submerged red gum';
  mesh.renderOrder = 3;
  mesh.userData.inspectionHidden = true;
  return { mesh, samples, arcs };
}

/** Sparse partly buried cobbles in the bending approach, away from either gauging transect. */
function makeBendCobbles(waterLevel: WaterLevel) {
  const seed = random(425162), capacity = 42;
  const geometry = new T.DodecahedronGeometry(1, 0);
  const material = new T.MeshStandardMaterial({ color: '#b9b7a9', roughness: .99 });
  const cobbles = new T.InstancedMesh(geometry, material, capacity);
  const pose = new T.Object3D();
  let count = 0;
  for (let attempt = 0; attempt < capacity * 12 && count < capacity; attempt++) {
    const z = -51.7 + seed() * 5.4;
    const x = centre(z) + (seed() - .5) * halfWidth(z) * 1.33;
    const bed = terrainHeight(x, z), depth = waterLevel(z, .456) - bed;
    if (depth < .06 || depth > .60) continue;
    const radius = .075 + seed() * .105;
    pose.position.set(x, bed + radius * .27, z);
    pose.rotation.set(seed() * .18, seed() * Math.PI * 2, seed() * .15);
    pose.scale.set(radius * (1.1 + seed() * .40), radius * (.48 + seed() * .25), radius * (.75 + seed() * .40));
    pose.updateMatrix(); cobbles.setMatrixAt(count, pose.matrix);
    cobbles.setColorAt(count, new T.Color().setHSL(.095 + seed() * .065, .06 + seed() * .08, .28 + seed() * .16));
    count++;
  }
  cobbles.count = count; cobbles.computeBoundingSphere();
  cobbles.name = 'Sparse submerged bend cobbles';
  cobbles.receiveShadow = true; cobbles.castShadow = false;
  cobbles.userData.inspectionHidden = true;
  return cobbles;
}

/** Small, feathered sediment pockets follow the wet margins of the deep run. */
function makePoolSilt(waterLevel: WaterLevel) {
  const seed = random(425163), target = 24;
  const positions: number[] = [], colors: number[] = [], sites: SeamPoint[] = [];
  const colour = new T.Color();
  for (let attempt = 0; attempt < target * 50 && sites.length < target; attempt++) {
    const z = -24 + seed() * 31;
    if (Math.abs(z - SITE['deep-section'].z) < 1.5 || Math.abs(z - SITE.gauge.z) < 2.4) continue;
    const side = seed() < .5 ? -1 : 1;
    const x = centre(z) + side * (halfWidth(z) + .16 + seed() * .62);
    const depth = waterLevel(z, .456) - terrainHeight(x, z);
    if (depth < .06 || depth > .52) continue;
    const width = .22 + seed() * .31, length = .68 + seed() * 1.05;
    const lean = (seed() - .5) * .28;
    const tone = colour.setHSL(.10 + seed() * .035, .13 + seed() * .10, .29 + seed() * .10).clone();
    const centrePoint = { x, z };
    const point = (angle: number, radius: number) => {
      const irregular = 1 + .10 * Math.sin(angle * 3 + z * .61) + .08 * Math.sin(angle * 5 - x * .42);
      const dz = Math.cos(angle) * length * radius * irregular;
      const px = x + Math.sin(angle) * width * radius * irregular + dz * lean;
      const pz = z + dz;
      return { x: px, y: terrainHeight(px, pz) + .012, z: pz };
    };
    const vertex = (p: { x: number; y: number; z: number }, alpha: number, tint: number) => {
      positions.push(p.x, p.y, p.z);
      colors.push(tone.r * tint, tone.g * tint, tone.b * tint, alpha);
    };
    const middle = { x, y: terrainHeight(x, z) + .012, z };
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * Math.PI * 2, b = (i + 1) / 12 * Math.PI * 2;
      const innerA = point(a, .58), innerB = point(b, .58);
      const outerA = point(a, 1), outerB = point(b, 1);
      vertex(middle, .46, .91); vertex(innerA, .49, 1); vertex(innerB, .49, 1);
      vertex(innerA, .49, 1); vertex(outerA, 0, 1.10); vertex(outerB, 0, 1.10);
      vertex(innerA, .49, 1); vertex(outerB, 0, 1.10); vertex(innerB, .49, 1);
    }
    sites.push(centrePoint);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 4));
  geometry.computeVertexNormals(); geometry.computeBoundingSphere();
  // World-aligned metric UVs keep overlapping pockets on the same sediment
  // pattern. Reuse the cached source texture without changing its transform.
  const position = geometry.attributes.position, tileMetres = SURFACE_TILES['damp-silt'];
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    uv[i * 2] = position.getX(i) / tileMetres;
    uv[i * 2 + 1] = position.getZ(i) / tileMetres;
  }
  geometry.setAttribute('uv', new T.BufferAttribute(uv, 2));
  const material = new T.MeshStandardMaterial({
    color: '#ffffff', vertexColors: true, roughness: 1, side: T.DoubleSide,
    transparent: true, depthWrite: false, alphaTest: .02,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const mesh = new T.Mesh(geometry, material);
  mesh.name = 'Submerged deep-run silt pockets'; mesh.renderOrder = 1;
  mesh.receiveShadow = true; mesh.userData.inspectionHidden = true;
  let disposed = false;
  material.userData.albedoStatus = 'loading';
  material.userData.albedoAsset = 'textures/damp-silt-albedo.jpg';
  material.userData.albedoTileMetres = tileMetres;
  loadAlbedo('damp-silt').then(texture => {
    if (disposed) return;
    material.map = texture;
    material.userData.albedoStatus = 'ready';
    material.needsUpdate = true;
  }, () => {
    if (!disposed) material.userData.albedoStatus = 'procedural-fallback';
  });
  return { mesh, sites, cancelAlbedo() { disposed = true; } };
}

/** A sparse larger fraction where the deep run laps against the banks. */
function makePoolCobbles(waterLevel: WaterLevel) {
  const seed = random(425164), capacity = 64;
  const geometry = new T.DodecahedronGeometry(1, 0);
  const material = new T.MeshStandardMaterial({ color: '#a6a99a', roughness: .99 });
  const stones = new T.InstancedMesh(geometry, material, capacity);
  const pose = new T.Object3D();
  let count = 0;
  for (let attempt = 0; attempt < capacity * 30 && count < capacity; attempt++) {
    const z = -24 + seed() * 31;
    if (Math.abs(z - SITE['deep-section'].z) < 1.5 || Math.abs(z - SITE.gauge.z) < 2.4) continue;
    const side = seed() < .5 ? -1 : 1;
    const x = centre(z) + side * (halfWidth(z) + .07 + seed() * .63);
    const bed = terrainHeight(x, z), depth = waterLevel(z, .456) - bed;
    if (depth < .06 || depth > .64) continue;
    const radius = .055 + seed() * .09;
    pose.position.set(x, bed + radius * .25, z);
    pose.rotation.set(seed() * .19, seed() * Math.PI * 2, seed() * .14);
    pose.scale.set(radius * (1.1 + seed() * .55), radius * (.42 + seed() * .22), radius * (.72 + seed() * .46));
    pose.updateMatrix(); stones.setMatrixAt(count, pose.matrix);
    stones.setColorAt(count, new T.Color().setHSL(.09 + seed() * .055, .045 + seed() * .075, .27 + seed() * .16));
    count++;
  }
  stones.count = count; stones.computeBoundingSphere();
  stones.name = 'Sparse partly buried deep-run stones';
  stones.receiveShadow = true; stones.castShadow = false;
  stones.userData.inspectionHidden = true;
  return stones;
}

/** Surface detail follows the existing calibrated geometry and remains decorative. */
export function createRiverHabitat(scene: T.Scene, waterLevel: WaterLevel) {
  const plants = makeMarginPlants(waterLevel);
  const submerged = makeSubmergedRibbons(waterLevel);
  const drifting = makeDriftLeaves();
  const flow = getRiverFlow(scene, waterLevel);
  const drift = flow.bind(drifting.leaves, drifting.entries);
  const current = makeCurrentSeams(waterLevel);
  const lenses = makeFlowLenses(waterLevel);
  const cobbles = makeBendCobbles(waterLevel);
  const poolSilt = makePoolSilt(waterLevel);
  const poolCobbles = makePoolCobbles(waterLevel);
  scene.add(plants, submerged, drifting.leaves, current.seams, lenses.mesh, cobbles, poolSilt.mesh, poolCobbles);
  let previousStage = NaN;
  let snag: T.Mesh | null = null;
  let shallowLimb: T.Mesh | null = null;
  let eddy: ReturnType<typeof makeBackEddy> | null = null;
  const snagSite = redGumSnagSite();
  const stats: RiverHabitatStats = {
    drawCalls: 8,
    triangles: plants.count * plants.geometry.attributes.position.count / 3 +
      submerged.count * submerged.geometry.attributes.position.count / 3 +
      drifting.leaves.count * drifting.leaves.geometry.attributes.position.count / 3 +
      current.seams.geometry.attributes.position.count / 3 +
      (lenses.mesh.geometry.index?.count ?? 0) / 3 +
      cobbles.count * (cobbles.geometry.index?.count ?? cobbles.geometry.attributes.position.count) / 3 +
      poolSilt.mesh.geometry.attributes.position.count / 3 +
      poolCobbles.count * (poolCobbles.geometry.index?.count ?? poolCobbles.geometry.attributes.position.count) / 3,
    reedClumps: plants.count,
    driftingLeaves: drifting.leaves.count,
    currentSeams: current.count,
    controlTongues: current.controlTongues,
    brokenWater: current.brokenWater,
    bendCobbles: cobbles.count,
    submergedClumps: submerged.count,
    flowLenses: lenses.count,
    poolSiltLenses: poolSilt.sites.length,
    poolCobbles: poolCobbles.count,
    snagLogs: 0,
    shallowEdgeLimbs: 0,
    eddyArcs: 0,
  };
  return {
    plants, submerged, leaves: drifting.leaves, drift, seams: current.seams, flowLenses: lenses.mesh, cobbles,
    poolSilt: poolSilt.mesh, poolSiltSites: poolSilt.sites, poolCobbles, stats,
    addSnag(understoreyKit: T.Object3D, treeKit: T.Object3D) {
      if (snag) return;
      const source = assetPart(understoreyKit, 'eucalypt_log');
      const geometry = fallenTimberBarkUvs(source.geometry);
      source.geometry.dispose(); source.material.dispose();
      snag = new T.Mesh(geometry, fallenTimberBarkMaterial(treeKit));
      snag.name = 'Partly submerged red-gum snag';
      snag.position.set(snagSite.logX, waterLevel(snagSite.z, .456) - .13, snagSite.z);
      snag.rotation.set(0, .18, .10);
      snag.scale.setScalar(1.75);
      snag.castShadow = true; snag.receiveShadow = true;
      snag.userData.inspectionHidden = true;
      scene.add(snag);
      // A second, smaller limb is rooted at the near shallow edge. It reuses
      // the bark geometry and material, and stays clear of the wading tape.
      const shallowZ = SITE['shallow-section'].z - 7.8;
      shallowLimb = new T.Mesh(geometry, snag.material);
      shallowLimb.name = 'Partly submerged shallow-edge river gum limb';
      shallowLimb.position.set(centre(shallowZ) - halfWidth(shallowZ) + .82,
        waterLevel(shallowZ, .456) - .09, shallowZ);
      shallowLimb.rotation.set(0, Math.PI - .16, -.035);
      shallowLimb.scale.setScalar(1.18);
      shallowLimb.castShadow = true; shallowLimb.receiveShadow = true;
      shallowLimb.userData.inspectionHidden = true;
      scene.add(shallowLimb);
      eddy = makeBackEddy(waterLevel);
      scene.add(eddy.mesh);
      stats.drawCalls += 3;
      stats.triangles += geometry.attributes.position.count / 3 * 2 + eddy.mesh.geometry.attributes.position.count / 3;
      stats.snagLogs = 1;
      stats.shallowEdgeLimbs = 1;
      stats.eddyArcs = eddy.arcs;
    },
    update(time: number, stage: number, reduced: boolean) {
      flow.update(time, stage, reduced);
      if (stage !== previousStage) {
        const positions = current.seams.geometry.attributes.position;
        const colors = current.seams.geometry.attributes.color;
        current.samples.forEach((p, i) => {
          const surface = waterLevel(p.z, stage);
          positions.setY(i, surface + .014);
          colors.setW(i, clamp((surface - terrainHeight(p.x, p.z) - .002) / .045));
        });
        positions.needsUpdate = true;
        colors.needsUpdate = true;
        const lensPositions = lenses.mesh.geometry.attributes.position;
        const lensColours = lenses.mesh.geometry.attributes.color;
        lenses.samples.forEach((p, i) => {
          const level = waterLevel(p.z, stage);
          lensPositions.setY(i, level + .018);
          lensColours.setW(i, p.alpha * smooth((level - terrainHeight(p.x, p.z) - .005) / .08));
        });
        lensPositions.needsUpdate = true; lensColours.needsUpdate = true;
        if (eddy) {
          const surface = eddy.mesh.geometry.attributes.position;
          eddy.samples.forEach((p, i) => surface.setY(i, waterLevel(p.z, stage) + .018));
          surface.needsUpdate = true;
        }
        previousStage = stage;
      }
      (current.seams.material as T.MeshBasicMaterial).opacity = reduced ? .44 : .40 + .05 * Math.sin(time * 1.7);
      if (eddy) (eddy.mesh.material as T.MeshBasicMaterial).opacity = reduced ? .28 : .28 + .035 * Math.sin(time * .65);
    },
    dispose() {
      // The surface cache owns the texture. Only cancel this material's pending
      // assignment; removing one habitat must not invalidate other users.
      poolSilt.cancelAlbedo();
      drift.dispose();
      for (const mesh of [plants, submerged, drifting.leaves, current.seams, lenses.mesh, cobbles, poolSilt.mesh, poolCobbles]) {
        scene.remove(mesh); mesh.geometry.dispose();
        (mesh.material as T.Material).dispose();
      }
      if (snag) { scene.remove(snag); snag.geometry.dispose(); (snag.material as T.Material).dispose(); }
      if (shallowLimb) scene.remove(shallowLimb);
      if (eddy) { scene.remove(eddy.mesh); eddy.mesh.geometry.dispose(); (eddy.mesh.material as T.Material).dispose(); }
    },
  };
}

import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { channelCentre } from './section-geometry';
import { SITE, terrainHeight } from './site';

/** Original fictional disused cableway. Dimensions serve the scene, not engineering. */
export const CABLEWAY = {
  centre: { x: channelCentre(-68), z: -68 },
  rotationY: -Math.atan(.8), supportHalfSpan: 10, anchorHalfSpan: 14,
  supportHeight: 3.2, cableSag: .35, carAlongSpan: 8.35, stairEndZ: 3,
  inspection: SITE['old-cableway'],
} as const;

export function cablewayPoint(x: number, z = 0) {
  const c = Math.cos(CABLEWAY.rotationY), s = Math.sin(CABLEWAY.rotationY);
  return { x: CABLEWAY.centre.x + x * c + z * s, z: CABLEWAY.centre.z - x * s + z * c };
}
/** Stand half a metre clear of the lowest step, rather than at the stay anchor. */
export function cablewayApproachPoint() { return cablewayPoint(CABLEWAY.carAlongSpan, CABLEWAY.stairEndZ + .55); }
function ground(x: number, z = 0) { const p = cablewayPoint(x, z); return terrainHeight(p.x, p.z); }

const palette = new Map<string, T.MeshStandardMaterial>();
function woodNoise(x: number, y: number) {
  const ix = Math.floor(x), iy = Math.floor(y), sx = x - ix, sy = y - iy;
  const fx = sx * sx * (3 - 2 * sx), fy = sy * sy * (3 - 2 * sy);
  const value = (a: number, b: number) => {
    let h = Math.imul(a + 937, 374761393) ^ Math.imul(b + 131, 668265263);
    h = Math.imul(h ^ h >>> 13, 1274126177);
    return ((h ^ h >>> 16) >>> 0) / 4294967295 * 2 - 1;
  };
  return T.MathUtils.lerp(T.MathUtils.lerp(value(ix, iy), value(ix + 1, iy), fx), T.MathUtils.lerp(value(ix, iy + 1), value(ix + 1, iy + 1), fx), fy);
}
function finish(name: string, colour: number, metalness: number, roughness: number) {
  if (palette.has(name)) return palette.get(name)!;
  const n = 256, pixels = new Uint8Array(n * n * 4), relief = new Uint8Array(pixels.length);
  const base = new T.Color(colour), rust = new T.Color(0x68422e);
  let seed = 31721;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const noise = seed / 4294967296;
    const stain = Math.sin(x * .061 + Math.sin(y * .033) * 2) * Math.sin(y * .067);
    const timber = name.includes('timber'), rope = name.includes('rope');
    // Quiet irregular fibres and scattered stains, without periodic sine bands.
    const fibres = timber ? woodNoise(x * .026, y * .67 + woodNoise(x * .016, y * .021) * .65) : 0;
    const grain = timber ? fibres * .027 + woodNoise(x * .11, y * 1.7) * .012 : rope ? Math.sin(x * .44 + y * .65) * .13 : 0;
    const weather = timber ? woodNoise(x * .025, y * .018) * .047 : 0;
    const crack = timber ? Math.max(0, fibres - .73) * Math.max(0, woodNoise(x * .057, y * .21) + .15) * .26 : 0;
    const shade = timber ? .94 + (noise - .5) * .055 + grain + weather - crack : .82 + noise * .25 + grain;
    const tone = base.clone().lerp(rust, metalness > .3 ? Math.max(0, stain - .33) * .7 : 0).multiplyScalar(shade).convertLinearToSRGB();
    const i = (y * n + x) * 4;
    pixels[i] = Math.min(255, tone.r * 255); pixels[i + 1] = Math.min(255, tone.g * 255); pixels[i + 2] = Math.min(255, tone.b * 255); pixels[i + 3] = 255;
    const value = timber ? 140 + (noise - .5) * 15 + grain * 160 - crack * 200 : 127 + (noise - .5) * 48 + grain * 180 + Math.max(0, stain) * 28;
    relief[i] = relief[i + 1] = relief[i + 2] = value; relief[i + 3] = 255;
  }
  const map = new T.DataTexture(pixels, n, n), bump = new T.DataTexture(relief, n, n);
  for (const texture of [map, bump]) { texture.wrapS = texture.wrapT = T.RepeatWrapping; texture.generateMipmaps = true; texture.minFilter = T.LinearMipmapLinearFilter; texture.magFilter = T.LinearFilter; texture.anisotropy = 4; texture.needsUpdate = true; }
  map.colorSpace = T.SRGBColorSpace;
  const material = new T.MeshStandardMaterial({ name, map, bumpMap: bump, roughnessMap: bump, bumpScale: name.includes('concrete') ? .003 : .0008, metalness, roughness });
  palette.set(name, material); return material;
}

function outOfService() {
  const map = typeof document === 'undefined' ? new T.DataTexture(new Uint8Array([210, 191, 145, 255]), 1, 1) : (() => {
    const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 160;
    const c = canvas.getContext('2d')!; c.fillStyle = '#c5ba8c'; c.fillRect(0, 0, 512, 160);
    c.strokeStyle = '#665d42'; c.lineWidth = 9; c.strokeRect(9, 9, 494, 142);
    c.fillStyle = '#393a2e'; c.font = 'bold 44px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('OUT OF SERVICE', 256, 83, 465);
    return new T.CanvasTexture(canvas);
  })();
  map.colorSpace = T.SRGBColorSpace; map.needsUpdate = true;
  return new T.MeshStandardMaterial({ name: 'cableway service tag', map, roughness: .92, side: T.DoubleSide });
}

/** Returned root already has its world position and span orientation. Add directly. */
export function createCableway(): T.Group {
  const root = new T.Group(); root.name = 'old_cableway';
  root.position.set(CABLEWAY.centre.x, 0, CABLEWAY.centre.z); root.rotation.y = CABLEWAY.rotationY;
  root.userData.inspectionHidden = true; root.userData.units = 'metres'; root.userData.operable = false;
  const steel = finish('cableway worn galvanised steel', 0x89918b, .72, .69);
  const rust = finish('cableway dark bolt rust', 0x644b37, .42, .85);
  const rope = finish('cableway steel rope', 0x59625e, .74, .57);
  const wood = finish('cableway silvered timber', 0x817967, 0, .94);
  const concrete = finish('cableway old concrete', 0x96948a, 0, .97);
  const paint = finish('cableway faded green paint', 0x5e7167, .35, .83);
  const rubber = finish('cableway handle rubber', 0x343a33, 0, .87);
  const buckets = new Map<T.Material, T.BufferGeometry[]>();
  function add(g: T.BufferGeometry, m: T.Material, position = new T.Vector3(), rotation = new T.Quaternion()) {
    const geometry = g.index ? g.toNonIndexed() : g;
    if (geometry !== g) g.dispose();
    geometry.applyMatrix4(new T.Matrix4().compose(position, rotation, new T.Vector3(1, 1, 1)));
    const pieces = buckets.get(m) ?? []; pieces.push(geometry); buckets.set(m, pieces);
  }
  function box(w: number, h: number, d: number, m: T.Material, x: number, y: number, z: number) {
    const geometry = new T.BoxGeometry(w, h, d);
    if (m === wood) {
      const p = geometry.attributes.position, uv = geometry.attributes.uv;
      // Lengthwise fibres follow each board; world offsets prevent cloned planks.
      const axis = h > Math.max(w, d) ? 1 : w > d ? 0 : 2;
      for (let i = 0; i < p.count; i++) {
        const v = [p.getX(i) + x, p.getY(i) + y, p.getZ(i) + z];
        const cross = axis === 2 ? v[0] + v[1] * .1 : v[2] + (axis === 0 ? v[1] : v[0]) * .1;
        uv.setXY(i, v[axis] * .58 + x * .173, cross * 1.75 + y * .247);
      }
    }
    add(geometry, m, new T.Vector3(x, y, z));
  }
  function rod(a: T.Vector3, b: T.Vector3, radius: number, material = steel, sides = 10) {
    const delta = b.clone().sub(a);
    add(new T.CylinderGeometry(radius, radius, delta.length(), sides), material, a.clone().add(b).multiplyScalar(.5), new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), delta.normalize()));
  }
  function channelBeam(a: T.Vector3, b: T.Vector3, width = .11) {
    const delta = b.clone().sub(a), q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), delta.clone().normalize()), centre = a.clone().add(b).multiplyScalar(.5);
    for (const side of [-1, 1]) { const g = new T.BoxGeometry(width, delta.length(), .009); g.translate(0, 0, side * .038); add(g, steel, centre, q); }
    add(new T.BoxGeometry(.009, delta.length(), .076), steel, centre, q);
  }
  function bolt(x: number, y: number, z: number) {
    add(new T.CylinderGeometry(.013, .013, .014, 6), rust, new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(Math.PI / 2, 0, 0)));
    add(new T.TorusGeometry(.014, .0024, 5, 10), steel, new T.Vector3(x, y, z + .007));
  }
  const heights = [-10, 10].map(x => ground(x) + CABLEWAY.supportHeight);
  for (const [index, x] of [-10, 10].entries()) {
    const top = heights[index];
    for (const z of [-.78, .78]) {
      const y = ground(x, z);
      box(.48, .27, .43, concrete, x, y + .07, z);
      box(.25, .018, .22, steel, x, y + .211, z);
      channelBeam(new T.Vector3(x, y + .22, z), new T.Vector3(x, top, 0));
      for (const dx of [-.08, .08]) bolt(x + dx, y + .23, z + .075);
    }
    channelBeam(new T.Vector3(x, ground(x) + 1.0, -.51), new T.Vector3(x, ground(x) + 1.0, .51), .085);
    rod(new T.Vector3(x, ground(x) + .65, -.60), new T.Vector3(x, top - .25, .07), .013, rust);
    box(.23, .30, .016, paint, x, top - .12, .059);
    for (const dx of [-.075, .075]) for (const dy of [-.21, -.06]) bolt(x + dx, top + dy, .075);
    // Cable saddle and grooved guide at each summit.
    add(new T.TorusGeometry(.09, .016, 7, 24), steel, new T.Vector3(x, top - .08, 0));
    rod(new T.Vector3(x, top - .08, -.11), new T.Vector3(x, top - .08, .11), .016, rust);
    const anchorX = Math.sign(x) * CABLEWAY.anchorHalfSpan, anchorY = ground(anchorX);
    box(.80, .43, .62, concrete, anchorX, anchorY + .05, 0);
    add(new T.TorusGeometry(.07, .012, 7, 20), rust, new T.Vector3(anchorX, anchorY + .28, 0));
    rod(new T.Vector3(x, top, 0), new T.Vector3(anchorX, anchorY + .31, 0), .010, rope, 8);
    // Turnbuckle frame and the doubled rope tail with three clamps.
    const start = new T.Vector3(anchorX, anchorY + .31, 0), end = new T.Vector3(x, top, 0), unit = end.clone().sub(start).normalize();
    for (const side of [-1, 1]) rod(start.clone().addScaledVector(unit, .14).add(new T.Vector3(0, 0, side * .018)), start.clone().addScaledVector(unit, .43).add(new T.Vector3(0, 0, side * .018)), .006, steel, 8);
    for (let i = 0; i < 3; i++) { const p = start.clone().addScaledVector(unit, .50 + i * .08); box(.035, .038, .049, rust, p.x, p.y, p.z); }
  }
  const a = new T.Vector3(-10, heights[0], 0), b = new T.Vector3(10, heights[1], 0), mid = a.clone().add(b).multiplyScalar(.5); mid.y -= CABLEWAY.cableSag * 2;
  const cable = new T.QuadraticBezierCurve3(a, mid, b);
  add(new T.TubeGeometry(cable, 112, .010, 8, false), rope);
  // Parked open car on two grooved wheels. The seat, guard rails, hanger,
  // hand-crank and safety chain have real geometry visible from the bank.
  const carX = CABLEWAY.carAlongSpan, t = (carX + 10) / 20, axleY = cable.getPoint(t).y + .106, floorY = axleY - 1.15;
  for (const x of [carX - .28, carX + .28]) {
    const wheelY = cable.getPoint((x + 10) / 20).y + .106;
    // A continuous concave groove supports the wire, rather than two loose rims.
    // At groove centre, .106 m axle offset - .096 m tread radius = .010 m cable radius.
    const wheelProfile = [[.080,-.032],[.111,-.032],[.111,-.024],[.104,-.017],[.098,-.009],[.096,0],[.098,.009],[.104,.017],[.111,.024],[.111,.032],[.080,.032],[.080,-.032]];
    const wheel = new T.LatheGeometry(wheelProfile.map(([radius, along]) => new T.Vector2(radius, along)), 28);
    wheel.rotateX(Math.PI / 2);
    add(wheel, steel, new T.Vector3(x, wheelY, 0));
    add(new T.CylinderGeometry(.024, .024, .11, 12), rust, new T.Vector3(x, wheelY, 0), new T.Quaternion().setFromEuler(new T.Euler(Math.PI / 2, 0, 0)));
    for (let spoke = 0; spoke < 6; spoke++) { const angle = spoke * Math.PI / 3; rod(new T.Vector3(x, wheelY, 0), new T.Vector3(x + Math.cos(angle) * .086, wheelY + Math.sin(angle) * .086, 0), .006, steel, 6); }
    for (const side of [-1, 1]) {
      const shoulder = new T.Vector3(x, floorY + .55, side * .34);
      rod(new T.Vector3(x, wheelY, side * .075), shoulder, .022, paint);
      rod(shoulder, new T.Vector3(x, floorY, side * .34), .022, paint);
    }
  }
  for (const z of [-.34, .34]) {
    rod(new T.Vector3(carX - .46, floorY, z), new T.Vector3(carX + .46, floorY, z), .025, paint);
    rod(new T.Vector3(carX - .46, floorY + .78, z), new T.Vector3(carX + .46, floorY + .78, z), .019, paint);
    for (const x of [carX - .46, carX + .46]) rod(new T.Vector3(x, floorY, z), new T.Vector3(x, floorY + .78, z), .019, paint);
  }
  for (let i = 0; i < 6; i++) { const x = carX - .375 + i * .15; box(.142, .035, .69, wood, x, floorY + .023, 0); for (const z of [-.25, .25]) bolt(x, floorY + .052, z); }
  box(.75, .036, .21, wood, carX, floorY + .43, -.18);
  for (const x of [carX - .31, carX + .31]) rod(new T.Vector3(x, floorY + .035, -.18), new T.Vector3(x, floorY + .41, -.18), .016, paint);
  rod(new T.Vector3(carX, floorY + .42, -.02), new T.Vector3(carX, floorY + .63, -.02), .018, rust);
  rod(new T.Vector3(carX, floorY + .63, -.02), new T.Vector3(carX + .18, floorY + .63, -.02), .011, steel);
  rod(new T.Vector3(carX + .18, floorY + .63, -.02), new T.Vector3(carX + .18, floorY + .63, .11), .023, rubber, 12);
  // The crank drives a small drum. Its haul rope returns over the far guide.
  add(new T.CylinderGeometry(.058, .058, .07, 20), steel, new T.Vector3(carX, floorY + .58, -.09), new T.Quaternion().setFromEuler(new T.Euler(Math.PI / 2, 0, 0)));
  for (const z of [-.13, -.05]) add(new T.TorusGeometry(.065, .009, 6, 24), rust, new T.Vector3(carX, floorY + .58, z));
  rod(new T.Vector3(carX, floorY + .62, -.09), new T.Vector3(10, heights[1] - .08, -.09), .005, rope, 6);
  const chainA = new T.Vector3(carX + .43, floorY + .73, .34), chainB = new T.Vector3(10, heights[1] - .55, .10);
  const links = Math.ceil(chainA.distanceTo(chainB) / .043);
  for (let i = 0; i <= links; i++) {
    const p = chainA.clone().lerp(chainB, i / links); p.y -= Math.sin(i / links * Math.PI) * .10;
    add(new T.TorusGeometry(.027, .005, 5, 10), rust, p, new T.Quaternion().setFromEuler(new T.Euler(i % 2 * Math.PI / 2, 0, 0)));
  }
  rod(new T.Vector3(10, heights[1] - .55, 0), chainB, .012, rust);
  add(new T.PlaneGeometry(.30, .094), outOfService(), new T.Vector3(carX, floorY + .66, .365));
  // A small landing beneath the parked car, with weathered boards and bracing.
  const platformY = floorY - .05;
  for (const x of [carX - .57, carX + .57]) for (const z of [-.49, .49]) {
    const y = ground(x, z); box(.105, platformY - y, .105, wood, x, (platformY + y) / 2, z);
  }
  for (let i = 0; i < 8; i++) box(.137, .045, 1.08, wood, carX - .52 + i * .15, platformY + .01, 0);
  for (const z of [-.49, .49]) channelBeam(new T.Vector3(carX - .57, ground(carX - .57, z) + .15, z), new T.Vector3(carX + .57, platformY - .10, z), .055);
  // Narrow old access steps terminate at the landing, not over the creek.
  const stairEndZ = CABLEWAY.stairEndZ, stairGround = ground(carX, stairEndZ), stairRise = platformY - stairGround;
  const steps = Math.ceil(stairRise / .20);
  for (let i = 0; i < steps; i++) {
    const f = (i + 1) / steps, z = stairEndZ + (.62 - stairEndZ) * f, y = stairGround + stairRise * f;
    box(.67, .045, .27, wood, carX, y, z);
  }
  for (const x of [carX - .29, carX + .29]) {
    channelBeam(new T.Vector3(x, stairGround + .04, stairEndZ + .05), new T.Vector3(x, platformY - .04, .55), .065);
    const lower = new T.Vector3(x, stairGround + .84, stairEndZ), upper = new T.Vector3(x, platformY + .80, .60);
    rod(lower, upper, .018, paint);
    rod(new T.Vector3(x, stairGround, stairEndZ), lower, .018, paint);
    rod(new T.Vector3(x, platformY, .60), upper, .018, paint);
  }
  for (const [material, pieces] of buckets) {
    const geometry = mergeGeometries(pieces)!; pieces.forEach(piece => piece.dispose());
    const mesh = new T.Mesh(geometry, material); mesh.name = material.name; mesh.castShadow = mesh.receiveShadow = true; root.add(mesh);
  }
  root.userData.supports = [-10, 10].map((x, i) => ({ ...cablewayPoint(x), ground: ground(x), cableElevation: heights[i] }));
  root.userData.anchors = [-14, 14].map(x => cablewayPoint(x));
  root.userData.inspection = { ...CABLEWAY.inspection };
  root.userData.stairFoot = { ...cablewayPoint(carX, stairEndZ), y: stairGround };
  root.userData.inspectionTarget = { ...cablewayPoint(carX), y: floorY + .54 };
  root.userData.cableMidpoint = { ...cablewayPoint(0), elevation: cable.getPoint(.5).y };
  return root;
}

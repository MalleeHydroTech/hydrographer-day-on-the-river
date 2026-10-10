import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Original metric-scale field props. Surface grain is generated, not downloaded. */
const materials = new Map<string, T.MeshStandardMaterial>();
function surface(name: string, colour: number, metalness = 0, roughness = .8) {
  const existing = materials.get(name); if (existing) return existing;
  const pixels = new Uint8Array(128 * 128 * 4), albedo = new Uint8Array(pixels.length);
  const base = new T.Color(colour), patina = new T.Color(name.includes('brass') ? 0x526b55 : 0x775a3d);
  let seed = 104729;
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const grain = seed / 4294967296;
    const weave = name.includes('canvas') ? ((x % 4 < 2) !== (y % 4 < 2) ? 26 : -26) : 0;
    const wood = name.includes('wood') ? Math.sin(x * .43 + Math.sin(y * .1)) * 32 : 0;
    const value = Math.round(122 + grain * 66 + weave + wood), index = (y * 128 + x) * 4;
    pixels[index] = pixels[index + 1] = pixels[index + 2] = value; pixels[index + 3] = 255;
    const mottling = Math.sin(x * .17 + Math.sin(y * .11) * 2) * Math.cos(y * .21 + Math.cos(x * .08));
    const flake = name.includes('enamel') && mottling > .68 ? .7 : 0;
    const tarnish = metalness > .4 ? Math.max(0, mottling - .18) * .28 + flake : 0;
    const shade = base.clone().lerp(patina, tarnish).multiplyScalar(.87 + grain * .17 + wood * .002).convertLinearToSRGB();
    albedo[index] = Math.round(Math.min(1, shade.r) * 255); albedo[index + 1] = Math.round(Math.min(1, shade.g) * 255); albedo[index + 2] = Math.round(Math.min(1, shade.b) * 255); albedo[index + 3] = 255;
  }
  const map = new T.DataTexture(pixels, 128, 128); map.wrapS = map.wrapT = T.RepeatWrapping;
  map.magFilter = T.LinearFilter; map.minFilter = T.LinearMipmapLinearFilter; map.generateMipmaps = true; map.needsUpdate = true;
  const colourMap = new T.DataTexture(albedo, 128, 128); colourMap.wrapS = colourMap.wrapT = T.RepeatWrapping;
  colourMap.magFilter = T.LinearFilter; colourMap.minFilter = T.LinearMipmapLinearFilter; colourMap.generateMipmaps = true; colourMap.colorSpace = T.SRGBColorSpace; colourMap.needsUpdate = true;
  const material = new T.MeshStandardMaterial({ name, map: colourMap, metalness, roughness, bumpMap: map, bumpScale: name.includes('canvas') ? .0011 : .0005, roughnessMap: map });
  materials.set(name, material); return material;
}
type Builder = { root: T.Group; add: (g: T.BufferGeometry, m: T.Material, p?: number[], r?: number[], s?: number[]) => void; finish: () => T.Group };
function builder(name: string): Builder {
  const root = new T.Group(); root.name = name;
  const buckets = new Map<T.Material, T.BufferGeometry[]>();
  const add: Builder['add'] = (geometry, material, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) => {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (g !== geometry) geometry.dispose();
    g.applyMatrix4(new T.Matrix4().compose(new T.Vector3(...p), new T.Quaternion().setFromEuler(new T.Euler(...r)), new T.Vector3(...s)));
    const bucket = buckets.get(material) ?? []; bucket.push(g); buckets.set(material, bucket);
  };
  return { root, add, finish: () => {
    for (const [material, pieces] of buckets) {
      const geometry = mergeGeometries(pieces)!; pieces.forEach(piece => piece.dispose());
      const mesh = new T.Mesh(geometry, material); mesh.name = material.name; mesh.castShadow = mesh.receiveShadow = true; root.add(mesh);
    }
    root.userData.units = 'metres'; return root;
  } };
}
function tube(b: Builder, a: number[], c: number[], radius: number, m: T.Material, segments = 10) {
  const from = new T.Vector3(...a), to = new T.Vector3(...c), delta = to.clone().sub(from);
  const g = new T.CylinderGeometry(radius, radius, delta.length(), segments);
  g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), delta.clone().normalize()));
  b.add(g, m, from.add(to).multiplyScalar(.5).toArray());
}
function rounded(w: number, h: number, depth: number, radius: number) {
  const s = new T.Shape(), x = -w / 2, y = -h / 2, r = Math.min(radius, w / 2, h / 2);
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  const g = new T.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSegments: 2, steps: 1, bevelSize: .0015, bevelThickness: .0015, curveSegments: 5 });
  return g.translate(0, 0, -depth / 2);
}
function label(text: string, colour = '#cec2a0') {
  let map: T.Texture;
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 128;
    const ctx = canvas.getContext('2d')!; ctx.fillStyle = colour; ctx.fillRect(0, 0, 512, 128);
    ctx.strokeStyle = '#625b46'; ctx.lineWidth = 5; ctx.strokeRect(8, 8, 496, 112);
    ctx.fillStyle = '#292b25'; ctx.font = 'bold 54px monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, 256, 66);
    map = new T.CanvasTexture(canvas);
  } else {
    map = new T.DataTexture(new Uint8Array([206, 194, 160, 255]), 1, 1); map.needsUpdate = true;
  }
  map.colorSpace = T.SRGBColorSpace;
  return new T.MeshStandardMaterial({ name: text, map, roughness: .92, side: T.DoubleSide });
}

export function createFishingNook(): T.Group {
  const b = builder('fishing_nook');
  const steel = surface('galvanised_tube', 0x8c9690, .8, .5), dark = surface('rubber_and_graphite', 0x202724, .1, .85);
  const canvas = surface('faded_olive_canvas', 0x70735a), brass = surface('worn_brass', 0x9d8150, .72, .56);
  const enamel = surface('chipped_tackle_enamel', 0x476a68, .5, .68), cork = surface('rod_cork', 0xa98a58);
  // Crossed folding tubes, ferrules and pivot washers.
  for (const z of [-.18, .18]) {
    for (const sign of [-1, 1]) {
      tube(b, [sign * -.18, .018, z], [sign * .17, .43, z], .012, steel);
      tube(b, [sign * -.18, .012, z], [sign * -.162, .038, z], .017, dark);
    }
    b.add(new T.CylinderGeometry(.022, .022, .036, 16), brass, [0, .22, z], [Math.PI / 2, 0, 0]);
  }
  for (const x of [-.17, .17]) tube(b, [x, .43, -.2], [x, .43, .2], .012, steel);
  const seat = new T.PlaneGeometry(.36, .4, 18, 12);
  const pos = seat.attributes.position;
  for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), z = pos.getY(i); pos.setXYZ(i, x, .431 - .032 * (1 - (x / .18) ** 2), z); }
  seat.computeVertexNormals(); canvas.side = T.DoubleSide; b.add(seat, canvas);
  for (const z of [-.192, .192]) tube(b, [-.178, .426, z], [.178, .426, z], .002, brass);
  // Rounded tackle box, folded sheet lip, hinge and latches.
  b.add(rounded(.29, .13, .15, .022), enamel, [.39, .07, -.02]);
  b.add(rounded(.295, .015, .155, .012), steel, [.39, .144, -.02]);
  for (const x of [.29, .49]) b.add(rounded(.018, .035, .007, .004), brass, [x, .133, .063]);
  tube(b, [.33, .175, -.02], [.45, .175, -.02], .007, dark);
  for (const x of [.33, .45]) tube(b, [x, .151, -.02], [x, .175, -.02], .006, steel);
  // Vacuum flask with shaped shoulder and screw cup.
  const flask = [.041, .045, .045, .044, .028, .028].map((r, i) => new T.Vector2(r, [0, .012, .20, .217, .233, .25][i]));
  b.add(new T.LatheGeometry(flask, 28), steel, [.36, .003, .23]);
  b.add(new T.CylinderGeometry(.033, .033, .045, 24), dark, [.36, .269, .23]);
  for (const y of [.006, .208]) b.add(new T.TorusGeometry(.043, .0022, 6, 28), brass, [.36, y, .23], [Math.PI / 2, 0, 0]);
  const rod = builder('fishing_rod');
  const curve = new T.CatmullRomCurve3([new T.Vector3(0, 0, 0), new T.Vector3(.13, .42, 0), new T.Vector3(.38, .95, 0), new T.Vector3(.73, 1.37, 0), new T.Vector3(1.03, 1.56, 0)]);
  rod.add(new T.TubeGeometry(curve, 48, .005, 7, false), dark);
  tube(rod, [0, 0, 0], [.08, .27, 0], .016, cork, 16);
  tube(rod, [.057, .18, 0], [.11, .15, .04], .009, steel);
  rod.add(new T.CylinderGeometry(.038, .038, .04, 24), brass, [.115, .15, .055], [Math.PI / 2, 0, 0]);
  for (const z of [.032, .078]) rod.add(new T.TorusGeometry(.037, .003, 8, 24), steel, [.115, .15, z]);
  tube(rod, [.115, .15, .09], [.15, .19, .09], .0035, steel);
  rod.add(new T.SphereGeometry(.009, 10, 6), dark, [.15, .19, .09], [], [1, 1, 1.8]);
  for (const t of [.32, .52, .7, .86, .97]) { const p = curve.getPoint(t); rod.add(new T.TorusGeometry(.011 - t * .005, .0015, 5, 12), steel, [p.x + .008, p.y - .005, 0], [0, Math.PI / 2, 0]); }
  const fishingRod = rod.finish(); fishingRod.position.set(-.34, .025, -.05); b.root.add(fishingRod);
  const lineCurve = new T.CatmullRomCurve3([new T.Vector3(1.03, 1.56, 0), new T.Vector3(1.22, .91, .01), new T.Vector3(1.33, .06, .02)]);
  const line = new T.Mesh(new T.TubeGeometry(lineCurve, 24, .0009, 4, false), surface('fishing_monofilament', 0xc8d2bc, .05, .35)); line.name = 'fishing_line'; fishingRod.add(line);
  b.root.userData.label = 'Smoko by the creek'; return b.finish();
}

function validatedMeterRotor(instrument: T.Group): T.Object3D {
  const rotor = instrument.getObjectByName('meter_propeller');
  if (!rotor) throw new Error('OSS-PC1 model is missing its propeller pivot');
  if (!rotor.children.some(child => child instanceof T.Mesh && child.name.includes('stepped_4_mm_shaft'))) {
    throw new Error('OSS-PC1 model is missing its authored spindle');
  }
  if (!instrument.scale.equals(new T.Vector3(1, 1, 1))) throw new Error('OSS-PC1 model must retain its metric scale');
  return rotor;
}

function clonedMeterHead(instrument: T.Group, name: string, distant = false): T.Group {
  validatedMeterRotor(instrument);
  const head = instrument.clone(true); head.name = name;
  if (distant) head.getObjectByName('meter_propeller')!.name = 'meter_propeller_distant';
  head.position.set(0, .080, 0);
  head.traverse(object => { if (object instanceof T.Mesh) object.castShadow = object.receiveShadow = true; });
  return head;
}

/** Both detail levels use retained OSS-PC1 Blender exports at their authored metric scale. */
export function createLostCurrentMeter(instrument: T.Group | null, distantInstrument: T.Group): T.Group {
  const b = builder('lost_current_meter');
  const wood = surface('old_case_wood', 0x755c39), felt = surface('case_canvas_lining', 0x424a3c);
  const brass = surface('meter_brass', 0xa28b4f, .76, .52);
  b.add(rounded(.53, .018, .24, .012), wood, [0, .0105, 0]);
  b.add(rounded(.50, .007, .21, .01), felt, [0, .024, 0]);
  for (const z of [-.117, .117]) b.add(rounded(.53, .075, .012, .007), wood, [0, .046, z]);
  for (const x of [-.257, .257]) b.add(rounded(.012, .075, .224, .005), wood, [x, .046, 0]);
  b.add(rounded(.53, .014, .24, .01), wood, [0, .144, -.215], [.96, 0, 0]);
  for (const x of [-.16, .16]) { tube(b, [x - .018, .084, -.119], [x + .018, .084, -.119], .005, brass); b.add(rounded(.02, .028, .006, .002), brass, [x, .062, .125]); }
  // Raised felt supports hold the real 180.3 mm head above the case rim.
  for (const x of [-.034, .11]) b.add(rounded(.044, .058, .088, .006), felt, [x, .059, 0]);
  const head = clonedMeterHead(instrument ?? distantInstrument, 'oss_pc1_instrument');
  const distant = clonedMeterHead(distantInstrument, 'oss_pc1_distant', true);
  const detail = new T.LOD(); detail.name = 'oss_pc1_detail';
  detail.addLevel(head, 0); detail.addLevel(distant, 4, .1);
  b.root.add(detail);
  b.add(new T.PlaneGeometry(.165, .041), label("MICK'S METER"), [.05, .156, -.209], [-.61, 0, 0]);
  b.root.userData.label = "Mick's long-lost current meter";
  b.root.userData.instrumentLengthMetres = .1803;
  b.root.userData.instrumentSource = 'oss-pc1-field.glb';
  b.root.userData.instrumentDetail = instrument ? 'full' : 'placeholder';
  const result = b.finish();
  // Fit the original wooden case around the small OSS-PC1 head. The authored
  // instrument remains at its exact metric scale; only the case is resized.
  for (const child of result.children) if (child instanceof T.Mesh) child.geometry.scale(.5, .8, .55);
  return result;
}

/** Replace only the near head. The returned clone needs the world's material registration.
 * Clones share their source resources, so detaching the old head must never dispose them.
 */
export function replaceLostCurrentMeterDetail(prop: T.Group, instrument: T.Group): T.Group {
  const detail = prop.getObjectByName('oss_pc1_detail');
  if (!(detail instanceof T.LOD) || detail.levels.length !== 2 || detail.levels[0].distance !== 0 || detail.levels[1].distance !== 4) {
    throw new Error('Lost current meter is missing its authored detail levels');
  }
  const previous = detail.levels[0].object;
  const previousRotor = previous.getObjectByName('meter_propeller');
  if (!previousRotor) throw new Error('Lost current meter is missing its near propeller pivot');
  // Validate and prepare before changing the live LOD. Failed loads leave the placeholder intact.
  const head = clonedMeterHead(instrument, 'oss_pc1_instrument');
  head.getObjectByName('meter_propeller')!.quaternion.copy(previousRotor.quaternion);
  head.visible = previous.visible;
  const hysteresis = detail.levels[0].hysteresis;
  detail.removeLevel(0);
  detail.addLevel(head, 0, hysteresis);
  prop.userData.instrumentDetail = 'full';
  return head;
}

export function createFloodBoot(): T.Group {
  const b = builder('flood_boot');
  const rubber = surface('old_gumboot_rubber', 0x3d4538), sole = surface('gumboot_sole', 0x252a23), mud = surface('dried_flood_mud', 0x9a8560);
  // Shaped ankle, tall hollow shaft and rounded toe. An abandoned flood souvenir.
  const profile = [[.055, .085], [.06, .12], [.058, .18], [.072, .30], [.079, .37], [.076, .385], [.064, .385], [.062, .36], [.049, .18], [.043, .12]];
  b.add(new T.LatheGeometry(profile.map(([x, y]) => new T.Vector2(x, y)), 32), rubber, [0, 0, -.05], [], [1, 1, .8]);
  b.add(new T.SphereGeometry(1, 28, 16), rubber, [0, .065, .021], [], [.07, .063, .15]);
  b.add(rounded(.142, .30, .026, .052), sole, [0, .02, .02], [Math.PI / 2, 0, 0]);
  for (let i = 0; i < 9; i++) b.add(rounded(.13, .008, .01, .003), mud, [0, .008, -.095 + i * .029], [Math.PI / 2, 0, 0]);
  b.add(new T.TorusGeometry(.075, .004, 8, 32), sole, [0, .377, -.05], [Math.PI / 2, 0, 0], [1, .8, 1]);
  // The plant growing out of it is the joke. Small curled reed blades, not a sign.
  const reed = surface('boot_reed', 0x84915b);
  for (let i = 0; i < 7; i++) {
    const angle = i * 2.4, x = Math.cos(angle), z = Math.sin(angle), h = .12 + (i % 3) * .035;
    const curve = new T.CatmullRomCurve3([new T.Vector3(0, .32, -.05), new T.Vector3(x * .026, .42, -.05 + z * .02), new T.Vector3(x * .075, .37 + h, -.05 + z * .075)]);
    b.add(new T.TubeGeometry(curve, 12, .0025, 5, false), reed);
  }
  b.root.userData.label = 'One gumboot. One very long walk back.'; return b.finish();
}

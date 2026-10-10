import { describe, expect, it } from 'vitest';
import * as T from 'three';
import { createRiverHabitat, wetMargin } from '../src/river-habitat';
import { controlFoamPose, controlJetWeight, waterSurfaceLevel } from '../src/scenery';
import { centre, halfWidth, terrainHeight, SITE } from '../src/site';
import { redGumSnagSite, snagPlacementIsClear } from '../src/river-snag-site';

describe('river habitat', () => {
  it('locates vegetation at the computed wet margin, clear of the gauge and transects', () => {
    const scene = new T.Scene();
    const layer = createRiverHabitat(scene, waterSurfaceLevel);
    expect(layer.stats.reedClumps).toBeGreaterThan(120);
    expect(layer.stats.reedClumps).toBeLessThanOrEqual(250);
    expect(layer.stats.drawCalls).toBe(8);
    // The seven three-span blades add 14 triangles per clump, at most 3,500.
    expect(layer.stats.triangles).toBeLessThan(17000);
    const matrix = new T.Matrix4();
    const p = new T.Vector3();
    for (let i = 0; i < layer.plants.count; i++) {
      layer.plants.getMatrixAt(i, matrix);
      p.setFromMatrixPosition(matrix);
      const water = waterSurfaceLevel(p.z, .456);
      const bed = terrainHeight(p.x, p.z);
      expect(Math.abs(p.x - centre(p.z))).toBeGreaterThan(halfWidth(p.z) - 1.5);
      expect(bed).toBeGreaterThan(water - .16);
      expect(bed).toBeLessThan(water + .20);
      expect(Math.abs(p.z - SITE.gauge.z)).toBeGreaterThan(4);
      expect(Math.abs(p.z - SITE['shallow-section'].z)).toBeGreaterThan(3);
      expect(Math.abs(p.z - SITE['deep-section'].z)).toBeGreaterThan(2.8);
    }
    expect(wetMargin(-58, -1, waterSurfaceLevel, .456)).not.toBeNull();
    expect(layer.stats.bendCobbles).toBeGreaterThan(30);
    for (let i = 0; i < layer.cobbles.count; i++) {
      layer.cobbles.getMatrixAt(i, matrix);
      p.setFromMatrixPosition(matrix);
      expect(p.z).toBeGreaterThan(-52);
      expect(p.z).toBeLessThan(-46);
      expect(Math.abs(p.x - centre(p.z))).toBeLessThan(halfWidth(p.z) - .5);
      expect(Math.abs(p.z - SITE['shallow-section'].z)).toBeGreaterThan(5);
    }
    layer.dispose();
    expect(scene.children).toHaveLength(0);
  });

  it('uses tapered hanging blade tips and smooth normals within the existing single plant draw',()=>{
    const layer=createRiverHabitat(new T.Scene(),waterSurfaceLevel);
    const {position,normal}=layer.plants.geometry.attributes;
    expect(position.count/3).toBe(35);
    expect(layer.stats.drawCalls).toBe(8);
    const tips:number[]=[];
    for(let blade=0;blade<7;blade++){
      const start=blade*15,tip=start+14,shoulder=start+12;
      expect(position.getY(start)).toBe(0);
      expect(position.getY(tip)).toBeLessThan(position.getY(shoulder));
      expect(Math.hypot(position.getX(tip),position.getZ(tip))).toBeGreaterThan(.21);
      tips.push(position.getY(tip));
    }
    expect(Math.max(...tips)-Math.min(...tips)).toBeGreaterThan(.15);
    for(let i=0;i<position.count;i++){
      expect(position.getY(i)).toBeGreaterThanOrEqual(0);
      expect(position.getY(i)).toBeLessThan(.95);
      expect(Math.hypot(normal.getX(i),normal.getY(i),normal.getZ(i))).toBeCloseTo(1,6);
    }
    layer.dispose();
  });

  it('adds subdued deep-run substrate on wet banks without changing either measurement reach', () => {
    const scene = new T.Scene();
    const stage = .456;
    const bedBefore = [SITE['deep-section'], SITE['shallow-section'], SITE.gauge, SITE.control]
      .map(p => terrainHeight(p.x, p.z));
    const layer = createRiverHabitat(scene, waterSurfaceLevel);
    expect(layer.stats.poolSiltLenses).toBe(24);
    expect(layer.stats.poolCobbles).toBe(64);
    expect(layer.stats.drawCalls).toBe(8);
    expect(layer.poolSilt.geometry.attributes.position.count / 3).toBe(24 * 36);
    expect(layer.poolSilt.material).toBeInstanceOf(T.MeshStandardMaterial);
    const matrix = new T.Matrix4(), p = new T.Vector3();
    for (const site of layer.poolSiltSites) {
      const depth = waterSurfaceLevel(site.z, stage) - terrainHeight(site.x, site.z);
      expect(depth).toBeGreaterThan(.05);
      expect(depth).toBeLessThan(.53);
      expect(Math.abs(site.x - centre(site.z))).toBeGreaterThan(halfWidth(site.z));
      expect(Math.abs(site.z - SITE['deep-section'].z)).toBeGreaterThan(1.49);
      expect(Math.abs(site.z - SITE.gauge.z)).toBeGreaterThan(2.39);
    }
    for (let i = 0; i < layer.poolCobbles.count; i++) {
      layer.poolCobbles.getMatrixAt(i, matrix); p.setFromMatrixPosition(matrix);
      const depth = waterSurfaceLevel(p.z, stage) - terrainHeight(p.x, p.z);
      expect(depth).toBeGreaterThan(.05);
      expect(depth).toBeLessThan(.65);
      expect(Math.abs(p.x - centre(p.z))).toBeGreaterThan(halfWidth(p.z));
      expect(Math.abs(p.z - SITE['deep-section'].z)).toBeGreaterThan(1.49);
      expect(Math.abs(p.z - SITE.gauge.z)).toBeGreaterThan(2.39);
    }
    expect([SITE['deep-section'], SITE['shallow-section'], SITE.gauge, SITE.control]
      .map(p => terrainHeight(p.x, p.z))).toEqual(bedBefore);
    layer.dispose();
    expect(scene.children).toHaveLength(0);
  });

  it('keeps submerged plant pockets below water and off the shallow gauging line', () => {
    const scene = new T.Scene();
    const layer = createRiverHabitat(scene, waterSurfaceLevel);
    expect(layer.stats.submergedClumps).toBe(48);
    expect(layer.submerged.geometry.attributes.position.count / 3).toBe(36);
    const matrix = new T.Matrix4(), position = new T.Vector3(), scale = new T.Vector3();
    const rotation = new T.Quaternion();
    for (let i = 0; i < layer.submerged.count; i++) {
      layer.submerged.getMatrixAt(i, matrix);
      matrix.decompose(position, rotation, scale);
      const depth = waterSurfaceLevel(position.z, .456) - terrainHeight(position.x, position.z);
      expect(depth).toBeGreaterThan(.13);
      expect(depth).toBeLessThan(.76);
      expect(position.y).toBeCloseTo(terrainHeight(position.x, position.z) + .015, 5);
      expect(Math.abs(position.z - SITE['shallow-section'].z)).toBeGreaterThan(4.39);
      expect(Math.abs(position.x - centre(position.z))).toBeLessThan(halfWidth(position.z));
      // The 50 mm scenario fall still leaves the blade tips under water.
      expect(scale.y * .84).toBeLessThan(waterSurfaceLevel(position.z, .406) - terrainHeight(position.x, position.z));
    }
    layer.dispose();
    expect(scene.children).toHaveLength(0);
  });

  it('tracks actual stage for visual surface detail without moving the bed', () => {
    const scene = new T.Scene();
    const layer = createRiverHabitat(scene, waterSurfaceLevel);
    expect(layer.stats.currentSeams).toBeGreaterThan(65);
    expect(layer.stats.driftingLeaves).toBe(64);
    layer.update(2.5, .456, false);
    const first = layer.seams.geometry.attributes.position;
    const colour = layer.seams.geometry.attributes.color;
    const before = Array.from({ length: first.count }, (_, i) => first.getY(i));
    layer.update(2.5, .406, false);
    let moved = 0;
    for (let i = 0; i < first.count; i++) {
      const z = first.getZ(i);
      expect(first.getY(i)).toBeCloseTo(waterSurfaceLevel(z, .406) + .014, 6);
      const wetDepth = waterSurfaceLevel(z, .406) - terrainHeight(first.getX(i), z);
      if (wetDepth <= .002) expect(colour.getW(i)).toBe(0);
      if (Math.abs(first.getY(i) - before[i]) > .035) moved++;
    }
    expect(moved).toBeGreaterThan(100);
    const fixedMatrices = layer.leaves.instanceMatrix.array.slice();
    const fixedColours = layer.leaves.instanceColor!.array.slice();
    let wet = 0;
    for (let i = 0; i < layer.leaves.count; i++) {
      const p = layer.drift.sample(i);
      if (p.alpha < .01) continue;
      expect(p.y).toBeCloseTo(waterSurfaceLevel(p.z, .406) + .018, 2);
      wet++;
    }
    expect(wet).toBeGreaterThan(20);
    expect(layer.leaves.geometry.attributes.position.count / 3).toBe(6);
    expect(layer.leaves.instanceMatrix.array).toEqual(fixedMatrices);
    expect(layer.leaves.instanceColor!.array).toEqual(fixedColours);
    layer.dispose();
  });

  it('keeps feathered flow patches wet and away from the shallow transect', () => {
    const scene = new T.Scene();
    const layer = createRiverHabitat(scene, waterSurfaceLevel);
    expect(layer.stats.flowLenses).toBe(3);
    expect(layer.flowLenses.geometry.index?.count).toBe(3 * 12 * 4 * 6);
    const positions = layer.flowLenses.geometry.attributes.position;
    const colours = layer.flowLenses.geometry.attributes.color;
    const initialY = positions.getY(20);
    let feathered = 0;
    for (let i = 0; i < positions.count; i++) {
      expect(Math.abs(positions.getZ(i) - SITE['shallow-section'].z)).toBeGreaterThan(4.99);
      if (colours.getW(i) > .01 && colours.getW(i) < .46) feathered++;
    }
    expect(feathered).toBeGreaterThan(40);
    layer.update(0, .456, false);
    layer.update(.1, .406, false);
    expect(positions.getY(20)).toBeLessThan(initialY - .049);
    for (let i = 0; i < positions.count; i++) {
      const x = positions.getX(i), z = positions.getZ(i);
      expect(positions.getY(i)).toBeCloseTo(waterSurfaceLevel(z, .406) + .018, 5);
      if (terrainHeight(x, z) >= waterSurfaceLevel(z, .406) - .005) expect(colours.getW(i)).toBe(0);
    }
    layer.dispose();
    expect(scene.children).toHaveLength(0);
  });

  it('shows downstream-running tongues through the wet notch and broken water below it', () => {
    const scene = new T.Scene();
    const layer = createRiverHabitat(scene, waterSurfaceLevel);
    expect(layer.stats.controlTongues).toBe(33);
    expect(layer.stats.brokenWater).toBe(34);
    const position = layer.seams.geometry.attributes.position;
    const colour = layer.seams.geometry.attributes.color;
    let aligned = 0, wetAtNotch = 0;
    for (let i = 0; i < position.count; i += 6) {
      const z = position.getZ(i);
      if (z < 10.9 || z > 13.1) continue;
      const xs = Array.from({ length: 6 }, (_, j) => position.getX(i + j));
      const zs = Array.from({ length: 6 }, (_, j) => position.getZ(i + j));
      if (Math.max(...zs) - Math.min(...zs) > (Math.max(...xs) - Math.min(...xs)) * 2) aligned++;
      if (colour.getW(i) > .5) wetAtNotch++;
    }
    expect(aligned).toBeGreaterThan(25);
    expect(wetAtNotch).toBeGreaterThan(15);
    const bed = terrainHeight(centre(12), 12);
    const initialOpacity = Array.from({ length: colour.count }, (_, i) => colour.getW(i)).reduce((a, b) => a + b, 0);
    layer.update(0, .406, false);
    const loweredOpacity = Array.from({ length: colour.count }, (_, i) => colour.getW(i)).reduce((a, b) => a + b, 0);
    expect(loweredOpacity).toBeLessThan(initialOpacity - 5);
    expect(terrainHeight(centre(12), 12)).toBe(bed);
    layer.dispose();
  });

  it('keeps moving foam on the actual falling water surface and hides it on dry rock', () => {
    const fleck = { fraction: 0, z: 12.1, speed: .65, w: .03, l: .1 };
    const high = controlFoamPose(fleck, 0, .456, false);
    const low = controlFoamPose(fleck, 0, .406, false);
    expect(high.y).toBeCloseTo(waterSurfaceLevel(high.z, .456) + .018, 6);
    expect(low.y).toBeCloseTo(waterSurfaceLevel(low.z, .406) + .018, 6);
    expect(low.y).toBeLessThan(high.y - .04);
    expect(high.wet).toBe(true);
    expect(low.wet).toBe(false);
    const moved = controlFoamPose(fleck, .4, .456, false);
    expect(moved.z).toBeGreaterThan(high.z + .2);
    expect(controlFoamPose(fleck, .4, .456, true).z).toBe(high.z);
  });

  it('confines the optical fast-current cue to wet water through the notch', () => {
    const z = 12.1, x = centre(z);
    const depth = waterSurfaceLevel(z, .456) - terrainHeight(x, z);
    const centreWeight = controlJetWeight(x, z, depth);
    expect(centreWeight).toBeGreaterThan(.3);
    expect(controlJetWeight(x + 3, z, depth)).toBeLessThan(centreWeight * .02);
    expect(controlJetWeight(x, SITE['deep-section'].z, 1)).toBe(0);
    expect(controlJetWeight(x, z, 0)).toBe(0);
  });

  it('adds one textured bank-rooted red gum and a quiet stage-following eddy away from the transects', () => {
    const scene = new T.Scene();
    const understorey = new T.Group();
    const log = new T.Group(); log.name = 'eucalypt_log';
    const wood = new T.Mesh(new T.CylinderGeometry(.15, .12, 2, 8));
    wood.rotation.z = Math.PI / 2; log.add(wood); understorey.add(log);
    const tree = new T.Group();
    const bark = new T.MeshStandardMaterial({ color: '#746a59' }); bark.name = 'gum bark';
    tree.add(new T.Mesh(new T.BoxGeometry(1, 1, 1), bark));
    const layer = createRiverHabitat(scene, waterSurfaceLevel);
    layer.addSnag(understorey, tree);
    layer.addSnag(understorey, tree);
    const site = redGumSnagSite();
    expect(snagPlacementIsClear()).toBe(true);
    expect(Math.abs(site.z - SITE['deep-section'].z)).toBeGreaterThan(10);
    expect(layer.stats).toMatchObject({ drawCalls: 11, snagLogs: 1, shallowEdgeLimbs: 1, eddyArcs: 2 });
    expect(layer.stats.triangles).toBeLessThan(17000);
    const snag = scene.getObjectByName('Partly submerged red-gum snag') as T.Mesh;
    const shallowLimb = scene.getObjectByName('Partly submerged shallow-edge river gum limb') as T.Mesh;
    const eddy = scene.getObjectByName('Quiet lee eddy beside submerged red gum') as T.Mesh;
    expect(snag.position.x).toBeCloseTo(site.logX, 5);
    expect(snag.geometry.getAttribute('uv')).toBeDefined();
    expect(shallowLimb.geometry).toBe(snag.geometry);
    expect(shallowLimb.material).toBe(snag.material);
    expect(shallowLimb.position.z).toBeCloseTo(SITE['shallow-section'].z - 7.8, 8);
    expect(Math.abs(shallowLimb.position.z - SITE['shallow-section'].z)).toBeGreaterThan(7);
    expect(shallowLimb.position.x - (centre(shallowLimb.position.z) - halfWidth(shallowLimb.position.z)))
      .toBeCloseTo(.82, 8);
    expect(terrainHeight(shallowLimb.position.x, shallowLimb.position.z))
      .toBeLessThan(waterSurfaceLevel(shallowLimb.position.z, .456));
    expect(eddy).toBeDefined();
    layer.update(0, .456, false);
    layer.update(.1, .406, false);
    const position = eddy.geometry.attributes.position;
    for (let i = 0; i < position.count; i++)
      expect(position.getY(i)).toBeCloseTo(waterSurfaceLevel(position.getZ(i), .406) + .018, 5);
    layer.dispose();
    expect(scene.children).toHaveLength(0);
  });

  it('circulates seven leaves in the snag lee while the main channel keeps drifting', () => {
    const scene = new T.Scene();
    const layer = createRiverHabitat(scene, waterSurfaceLevel);
    const understorey = new T.Group();
    const log = new T.Mesh(new T.BoxGeometry(2, .25, .25)); log.name = 'eucalypt_log'; understorey.add(log);
    const tree = new T.Group();
    const bark = new T.MeshStandardMaterial(); bark.name = 'bark';
    tree.add(new T.Mesh(new T.BoxGeometry(), bark));
    layer.addSnag(understorey, tree);
    layer.update(0, .456, false);
    const site = redGumSnagSite();
    const fixedMatrices = layer.leaves.instanceMatrix.array.slice();
    const leeZ: number[] = [layer.drift.sample(0).z];
    const mainStart = layer.drift.sample(10);
    for (let step = 1; step <= 120; step++) {
      layer.update(step * .1, .456, false);
      const lee = layer.drift.sample(0);
      expect(Math.abs(lee.x - site.eddyX)).toBeLessThan(.4);
      expect(Math.abs(lee.z - site.eddyZ)).toBeLessThan(.5);
      leeZ.push(lee.z);
    }
    const deltas = leeZ.slice(1).map((z, i) => z - leeZ[i]);
    expect(deltas.some(delta => delta > .001)).toBe(true);
    expect(deltas.some(delta => delta < -.001)).toBe(true);
    const visibleLeeLeaves = Array.from({ length: 7 }, (_, i) => layer.drift.sample(i).alpha)
      .filter(alpha => alpha > .3).length;
    expect(visibleLeeLeaves).toBeGreaterThanOrEqual(4);
    const mainEnd = layer.drift.sample(10);
    expect(mainEnd.z).not.toBeCloseTo(mainStart.z,2);
    expect(layer.leaves.instanceMatrix.array).toEqual(fixedMatrices);
    layer.update(12.1, .456, true);
    const frozen = layer.drift.sample(0);
    layer.update(15.1, .456, true);
    expect(layer.drift.sample(0)).toEqual(frozen);
    layer.update(15.2, .456, false);
    expect(Math.hypot(layer.drift.sample(0).x - frozen.x, layer.drift.sample(0).z - frozen.z)).toBeLessThan(.05);
    layer.dispose();
  });
});

import { describe, expect, it } from 'vitest';
import {
  GAUGING_REACHES, INITIAL_SECTION_STAGE, channelBedElevation, channelBedAt,
  sectionWeight, sectionWeights,
} from '../src/section-geometry';
import {
  SITE, START, SURVEY_MARKS, centre, halfWidth, westBank, eastBank,
  terrainHeight, walkable, findPath, nearestSite, beyondWorkingSite, PATH,
} from '../src/site';
import { createInitialVisitState, currentWaterStageMm } from '../src/domain/state';
import { currentSectionDepthMetres } from '../src/visit';

describe('separated gauging reaches', () => {
  it('places the ADCP reach first upstream of the control and the shallow reach well beyond it', () => {
    const shallow = SITE['shallow-section'], deep = SITE['deep-section'];
    expect(shallow.z).toBeLessThan(deep.z);
    expect(deep.z).toBeLessThan(SITE.control.z);
    expect(Math.abs(shallow.z - deep.z)).toBeCloseTo(48.9,9);
    expect(deep.z).toBe(-9.1);
    expect(deep.z).toBeGreaterThan(-27); // Downstream of the existing broad bend.
    expect(SITE.gauge.z-deep.z).toBeCloseTo(8,9);
    expect(Math.hypot(deep.x-SITE.gauge.x,deep.z-SITE.gauge.z)).toBeGreaterThanOrEqual(5);
    expect(Math.hypot(deep.x-SITE.gauge.x,deep.z-SITE.gauge.z)).toBeLessThanOrEqual(10);
    const controlDistance=Math.hypot(shallow.x-SITE.control.x,shallow.z-SITE.control.z);
    expect(controlDistance).toBeGreaterThan(69);
    expect(controlDistance).toBeLessThan(73);
    expect(halfWidth(shallow.z) * 2).toBe(13);
    expect(halfWidth(deep.z) * 2).toBeCloseTo(8.2, 9);
    expect(INITIAL_SECTION_STAGE - terrainHeight(centre(shallow.z), shallow.z)).toBeCloseTo(.350, 9);
    expect(INITIAL_SECTION_STAGE - terrainHeight(centre(deep.z), deep.z)).toBeCloseTo(1.400, 9);
  });

  it('keeps both inspection points on a dry, reachable bank', () => {
    for (const id of ['shallow-section', 'deep-section'] as const) {
      const point = SITE[id], path = findPath(START, point, false);
      expect(walkable(point.x, point.z, false)).toBe(true);
      expect(terrainHeight(point.x, point.z)).toBeGreaterThan(INITIAL_SECTION_STAGE + .3);
      expect(path.length).toBeGreaterThan(0);
      expect(path.every(p => walkable(p.x, p.z, false) && !beyondWorkingSite(p.x, p.z))).toBe(true);
      const end = path.at(-1)!;
      expect(nearestSite(end.x, end.z)?.id).toBe(id);
      expect(Math.hypot(end.x - point.x, end.z - point.z)).toBeLessThan(point.radius);
    }
    expect(findPath(SITE['deep-section'], SITE['shallow-section'], false).length).toBeGreaterThan(10);
  });

  it('keeps the measurement corridor even and submerged without hidden deep pockets', () => {
    for (const [section, expectedDepth] of [['shallow', .350], ['deep', 1.400]] as const) {
      const { z, bedElevation } = GAUGING_REACHES[section];
      // Test the whole transect at 10 cm spacing, not just its centre datum.
      for (let x = westBank(z); x <= eastBank(z); x += .1) {
        const height = terrainHeight(x, z);
        expect(height).toBeGreaterThanOrEqual(bedElevation - 1e-9);
        expect(INITIAL_SECTION_STAGE - height).toBeLessThanOrEqual(expectedDepth + 1e-9);
      }
      const upstream = centre(z - 1.5), downstream = centre(z + 1.5);
      for (const dz of [-1.5, 0, 1.5]) {
        // Straight does not mean parallel to the world's Z axis.
        expect(centre(z + dz)).toBeCloseTo(upstream + (downstream - upstream) * (dz + 1.5) / 3, 9);
        expect(channelBedElevation(z + dz)).toBeCloseTo(bedElevation, 9);
      }
      // Existing ADV animation samples 1.6 m from the west bank.
      expect(terrainHeight(westBank(z) + 1.6, z)).toBeCloseTo(bedElevation, 9);
      expect(walkable(centre(z), z, true)).toBe(false);
    }
  });

  it('joins beds and banks gradually and never overlays the two reach profiles', () => {
    let previousBed = channelBedElevation(-72), previousWidth = halfWidth(-72);
    for (let z = -71.95; z <= -2; z += .05) {
      const weights = sectionWeights(z), bed = channelBedElevation(z), width = halfWidth(z);
      expect(weights.shallow * weights.deep).toBe(0);
      expect(bed).toBeGreaterThanOrEqual(GAUGING_REACHES.deep.bedElevation - 1e-9);
      expect(bed).toBeLessThanOrEqual(GAUGING_REACHES.shallow.bedElevation + 1e-9);
      expect(Math.abs(bed - previousBed)).toBeLessThan(.013);
      expect(Math.abs(width - previousWidth)).toBeLessThan(.075);
      previousBed = bed; previousWidth = width;
    }
    for (const section of ['shallow', 'deep'] as const) {
      const reach = GAUGING_REACHES[section];
      for (const boundary of [reach.flatHalfLength, reach.transitionHalfLength]) {
        const z = reach.z + boundary, delta = .001;
        const left = (channelBedElevation(z) - channelBedElevation(z - delta)) / delta;
        const right = (channelBedElevation(z + delta) - channelBedElevation(z)) / delta;
        expect(Math.abs(left - right)).toBeLessThan(.001);
      }
      expect(sectionWeight(section, reach.z)).toBe(1);
    }
  });

  it('uses one broad turn rather than alternating bends between the two gauging reaches', () => {
    const delta = .02;
    const slopeAt = (z: number) => (centre(z + delta) - centre(z - delta)) / (2 * delta);
    const headingAt = (z: number) => Math.atan(slopeAt(z));
    const turnDegrees = (headingAt(-27) - headingAt(-55)) * 180 / Math.PI;
    expect(turnDegrees).toBeGreaterThan(40);
    expect(turnDegrees).toBeLessThan(50);
    let previousHeading = headingAt(-55);
    for (let z = -54.9; z <= -27; z += .1) {
      const heading = headingAt(z);
      expect(heading, `bend reverses near z=${z}`).toBeGreaterThanOrEqual(previousHeading - 1e-7);
      expect(heading - previousHeading).toBeLessThan(.01);
      const slope = slopeAt(z);
      const secondDerivative = (centre(z + delta) - 2 * centre(z) + centre(z - delta)) / delta ** 2;
      const curvature = Math.abs(secondDerivative) / (1 + slope ** 2) ** 1.5;
      expect(curvature, `bend radius below 20m near z=${z}`).toBeLessThanOrEqual(1 / 20);
      previousHeading = heading;
    }
    const bendZ=-41,mid=centre(bendZ),offset=halfWidth(bendZ)*.7;
    expect(channelBedAt(mid+offset,bendZ)-channelBedAt(mid-offset,bendZ)).toBeGreaterThan(.6);
  });

  it('provides a long straight deep approach to the rock bar with gradual shoaling', () => {
    const start = -27, end = -7;
    const slope = (centre(-10) - centre(start)) / (-10 - start);
    const length = (end - start) * Math.sqrt(1 + slope ** 2);
    expect(length).toBeGreaterThan(20);
    expect(length).toBeLessThan(30);
    for (let z = start; z <= end; z += .25) {
      expect(centre(z)).toBeCloseTo(centre(start) + slope * (z - start), 9);
      expect(channelBedElevation(z)).toBeCloseTo(GAUGING_REACHES.deep.bedElevation, 9);
    }
    let previousBed = channelBedElevation(-7);
    for (let z = -6.9; z <= 7; z += .1) {
      const bed = channelBedElevation(z);
      expect(bed).toBeGreaterThanOrEqual(previousBed - 1e-9);
      expect(bed - previousBed).toBeLessThan(.015);
      previousBed = bed;
    }
  });

  it('preserves the established gauge and rock bar bank geometry', () => {
    for(let z=-3.4;z<=1.2;z+=.1){
      expect(centre(z)).toBeCloseTo(4+1.7*Math.sin(z*.075),9);
      expect(halfWidth(z)).toBeCloseTo(4+.3*Math.sin(z*.23),9);
    }
    for (let z = 9.5; z <= 14.5; z += .1) {
      expect(centre(z)).toBeCloseTo(4 + 1.7 * Math.sin(z * .075), 9);
      expect(halfWidth(z)).toBeCloseTo(4 + .3 * Math.sin(z * .23), 9);
    }
  });

  it('moves the ADCP approach without reshaping the accepted bed, banks or inside-bend bar',()=>{
    // Recorded from the accepted landscape before moving only the sampling point.
    const baseline=[
      [-41,1.7721717590016919,5.366636183508612,-.4845754081776245,.4968508302536118],
      [-32,.5208600609657701,4.316430422191739,-.8706978779458572,-.6491287317183226],
      [-30,.6428154217841442,4.155144407544144,-.9239187532115146,-.8820168840437251],
      [-27,.9501197561486348,4.1,-.944,-.944],
      [-9.1,2.9611324285820646,4.1,-.944,-.944],
      [-5,3.396697574202314,3.889112386544038,-.9149737609329447,-.9149737609329447],
      [-3.4,3.5711828053215573,3.788590048368946,-.8578745655976676,-.8578745655976676],
      [-1.1,3.8599090419601336,3.9249071263472293,-.7432488017492712,-.7432488017492712],
      [12,5.331655746366722,4.111719711827517,-.42,-.42],
    ];
    for(const [z,x,width,westBed,eastBed]of baseline){
      expect(centre(z)).toBeCloseTo(x,12);expect(halfWidth(z)).toBeCloseTo(width,12);
      expect(channelBedAt(x-width*.7,z)).toBeCloseTo(westBed,12);
      expect(channelBedAt(x+width*.7,z)).toBeCloseTo(eastBed,12);
    }
    expect(sectionWeight('deep',SITE.gauge.z)).toBe(0);
    expect(sectionWeight('deep',SITE.control.z)).toBe(0);
  });

  it('draws the long upstream track along a walkable bank instead of across new bends', () => {
    for(let i=1;i<PATH.length;i++){
      const a=PATH[i-1],b=PATH[i];
      // Equipment approaches end at the cabinet centre, whose footprint is blocked.
      // The relocated benchmark route is not part of this bank-track check.
      if(a===SITE.shelter||b===SITE.shelter||a===SITE.benchmark||b===SITE.benchmark)continue;
      if(a.z>-2||b.z>-2||a.x<-20||b.x<-20)continue;
      for(let sample=0;sample<=10;sample++){
        const f=sample/10,x=a.x+(b.x-a.x)*f,z=a.z+(b.z-a.z)*f;
        expect(walkable(x,z,false)).toBe(true);
        expect(beyondWorkingSite(x,z)).toBe(false);
      }
    }
  });

  it('reports the same current depths as the rendered bed without changing stage or gauge datum', () => {
    const state = createInitialVisitState({ runId: 'geometry-fixture' });
    expect(currentWaterStageMm(state)).toBe(456);
    for (const section of ['shallow', 'deep'] as const) {
      const z = GAUGING_REACHES[section].z;
      expect(currentSectionDepthMetres(state, section)).toBeCloseTo(.456 - terrainHeight(centre(z), z), 9);
    }
    expect(terrainHeight(westBank(SITE.gauge.z) + .22, SITE.gauge.z)).toBeLessThan(.406);
    expect(westBank(SITE.gauge.z)).toBeCloseTo((4+1.7*Math.sin(-1.1*.075))-(4+.3*Math.sin(-1.1*.23)),9);
    expect(terrainHeight(SITE.benchmark.x, SITE.benchmark.z)).toBeCloseTo(1.472, 9);
    expect(SURVEY_MARKS.benchmark.contactElevation).toBe(1.382);
    expect(terrainHeight(SITE['benchmark-2'].x, SITE['benchmark-2'].z) + .01).toBeCloseTo(2.5, 9);
  });
});

import type { GaugingSectionId } from './domain/types';

/** Authored reaches, in metres. Depths are scenario fixtures, not wading limits. */
export const GAUGING_REACHES = {
  shallow: {
    z: -58,
    bedElevation: .106,
    halfWidth: 6.5,
    flatHalfLength: 1.8,
    transitionHalfLength: 10,
  },
  deep: {
    z: -9.1,
    bedElevation: -.944,
    halfWidth: 4.1,
    flatHalfLength: 1.8,
    transitionHalfLength: 7,
  },
} as const;

export const INITIAL_SECTION_STAGE = .456;
export const SECTION_APPROACH_SETBACK = 1.25;
const clamp = (value: number) => Math.max(0, Math.min(1, value));
const smooth = (value: number) => { const t = clamp(value); return t * t * (3 - 2 * t); };
const legacyCentre = (z: number) => 4 + 1.7 * Math.sin(z * .075);
const legacyHalfWidth = (z: number) => 4 + .3 * Math.sin(z * .23);

// One broad change of heading joins the shallow upstream run to the deep
// approach to the control. Integrating a smooth heading avoids anchor kinks
// and the repeated short S-bends of the previous terrain.
const BEND_START = -55, BEND_END = -27;
const UPSTREAM_SLOPE = -.8;
const DOWNSTREAM_SLOPE = (legacyCentre(12) - legacyCentre(-1.1)) / 13.1;
const downstreamCentre = (z: number) => legacyCentre(-1.1) + (z + 1.1) * DOWNSTREAM_SLOPE;
function reachCentre(z: number): number {
  const length = BEND_END - BEND_START;
  const startX = downstreamCentre(BEND_END) - length * (UPSTREAM_SLOPE + DOWNSTREAM_SLOPE) / 2;
  if (z <= BEND_START) return startX + (z - BEND_START) * UPSTREAM_SLOPE;
  if (z >= BEND_END) return downstreamCentre(z);
  const t = (z - BEND_START) / length;
  // Integral of 3t^2 - 2t^3: position, tangent and curvature all join smoothly.
  return startX + length * (UPSTREAM_SLOPE * t + (DOWNSTREAM_SLOPE - UPSTREAM_SLOPE) * (t ** 3 - .5 * t ** 4));
}
const POINT_BARS = [
  { z: -41, length: 13, side: 1, height: .92 },
] as const;

/** Keep the existing gauge face, bank approach and control sill coordinates. */
function fixedSiteWeight(z: number): number {
  const gauge = 1 - smooth((Math.abs(z + 1.1) - 2.3) / 3.5);
  const control = 1 - smooth((Math.abs(z - 12) - 2.5) / 3.3);
  return Math.max(gauge, control);
}
function naturalCentre(z: number): number {
  const value = reachCentre(z);
  return value + fixedSiteWeight(z) * (legacyCentre(z) - value);
}
function naturalHalfWidth(z: number): number {
  const value = 6.5 + (4.1 - 6.5) * smooth((z + 54) / 27);
  return value + fixedSiteWeight(z) * (legacyHalfWidth(z) - value);
}
function naturalBed(z: number): number {
  const deepening = .106 + (-.944 - .106) * smooth((z + 54) / 27);
  // The pool continues for 20 m beyond the bend, then gradually shoals
  // towards the rock bar. No extra pools or humps between the sections.
  return deepening + .524 * smooth((z + 7) / 14);
}

/** Flat measurement reaches join the natural bed with a continuous slope. */
function reachWeight(section: GaugingSectionId, z: number, centreZ: number): number {
  const reach = GAUGING_REACHES[section];
  const distance = Math.abs(z - centreZ);
  return 1 - smooth((distance - reach.flatHalfLength) / (reach.transitionHalfLength - reach.flatHalfLength));
}

/** The selected transect may move within the existing pool without reshaping it. */
export function sectionWeight(section: GaugingSectionId, z: number): number {
  const weight=reachWeight(section,z,GAUGING_REACHES[section].z);
  return section==='deep'?weight*(1-fixedSiteWeight(z)):weight;
}

export function sectionWeights(z: number): { shallow: number; deep: number } {
  return { shallow: sectionWeight('shallow', z), deep: sectionWeight('deep', z) };
}

// Preserve the accepted 23 September bed/banks and inside-bend bar exactly.
// These are landscape shaping anchors, not the player's sampling positions.
function terrainProfileWeights(z:number) {
  return {shallow:reachWeight('shallow',z,-58),deep:reachWeight('deep',z,-25)};
}

/** Straight sampling runs joined by a single broad bend. */
export function channelCentre(z: number): number {
  return naturalCentre(z);
}

export function channelHalfWidth(z: number): number {
  const natural = naturalHalfWidth(z);
  const weights = terrainProfileWeights(z);
  return natural
    + weights.shallow * (GAUGING_REACHES.shallow.halfWidth - natural)
    + weights.deep * (GAUGING_REACHES.deep.halfWidth - natural);
}

export function channelBedElevation(z: number): number {
  const weights = terrainProfileWeights(z), background = naturalBed(z);
  return background
    + weights.shallow * (GAUGING_REACHES.shallow.bedElevation - background)
    + weights.deep * (GAUGING_REACHES.deep.bedElevation - background);
}

/** The side sign is in world X: -1 west, +1 east, not hydrological left/right. */
export function channelPointBar(z: number): { side: -1 | 1; weight: number; height: number } | null {
  const weights = terrainProfileWeights(z);
  const freedom = (1 - weights.shallow - weights.deep) * (1 - fixedSiteWeight(z));
  if (freedom <= 0) return null;
  for (const bar of POINT_BARS) {
    const weight = (1 - smooth(Math.abs(z - bar.z) / bar.length)) * freedom;
    if (weight > 0) return { side: bar.side, weight, height: bar.height };
  }
  return null;
}

/** Inner-bend gravel bars create asymmetric sections outside measurement runs. */
export function channelBedAt(x: number, z: number): number {
  const bed = channelBedElevation(z), bar = channelPointBar(z);
  if (!bar) return bed;
  const across = (x - channelCentre(z)) / channelHalfWidth(z);
  if (Math.abs(across) > 1.3) return bed;
  const inner = across * bar.side;
  const shelf = smooth((inner - .08) / .70) * (1 - smooth((inner - 1.04) / .25));
  const outerScour = Math.exp(-(((inner + .50) / .32) ** 2)) * .14;
  return bed + (bar.height * shelf - outerScour) * bar.weight;
}

/** Nominal bank envelope. Actual wet edges follow terrainHeight and water stage. */
export function channelCrossSection(z: number) {
  const centre = channelCentre(z), halfWidth = channelHalfWidth(z);
  return { centre, halfWidth, westBank: centre - halfWidth, eastBank: centre + halfWidth,
    bedElevation: channelBedElevation(z), pointBar: channelPointBar(z) };
}

/** The interaction lives on the dry bank, separate from the sampling transect. */
export function sectionApproach(section: GaugingSectionId): { x: number; z: number } {
  const z = GAUGING_REACHES[section].z;
  return { x: channelCentre(z) - channelHalfWidth(z) - SECTION_APPROACH_SETBACK, z };
}

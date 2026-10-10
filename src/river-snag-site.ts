import { centre, halfWidth, SITE, terrainHeight } from './site';

/** One fixed, fictional red-gum snag. It does not alter the channel bed or stage. */
export function redGumSnagSite() {
  const z = 4.7;
  const bankX = centre(z) + halfWidth(z) + .8;
  const eddyZ = z + .95;
  const eddyX = bankX - 2.25;
  const refugeFraction = (eddyX - centre(eddyZ)) / halfWidth(eddyZ);
  return {
    z, bankX, logX: bankX - 1.75, eddyX, eddyZ,
    refuge: { z: eddyZ - .35, fraction: refugeFraction },
  };
}

/** Keep a clear line at both gauging sections and within the existing wet bed. */
export function snagPlacementIsClear() {
  const snag = redGumSnagSite();
  return Math.abs(snag.z - SITE['deep-section'].z) > 10 &&
    Math.abs(snag.z - SITE['shallow-section'].z) > 10 &&
    terrainHeight(snag.eddyX, snag.eddyZ) < .05;
}

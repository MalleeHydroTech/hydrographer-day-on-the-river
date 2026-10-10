import { centre, halfWidth, terrainHeight } from './site';

export interface FishPoint { x: number; z: number }
export interface FishStimulus extends FishPoint { from?: number; until: number }
export interface FishMotion {
  z: number;
  fraction: number;
  targetZ: number;
  targetFraction: number;
  nextCruiseAt: number;
  fleeUntil: number;
  startledUntil: number;
  heading: number;
  speed: number;
  /** Optional sheltered place. Only the cod beside the red gum has one. */
  refuge?: { z: number; fraction: number };
}

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const POOL_UPSTREAM = -38;
const POOL_DOWNSTREAM = 6;

export function fishPosition(motion: FishMotion): FishPoint {
  return { x: centre(motion.z) + motion.fraction * halfWidth(motion.z), z: motion.z };
}

export function initialFishMotion(z: number, fraction: number, wanderAt = 5,
  refuge?: FishMotion['refuge']): FishMotion {
  return { z, fraction, targetZ: z, targetFraction: fraction,
    nextCruiseAt: wanderAt, fleeUntil: -Infinity, startledUntil: -Infinity,
    heading: Math.PI, speed: 0, refuge };
}

/** Authored fish movement, kept within the deeper pool and channel envelope. */
export function stepFishMotion(
  motion: FishMotion, dt: number, time: number, player: FishPoint,
  disturbance: FishStimulus | null, reduced: boolean, random: () => number,
): FishMotion {
  const previous = fishPosition(motion);
  const casting = disturbance && time >= (disturbance.from ?? -Infinity) && time <= disturbance.until &&
    Math.hypot(previous.x - disturbance.x, previous.z - disturbance.z) < 5.6;
  const nearPlayer = Math.hypot(previous.x - player.x, previous.z - player.z) < (motion.refuge ? 6.5 : 4.2);
  if ((casting || nearPlayer) && time >= motion.startledUntil) {
    const source = casting ? disturbance! : player;
    const shelter = motion.refuge;
    const shelterX = shelter ? centre(shelter.z) + shelter.fraction * halfWidth(shelter.z) : 0;
    if (shelter && Math.hypot(previous.x - shelterX, previous.z - shelter.z) < 9) {
      motion.targetZ = shelter.z;
      motion.targetFraction = shelter.fraction;
    } else {
      const direction = previous.z >= source.z ? 1 : -1;
      const escapeZ = clamp(motion.z + direction * (5.5 + random() * 2), POOL_UPSTREAM, POOL_DOWNSTREAM);
      motion.targetZ = Math.abs(escapeZ - motion.z) > 1.2
        ? escapeZ : clamp(motion.z - direction * 7, POOL_UPSTREAM, POOL_DOWNSTREAM);
      // Turn toward the channel centre, then favour the bank away from the disturbance.
      motion.targetFraction = clamp((previous.x < source.x ? -.35 : .35) + (random() - .5) * .12, -.48, .48);
    }
    motion.fleeUntil = time + 3.4;
    motion.startledUntil = time + 11;
    motion.nextCruiseAt = time + (motion.refuge ? 26 : 13);
  }
  const targetX = centre(motion.targetZ) + motion.targetFraction * halfWidth(motion.targetZ);
  const remaining = Math.hypot(targetX - previous.x, motion.targetZ - motion.z);
  if (remaining < .20 && time >= motion.nextCruiseAt) {
    for (let attempt = 0; attempt < 7; attempt++) {
      const candidateZ = clamp(motion.z + (random() - .5) * 17, POOL_UPSTREAM, POOL_DOWNSTREAM);
      const fraction = (random() - .5) * .86;
      const x = centre(candidateZ) + fraction * halfWidth(candidateZ);
      if (Math.abs(candidateZ - motion.z) < 3 || terrainHeight(x, candidateZ) > .08) continue;
      motion.targetZ = candidateZ;
      motion.targetFraction = fraction;
      break;
    }
    motion.nextCruiseAt = time + 15 + random() * 14;
  }
  const destinationX = centre(motion.targetZ) + motion.targetFraction * halfWidth(motion.targetZ);
  const distance = Math.hypot(destinationX - previous.x, motion.targetZ - motion.z);
  const pace = time < motion.fleeUntil ? 1.6 : .24;
  const amount = reduced ? 0 : Math.min(1, dt * pace / Math.max(.0001, distance));
  motion.z += (motion.targetZ - motion.z) * amount;
  motion.fraction += (motion.targetFraction - motion.fraction) * amount;
  const current = fishPosition(motion);
  motion.speed = dt > 0 ? Math.hypot(current.x - previous.x, current.z - previous.z) / dt : 0;
  if (motion.speed > .02) motion.heading = Math.atan2(current.x - previous.x, current.z - previous.z);
  return motion;
}

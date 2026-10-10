import type { GaugingMethodId, GaugingSectionId, LandmarkId, OptionalDiscoveryId } from "./types";

export const WORLD_ASSET_KEY = "river-world-expanded";
export const PLAYER_START = { x: 690, y: 620 } as const;
export const INITIAL_REVEAL_RADIUS = 230;

export interface VisibilityProfile {
  radiusX: number;
  radiusY: number;
  terrain: "forest" | "track" | "river" | "landmark";
}

export const LANDMARKS: Record<LandmarkId, { x: number; y: number }> = {
  vehicle: { x: 690, y: 620 },
  shelter: { x: 1343, y: 810 },
  benchmark: { x: 1088, y: 583 },
  "benchmark-2": { x: 1445, y: 940 },
  gauge: { x: 1848, y: 1251 },
  "shallow-section": { x: 1963, y: 574 },
  "deep-section": { x: 1904, y: 964 },
  control: { x: 1940, y: 1492 },
};

export const FISHING_NOOK = { x: 1830, y: 1310 } as const;

export const ENCOUNTER_ZONES = {
  snake: { x: 1500, y: 420 },
  "drop-bear": { x: 450, y: 1500 },
  yowie: { x: 3520, y: 1760 },
} as const;

export const OPTIONAL_DISCOVERIES: Record<OptionalDiscoveryId, { x: number; y: number }> = {
  "field-mug": { x: 3440, y: 700 },
  kookaburra: { x: FISHING_NOOK.x, y: FISHING_NOOK.y - 24 },
  "yowie-clue": { x: 3470, y: 1770 },
};

export const WALKABLE_OBSTACLES = [
  { x: 450, y: 540, width: 220, height: 150 },
  { x: 1270, y: 760, width: 150, height: 80 },
] as const;

const WESTERN_STATION_BANK_POINTS = [
  { y: 0, x: 2200 },
  { y: 230, x: 1950 },
  { y: 460, x: 2035 },
  { y: 690, x: 1985 },
  { y: 920, x: 1970 },
  { y: 1150, x: 1870 },
  { y: 1375, x: 1925 },
  { y: 1492, x: 1975 },
  { y: 1607, x: 2135 },
  { y: 1835, x: 2390 },
  { y: 2160, x: 2890 },
] as const;

const EASTERN_BANK_POINTS = [
  { y: 0, x: 2350 },
  { y: 230, x: 2320 },
  { y: 460, x: 2310 },
  { y: 690, x: 2350 },
  { y: 920, x: 2490 },
  { y: 1150, x: 2560 },
  { y: 1375, x: 2690 },
  { y: 1492, x: 2740 },
  { y: 1607, x: 2825 },
  { y: 1835, x: 3055 },
  { y: 2160, x: 3375 },
] as const;

export const DESIGNATED_CROSSING = { x: 1900, y: 1450, width: 1120, height: 145 } as const;

export const GAUGING_METHOD_BY_SECTION: Record<GaugingSectionId, GaugingMethodId> = {
  shallow: "adv",
  deep: "adcp",
};

export const GAUGING_SECTION_DETAILS: Record<GaugingSectionId, { title: string; methodLabel: string; stageMm: number; detail: string }> = {
  shallow: {
    title: "Wading section",
    methodLabel: "ADV",
    stageMm: 456,
    detail: "Straight calm reach; max depth 0.35 m; velocity 0.40 m/s; firm bed; access cleared.",
  },
  deep: {
    title: "Gauging section",
    methodLabel: "ADCP",
    stageMm: 456,
    detail: "Straight reach; max depth 1.4 m; stable bank; configuration and moving-bed checks.",
  },
};

export const WORLD_PROP_CONFIG = {
  vehicle: { asset: "prop-vehicle", anchor: { x: 574, y: 620 }, width: 190, height: 150, depth: 1 },
  shelter: { asset: "prop-shelter", anchor: { x: 1343, y: 838 }, width: 132, height: 210, depth: 1 },
  gauge: { asset: "prop-gauge-flat", anchor: { x: 1894, y: 1251 }, width: 42, height: 216, depth: 2 },
  control: { asset: "prop-debris", anchor: { x: 2450, y: 1540 }, width: 165, height: 125, depth: 2 },
  shallow: { asset: "prop-adv", anchor: LANDMARKS["shallow-section"], width: 76, height: 128, depth: 2 },
  deep: { asset: "prop-adcp", anchor: LANDMARKS["deep-section"], width: 155, height: 112, depth: 2 },
} as const;

export const WORLD_PROP_ANCHORS = {
  benchmark: LANDMARKS.benchmark,
  "benchmark-2": LANDMARKS["benchmark-2"],
} as const;

const OPEN_TRACK_SEGMENTS = [
  [PLAYER_START, LANDMARKS.benchmark],
  [LANDMARKS.benchmark, LANDMARKS.shelter],
  [LANDMARKS.shelter, LANDMARKS["deep-section"]],
  [LANDMARKS["deep-section"], LANDMARKS["shallow-section"]],
  [LANDMARKS.shelter, LANDMARKS.gauge],
  [LANDMARKS.gauge, LANDMARKS.control],
] as const;

function distanceToSegment(
  x: number,
  y: number,
  start: { x: number; y: number },
  end: { x: number; y: number },
): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return Math.hypot(x - start.x, y - start.y);
  const t = Math.max(0, Math.min(1, ((x - start.x) * dx + (y - start.y) * dy) / lengthSquared));
  return Math.hypot(x - (start.x + t * dx), y - (start.y + t * dy));
}

export function visibilityProfileAt(x: number, y: number): VisibilityProfile {
  const nearestSiteObject = Object.values(LANDMARKS).reduce(
    (distance, point) => Math.min(distance, Math.hypot(x - point.x, y - point.y)),
    Number.POSITIVE_INFINITY,
  );
  if (nearestSiteObject <= 135) return { radiusX: 300, radiusY: 245, terrain: "landmark" };

  const westBankDistance = Math.abs(x - riverBoundaryX(y));
  const eastBankDistance = Math.abs(x - riverRightBoundaryX(y));
  if (Math.min(westBankDistance, eastBankDistance) <= 125) {
    return { radiusX: 720, radiusY: 170, terrain: "river" };
  }

  const trackDistance = OPEN_TRACK_SEGMENTS.reduce(
    (distance, [start, end]) => Math.min(distance, distanceToSegment(x, y, start, end)),
    Number.POSITIVE_INFINITY,
  );
  if (trackDistance <= 95) return { radiusX: 220, radiusY: 175, terrain: "track" };
  return { radiusX: 112, radiusY: 102, terrain: "forest" };
}

export function riverBoundaryX(y: number): number {
  for (let index = 1; index < WESTERN_STATION_BANK_POINTS.length; index += 1) {
    const current = WESTERN_STATION_BANK_POINTS[index];
    const previous = WESTERN_STATION_BANK_POINTS[index - 1];
    if (y <= current.y) {
      const ratio = (y - previous.y) / (current.y - previous.y);
      return previous.x + (current.x - previous.x) * ratio;
    }
  }
  return WESTERN_STATION_BANK_POINTS[WESTERN_STATION_BANK_POINTS.length - 1].x;
}

export function riverRightBoundaryX(y: number): number {
  for (let index = 1; index < EASTERN_BANK_POINTS.length; index += 1) {
    const current = EASTERN_BANK_POINTS[index];
    const previous = EASTERN_BANK_POINTS[index - 1];
    if (y <= current.y) {
      const ratio = (y - previous.y) / (current.y - previous.y);
      return previous.x + (current.x - previous.x) * ratio;
    }
  }
  return EASTERN_BANK_POINTS[EASTERN_BANK_POINTS.length - 1].x;
}

export function isDesignatedCrossing(x: number, y: number): boolean {
  return x >= DESIGNATED_CROSSING.x
    && x <= DESIGNATED_CROSSING.x + DESIGNATED_CROSSING.width
    && y >= DESIGNATED_CROSSING.y
    && y <= DESIGNATED_CROSSING.y + DESIGNATED_CROSSING.height;
}

export function isWorldWalkable(x: number, y: number, footOffset = 40, allowCrossing = false): boolean {
  const footY = y + footOffset;
  if (x < 44 || x > 3796 || footY < 44 || footY > 2142) return false;
  const westernStationBank = riverBoundaryX(footY) - 22;
  const easternBank = riverRightBoundaryX(footY) + 22;
  if (x > westernStationBank && !(allowCrossing && (isDesignatedCrossing(x, footY) || x >= easternBank))) return false;
  const shelterDoorAccess = x >= 1240 && x <= 1450 && footY >= 790 && footY <= 868;
  return !WALKABLE_OBSTACLES.some((obstacle) =>
    obstacle.x === 1270 && obstacle.y === 760 && shelterDoorAccess
      ? false
      : x > obstacle.x - 18 &&
        x < obstacle.x + obstacle.width + 18 &&
        footY > obstacle.y - 18 &&
        footY < obstacle.y + obstacle.height + 18,
  );
}

export function isWorldSegmentWalkable(startX: number, startY: number, endX: number, endY: number, step = 14, allowCrossing = false): boolean {
  const distance = Math.hypot(endX - startX, endY - startY);
  const steps = Math.max(1, Math.ceil(distance / step));
  for (let index = 1; index <= steps; index += 1) {
    const ratio = index / steps;
    if (!isWorldWalkable(startX + (endX - startX) * ratio, startY + (endY - startY) * ratio, 40, allowCrossing)) return false;
  }
  return true;
}

export function nearestLandmark(x: number, y: number, radius = 108): LandmarkId | null {
  let nearest: LandmarkId | null = null;
  let nearestDistance = Number.POSITIVE_INFINITY;
  for (const [id, point] of Object.entries(LANDMARKS) as [LandmarkId, { x: number; y: number }][]) {
    const distance = Math.hypot(x - point.x, y - point.y);
    if (distance < radius && distance < nearestDistance) {
      nearest = id;
      nearestDistance = distance;
    }
  }
  return nearest;
}

export function nearestOptionalDiscovery(x: number, y: number, radius = 86): OptionalDiscoveryId | null {
  let nearest: OptionalDiscoveryId | null = null;
  let nearestDistance = Number.POSITIVE_INFINITY;
  for (const [id, point] of Object.entries(OPTIONAL_DISCOVERIES) as [OptionalDiscoveryId, { x: number; y: number }][]) {
    const distance = Math.hypot(x - point.x, y - point.y);
    if (distance < radius && distance < nearestDistance) {
      nearest = id;
      nearestDistance = distance;
    }
  }
  return nearest;
}

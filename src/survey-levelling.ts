import type { LevelSightId } from './field-survey';

export type SurveyScrewIndex = 0 | 1 | 2;
export interface LevelSetup {
  /** Authored initial fine-levelling bias, not measured tripod height. */
  bias: readonly [number, number, number];
  screws: readonly [number, number, number];
  revision: number;
  checks: Partial<Record<LevelSightId, number>>;
}
export const SURVEY_BUBBLE_TOLERANCE = 0.25;

export function initialSurveyLevelling(setup: 1 | 2): LevelSetup {
  return { bias: setup === 1 ? [4, -2, -2] : [-3, 0, 3], screws: [0, 0, 0], revision: 0, checks: {} };
}

/** Three screws on a unit circle, 120 degrees apart. Common-mode turns are
 * removed so this fine-levelling model retains the authored optical height.
 * Coordinates are vial-radius units, not physical angles or millimetres.
 */
export function surveyBubble(setup: LevelSetup): { x: number; y: number; centred: boolean } {
  const heights = setup.screws.map((step, index) => step + setup.bias[index]);
  const mean = (heights[0] + heights[1] + heights[2]) / 3;
  const h = heights.map(value => value - mean);
  // Plane gradient from the three support heights, scaled to a visual vial.
  const x = (h[0] - (h[1] + h[2]) / 2) / 3;
  const y = (h[1] - h[2]) * Math.sqrt(3) / 6;
  return { x, y, centred: Math.hypot(x, y) <= SURVEY_BUBBLE_TOLERANCE };
}

export function turnSurveyScrew(setup: LevelSetup, index: SurveyScrewIndex, step: number): LevelSetup {
  if (![0, 1, 2].includes(index) || !Number.isInteger(step) || step < -12 || step > 12)
    throw new Error('Choose a level screw setting from -12 to 12.');
  if (setup.screws[index] === step) return setup;
  const screws = [...setup.screws] as [number, number, number];
  screws[index] = step;
  // Conservative authored policy: disturbing this setup requires fresh sights.
  return { ...setup, screws, revision: setup.revision + 1, checks: {} };
}

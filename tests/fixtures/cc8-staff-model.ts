export const STAFF_CASES = [
  0.842, 1.126, 1.374, 1.586, 1.928,
  2.147, 2.463, 2.714, 3.086, 3.418,
] as const;

export const CASE_ORDER = [3, 0, 7, 1, 9, 4, 6, 2, 8, 5] as const;
export const VIEWBOX_SIZE = 720;
export const CROSSHAIR_Y = VIEWBOX_SIZE / 2;
export const PIXELS_PER_METRE = 1800;
export const STAFF_DISPLAY_MAGNIFICATION = 3.0;
export const STADIA_DISPLAY_OFFSET_PIXELS = 172;
export const ANSWER_TOLERANCE_M = 0.001;
export const STADIA_DISTANCE_MULTIPLIER = 100;
export const DISTANCE_TOLERANCE_M = 0.005;
export const DECIMETRE_MODULE_HEIGHT = PIXELS_PER_METRE / 10;
export const E_FACE_BLACK = "#202629";
export const E_FACE_RED = "#c93435";

export const RETICLE_GEOMETRY = {
  centralStart: 54,
  centralEnd: 666,
  stadiaStart: 255,
  stadiaEnd: 465,
  stadiaOffset: STADIA_DISPLAY_OFFSET_PIXELS / STAFF_DISPLAY_MAGNIFICATION,
  centralStrokeWidth: 0.72,
  stadiaStrokeWidth: 0.42,
} as const;

export const STADIA_OFFSET_METRES = RETICLE_GEOMETRY.stadiaOffset / PIXELS_PER_METRE;
export const STADIA_FIELDS = ["central", "upper", "lower", "distance"] as const;
export const VARIABLE_DISTANCE_SIGHT_LENGTHS = [
  { sightLengthMetres: 5, apparentScale: 2 },
  { sightLengthMetres: 10, apparentScale: 1 },
  { sightLengthMetres: 20, apparentScale: 0.5 },
  { sightLengthMetres: 30, apparentScale: 0.33 },
  { sightLengthMetres: 40, apparentScale: 0.25 },
  { sightLengthMetres: 50, apparentScale: 0.2 },
] as const;
export const STATIC_STAFF_BASE_SCALE = 0.5;
export const VARIABLE_DISTANCE_CASES = VARIABLE_DISTANCE_SIGHT_LENGTHS.map((distance, index) => ({
  ...distance,
  central: STAFF_CASES[index],
}));
export const VARIABLE_DISTANCE_CASE_ORDER = [0, 1, 2, 3, 4, 5] as const;
export const SCOPE_CLIP_RADIUS = 318;
export const STAFF_BODY_MARGIN_PIXELS = 12;

export const FOCUS_PROFILES = [
  { staffTarget: 62, reticleTarget: 38 },
  { staffTarget: 41, reticleTarget: 69 },
  { staffTarget: 74, reticleTarget: 46 },
  { staffTarget: 53, reticleTarget: 77 },
  { staffTarget: 68, reticleTarget: 55 },
  { staffTarget: 36, reticleTarget: 63 },
  { staffTarget: 58, reticleTarget: 32 },
  { staffTarget: 47, reticleTarget: 72 },
  { staffTarget: 71, reticleTarget: 43 },
  { staffTarget: 44, reticleTarget: 59 },
] as const;
export const STAFF_FOCUS_MINIMUM_OFFSET = 12;
export const STAFF_FOCUS_RANDOM_RADIUS = 24;

export type RandomSource = () => number;

export type StadiaField = typeof STADIA_FIELDS[number];

export const STADIA_FIELD_LABELS: Record<StadiaField, string> = {
  central: "central reading",
  upper: "upper stadia reading",
  lower: "lower stadia reading",
  distance: "distance",
};

function joinStadiaFieldLabels(fields: StadiaField[]): string {
  const labels = fields.map((field) => STADIA_FIELD_LABELS[field]);
  if (labels.length <= 1) return labels[0] ?? "the reading";
  if (labels.length === 2) return `${labels[0]} and ${labels[1]}`;
  return `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;
}

export function stadiaValidationMessage(
  missingFields: StadiaField[],
  fieldsToCheck: StadiaField[],
): string {
  const messages: string[] = [];
  if (missingFields.length > 0) {
    messages.push(`Enter the ${joinStadiaFieldLabels(missingFields)}.`);
  }

  const missing = new Set(missingFields);
  const fieldsToReview = fieldsToCheck.filter((field) => !missing.has(field));
  if (fieldsToReview.length > 0) {
    messages.push(`Check the ${joinStadiaFieldLabels(fieldsToReview)}.`);
  }

  return messages.join(" ");
}

export function formatStadiaSuccessValues(
  central: number,
  upper: number,
  lower: number,
  distance: number,
): string {
  return `Central: ${central.toFixed(3)} m. Upper stadia: ${upper.toFixed(3)} m. Lower stadia: ${lower.toFixed(3)} m. Distance: ${distance.toFixed(2)} m.`;
}

export type StadiaScenario = {
  central: number;
  upper: number;
  lower: number;
  distance: number;
};

export type VariableDistanceCase = {
  central: number;
  sightLengthMetres: number;
  apparentScale: number;
};

export type VariableDistanceScenario = StadiaScenario & VariableDistanceCase & {
  offsetMetres: number;
};

export type StadiaAnswerInput = Partial<Record<StadiaField, unknown>>;

export type StadiaValidation = {
  complete: boolean;
  correct: boolean;
  missingFields: StadiaField[];
  invalidFields: StadiaField[];
  incorrectFields: StadiaField[];
  fieldsToCheck: StadiaField[];
  parsedValues: Partial<Record<StadiaField, number>>;
};

export type FocusSessionState = {
  staffFocus: number;
  staffTarget: number;
  reticleFocus: number;
  reticleTarget: number;
};

export type StaffTick = {
  reading: number;
  y: number;
  kind: "decimetre" | "half-decimetre" | "centimetre" | "half-centimetre";
};

export type EFaceOrientation = "normal" | "reverse";

export type EFaceRectangleRole =
  | "boundary-rule"
  | "stem"
  | "arm-top"
  | "arm-middle"
  | "arm-bottom"
  | "block-upper"
  | "block-lower"
  | "numeral-box";

export type EFaceRectangle = {
  role: EFaceRectangleRole;
  x: number;
  y: number;
  width: number;
  height: number;
};

export type EFaceModuleGeometry = {
  decimetre: number;
  colour: typeof E_FACE_BLACK | typeof E_FACE_RED;
  orientation: EFaceOrientation;
  width: number;
  height: number;
  numeralOpticalCentreX: number;
  numeralBaselineY: number;
  rectangles: EFaceRectangle[];
  numeralBox: EFaceRectangle;
};

export type StaffFacePlacement = {
  left: number;
  width: number;
  centreX: number;
};

export type StaffBandRange = {
  lowerBand: number;
  upperBand: number;
};

export type StaffBodyBounds = {
  bandTop: number;
  bandBottom: number;
  top: number;
  bottom: number;
  height: number;
};

export type StaffNumeralGlyph = {
  digit: keyof typeof STAFF_NUMERAL_STROKES;
  x: number;
  topY: number;
  width: number;
  height: number;
  baselineY: number;
  orientation: "upright";
};

export type StaffNumeralStroke = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
};

const E_FACE_RECTANGLE_LAYOUT: readonly EFaceRectangle[] = [
  { role: "boundary-rule", x: 0.17, y: 0, width: 0.66, height: 0.008 },
  { role: "stem", x: 0.17, y: 0, width: 0.19, height: 0.5 },
  { role: "arm-top", x: 0.17, y: 0, width: 0.38, height: 0.1 },
  { role: "arm-middle", x: 0.17, y: 0.2, width: 0.38, height: 0.1 },
  { role: "arm-bottom", x: 0.17, y: 0.4, width: 0.38, height: 0.1 },
  { role: "block-upper", x: 0.17, y: 0.6, width: 0.19, height: 0.1 },
  { role: "block-lower", x: 0.17, y: 0.8, width: 0.19, height: 0.1 },
  { role: "numeral-box", x: 0.46, y: 0.56, width: 0.37, height: 0.38 },
];

export const E_FACE_WIDTH_RATIO = 0.52;
const E_FACE_ODD_NUMERAL_CENTRE_RATIO = 0.645;
const E_FACE_NUMERAL_BASELINE_RATIO = 0.93;

// The supplied staff faces use condensed, upright printed numerals. These
// stroke definitions are intentionally rendered as SVG geometry, not text.
export const STAFF_NUMERAL_STROKES = {
  "0": [[0.14, 0.07, 0.86, 0.07], [0.86, 0.07, 0.86, 0.93], [0.86, 0.93, 0.14, 0.93], [0.14, 0.93, 0.14, 0.07]],
  "1": [[0.24, 0.22, 0.5, 0.07], [0.5, 0.07, 0.5, 0.93], [0.2, 0.93, 0.8, 0.93]],
  "2": [[0.14, 0.1, 0.84, 0.1], [0.84, 0.1, 0.84, 0.46], [0.84, 0.46, 0.14, 0.46], [0.14, 0.46, 0.14, 0.93], [0.14, 0.93, 0.86, 0.93]],
  "3": [[0.14, 0.1, 0.84, 0.1], [0.84, 0.1, 0.84, 0.93], [0.14, 0.5, 0.78, 0.5], [0.14, 0.93, 0.84, 0.93]],
  "4": [[0.14, 0.1, 0.14, 0.5], [0.14, 0.5, 0.86, 0.5], [0.78, 0.07, 0.78, 0.93]],
  "5": [[0.84, 0.1, 0.14, 0.1], [0.14, 0.1, 0.14, 0.5], [0.14, 0.5, 0.84, 0.5], [0.84, 0.5, 0.84, 0.93], [0.84, 0.93, 0.14, 0.93]],
  "6": [[0.84, 0.1, 0.14, 0.1], [0.14, 0.1, 0.14, 0.93], [0.14, 0.5, 0.84, 0.5], [0.84, 0.5, 0.84, 0.93], [0.84, 0.93, 0.14, 0.93]],
  "7": [[0.14, 0.1, 0.86, 0.1], [0.8, 0.1, 0.36, 0.93]],
  "8": [[0.14, 0.07, 0.86, 0.07], [0.14, 0.5, 0.86, 0.5], [0.14, 0.93, 0.86, 0.93], [0.14, 0.07, 0.14, 0.93], [0.86, 0.07, 0.86, 0.93]],
  "9": [[0.14, 0.07, 0.86, 0.07], [0.14, 0.07, 0.14, 0.5], [0.14, 0.5, 0.86, 0.5], [0.86, 0.07, 0.86, 0.93], [0.14, 0.93, 0.86, 0.93]],
} as const;

export function eFaceColourForDecimetre(decimetre: number): typeof E_FACE_BLACK | typeof E_FACE_RED {
  const metre = Math.floor(decimetre / 10);
  return Math.abs(metre) % 2 === 0 ? E_FACE_BLACK : E_FACE_RED;
}

export function eFaceOrientationForDecimetre(decimetre: number): EFaceOrientation {
  return Math.abs(decimetre) % 2 === 1 ? "normal" : "reverse";
}

export function buildStaffFacePlacement(
  moduleHeight = DECIMETRE_MODULE_HEIGHT,
  centreX = CROSSHAIR_Y,
): StaffFacePlacement {
  if (!Number.isFinite(moduleHeight) || moduleHeight <= 0) {
    throw new RangeError("Staff face module height must be a positive finite number.");
  }

  const width = moduleHeight * E_FACE_WIDTH_RATIO;
  return { left: centreX - width / 2, width, centreX };
}

export function buildEFaceModuleGeometry(decimetre: number, height: number): EFaceModuleGeometry {
  if (!Number.isFinite(height) || height <= 0) {
    throw new RangeError("E-face module height must be a positive finite number.");
  }

  const width = height * E_FACE_WIDTH_RATIO;
  const orientation = eFaceOrientationForDecimetre(decimetre);
  const rectangles = E_FACE_RECTANGLE_LAYOUT.map((rectangle) => {
    const rectangleWidth = rectangle.width * width;
    const normalX = rectangle.x * width;

    return {
      role: rectangle.role,
      x: orientation === "reverse" ? width - normalX - rectangleWidth : normalX,
      y: rectangle.y * height,
      width: rectangleWidth,
      height: rectangle.height * height,
    };
  });
  const numeralBox = rectangles.find((rectangle) => rectangle.role === "numeral-box");

  if (!numeralBox) throw new Error("E-face numeral box is missing from module geometry.");

  return {
    decimetre,
    colour: eFaceColourForDecimetre(decimetre),
    orientation,
    width,
    height,
    numeralOpticalCentreX: orientation === "normal"
      ? width * E_FACE_ODD_NUMERAL_CENTRE_RATIO
      : width * (1 - E_FACE_ODD_NUMERAL_CENTRE_RATIO),
    numeralBaselineY: height * E_FACE_NUMERAL_BASELINE_RATIO,
    rectangles,
    numeralBox,
  };
}

export function buildStaffNumeralGlyphs(
  numeral: string,
  module: EFaceModuleGeometry,
): StaffNumeralGlyph[] {
  const digits = [...numeral].filter((character): character is keyof typeof STAFF_NUMERAL_STROKES => character in STAFF_NUMERAL_STROKES);
  const glyphWidth = module.numeralBox.width * 0.34;
  const glyphGap = module.numeralBox.width * 0.08;
  const glyphHeight = module.height * 0.31;
  const totalWidth = digits.length * glyphWidth + Math.max(0, digits.length - 1) * glyphGap;
  const firstX = module.numeralBox.x + (module.numeralBox.width - totalWidth) / 2;
  const topY = module.numeralBaselineY - glyphHeight;

  return digits.map((digit, index) => ({
    digit,
    x: firstX + index * (glyphWidth + glyphGap),
    topY,
    width: glyphWidth,
    height: glyphHeight,
    baselineY: module.numeralBaselineY,
    orientation: "upright",
  }));
}

export function buildStaffNumeralStrokes(glyph: StaffNumeralGlyph): StaffNumeralStroke[] {
  return STAFF_NUMERAL_STROKES[glyph.digit].map(([x1, y1, x2, y2]) => ({
    x1: glyph.x + x1 * glyph.width,
    y1: glyph.topY + y1 * glyph.height,
    x2: glyph.x + x2 * glyph.width,
    y2: glyph.topY + y2 * glyph.height,
  }));
}

function assertPositiveFiniteScale(apparentScale: number): void {
  if (!Number.isFinite(apparentScale) || apparentScale <= 0) {
    throw new RangeError("Apparent scale must be a positive finite number.");
  }
}

export function staffDisplayScaleForBaseScale(baseScale: number): number {
  assertPositiveFiniteScale(baseScale);
  return baseScale * STAFF_DISPLAY_MAGNIFICATION;
}

export function readingToY(
  reading: number,
  centralReading: number,
  apparentScale = 1,
): number {
  assertPositiveFiniteScale(apparentScale);
  return CROSSHAIR_Y - (reading - centralReading) * PIXELS_PER_METRE * apparentScale;
}

export function scaleStaffPointAboutCentre(
  x: number,
  y: number,
  apparentScale: number,
  centreX = CROSSHAIR_Y,
  centreY = CROSSHAIR_Y,
): { x: number; y: number } {
  assertPositiveFiniteScale(apparentScale);

  return {
    x: centreX + (x - centreX) * apparentScale,
    y: centreY + (y - centreY) * apparentScale,
  };
}

export function staffScaleTransform(apparentScale: number): string {
  assertPositiveFiniteScale(apparentScale);
  return `translate(${CROSSHAIR_Y} ${CROSSHAIR_Y}) scale(${apparentScale}) translate(${-CROSSHAIR_Y} ${-CROSSHAIR_Y})`;
}

export function staffBandRangeForScope(
  centralReading: number,
  apparentScale = 1,
): StaffBandRange {
  if (!Number.isFinite(centralReading)) {
    throw new RangeError("Central reading must be a finite number.");
  }
  assertPositiveFiniteScale(apparentScale);

  const visibleHalfWindow = CROSSHAIR_Y / (PIXELS_PER_METRE * apparentScale);
  const bandHalfWindow = apparentScale === 1 ? 0.23 : visibleHalfWindow + 0.05;

  return {
    lowerBand: Math.floor((centralReading - bandHalfWindow) * 10),
    upperBand: Math.ceil((centralReading + bandHalfWindow) * 10),
  };
}

export function buildStaffBodyBounds(
  lowerBand: number,
  upperBand: number,
  centralReading: number,
  margin = STAFF_BODY_MARGIN_PIXELS,
): StaffBodyBounds {
  if (!Number.isInteger(lowerBand) || !Number.isInteger(upperBand) || lowerBand > upperBand) {
    throw new RangeError("Staff band range must contain ordered integer bands.");
  }
  if (!Number.isFinite(centralReading)) {
    throw new RangeError("Central reading must be a finite number.");
  }
  if (!Number.isFinite(margin) || margin < 0) {
    throw new RangeError("Staff body margin must be a non-negative finite number.");
  }

  const bandTop = readingToY((upperBand + 1) / 10, centralReading);
  const bandBottom = readingToY((lowerBand + 1) / 10, centralReading) + DECIMETRE_MODULE_HEIGHT;
  const top = bandTop - margin;
  const bottom = bandBottom + margin;

  return {
    bandTop,
    bandBottom,
    top,
    bottom,
    height: bottom - top,
  };
}

export function buildVisibleTicks(centralReading: number): StaffTick[] {
  const halfWindowMetres = CROSSHAIR_Y / PIXELS_PER_METRE;
  const lowerStep = Math.ceil((centralReading - halfWindowMetres) * 200);
  const upperStep = Math.floor((centralReading + halfWindowMetres) * 200);
  const ticks: StaffTick[] = [];

  for (let step = lowerStep; step <= upperStep; step += 1) {
    const reading = step / 200;
    const centimetres = Math.round(reading * 100);
    let kind: StaffTick["kind"] = "half-centimetre";

    if (centimetres % 10 === 0 && step % 2 === 0) {
      kind = "decimetre";
    } else if (centimetres % 5 === 0 && step % 2 === 0) {
      kind = "half-decimetre";
    } else if (step % 2 === 0) {
      kind = "centimetre";
    }

    ticks.push({ reading, y: readingToY(reading, centralReading), kind });
  }

  return ticks;
}

export function isReadingCorrect(
  enteredReading: number,
  expectedReading: number,
  tolerance = ANSWER_TOLERANCE_M,
): boolean {
  return Number.isFinite(enteredReading)
    && Math.abs(enteredReading - expectedReading) <= tolerance + 1e-9;
}

export function nextPracticeStreak(currentStreak: number, correct: boolean): number {
  return correct ? Math.max(0, currentStreak) + 1 : Math.max(0, currentStreak);
}

export function parseMetricReading(input: unknown): number | null {
  if (typeof input === "number") return Number.isFinite(input) ? input : null;
  if (typeof input !== "string") return null;

  const normalised = input.trim().replace(",", ".");
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalised)) return null;

  const parsed = Number(normalised);
  return Number.isFinite(parsed) ? parsed : null;
}

function roundToMillimetre(reading: number): number {
  return Math.round((reading + Number.EPSILON) * 1000) / 1000;
}

function roundToDisplayedDistance(distance: number): number {
  return Math.round((distance + Number.EPSILON) * 100) / 100;
}

export function distanceFromRoundedStadiaReadings(
  upperReading: number,
  lowerReading: number,
): number {
  if (!Number.isFinite(upperReading) || !Number.isFinite(lowerReading)) {
    throw new RangeError("Rounded stadia readings must be finite numbers.");
  }

  return roundToDisplayedDistance(
    (upperReading - lowerReading) * STADIA_DISTANCE_MULTIPLIER,
  );
}

export function buildStadiaScenario(
  centralReading: number,
  apparentScale = 1,
): StadiaScenario {
  if (!Number.isFinite(centralReading)) {
    throw new RangeError("Central reading must be a finite number.");
  }

  const offsetMetres = scaledStadiaOffsetMetres(apparentScale);
  const upper = roundToMillimetre(centralReading + offsetMetres);
  const lower = roundToMillimetre(centralReading - offsetMetres);

  return {
    central: centralReading,
    upper,
    lower,
    distance: distanceFromRoundedStadiaReadings(upper, lower),
  };
}

export function stadiaScenarioForStep(step: number, apparentScale = 1): StadiaScenario {
  return buildStadiaScenario(caseForStep(step), apparentScale);
}

export function scaledStadiaOffsetMetres(apparentScale: number): number {
  assertPositiveFiniteScale(apparentScale);
  return RETICLE_GEOMETRY.stadiaOffset / (PIXELS_PER_METRE * apparentScale);
}

export function buildVariableDistanceScenario(
  centralReading: number,
  sightLengthMetres: number,
  apparentScale: number,
): VariableDistanceScenario {
  if (!Number.isFinite(centralReading)) {
    throw new RangeError("Central reading must be a finite number.");
  }
  if (!Number.isFinite(sightLengthMetres) || sightLengthMetres <= 0) {
    throw new RangeError("Sight length must be a positive finite number.");
  }

  const central = roundToMillimetre(centralReading);
  const offsetMetres = scaledStadiaOffsetMetres(apparentScale);
  const upper = roundToMillimetre(central + offsetMetres);
  const lower = roundToMillimetre(central - offsetMetres);

  return {
    central,
    sightLengthMetres,
    apparentScale,
    offsetMetres,
    upper,
    lower,
    distance: distanceFromRoundedStadiaReadings(upper, lower),
  };
}

export function variableDistanceScenarioForStep(step: number): VariableDistanceScenario {
  const orderIndex = ((step % VARIABLE_DISTANCE_CASE_ORDER.length) + VARIABLE_DISTANCE_CASE_ORDER.length)
    % VARIABLE_DISTANCE_CASE_ORDER.length;
  const scenarioCase = VARIABLE_DISTANCE_CASES[VARIABLE_DISTANCE_CASE_ORDER[orderIndex]];

  if (!scenarioCase) throw new Error("Variable-distance scenario is missing.");
  return buildVariableDistanceScenario(
    scenarioCase.central,
    scenarioCase.sightLengthMetres,
    scenarioCase.apparentScale,
  );
}

export function isVariableDistanceScenarioRenderable(
  scenario: VariableDistanceScenario,
  clipRadius = SCOPE_CLIP_RADIUS,
): boolean {
  if (!Number.isFinite(clipRadius) || clipRadius <= 0) return false;

  const upperY = readingToY(scenario.upper, scenario.central, scenario.apparentScale);
  const lowerY = readingToY(scenario.lower, scenario.central, scenario.apparentScale);
  return [upperY, lowerY].every((y) => (
    Number.isFinite(y)
    && y >= CROSSHAIR_Y - clipRadius
    && y <= CROSSHAIR_Y + clipRadius
  ));
}

export function validateStadiaAnswers(
  answers: StadiaAnswerInput,
  expected: StadiaScenario,
): StadiaValidation {
  const missingFields: StadiaField[] = [];
  const invalidFields: StadiaField[] = [];
  const incorrectFields: StadiaField[] = [];
  const parsedValues: Partial<Record<StadiaField, number>> = {};

  for (const field of STADIA_FIELDS) {
    const rawValue = answers[field];
    const isBlank = rawValue === undefined
      || rawValue === null
      || (typeof rawValue === "string" && rawValue.trim() === "");
    const parsed = parseMetricReading(rawValue);

    if (isBlank) {
      missingFields.push(field);
      continue;
    }

    if (parsed === null) {
      invalidFields.push(field);
      continue;
    }

    parsedValues[field] = parsed;
    const tolerance = field === "distance" ? DISTANCE_TOLERANCE_M : ANSWER_TOLERANCE_M;
    // Calculate distance from the learner's readings, after checking each hair.
    const upper = parseMetricReading(answers.upper);
    const lower = parseMetricReading(answers.lower);
    const target = field === "distance" && upper !== null && lower !== null
      ? distanceFromRoundedStadiaReadings(roundToMillimetre(upper), roundToMillimetre(lower))
      : expected[field];
    if ((field === "distance" && parsed < 0) || !isReadingCorrect(parsed, target, tolerance)) incorrectFields.push(field);
  }

  const fieldsToCheck = STADIA_FIELDS.filter((field) => (
    missingFields.includes(field)
    || invalidFields.includes(field)
    || incorrectFields.includes(field)
  ));
  const complete = missingFields.length === 0 && invalidFields.length === 0;

  return {
    complete,
    correct: complete && incorrectFields.length === 0,
    missingFields,
    invalidFields,
    incorrectFields,
    fieldsToCheck,
    parsedValues,
  };
}

export function validateVariableDistanceAnswers(
  answers: StadiaAnswerInput,
  expected: VariableDistanceScenario,
): StadiaValidation {
  return validateStadiaAnswers(answers, expected);
}

export function caseForStep(step: number): number {
  return STAFF_CASES[CASE_ORDER[step % CASE_ORDER.length]];
}

export function focusForStep(step: number) {
  const profile = FOCUS_PROFILES[CASE_ORDER[step % CASE_ORDER.length]];
  const direction = step % 2 === 0 ? -1 : 1;

  return {
    ...profile,
    staffStart: profile.staffTarget + direction * 19,
    reticleStart: profile.reticleTarget - direction * 17,
  };
}

export function createFocusSession(step = 0): FocusSessionState {
  const focus = focusForStep(step);

  return {
    staffFocus: focus.staffStart,
    staffTarget: focus.staffTarget,
    reticleFocus: focus.reticleStart,
    reticleTarget: focus.reticleTarget,
  };
}

export function updateSessionReticleFocus(
  session: FocusSessionState,
  reticleFocus: number,
): FocusSessionState {
  if (!Number.isFinite(reticleFocus)) return session;

  return {
    ...session,
    reticleFocus,
  };
}

export function randomImperfectStaffFocus(
  staffTarget: number,
  random: RandomSource = Math.random,
): number {
  if (!Number.isFinite(staffTarget) || staffTarget < 0 || staffTarget > 100) {
    throw new RangeError("Staff focus target must be within 0 to 100.");
  }

  const rawRandom = random();
  const randomFraction = Number.isFinite(rawRandom)
    ? Math.min(Math.max(rawRandom, 0), 1)
    : 0.5;
  const lowerBound = Math.max(0, staffTarget - STAFF_FOCUS_RANDOM_RADIUS);
  const upperBound = Math.min(100, staffTarget + STAFF_FOCUS_RANDOM_RADIUS);
  const candidate = lowerBound + (upperBound - lowerBound) * randomFraction;

  if (Math.abs(candidate - staffTarget) >= STAFF_FOCUS_MINIMUM_OFFSET) return candidate;

  if (candidate >= staffTarget && staffTarget + STAFF_FOCUS_MINIMUM_OFFSET <= 100) {
    return staffTarget + STAFF_FOCUS_MINIMUM_OFFSET;
  }

  return staffTarget - STAFF_FOCUS_MINIMUM_OFFSET;
}

export function advanceFocusSession(
  session: FocusSessionState,
  nextStep: number,
  random: RandomSource = Math.random,
): FocusSessionState {
  const nextFocus = focusForStep(nextStep);

  return {
    ...session,
    staffFocus: randomImperfectStaffFocus(nextFocus.staffTarget, random),
    staffTarget: nextFocus.staffTarget,
  };
}

export function focusBlur(value: number, target: number, scale: number): number {
  return Math.abs(value - target) * scale;
}

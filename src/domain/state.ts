import type {
  AdjustmentDirection,
  AdjustmentResult,
  ControlDisposition,
  EvidenceCategory,
  EvidenceEvent,
  EvidenceNote,
  EncounterId,
  GaugingMethodId,
  GaugingSectionId,
  SpotCheckRecord,
  InstrumentId,
  InstrumentState,
  LandmarkId,
  OptionalDiscoveryId,
  PhotoRecord,
  SurveyOrigin,
  VisitState,
} from "./types";
import { calculateSurveyChecks, createLevelBookRows, formatSurveyMetres, SURVEY_BOOK_FIXTURE } from "./survey";
import { GAUGING_METHOD_BY_SECTION, GAUGING_SECTION_DETAILS } from "./world";
import { SPOT_CHECK_FIXTURE } from './spot-check';

export const FIXTURE = {
  intendedGaugeZeroRlMm: 100_000,
  waterRlMm: 100_456,
  loggerReadingMm: 456,
  initialGaugeZeroRlMm: 99_992,
  benchmarkRlMm: SURVEY_BOOK_FIXTURE.bm1AhdRlMm,
  openingBacksightMm: 1_500,
  closingForesightMm: 1_000,
  controlPointBacksightMm: 2_950,
  controlPointForesightMm: 3_450,
  adjustmentMm: 8,
  visitDate: "2026-09-09",
} as const;

export const INSTRUMENT_FIXTURE = {
  installedId: "RV-101" as InstrumentId,
  spareId: "RV-204" as InstrumentId,
} as const;

export const MAX_ADJUSTMENT_ATTEMPTS = 8;

const LANDMARK_IDS: LandmarkId[] = [
  "vehicle",
  "shelter",
  "benchmark",
  "benchmark-2",
  "gauge",
  "shallow-section",
  "deep-section",
  "control",
];
const ENCOUNTER_IDS: EncounterId[] = ["snake", "drop-bear", "yowie"];
const OPTIONAL_DISCOVERY_IDS: OptionalDiscoveryId[] = ["field-mug", "kookaburra", "yowie-clue"];

function blankLandmarkRecord(): Record<LandmarkId, boolean> {
  return Object.fromEntries(LANDMARK_IDS.map((id) => [id, false])) as Record<LandmarkId, boolean>;
}

function blankEncounterRecord(): Record<EncounterId, boolean> {
  return Object.fromEntries(ENCOUNTER_IDS.map((id) => [id, false])) as Record<EncounterId, boolean>;
}

function blankOptionalDiscoveryRecord(): Record<OptionalDiscoveryId, boolean> {
  return Object.fromEntries(OPTIONAL_DISCOVERY_IDS.map((id) => [id, false])) as Record<OptionalDiscoveryId, boolean>;
}

function addDays(dateKeyValue: string, days: number): string {
  const date = new Date(`${dateKeyValue}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function initialInstrumentState(visitDate: string): InstrumentState {
  return {
    records: {
      "RV-101": {
        id: "RV-101",
        description: "Installed water-level pressure sensor",
        certificateStatus: "expired",
        certificateDue: addDays(visitDate, -1),
        location: "installed",
        operationalStatus: "in-service",
      },
      "RV-204": {
        id: "RV-204",
        description: "Spare water-level pressure sensor",
        certificateStatus: "current",
        certificateDue: addDays(visitDate, 365),
        location: "vehicle",
        operationalStatus: "in-service",
      },
    },
    installedId: INSTRUMENT_FIXTURE.installedId,
    selectedSpareId: null,
    inspectionComplete: false,
    identifiedInstalledId: null,
    exchangeComplete: false,
    postCheckComplete: false,
    removedInstrumentReturned: false,
    history: [],
  };
}

export interface InitialVisitOptions {
  now?: Date;
  runId?: string;
}

type PhotoCaptureInput = Omit<PhotoRecord, "time"> & { captureTime?: string };

function createRunId(): string {
  const cryptoObject = globalThis.crypto as Crypto | undefined;
  if (cryptoObject?.randomUUID) return cryptoObject.randomUUID();
  return `run-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function dateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function createInitialVisitState(options: InitialVisitOptions = {}): VisitState {
  const startedAt = options.now ?? new Date();
  return {
    surveyKitCarried: false,
    activeLevelRun: null,
    rawHeadTool: null,
    rawHeadObservations: [],
    readingRows: [
      { id: "arrival", phase: "arrival", staff: null, logger: null },
      { id: "intermediate-1", phase: "intermediate", staff: null, logger: null },
      { id: "departure", phase: "departure", staff: null, logger: null },
    ],
    fieldObservations: [],
    observationRevision: 0,
    materialChanges: [],
    wrongDirectionAdjustments: 0,
    discovered: blankLandmarkRecord(),
    inspected: blankLandmarkRecord(),
    arrivalReadingMm: null,
    arrivalReadingTimeMinutes: null,
    loggerReadingSnapshotMm: null,
    loggerReadingTimeMinutes: null,
    loggerCurrentReadingMm: null,
    loggerCurrentReadingTimeMinutes: null,
    firstMaterialChangeTimeMinutes: null,
    surveyPerformed: false,
    surveyWaterGaugeReadingMm: null,
    surveySnapshots: [],
    gaugeCheckViewed: false,
    gaugeCheckReadingMm: null,
    gaugeCheckReadingTimeMinutes: null,
    gaugeCheckVerified: false,
    adjustmentMm: 0,
    adjustmentAttempts: 0,
    previousAdjustmentMm: null,
    lastAdjustmentDirection: null,
    lastAdjustmentEffect: null,
    adjustmentResult: "unresolved",
    departureReadingMm: null,
    departureReadingTimeMinutes: null,
    departureReadingFresh: false,
    departureReadingAccurate: false,
    departureLoggerReadingMm: null,
    departureLoggerReadingTimeMinutes: null,
    photos: [],
    notes: [],
    evidenceEvents: [],
    instrument: initialInstrumentState(dateKey(startedAt)),
    carriedGaugingMethod: null,
    gauging: { attempts: [], fieldMeterCarried: false, spotChecks: {}, adcpConfigurationChecked: false, independentCheckComplete: false, reviewComplete: false },
    control: {
      inspected: false,
      accessChecked: false,
      disposition: null,
      beforePhotoTaken: false,
      afterPhotoTaken: false,
      postCheckComplete: false,
      settled: true,
      condition: "original",
    },
    encountered: blankEncounterRecord(),
    optionalDiscoveries: blankOptionalDiscoveryRecord(),
    activeEncounter: null,
    fishingActive: false,
    fishingCasts: 0,
    timeMinutes: 8 * 60 + 40,
    visitDate: dateKey(startedAt),
    runId: options.runId ?? createRunId(),
    finished: false,
    scoreSubmitted: false,
    scoreAlias: null,
    scoreSubmittedTotal: null,
  };
}

export function formatMetres(mm: number): string {
  return `${(mm / 1000).toFixed(3)} m`;
}

export function formatTime(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60) % 24;
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export function currentGaugeReadingMm(state: VisitState): number {
  return currentWaterAhdRlMm(state) - currentGaugeZeroRlMm(state);
}

export function currentGaugeZeroRlMm(state: VisitState): number {
  return FIXTURE.initialGaugeZeroRlMm + state.adjustmentMm;
}

export function currentWaterStageMm(state: VisitState): number {
  return state.control.condition === "cleared"
    ? SURVEY_BOOK_FIXTURE.settledWaterGaugeReadingMm
    : SURVEY_BOOK_FIXTURE.initialWaterGaugeReadingMm;
}

export function currentWaterAhdRlMm(state: VisitState): number {
  return SURVEY_BOOK_FIXTURE.gaugeZeroAhdMm + currentWaterStageMm(state);
}

export function currentLoggerReadingMm(state: VisitState): number {
  return currentWaterStageMm(state);
}

export function dischargeFromStageMm(stageGaugeMm: number): number {
  const stageMetres = stageGaugeMm / 1000;
  return stageMetres <= 0.1 ? 0 : 10 * Math.pow(stageMetres - 0.1, 1.5);
}

export function currentPlateGraduationMm(state: VisitState): number {
  return SURVEY_BOOK_FIXTURE.measuredPlateGraduationMm + state.adjustmentMm;
}

export function differenceFromLoggerMm(state: VisitState): number {
  return currentGaugeReadingMm(state) - currentLoggerReadingMm(state);
}

export function parseGaugeReading(raw: string): { ok: true; valueMm: number } | { ok: false; error: string } {
  const value = raw.trim();
  if (!/^\d{1,3}\.\d{3}$/.test(value)) {
    return { ok: false, error: "Use metres with three decimal places, for example 0.500." };
  }

  const valueMm = Math.round(Number(value) * 1000);
  if (!Number.isFinite(valueMm) || valueMm < 0 || valueMm > 10_000) {
    return { ok: false, error: "Enter a gauge reading from 0.000 m to 10.000 m." };
  }

  return { ok: true, valueMm };
}

function advance(state: VisitState, minutes = 2): VisitState {
  return { ...state, timeMinutes: state.timeMinutes + minutes };
}

function markMaterialChange(state: VisitState): VisitState {
  return {
    ...state,
    firstMaterialChangeTimeMinutes: state.firstMaterialChangeTimeMinutes ?? state.timeMinutes,
    loggerCurrentReadingMm: null,
    loggerCurrentReadingTimeMinutes: null,
    gaugeCheckReadingMm: null,
    gaugeCheckReadingTimeMinutes: null,
    departureLoggerReadingMm: null,
    departureLoggerReadingTimeMinutes: null,
    departureReadingFresh: false,
    departureReadingAccurate: false,
  };
}

function currentLoggerObservationIsFresh(state: VisitState): boolean {
  return state.loggerCurrentReadingMm !== null
    && state.loggerCurrentReadingTimeMinutes !== null
    && (state.firstMaterialChangeTimeMinutes === null
      || state.loggerCurrentReadingTimeMinutes >= state.firstMaterialChangeTimeMinutes);
}

function completeDepartureObservationPair(state: VisitState): VisitState {
  if (!state.departureReadingFresh || state.departureReadingMm === null || !currentLoggerObservationIsFresh(state)) return state;
  const loggerValue = state.loggerCurrentReadingMm;
  const accurate = Math.abs(state.departureReadingMm - currentGaugeReadingMm(state)) <= 1
    && loggerValue !== null
    && Math.abs(loggerValue - currentLoggerReadingMm(state)) <= 1;
  if (state.departureLoggerReadingMm === loggerValue
    && state.departureLoggerReadingTimeMinutes === state.loggerCurrentReadingTimeMinutes
    && state.departureReadingAccurate === accurate) return state;
  return {
    ...state,
    departureReadingAccurate: accurate,
    departureLoggerReadingMm: loggerValue,
    departureLoggerReadingTimeMinutes: state.loggerCurrentReadingTimeMinutes,
  };
}

function gaugeCheckObservationIsFresh(state: VisitState): boolean {
  return state.firstMaterialChangeTimeMinutes !== null
    && state.gaugeCheckReadingMm !== null
    && state.gaugeCheckReadingTimeMinutes !== null
    && state.gaugeCheckReadingTimeMinutes >= state.firstMaterialChangeTimeMinutes;
}

function withNote(state: VisitState, note: Omit<EvidenceNote, "time">, minutes = 0): VisitState {
  if (state.notes.some((item) => item.id === note.id)) {
    return minutes === 0 ? state : advance(state, minutes);
  }

  return {
    ...advance(state, minutes),
    notes: [...state.notes, { ...note, time: formatTime(state.timeMinutes + minutes) }],
  };
}

function withEvidenceEvent(
  state: VisitState,
  event: Omit<EvidenceEvent, "time">,
): VisitState {
  if (state.evidenceEvents.some((item) => item.id === event.id)) return state;
  return {
    ...state,
    evidenceEvents: [...state.evidenceEvents, { ...event, time: formatTime(state.timeMinutes) }],
  };
}

function recordEvidence(
  state: VisitState,
  category: EvidenceCategory,
  id: string,
  label: string,
  detail: string,
): VisitState {
  return withEvidenceEvent(state, { id, category, label, detail });
}

function markLandmark(
  state: VisitState,
  landmarkId: LandmarkId,
  inspected: boolean,
): VisitState {
  return {
    ...state,
    discovered: { ...state.discovered, [landmarkId]: true },
    inspected: inspected ? { ...state.inspected, [landmarkId]: true } : state.inspected,
  };
}

export function inspectLandmark(state: VisitState, landmarkId: LandmarkId): VisitState {
  if (state.inspected[landmarkId]) return state;
  const next = {
    ...markLandmark(state, landmarkId, true),
    ...(landmarkId === "control"
      ? { control: { ...state.control, inspected: true } }
      : {}),
  };
  const details: Record<LandmarkId, string> = {
    vehicle: "The field vehicle is clear and ready for the return trip.",
    shelter: "The shelter holds the water-level pressure sensor, certificate label and site record. The installation is intact.",
    benchmark: "BMGS000902 is the recessed survey pin beneath the hinged cover, 14 m NW of the shelter.",
    "benchmark-2": "TBM 01 is the temporary reference point, a bolt in exposed bedrock 12 m SE of the shelter.",
    gauge: "The single staff gauge reaches the water edge. Record its arrival reading before any change.",
    "shallow-section": "Max depth 0.35 m; velocity 0.40 m/s; firm bed; access cleared.",
    "deep-section": "Max depth 1.4 m; stable bank; ADCP configuration checks.",
    control: "The bedrock-bar control has a small movable log. Inspect access and local conditions before choosing an action.",
  };
  const noted = withNote(
    next,
    { id: `inspect-${landmarkId}`, label: `Inspected ${landmarkId}`, detail: details[landmarkId] },
    2,
  );
  if (landmarkId === "shelter") {
    return recordEvidence(
      noted,
      "instrument",
      "instrument-label",
      "Instrument label",
      `${INSTRUMENT_FIXTURE.installedId} is installed. Certificate due ${state.instrument.records[INSTRUMENT_FIXTURE.installedId].certificateDue}.`,
    );
  }
  if (landmarkId === "benchmark" || landmarkId === "benchmark-2") {
    return recordEvidence(noted, "datum", `reference-${landmarkId}`, "Reference record", details[landmarkId]);
  }
  return noted;
}

export function recordArrivalReading(state: VisitState, valueMm: number): VisitState {
  if (state.arrivalReadingMm !== null) return state;
  const next = {
    ...state,
    arrivalReadingMm: valueMm,
    arrivalReadingTimeMinutes: state.timeMinutes,
  };
  const detail = state.inspected.shelter
    ? `Staff gauge ${formatMetres(valueMm)}. Logger ${formatMetres(state.loggerReadingSnapshotMm ?? currentLoggerReadingMm(state))}.`
    : `Staff gauge ${formatMetres(valueMm)} recorded before adjustment.`;
  return recordEvidence(withNote(
    next,
    {
      id: "arrival-reading",
      label: "Arrival reading",
      detail,
    },
    2,
  ), "arrival", "arrival-reading", "Arrival reading", detail);
}

export function recordCurrentLoggerReading(state: VisitState, valueMm: number): VisitState {
  if (!state.inspected.shelter) return state;
  const next = {
    ...state,
    loggerCurrentReadingMm: valueMm,
    loggerCurrentReadingTimeMinutes: state.timeMinutes,
  };
  const paired = completeDepartureObservationPair(next);
  return recordEvidence(withNote(
    paired,
    {
      id: `logger-current-${state.timeMinutes}-${valueMm}`,
      label: "Current logger reading",
      detail: `Logger ${formatMetres(valueMm)} recorded at the shelter.`,
    },
    2,
  ), "departure", `logger-current-${state.timeMinutes}-${valueMm}`, "Current logger reading", "Explicit current logger observation retained at the shelter.");
}

export function recordGaugeCheckReading(state: VisitState, valueMm: number): VisitState {
  if (!state.gaugeCheckViewed || state.firstMaterialChangeTimeMinutes === null) return state;
  const next = {
    ...state,
    gaugeCheckReadingMm: valueMm,
    gaugeCheckReadingTimeMinutes: state.timeMinutes,
    gaugeCheckVerified: false,
  };
  return recordEvidence(withNote(
    next,
    {
      id: `gauge-check-reading-${state.timeMinutes}-${valueMm}`,
      label: "Independent gauge-check reading",
      detail: `Staff gauge ${formatMetres(valueMm)} recorded at the adjusted plate.`,
    },
    1,
  ), "datum", `gauge-check-reading-${state.timeMinutes}-${valueMm}`, "Independent gauge-check reading", "Explicit staff observation retained for the adjusted comparison.");
}

export function recordFreshGaugeObservation(
  state: VisitState,
  observation: "staff" | "logger",
  valueMm: number,
): VisitState {
  const observed = observation === "staff"
    ? recordGaugeCheckReading(state, valueMm)
    : recordCurrentLoggerReading(state, valueMm);
  return observed === state ? state : verifyGaugeAdjustment(observed);
}

export function recordSurvey(state: VisitState, origin: SurveyOrigin = "BMGS000902"): VisitState {
  if (!state.inspected[origin === "TBM 01" ? "benchmark-2" : "benchmark"]) return state;
  if (state.surveyPerformed) return repeatSurvey(state, origin);
  const surveyWaterGaugeReadingMm = currentWaterStageMm(state);
  const plateGraduationMm = currentPlateGraduationMm(state);
  const rows = createLevelBookRows(surveyWaterGaugeReadingMm, plateGraduationMm, origin);
  const checks = calculateSurveyChecks(rows);
  const next = {
    ...state,
    surveyPerformed: true,
    surveyWaterGaugeReadingMm,
    surveySnapshots: [{
      id: "survey-initial",
      kind: "initial" as const,
      time: formatTime(state.timeMinutes + 4),
      visitDate: state.visitDate,
      waterGaugeReadingMm: surveyWaterGaugeReadingMm,
      plateGraduationMm,
      origin,
      timeMinutes: state.timeMinutes,
      revision: state.observationRevision,
    }],
  };
  return recordEvidence(withNote(
    next,
    {
      id: "benchmark-survey",
      label: "Survey findings",
      detail: `Closed level book: BS ${formatSurveyMetres(checks.sumBsMm)}, FS ${formatSurveyMetres(checks.sumFsMm)}, rise ${formatSurveyMetres(checks.sumRiseMm)}, fall ${formatSurveyMetres(checks.sumFallMm)}, closure ${formatSurveyMetres(checks.closureMm)}. Gauge datum zero ${formatSurveyMetres(SURVEY_BOOK_FIXTURE.gaugeZeroGaugeMm)} gauge = ${formatSurveyMetres(SURVEY_BOOK_FIXTURE.gaugeZeroAhdMm)} AHD.`,
    },
    4,
  ), "datum", "survey-findings", "Survey findings", "Closed level-book evidence recorded.");
}

export function repeatSurvey(state: VisitState, origin: SurveyOrigin = "BMGS000902"): VisitState {
  if (!state.inspected[origin === "TBM 01" ? "benchmark-2" : "benchmark"]) return state;
  if (!state.surveyPerformed) return recordSurvey(state, origin);
  const currentWaterGaugeReadingMm = currentWaterStageMm(state);
  const plateReadingMm = currentPlateGraduationMm(state);
  const lastSnapshot = state.surveySnapshots.at(-1);
  const snapshot = {
    id: `survey-repeat-${state.surveySnapshots.length}`,
    kind: "repeat" as const,
    time: formatTime(state.timeMinutes + 4),
    visitDate: state.visitDate,
    waterGaugeReadingMm: currentWaterGaugeReadingMm,
    plateGraduationMm: plateReadingMm,
    origin,
    timeMinutes: state.timeMinutes,
    revision: state.observationRevision,
  };
  const next = { ...state, surveySnapshots: [...state.surveySnapshots, snapshot] };
  const rows = createLevelBookRows(snapshot.waterGaugeReadingMm, snapshot.plateGraduationMm, origin);
  const checks = calculateSurveyChecks(rows);
  return recordEvidence(withNote(
    next,
    {
      id: snapshot.id,
      label: "Repeat survey findings",
      detail: `Repeat book: stage ${formatSurveyMetres(snapshot.waterGaugeReadingMm)} gauge, plate ${formatSurveyMetres(snapshot.plateGraduationMm)} gauge, closure ${formatSurveyMetres(checks.closureMm)}.`,
    },
    4,
  ), "datum", snapshot.id, "Repeat survey findings", "Current physical plate and water observations retained.");
}

export function viewGaugeCheck(state: VisitState): VisitState {
  if (!state.surveyPerformed) return state;
  return { ...state, gaugeCheckViewed: true };
}

export function verifyGaugeAdjustment(state: VisitState): VisitState {
  const freshComparison = gaugeCheckObservationIsFresh(state) && currentLoggerObservationIsFresh(state);
  const staffMatchesCurrent = state.gaugeCheckReadingMm !== null
    && Math.abs(state.gaugeCheckReadingMm - currentGaugeReadingMm(state)) <= 1;
  const loggerMatchesCurrent = state.loggerCurrentReadingMm !== null
    && Math.abs(state.loggerCurrentReadingMm - currentLoggerReadingMm(state)) <= 1;
  if (!state.gaugeCheckViewed || state.adjustmentResult !== "correct" || !freshComparison || !staffMatchesCurrent || !loggerMatchesCurrent) return state;
  if (state.gaugeCheckVerified) return state;
  return recordEvidence(withNote(
    { ...state, gaugeCheckVerified: true },
    {
      id: "gauge-adjustment-verified",
      label: "Gauge adjustment verified",
      detail: `Fresh staff ${formatMetres(state.gaugeCheckReadingMm ?? 0)} and logger ${formatMetres(state.loggerCurrentReadingMm ?? 0)} observations agree after the last material change.`,
    },
    2,
  ), "datum", "gauge-adjustment-verified", "Gauge adjustment verified", "Fresh staff and logger observations agree at the adjusted comparison.");
}

export function applyGaugeAdjustment(
  state: VisitState,
  direction: AdjustmentDirection,
): VisitState {
  if (state.adjustmentAttempts >= MAX_ADJUSTMENT_ATTEMPTS) {
    return state;
  }

  const adjustmentMm = state.adjustmentMm + (direction === "up" ? FIXTURE.adjustmentMm : -FIXTURE.adjustmentMm);
  const result: AdjustmentResult = adjustmentMm === FIXTURE.adjustmentMm ? "correct" : "wrong";
  const next = {
    ...markMaterialChange(state),
    adjustmentMm,
    adjustmentAttempts: state.adjustmentAttempts + 1,
    wrongDirectionAdjustments: state.wrongDirectionAdjustments + (direction === "down" ? 1 : 0),
    previousAdjustmentMm: state.adjustmentMm,
    lastAdjustmentDirection: direction,
    lastAdjustmentEffect: (() => {
      const before = Math.abs(differenceFromLoggerMm(state));
      const after = Math.abs(differenceFromLoggerMm({ ...state, adjustmentMm }));
      return after > before ? "increased" : after < before ? "decreased" : "unchanged";
    })(),
    adjustmentResult: result,
    gaugeCheckVerified: false,
    departureReadingAccurate: false,
    instrument: { ...state.instrument, postCheckComplete: false },
  } satisfies VisitState;

  return recordEvidence(withNote(
    next,
    {
      id: `adjustment-${next.adjustmentAttempts}`,
      label: `${direction === "up" ? "Raised" : "Lowered"} gauge plate`,
      detail: `Gauge plate changed ${direction === "up" ? "up" : "down"} by 8 mm. Record a fresh staff and logger comparison before relying on the result.`,
    },
    3,
  ), "datum", `adjustment-${next.adjustmentAttempts}`, "Gauge adjustment", `Gauge plate changed ${direction}.`);
}

export function undoLastAdjustment(state: VisitState): VisitState {
  if (state.previousAdjustmentMm === null) return state;
  const adjustmentMm = state.previousAdjustmentMm;
  const next = {
    ...markMaterialChange(state),
    adjustmentMm,
    previousAdjustmentMm: null,
    lastAdjustmentDirection: null,
    lastAdjustmentEffect: null,
    adjustmentResult: adjustmentMm === FIXTURE.adjustmentMm ? "correct" : "unresolved",
    loggerCurrentReadingMm: null,
    loggerCurrentReadingTimeMinutes: null,
    gaugeCheckReadingMm: null,
    gaugeCheckReadingTimeMinutes: null,
    gaugeCheckVerified: false,
    departureReadingAccurate: false,
    departureLoggerReadingMm: null,
    departureLoggerReadingTimeMinutes: null,
    instrument: { ...state.instrument, postCheckComplete: false },
  } satisfies VisitState;

  return recordEvidence(withNote(
    next,
    {
      id: `undo-adjustment-${state.adjustmentAttempts}`,
      label: "Undid last adjustment",
      detail: "The previous gauge plate change was undone. Arrival evidence remains in the notebook.",
    },
    1,
  ), "datum", `undo-adjustment-${state.adjustmentAttempts}`, "Adjustment recovery", "The previous adjustment was undone without erasing arrival evidence.");
}

export function recordDepartureReading(state: VisitState, valueMm: number): VisitState {
  const next = {
    ...state,
    departureReadingMm: valueMm,
    departureReadingTimeMinutes: state.timeMinutes,
    departureReadingFresh: true,
    departureReadingAccurate: false,
    departureLoggerReadingMm: null,
    departureLoggerReadingTimeMinutes: null,
  };
  const paired = completeDepartureObservationPair(next);
  const loggerValue = paired.departureLoggerReadingMm;
  const detail = loggerValue === null
    ? `Staff gauge ${formatMetres(valueMm)} recorded. Record the current logger at the shelter before treating departure as complete.`
    : `Staff gauge ${formatMetres(valueMm)} recorded against the explicit logger observation ${formatMetres(loggerValue)}.`;
  return recordEvidence(withNote(
    paired,
    {
      id: `departure-reading-${state.timeMinutes}-${valueMm}`,
      label: "Departure reading",
      detail,
    },
    2,
  ), "departure", `departure-reading-${state.timeMinutes}-${valueMm}`, "Departure reading recorded.", detail);
}

export function addPhoto(
  state: VisitState,
  photo: PhotoCaptureInput,
): VisitState {
  if (state.photos.some((item) => item.id === photo.id)) return state;
  if (photo.id === "control-before" && state.control.disposition !== null) return state;
  if (photo.id === "control-after" && state.control.disposition === null) return state;
  const { captureTime, visitDate, ...photoRecord } = photo;
  const photoState = photoRecord.state;
  const next = {
    ...state,
    photos: [...state.photos, { ...photoRecord, state: photoState, visitDate: visitDate ?? state.visitDate, time: captureTime ?? formatTime(state.timeMinutes),
      observation: { timeMinutes: state.timeMinutes, revision: state.observationRevision,
        adjustmentMm: state.adjustmentMm, controlState: state.control.condition,
        controlSettled: state.control.settled, installedId: state.instrument.installedId } }],
    control: photo.id === "control-before"
      ? { ...state.control, beforePhotoTaken: true }
      : photo.id === "control-after"
        ? { ...state.control, afterPhotoTaken: true }
        : state.control,
  };
  return recordEvidence(withNote(
    next,
    { id: `photo-${photo.id}`, label: `Photograph: ${photo.location}`, detail: photoState },
    1,
  ), "photo", `photo-${photo.id}`, `Photograph: ${photo.location}`, photoState);
}

export function finishVisit(state: VisitState): VisitState {
  if (state.finished) return state;
  const adjustmentResolved = state.adjustmentResult === "correct" && state.gaugeCheckVerified;
  const detail = adjustmentResolved
    ? state.departureReadingMm === null
      ? "Gauge check resolved, but no departure reading was recorded."
      : "Gauge check resolved and departure evidence is available."
    : state.departureReadingMm === null
      ? "Visit closed with the issue unresolved and no departure reading recorded."
      : "Visit closed with the issue unresolved for follow-up; departure evidence is available.";
  return recordEvidence(withNote(
    { ...state, finished: true },
    {
      id: "visit-finished",
      label: "Visit closed",
      detail,
    },
    1,
  ), "departure", "visit-finished", "End review opened.", detail);
}

function appendInstrumentEvent(
  state: VisitState,
  action: InstrumentState["history"][number]["action"],
  id: string,
  detail: string,
): VisitState {
  if (state.instrument.history.some((event) => event.id === id)) return state;
  return {
    ...state,
    instrument: {
      ...state.instrument,
      history: [...state.instrument.history, { id, time: formatTime(state.timeMinutes), action, detail }],
    },
  };
}

export function inspectInstrument(state: VisitState): VisitState {
  if (!state.inspected.shelter || state.instrument.inspectionComplete) return state;
  const next = appendInstrumentEvent(
    { ...state, instrument: { ...state.instrument, inspectionComplete: true, identifiedInstalledId: state.instrument.installedId } },
    "identified",
    "instrument-identified",
    `${state.instrument.installedId} is installed. Certificate due ${state.instrument.records[state.instrument.installedId].certificateDue}.`,
  );
  return recordEvidence(
    withNote(next, {
      id: "instrument-identified",
      label: "Instrument identified",
      detail: `${state.instrument.installedId} is a water-level pressure sensor. The label date is ${state.instrument.records[state.instrument.installedId].certificateDue}. Inspect the current spare before exchanging it.`,
    }, 2),
    "instrument",
    "instrument-identified",
    "Instrument identified",
    "Installed instrument and certificate state recorded.",
  );
}

export function selectSpareInstrument(state: VisitState): VisitState {
  if (state.instrument.selectedSpareId !== null || state.instrument.exchangeComplete) return state;
  const next = appendInstrumentEvent(
    {
      ...state,
      instrument: {
        ...state.instrument,
        selectedSpareId: INSTRUMENT_FIXTURE.spareId,
        records: {
          ...state.instrument.records,
          [INSTRUMENT_FIXTURE.spareId]: { ...state.instrument.records[INSTRUMENT_FIXTURE.spareId], location: "carried" },
        },
      },
    },
    "selected",
    "instrument-spare-selected",
    `${INSTRUMENT_FIXTURE.spareId} selected from the vehicle inventory.`,
  );
  return recordEvidence(
    withNote(next, {
      id: "instrument-spare-selected",
      label: "Current spare selected",
      detail: `${INSTRUMENT_FIXTURE.spareId} has a current certificate at the start of this visit.`,
    }, 2),
    "instrument",
    "instrument-spare-selected",
    "Current spare selected",
    `${INSTRUMENT_FIXTURE.spareId} selected from the vehicle inventory.`,
  );
}

export function exchangeInstrument(state: VisitState): VisitState {
  if (!state.instrument.selectedSpareId || state.instrument.exchangeComplete) return state;
  const oldId = state.instrument.installedId;
  const newId = state.instrument.selectedSpareId;
  const records = {
    ...state.instrument.records,
    [oldId]: { ...state.instrument.records[oldId], location: "carried" as const, operationalStatus: "out-of-service" as const },
    [newId]: { ...state.instrument.records[newId], location: "installed" as const, operationalStatus: "in-service" as const },
  };
  const next = appendInstrumentEvent(
    {
      ...markMaterialChange(state),
      gaugeCheckVerified: false,
      departureReadingAccurate: false,
      instrument: {
        ...state.instrument,
        records,
        installedId: newId,
        exchangeComplete: true,
        removedInstrumentReturned: false,
      },
    },
    "exchanged",
    "instrument-exchanged",
    `${oldId} removed and carried out of service; ${newId} installed.`,
  );
  return recordEvidence(
    withNote(next, {
      id: "instrument-exchanged",
      label: "Instrument exchanged",
      detail: `${newId} installed. The removed ${oldId} is carried out of service until it is returned to the vehicle.`,
    }, 4),
    "instrument",
    "instrument-exchanged",
    "Instrument exchanged",
    `${oldId} disposition and ${newId} deployment recorded.`,
  );
}

export function returnRemovedInstrument(state: VisitState): VisitState {
  if (!state.instrument.exchangeComplete || state.instrument.removedInstrumentReturned) return state;
  const carried = Object.values(state.instrument.records).find((record) => record.location === "carried" && record.operationalStatus === "out-of-service");
  if (!carried) return state;
  const next = {
    ...state,
    instrument: {
      ...state.instrument,
      removedInstrumentReturned: true,
      records: {
        ...state.instrument.records,
        [carried.id]: { ...carried, location: "vehicle" as const },
      },
    },
  };
  return recordEvidence(withNote(next, {
    id: "instrument-returned",
    label: "Removed sensor returned",
    detail: `${carried.id} is tagged out of service and returned to the vehicle inventory.`,
  }, 2), "instrument", "instrument-returned", "Removed sensor returned", `${carried.id} retained in the vehicle inventory.`);
}

export function verifyInstrument(state: VisitState): VisitState {
  if (!state.instrument.exchangeComplete || state.instrument.postCheckComplete) return state;
  const next = appendInstrumentEvent(
    { ...state, instrument: { ...state.instrument, postCheckComplete: true } },
    "post-check",
    "instrument-post-check",
    `${state.instrument.installedId} installation inspected after exchange.`,
  );
  return recordEvidence(
    withNote(next, {
      id: "instrument-post-check",
      label: "Instrument post-check",
      detail: "The newly installed instrument was checked after deployment. The plate discrepancy remains a separate datum issue.",
    }, 3),
    "instrument",
    "instrument-post-check",
    "Instrument post-check",
    "Post-installation inspection recorded; supporting readings are assessed at visit review.",
  );
}

export function checkAdcpConfiguration(state: VisitState): VisitState {
  if (!state.inspected["deep-section"] || state.gauging.adcpConfigurationChecked) return state;
  return recordEvidence(
    withNote({ ...state, gauging: { ...state.gauging, adcpConfigurationChecked: true } }, {
      id: "adcp-configuration-check",
      label: "ADCP configuration check",
      detail: "Fictional moving-bed and transect configuration checks are recorded for this gauging section.",
    }, 2),
    "gauging",
    "adcp-configuration-check",
    "ADCP configuration check",
    "Configuration and moving-bed check retained.",
  );
}

export function selectGaugingEquipment(state: VisitState, methodId: GaugingMethodId): VisitState {
  if (!state.inspected.vehicle || state.carriedGaugingMethod === methodId) return state;
  return withNote({ ...state, carriedGaugingMethod: methodId }, {
    id: `gauging-equipment-${methodId}-${state.timeMinutes}`,
    label: "Gauging equipment selected",
    detail: `${methodId === "adv" ? "ADV / FlowTracker" : "ADCP"} selected from the vehicle inventory.`,
  }, 1);
}

export function returnGaugingEquipment(state: VisitState): VisitState {
  if (!state.inspected.vehicle || state.carriedGaugingMethod === null) return state;
  return withNote({ ...state, carriedGaugingMethod: null }, {
    id: `gauging-equipment-returned-${state.timeMinutes}`,
    label: "Gauging equipment returned",
    detail: "The carried gauging instrument was returned to the vehicle inventory.",
  }, 1);
}

export function takeFieldMeter(state: VisitState): VisitState {
  if (!state.inspected.vehicle || state.gauging.fieldMeterCarried) return state;
  return withNote({ ...state, gauging: { ...state.gauging, fieldMeterCarried: true } }, {
    id: 'field-meter-taken', label: 'Field meter taken',
    detail: 'Portable temperature and conductivity meter taken from the vehicle.',
  }, 1);
}

export function observeSpotCheck(state: VisitState, sectionId: GaugingSectionId): VisitState {
  const landmark = sectionId === 'deep' ? 'deep-section' : 'shallow-section';
  if (!state.inspected[landmark] || !state.gauging.fieldMeterCarried
    || state.carriedGaugingMethod !== GAUGING_METHOD_BY_SECTION[sectionId]
    || state.gauging.spotChecks[sectionId]) return state;
  const fixture = SPOT_CHECK_FIXTURE[sectionId];
  const observation = {
    sectionId, observedTimeMinutes: state.timeMinutes,
    referenceTemperatureC: fixture.referenceTemperatureC,
    conductivityMicroSPerCm: fixture.conductivityMicroSPerCm,
    instrumentTemperatureC: fixture.instrumentTemperatureC,
    records: [],
  };
  return recordEvidence(withNote({ ...state, gauging: { ...state.gauging,
    spotChecks: { ...state.gauging.spotChecks, [sectionId]: observation },
  } }, {
    id: `spot-observation-${sectionId}`, label: `${GAUGING_SECTION_DETAILS[sectionId].title} spot check`,
    detail: 'Independent temperature and conductivity display observed beside the acoustic sensor.',
  }, 1), 'gauging', `spot-observation-${sectionId}`, 'Spot check observed',
  'Independent field-meter display observed at the gauging section.');
}

export function recordSpotCheck(state: VisitState, sectionId: GaugingSectionId, reading: Omit<SpotCheckRecord, 'timeMinutes'>): VisitState {
  const observation = state.gauging.spotChecks[sectionId];
  if (!observation) return state;
  const values = [reading.referenceTemperatureC, reading.conductivityMicroSPerCm,
    reading.instrumentTemperatureC, reading.differenceC];
  if (values.some(value => !Number.isFinite(value))
    || reading.referenceTemperatureC < 0 || reading.referenceTemperatureC > 40
    || reading.instrumentTemperatureC < 0 || reading.instrumentTemperatureC > 40
    || reading.conductivityMicroSPerCm < 0 || reading.conductivityMicroSPerCm > 2000
    || reading.differenceC < 0 || reading.differenceC > 40) return state;
  const entry = { ...reading, timeMinutes: state.timeMinutes };
  const next = { ...state, timeMinutes: state.timeMinutes + 1,
    gauging: { ...state.gauging, spotChecks: { ...state.gauging.spotChecks,
      [sectionId]: { ...observation, records: [...observation.records, entry] },
    } },
  } satisfies VisitState;
  return recordEvidence(next, 'gauging', `spot-check-${sectionId}-${observation.records.length + 1}`,
    'Spot check entered', 'Field-meter and acoustic temperatures, conductivity and temperature difference recorded.');
}

export function recordGaugingAttempt(
  state: VisitState,
  sectionId: GaugingSectionId,
  methodId: GaugingMethodId,
): VisitState {
  const landmarkId = sectionId === "shallow" ? "shallow-section" : "deep-section";
  if (!state.inspected[landmarkId] || state.carriedGaugingMethod !== methodId) return state;
  const id = `gauging-${sectionId}-${methodId}-${state.gauging.attempts.length + 1}`;
  const configurationChecked = sectionId === "deep" ? state.gauging.adcpConfigurationChecked : true;
  const suitable = GAUGING_METHOD_BY_SECTION[sectionId] === methodId && configurationChecked && state.control.settled;
  const section = GAUGING_SECTION_DETAILS[sectionId];
  const stageGaugeMm = currentWaterStageMm(state);
  const stageAhdMm = SURVEY_BOOK_FIXTURE.gaugeZeroAhdMm + stageGaugeMm;
  const numericalQm3s = (methodId === "adv" ? SURVEY_BOOK_FIXTURE.shallowAdvFlowM3s : SURVEY_BOOK_FIXTURE.deepAdcpFlowM3s)
    + (state.control.settled ? 0 : 0.42);
  const ratingQm3s = dischargeFromStageMm(stageGaugeMm);
  const deviationPercent = ratingQm3s === 0 ? 0 : ((numericalQm3s - ratingQm3s) / ratingQm3s) * 100;
  const loggerObservation = state.fieldObservations.filter(observation => observation.kind === "logger"
    && observation.revision === state.observationRevision).at(-1);
  const attempt = {
    id,
    sectionId,
    methodId,
    suitable,
    stageGaugeMm,
    stageAhdMm,
    numericalQm3s,
    ratingQm3s,
    deviationPercent,
    uncertaintyPercent: SURVEY_BOOK_FIXTURE.illustrativeExpandedUncertaintyPercent,
    configurationChecked,
    controlState: state.control.condition,
    controlSettled: state.control.settled,
    enteredLoggerMm: loggerObservation?.valueMm ?? null,
    enteredRatingQm3s: loggerObservation?.ratingQm3s ?? null,
    loggerObservationId: loggerObservation?.id ?? null,
    plateAdjustmentMm: state.adjustmentMm,
    timeMinutes: state.timeMinutes,
    revision: state.observationRevision,
    outcome: !state.control.settled
      ? `${numericalQm3s.toFixed(2)} m3/s observed during pool drainage; non-steady flow cannot validate the rating.`
      : suitable
      ? `${section.methodLabel} ${numericalQm3s.toFixed(2)} m3/s; ${deviationPercent >= 0 ? "+" : ""}${deviationPercent.toFixed(1)}% from stage rating.`
      : sectionId === "deep" && methodId === "adcp" && !configurationChecked
        ? "ADCP configuration and moving-bed check incomplete."
        : "Method check not suitable for this section.",
    time: formatTime(state.timeMinutes + 3),
  };
  const next = {
    ...state,
    gauging: { ...state.gauging, attempts: [...state.gauging.attempts, attempt] },
  } satisfies VisitState;
  return recordEvidence(
    withNote(next, {
      id,
      label: `${section.title} measurement`,
      detail: `${attempt.outcome} Stage snapshot ${formatMetres(attempt.stageGaugeMm)} gauge / ${formatMetres(attempt.stageAhdMm)} AHD; uncertainty ${attempt.uncertaintyPercent}%. Result sheet retained for review.`,
    }, 3),
    "gauging",
    id,
    `${section.title} measurement`,
    attempt.outcome,
  );
}

export function recordIndependentGaugingCheck(state: VisitState): VisitState {
  if (state.gauging.attempts.length < 2 || state.gauging.independentCheckComplete) return state;
  const next = { ...state, gauging: { ...state.gauging, independentCheckComplete: true } };
  return recordEvidence(
    withNote(next, {
      id: "gauging-independent-check",
      label: "Independent gauging check",
      detail: "The distinct measurement results are retained together with their contemporaneous stage observations.",
    }, 3),
    "gauging",
    "gauging-independent-check",
    "Independent gauging check",
    "The recorded measurement results are available for comparison with the rating evidence.",
  );
}

export function reviewGauging(state: VisitState): VisitState {
  if (state.gauging.attempts.length < 1 || state.gauging.reviewComplete) return state;
  return recordEvidence(
    withNote({ ...state, gauging: { ...state.gauging, reviewComplete: true } }, {
      id: "gauging-review",
      label: "Gauging review",
      detail: "Valid observations are compared with the current rating. A low result is evidence for investigation, not permission to tune the result.",
    }, 2),
    "gauging",
    "gauging-review",
    "Gauging review",
    "Gauging evidence compared with the current rating.",
  );
}

/** Legacy replay action. The access checklist was removed on 23 September 2026. */
export function checkControlAccess(state: VisitState): VisitState { return state; }

export function setControlDisposition(state: VisitState, disposition: ControlDisposition): VisitState {
  if (!state.control.inspected || state.control.disposition !== null) return state;
  const condition = disposition === "clear" ? "cleared" : "reported";
  const next = {
    ...markMaterialChange(state),
    control: { ...state.control, disposition, condition, settled: disposition === "report", postCheckComplete: false },
    gaugeCheckVerified: false,
    departureReadingAccurate: false,
    instrument: { ...state.instrument, postCheckComplete: false },
  } satisfies VisitState;
  return recordEvidence(
    withNote(next, {
      id: `control-${disposition}`,
      label: disposition === "clear" ? "Control cleared" : "Control reported",
      detail: disposition === "clear"
        ? "The loose log was removed. The pool is draining."
        : "The obstruction was documented for follow-up without removing it.",
    }, 4),
    "control",
    `control-${disposition}`,
    disposition === "clear" ? "Control cleared" : "Control reported",
    disposition === "clear" ? "Movable debris removed and settling required." : "Valid report and follow-up route recorded.",
  );
}

export function settleControl(state: VisitState): VisitState {
  if (state.control.condition !== "cleared" || state.control.settled) return state;
  return recordEvidence(
    withNote({ ...state, control: { ...state.control, settled: true } }, {
      id: "control-settled",
      label: "Control settled",
      detail: "The visual pool drainage has settled. The post-clear stage is recorded separately from the obstructed-control gauging.",
    }, 3),
    "control",
    "control-settled",
    "Control settled",
    "Settled post-clear state recorded.",
  );
}

export function verifyControl(state: VisitState): VisitState {
  if (!state.control.disposition || state.control.postCheckComplete) return state;
  return recordEvidence(
    withNote({ ...state, control: { ...state.control, postCheckComplete: true } }, {
      id: "control-post-check",
      label: "Control post-check",
      detail: `The control was inspected after the action. Pool drainage: ${state.control.settled ? "settled" : "continuing"}.`,
    }, 3),
    "control",
    "control-post-check",
    "Control post-check",
    "Post-action control and stage check recorded.",
  );
}

export function markScoreSubmitted(state: VisitState, alias: string, total: number): VisitState {
  const cleanAlias = alias.trim();
  const nameLength = Array.from(cleanAlias).length;
  if (!state.finished || state.scoreSubmitted || nameLength < 1 || nameLength > 40 || !Number.isInteger(total) || total < 0 || total > 1000) return state;
  return { ...state, scoreSubmitted: true, scoreAlias: cleanAlias, scoreSubmittedTotal: total };
}

export function triggerEncounter(state: VisitState, encounterId: EncounterId): VisitState {
  if (state.activeEncounter || state.encountered[encounterId]) return state;
  return { ...state, activeEncounter: encounterId, fishingActive: false };
}

export function recordOptionalDiscovery(state: VisitState, discoveryId: OptionalDiscoveryId): VisitState {
  if (state.optionalDiscoveries[discoveryId]) return state;
  const details: Record<OptionalDiscoveryId, { label: string; detail: string }> = {
    "field-mug": {
      label: "Lost field mug",
      detail: "A battered field mug sits beneath a far-bank red gum. It is an optional site detail, not a work instruction.",
    },
    kookaburra: {
      label: "Kookaburra call",
      detail: "A kookaburra calls near the fishing point. The observation is optional and does not affect the professional record.",
    },
    "yowie-clue": {
      label: "Yowie clue",
      detail: "A broad track and broken twig mark an optional bush pocket. It does not reveal a visit answer.",
    },
  };
  const next = {
    ...state,
    optionalDiscoveries: { ...state.optionalDiscoveries, [discoveryId]: true },
  };
  return withNote(next, {
    id: `optional-${discoveryId}`,
    label: details[discoveryId].label,
    detail: details[discoveryId].detail,
  }, 1);
}

export function resolveEncounter(state: VisitState, encounterId: EncounterId): VisitState {
  if (state.activeEncounter !== encounterId) return state;
  return {
    ...state,
    activeEncounter: null,
    encountered: { ...state.encountered, [encounterId]: true },
  };
}

export function startFishing(state: VisitState): VisitState {
  if (state.fishingActive || state.activeEncounter) return state;
  return { ...state, fishingActive: true, fishingCasts: state.fishingCasts + 1 };
}

export function cancelFishing(state: VisitState): VisitState {
  if (!state.fishingActive) return state;
  return { ...state, fishingActive: false };
}

import type { ReadingObservation, ReadingRow, VisitState } from "./types";
import { spotCheckRecordAccurate } from './spot-check';
import { fieldSurveyIsAccurate } from '../field-survey';
import { isObservedSurveyRun, usesInstrumentObservationScoring } from '../rules-version';
import { LOGGER_FACE_FIXTURE } from '../instrument-fixture';
import { GCO_TOP_ABOVE_ORIFICE_MM, GCO_TOP_GAUGE_MM } from '../raw-head';
import { SURVEY_BOOK_FIXTURE } from './survey';

/** Scenario design assumptions, not an operating standard or measurement uncertainty. */
export const CLOSE_PAIR_MINUTES = 5;
export const READING_TOLERANCE_MM = 1;
export const RAW_HEAD_TOLERANCE_MM = 2;
export const BATTERY_TOLERANCE_MV = 100;
export const SCORE_RUBRIC = { arrival: 60, datum: 280, gauging: 100, control: 200, instrument: 200, photos: 100, departure: 60 } as const;
export type ScoreCategoryId = keyof typeof SCORE_RUBRIC;
export interface ScoreItem {
  id: string; category: ScoreCategoryId; label: string; earned: number; maximum: number; feedback: string;
}
export interface ScoreCategory { id: ScoreCategoryId; label: string; earned: number; maximum: number; detail: string }
export interface ScoreBreakdown { categories: ScoreCategory[]; items: ScoreItem[]; missed: ScoreItem[]; total: number; maximum: number }

const accurate = (entry: ReadingObservation | null | undefined): entry is ReadingObservation =>
  !!entry && Math.abs(entry.valueMm - entry.actualReadingMm) <= READING_TOLERANCE_MM;
const closePair = (row: ReadingRow) => !!row.staff && !!row.logger
  && row.staff.revision === row.logger.revision
  && Math.abs(row.staff.timeMinutes - row.logger.timeMinutes) <= CLOSE_PAIR_MINUTES;

/** The latest amendment at each physical revision supersedes that cell only.
 * Earlier physical states remain evidence, not editable claims about today's stage. */
function historicalPairs(state: VisitState): ReadingRow[] {
  const rows = new Map<string, ReadingRow>();
  for (const entry of state.fieldObservations) {
    const key = entry.rowId + ":" + entry.revision;
    const row = rows.get(key) ?? { id: entry.rowId, phase: entry.phase, staff: null, logger: null };
    rows.set(key, { ...row, [entry.kind]: entry });
  }
  return [...rows.values()];
}

function latestPerRevision<T extends { revision: number }>(entries: readonly T[]): Map<number, T> {
  return new Map(entries.map(entry => [entry.revision, entry]));
}

/** Replay establishes revisions. Only control clearance changes this authored
 * stage; plate correction and cabinet exchange leave the fixed GCO untouched. */
function stageAtRevision(state: VisitState, revision: number): number | null {
  if (!Number.isInteger(revision) || revision < 0 || revision > state.observationRevision) return null;
  return state.materialChanges.some(change => change.kind === 'control' && change.revision <= revision)
    ? SURVEY_BOOK_FIXTURE.settledWaterGaugeReadingMm : SURVEY_BOOK_FIXTURE.initialWaterGaugeReadingMm;
}

function instrumentObservationCredit(state: VisitState) {
  const checks = state.instrumentChecks ?? [];
  const raw = latestPerRevision(checks.filter(entry => entry.kind === 'raw'));
  const battery = latestPerRevision(checks.filter(entry => entry.kind === 'battery'));
  const gco = latestPerRevision(state.rawHeadObservations);
  const rawAccurate = (entry: (typeof checks)[number]) => {
    const stage = stageAtRevision(state, entry.revision);
    return stage !== null && Math.abs(entry.value - (stage - LOGGER_FACE_FIXTURE.orificeDatumMm)) <= RAW_HEAD_TOLERANCE_MM;
  };
  return {
    battery: [...battery.values()].some(entry => stageAtRevision(state, entry.revision) !== null
      && Math.abs(entry.value - LOGGER_FACE_FIXTURE.batteryVolts * 1000) <= BATTERY_TOLERANCE_MV),
    raw: [...raw.values()].some(rawAccurate),
    independent: [...gco.values()].some(entry => {
      const instrument = raw.get(entry.revision), stage = stageAtRevision(state, entry.revision);
      return !!instrument && rawAccurate(instrument) && stage !== null && entry.stageMm === stage
        && entry.correctedHeadMm !== undefined
        && Math.abs(entry.valueMm - (stage - GCO_TOP_GAUGE_MM)) <= RAW_HEAD_TOLERANCE_MM
        && entry.correctedHeadMm - entry.valueMm === GCO_TOP_ABOVE_ORIFICE_MM
        && Math.abs(entry.correctedHeadMm - (stage - LOGGER_FACE_FIXTURE.orificeDatumMm)) <= RAW_HEAD_TOLERANCE_MM
        && Math.abs(entry.correctedHeadMm - instrument.value) <= RAW_HEAD_TOLERANCE_MM;
    }),
  };
}

export function calculateScore(state: VisitState): ScoreBreakdown {
  const items: ScoreItem[] = [];
  const add = (id: string, category: ScoreCategoryId, label: string, maximum: number, earned: number | boolean, feedback: string) =>
    items.push({ id, category, label, maximum, earned: typeof earned === "boolean" ? earned ? maximum : 0 : Math.max(0, Math.min(maximum, earned)), feedback });
  const arrival = state.readingRows.find(row => row.phase === "arrival")!;
  const departure = state.readingRows.find(row => row.phase === "departure")!;
  const arrivalValid = (entry: ReadingObservation | null) => accurate(entry) && entry.revision === 0;
  add("arrival-staff", "arrival", "Arrival staff observation", 20, arrivalValid(arrival.staff),
    "Record the staff reading in Arrival before changing the plate, control or sensor. The initial plate reads 0.464 m.");
  add("arrival-logger", "arrival", "Arrival logger observation", 20, arrivalValid(arrival.logger),
    "Record the logger reading in Arrival before changing the site. Its initial water level is 0.456 m.");
  add("arrival-pair-time", "arrival", "Close arrival pair", 20,
    arrivalValid(arrival.staff) && arrivalValid(arrival.logger) && closePair(arrival),
    "Record both arrival instruments within five simulated minutes, in either order.");

  const initialSurveys = state.surveySnapshots.filter(snapshot =>
    (snapshot.fieldRun ? snapshot.fieldRun.plateMm === 992 && fieldSurveyIsAccurate(snapshot.fieldRun)
      : !isObservedSurveyRun(state.runId) && snapshot.plateGraduationMm === 992)
    && !state.materialChanges.some(change => change.kind === "plate" && change.timeMinutes < snapshot.timeMinutes));
  const surveyCredit = initialSurveys.some(snapshot => snapshot.origin === "BMGS000902") ? 60 : initialSurveys.length ? 35 : 0;
  add("datum-survey", "datum", "Establish the plate error", 60, surveyCredit,
    surveyCredit === 35 ? "TBM 01 established the offset. Refer the survey to permanent BMGS000902 for the remaining 25 marks."
      : "Survey the plate before moving it. Record both level setups and close to BMGS000902. Check the staff observations as well as closure.");
  add("datum-plate", "datum", "Correct the 8 mm low plate", 170, state.adjustmentMm === 8,
    "The plate began 8 mm low. Raise it by 8 mm so its graduations represent the established gauge datum.");
  add("datum-direction", "datum", "Correct first movement", 20,
    state.adjustmentMm === 8 && state.adjustmentAttempts === 1 && state.wrongDirectionAdjustments === 0,
    "Choose the supported upward movement first. Lowering or unnecessary repeat movements lose these marks even if later recovered.");
  const pairs = historicalPairs(state);
  const correctedPairs = pairs.filter(row => row.phase === "intermediate" && accurate(row.staff) && accurate(row.logger)
    && row.staff.adjustmentMm === 8 && row.logger.adjustmentMm === 8
    && row.staff.controlState !== "cleared" && row.logger.controlState !== "cleared" && closePair(row));
  add("datum-comparison", "datum", "Check the corrected plate", 30, correctedPairs.length > 0,
    "Record a close intermediate staff/logger pair after correcting the plate and before clearing the control. Both should read 0.456 m.");

  const preClear = state.gauging.attempts.filter(attempt => attempt.suitable && attempt.controlSettled && attempt.controlState !== "cleared");
  const secondMeasurement = new Set(preClear.map(attempt => attempt.id)).size >= 2;
  add("gauging-obstructed", "gauging", "Measure the obstructed control", 60, preClear.length > 0,
    "Make a suitable discharge measurement before clearing the log. The measured flow is about 20% below the obstructed stage rating. Post-clear measurements cannot replace this evidence.");
  const gaugedAfterDatum = preClear.some(attempt => attempt.plateAdjustmentMm === 8
    && initialSurveys.some(snapshot => snapshot.timeMinutes <= attempt.timeMinutes)
    && correctedPairs.some(row => row.staff!.timeMinutes <= attempt.timeMinutes && row.logger!.timeMinutes <= attempt.timeMinutes));
  add("gauging-sequence", "gauging", "Gauge after datum work", 10, gaugedAfterDatum,
    "For the sequence bonus, survey and correct the plate, record the corrected intermediate pair, then gauge before clearing the control.");
  add("gauging-independent", "gauging", "Second measurement check", 10, secondMeasurement,
    "For the bonus, make a second distinct suitable measurement before clearing the log. A repeat with the same method at the same section is valid.");
  const spotChecksBeforeGauging = preClear.length > 0 && preClear.every(attempt => {
    const observation = state.gauging.spotChecks[attempt.sectionId];
    if (!observation || observation.observedTimeMinutes > attempt.timeMinutes) return false;
    const latestRecord = observation.records.filter(record => record.timeMinutes < attempt.timeMinutes).at(-1);
    return !!latestRecord && spotCheckRecordAccurate(observation, latestRecord);
  });
  add('gauging-spot-check', 'gauging', 'Acoustic temperature spot check', 10, spotChecksBeforeGauging,
    'Before each method used, record the independent water temperature, conductivity, instrument temperature and their temperature difference at that section. Investigate a difference over 2 °C.');
  const reviewed = state.gauging.reviewComplete && preClear.some(attempt => {
    const logger = state.fieldObservations.find(entry => entry.id === attempt.loggerObservationId);
    return accurate(logger) && logger.revision === attempt.revision && attempt.enteredRatingQm3s !== null
      && attempt.numericalQm3s < attempt.enteredRatingQm3s * 0.85;
  });
  add("gauging-rating", "gauging", "Review the rating discrepancy", 10, reviewed,
    "Review the pre-clear gauging against the rating from an accurately entered current logger height. The low gauging supports investigation of the obstructed control.");

  add("control-inspection", "control", "Inspect the obstruction", 20, state.control.inspected,
    "Inspect the bedrock control and removable log.");
  add("control-clearance", "control", "Remove the obstruction", 150, state.control.condition === "cleared",
    "Remove the loose log obstruction. Reporting it alone retains the raised pool and does not resolve this scenario's main control fault.");
  add("control-post-check", "control", "Check the cleared control", 15,
    state.control.condition === "cleared" && state.control.settled && state.control.postCheckComplete,
    "Inspect the cleared control and allow the pool to settle. Another discharge measurement is not required.");
  const lowerPoolPair = pairs.some(row => row.phase === "intermediate" && accurate(row.staff) && accurate(row.logger)
    && row.staff.controlState === "cleared" && row.logger.controlState === "cleared"
    && row.staff.controlSettled && row.logger.controlSettled && closePair(row));
  add("control-intermediate", "control", "Record the lower pool", 15, lowerPoolPair,
    "Record a fresh intermediate staff/logger pair after removing the log and allowing the pool to settle. Departure readings are recorded separately.");

  add("instrument-identify", "instrument", "Identify the calibration due sensor", 20, state.instrument.identifiedInstalledId === "RV-101",
    "Inspect the installed sensor and its calibration record.");
  const observationScoring = usesInstrumentObservationScoring(state.runId);
  add("instrument-exchange", "instrument", "Complete the routine exchange", observationScoring ? 120 : 140,
    state.instrument.exchangeComplete && state.instrument.installedId === "RV-204",
    "Replace RV-101, due for routine calibration, with the current-certificate spare RV-204.");
  const sensorCheck = state.instrument.history.some(event => event.action === "post-check");
  add("instrument-post-check", "instrument", "Check the replacement", 20, sensorCheck,
    "Inspect the replacement installation after exchanging the sensor.");
  add("instrument-return", "instrument", "Retain the removed sensor", 20, state.instrument.removedInstrumentReturned,
    "Return the removed sensor to the vehicle tagged out of service for calibration.");
  if (observationScoring) {
    const observations = instrumentObservationCredit(state);
    add('instrument-battery', 'instrument', 'Battery voltage observation', 5, observations.battery,
      'Record the battery voltage from the logger within 0.1 V. The last amendment at each site revision is assessed.');
    add('instrument-raw', 'instrument', 'Raw instrument observation', 5, observations.raw,
      'Record the instrument raw head within 2 mm. Raw head is different from gauge height.');
    add('instrument-independent-head', 'instrument', 'Independent raw-head comparison', 10, observations.independent,
      'Measure above the fixed GCO top, add this site\'s 0.110 m correction and compare with a recorded raw instrument reading from the same site revision. Both heads must be accurate and agree within 2 mm.');
  }

  const photo = (id: string, predicate: (entry: NonNullable<VisitState["photos"][number]["observation"]>) => boolean = () => true) =>
    state.photos.some(item => item.id === id && !!item.observation && predicate(item.observation));
  add("photo-gauge-initial", "photos", "Initial gauge photograph", 15,
    photo("gauge-range", p => p.adjustmentMm === 0 && p.controlState !== "cleared"
      && !state.materialChanges.some(change => change.kind === "plate" && change.timeMinutes <= p.timeMinutes)),
    "Photograph the original gauge before plate movement and control clearance.");
  add("photo-gauge-corrected", "photos", "Corrected gauge photograph", 15,
    photo("gauge-corrected", p => p.adjustmentMm === 8 && p.controlState !== "cleared"),
    "Photograph the correctly raised plate while the control remains obstructed.");
  add("photo-gauge-final", "photos", "Lower pool gauge photograph", 15,
    photo("gauge-post-control", p => p.adjustmentMm === 8 && p.controlState === "cleared" && p.controlSettled),
    "Photograph the gauge after control clearance and pool settling, with the plate correctly set.");
  add("photo-cabinet-before", "photos", "Cabinet before exchange", 15,
    photo("cabinet-RV-101", p => p.installedId === "RV-101"), "Photograph the cabinet interior with RV-101 before its removal.");
  add("photo-cabinet-after", "photos", "Cabinet after exchange", 15,
    photo("cabinet-RV-204", p => p.installedId === "RV-204"), "Photograph the cabinet interior after RV-204 is installed.");
  add("photo-control-before", "photos", "Obstructed control photograph", 10,
    photo("control-before", p => p.controlState !== "cleared"), "Photograph the log on the control before removing it.");
  add("photo-control-after", "photos", "Cleared control photograph", 10,
    photo("control-after", p => p.controlState === "cleared"), "Photograph the control after the log is removed.");
  add("photo-exterior", "photos", "Shelter exterior photograph", 3, photo("shelter"), "Photograph the station exterior for the bonus.");
  add("photo-section", "photos", "Gauging section photograph", 2,
    photo("shallow-section") || photo("deep-section"), "Photograph a gauging section for the bonus.");

  const finalValid = (entry: ReadingObservation | null) => accurate(entry)
    && entry.revision === state.observationRevision && entry.controlSettled;
  add("departure-staff", "departure", "Final staff observation", 20, finalValid(departure.staff),
    "Record an accurate staff value in Departure after the last plate, control and sensor change.");
  add("departure-logger", "departure", "Final logger observation", 20, finalValid(departure.logger),
    "Record an accurate logger value in Departure after the last material change. An intermediate entry is not a departure entry.");
  add("departure-pair-time", "departure", "Close departure pair", 20,
    finalValid(departure.staff) && finalValid(departure.logger) && closePair(departure),
    "Record both departure values within five simulated minutes, in either order, after all changes and pool settling.");

  const labels: Record<ScoreCategoryId, string> = {
    arrival: "Arrival observations", datum: "Plate datum", gauging: "Pre-clear gauging",
    control: "Obstructed control", instrument: observationScoring ? "Instrument checks and exchange" : "Routine sensor exchange", photos: "Photographic evidence", departure: "Departure observations",
  };
  const categories = (Object.keys(SCORE_RUBRIC) as ScoreCategoryId[]).map(id => {
    const entries = items.filter(item => item.category === id);
    return { id, label: labels[id], maximum: SCORE_RUBRIC[id],
      earned: entries.reduce((sum, item) => sum + item.earned, 0),
      detail: entries.filter(item => item.earned < item.maximum).map(item => item.feedback).join(" ") || "All evidence retained for this category." };
  });
  return { categories, items, missed: items.filter(item => item.earned < item.maximum),
    total: items.reduce((sum, item) => sum + item.earned, 0), maximum: 1000 };
}

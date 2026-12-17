import type { GaugingSectionId, ReadingKind, ReadingObservation, ReadingRow, VisitState } from './domain/types';
import * as visit from './domain/state';
import { SITE, centre, terrainHeight, legacyTerrainHeight, SURVEY_MARKS, isFieldSite, type SiteId } from './site';
import { RAW_HEAD_REFERENCE } from './raw-head';
import { LOGGER_FACE_FIXTURE } from './instrument-fixture';
export { LOGGER_FACE_FIXTURE } from './instrument-fixture';
import { createFieldLevelRun, fieldLevelResults, fieldSetupComplete, levelSightComplete, checkSurveyBubble, checkStaffPlumb, levelSightChecked, LEVEL_SIGHTS, placeSurveyOccupation, recordLevelDistance, recordLevelSight, recordLevelWaterDepth } from './field-survey';
import { createSurveyOccupation } from './survey-occupation';
import { fieldSurveyTargets } from './survey-contacts';
import { surveySceneObstacles } from './scenery-layout';
import { turnSurveyScrew, type SurveyScrewIndex } from './survey-levelling';
import { turnStaffPlumb } from './staff-plumb';
import { BED_DEPTH_RUN_PREFIXES, LEVELLING_RUN_PREFIXES, STAFF_PLUMB_RUN_PREFIXES, isObservedSurveyRun, isPhysicalSurveyRun, usesGroundLevelBenchmark } from './rules-version';

/** The replay record contains actions and observations, never a client score. Readings use millimetres. */
export type VisitAction = { type: string; site: SiteId; value?: number | string; rowId?: string; kind?: ReadingKind;
  referenceTemperatureC?: number; conductivityMicroSPerCm?: number; instrumentTemperatureC?: number; differenceC?: number;
  setup?:1|2;instrumentHeightMm?:number;upperMm?:number;lowerMm?:number;
  x: number; z: number };
export const SURVEY_OCCUPATION_INTERACTION_RADIUS_M=2.2;
export type { ReadingKind, ReadingObservation, ReadingRow } from './domain/types';
export type FieldObservation = ReadingObservation;
export type ObservationField = ReadingObservation['field'];
export const readingRows = (state: VisitState): readonly ReadingRow[] => state.readingRows;
export const fieldObservations = (state: VisitState): readonly ReadingObservation[] => state.fieldObservations;

function recordReading(state: VisitState, rowId: string, kind: ReadingKind, valueMm: number): VisitState {
  const row = state.readingRows.find(item => item.id === rowId);
  requireCondition(row, 'Choose an existing reading row.');
  const prior = row[kind];
  const observation: ReadingObservation = {
    id: `observation-${state.fieldObservations.length + 1}`, rowId, kind, phase: row.phase,
    field: `${row.phase === 'intermediate' ? 'current' : row.phase}-${kind}`,
    valueMm, timeMinutes: state.timeMinutes, revision: state.observationRevision,
    corrects: prior?.id ?? null,
    actualStageMm: visit.currentWaterStageMm(state),
    actualReadingMm: kind === 'staff' ? visit.currentGaugeReadingMm(state) : visit.currentLoggerReadingMm(state),
    ratingQm3s: kind === 'logger' ? visit.dischargeFromStageMm(valueMm) : null,
    adjustmentMm: state.adjustmentMm, controlState: state.control.condition,
    controlSettled: state.control.settled, installedId: state.instrument.installedId,
  };
  const next: VisitState = { ...state, timeMinutes: state.timeMinutes + 1,
    readingRows: state.readingRows.map(item => item.id === rowId ? { ...item, [kind]: observation } : item),
    fieldObservations: [...state.fieldObservations, observation],
  };
  const arrival = next.readingRows.find(item => item.phase === 'arrival')!;
  const departure = next.readingRows.find(item => item.phase === 'departure')!;
  next.arrivalReadingMm = arrival.staff?.valueMm ?? null;
  next.arrivalReadingTimeMinutes = arrival.staff?.timeMinutes ?? null;
  next.loggerReadingSnapshotMm = arrival.logger?.valueMm ?? null;
  next.loggerReadingTimeMinutes = arrival.logger?.timeMinutes ?? null;
  next.departureReadingMm = departure.staff?.valueMm ?? null;
  next.departureReadingTimeMinutes = departure.staff?.timeMinutes ?? null;
  next.departureLoggerReadingMm = departure.logger?.valueMm ?? null;
  next.departureLoggerReadingTimeMinutes = departure.logger?.timeMinutes ?? null;
  if (kind === 'logger') {
    next.loggerCurrentReadingMm = valueMm;
    next.loggerCurrentReadingTimeMinutes = observation.timeMinutes;
  } else {
    next.gaugeCheckReadingMm = valueMm;
    next.gaugeCheckReadingTimeMinutes = observation.timeMinutes;
  }
  const accurate = (entry: ReadingObservation | null | undefined) => !!entry
    && entry.revision === next.observationRevision && entry.controlSettled
    && Math.abs(entry.valueMm - entry.actualReadingMm) <= 1;
  const latestStaff = next.fieldObservations.filter(item => item.kind === 'staff').at(-1);
  const latestLogger = next.fieldObservations.filter(item => item.kind === 'logger').at(-1);
  next.gaugeCheckVerified = next.adjustmentMm === 8 && accurate(latestStaff) && accurate(latestLogger);
  next.departureReadingFresh = !!departure.staff && !!departure.logger
    && departure.staff.revision === next.observationRevision && departure.logger.revision === next.observationRevision;
  next.departureReadingAccurate = next.departureReadingFresh && accurate(departure.staff) && accurate(departure.logger);
  return next;
}

export function loggerFace(state: VisitState) {
  const waterLevelMm = visit.currentLoggerReadingMm(state);
  return { batteryVolts: LOGGER_FACE_FIXTURE.batteryVolts, solarVolts:LOGGER_FACE_FIXTURE.solarVolts, rawLevelMm: waterLevelMm - LOGGER_FACE_FIXTURE.orificeDatumMm, waterLevelMm };
}
export const supportedActions = [
  'place-survey-occupation', 'record-level-distance',
  'take-level-kit', 'return-level-kit', 'start-level-run', 'record-level-sight', 'record-level-water-depth', 'adjust-level-screw', 'check-level-bubble', 'complete-level-run', 'abandon-level-run',
  'adjust-staff-fore', 'adjust-staff-side', 'check-staff-plumb',
  'record-reading', 'add-reading-row',
  'take-raw-tape', 'take-survey-staff', 'return-raw-tool', 'record-raw-head', 'record-corrected-head', 'record-instrument-raw', 'record-battery',
  'inspect', 'arrival-reading', 'logger-reading', 'survey', 'repeat-survey', 'view-gauge-check',
  'gauge-reading', 'adjust-up', 'adjust-down', 'undo-adjustment', 'departure-reading',
  'inspect-instrument', 'select-spare', 'exchange-instrument', 'return-instrument', 'verify-instrument',
  'select-adv', 'select-adcp', 'return-equipment', 'take-field-meter', 'observe-spot-check', 'record-spot-check',
  'check-adcp', 'measure', 'compare-gauging',
  'review-gauging', 'check-access', 'clear-control', 'report-control', 'settle-control',
  'verify-control', 'photo', 'finish', 'fish',
] as const;

const permitted: Record<string, readonly SiteId[]> = {
  'place-survey-occupation':['benchmark','benchmark-2'],'record-level-distance':['benchmark','benchmark-2'],
  'take-level-kit': ['vehicle'], 'return-level-kit': ['vehicle'], 'start-level-run': ['benchmark'],
  'record-level-sight': ['benchmark', 'benchmark-2'], 'record-level-water-depth': ['benchmark', 'benchmark-2'], 'complete-level-run': ['benchmark-2'], 'abandon-level-run': ['benchmark', 'benchmark-2'],
  'adjust-level-screw': ['benchmark', 'benchmark-2'], 'check-level-bubble': ['benchmark', 'benchmark-2'],
  'adjust-staff-fore': ['benchmark', 'benchmark-2'], 'adjust-staff-side': ['benchmark', 'benchmark-2'], 'check-staff-plumb': ['benchmark', 'benchmark-2'],
  'take-raw-tape': ['vehicle'], 'take-survey-staff': ['vehicle'], 'return-raw-tool': ['vehicle'],
  'record-raw-head': ['gco'],
  'record-corrected-head': ['gco'],
  'record-instrument-raw': ['shelter'],
  'record-battery': ['shelter'],
  'record-reading': ['gauge', 'shelter'],
  'arrival-reading': ['gauge'], 'logger-reading': ['shelter'],
  survey: ['benchmark', 'benchmark-2'], 'repeat-survey': ['benchmark', 'benchmark-2'],
  'view-gauge-check': ['gauge'], 'gauge-reading': ['gauge'], 'adjust-up': ['gauge'],
  'adjust-down': ['gauge'], 'undo-adjustment': ['gauge'], 'departure-reading': ['gauge'],
  'inspect-instrument': ['shelter'], 'select-spare': ['vehicle'], 'exchange-instrument': ['shelter'],
  'return-instrument': ['vehicle'], 'verify-instrument': ['shelter'], 'select-adv': ['vehicle'],
  'select-adcp': ['vehicle'], 'return-equipment': ['vehicle'], 'check-adcp': ['deep-section'],
  'take-field-meter': ['vehicle'], 'observe-spot-check': ['shallow-section', 'deep-section'],
  'record-spot-check': ['shallow-section', 'deep-section'],
  measure: ['shallow-section', 'deep-section'],
  'compare-gauging': ['shallow-section', 'deep-section', 'vehicle'],
  'review-gauging': ['shallow-section', 'deep-section', 'vehicle'],
  'check-access': ['control'], 'clear-control': ['control'], 'report-control': ['control'],
  'settle-control': ['control'], 'verify-control': ['control'], finish: ['vehicle'], fish: ['fishing'],
};

export const photoViews: Record<string, { site: SiteId; label: string }> = {
  surroundings: { site: 'vehicle', label: 'Site surroundings' },
  shelter: { site: 'shelter', label: 'Gauging station' },
  benchmark: { site: 'benchmark', label: 'BMGS000902 reference mark' },
  'benchmark-2': { site: 'benchmark-2', label: 'TBM 01 reference mark' },
  'cabinet-RV-101': { site: 'shelter', label: 'Cabinet before sensor exchange' },
  'cabinet-RV-204': { site: 'shelter', label: 'Cabinet after sensor exchange' },
  'gauge-range': { site: 'gauge', label: 'Staff gauge on arrival' },
  'gauge-corrected': { site: 'gauge', label: 'Staff gauge after adjustment' },
  'gauge-post-control': { site: 'gauge', label: 'Staff gauge after control clearance' },
  'shallow-section': { site: 'shallow-section', label: 'Wading section' },
  'deep-section': { site: 'deep-section', label: 'Gauging section' },
  'control-before': { site: 'control', label: 'Control before action' },
  'control-after': { site: 'control', label: 'Control after action' },
};

/** The authored section has a flat centre bed. Use the same bed function as the rendered scene. */
export function currentSectionDepthMetres(state: VisitState, sectionId: GaugingSectionId): number {
  const z = SITE[sectionId === 'shallow' ? 'shallow-section' : 'deep-section'].z;
  return Math.max(0, visit.currentWaterStageMm(state) / 1000 - terrainHeight(centre(z), z));
}

function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
function reading(value: VisitAction['value']): number {
  requireCondition(typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 10_000,
    'Enter a reading in metres with three decimal places.');
  return value;
}
/** Shared by the browser and server. Invalid or unavailable actions cannot alter the visit. */
export function applyVisitAction(state: VisitState, action: VisitAction): VisitState {
  requireCondition(action && typeof action === 'object', 'Invalid visit action.');
  requireCondition(!state.finished, 'This visit is closed. Start another visit to continue fieldwork.');
  requireCondition(typeof action.type === 'string' && (supportedActions as readonly string[]).includes(action.type), 'Unknown visit action.');
  requireCondition(Object.prototype.hasOwnProperty.call(SITE, action.site), 'Unknown site location.');
  if (action.type === 'add-reading-row') {
    requireCondition(Number.isFinite(action.x) && Number.isFinite(action.z), 'Invalid player position.');
    const number = state.readingRows.filter(row => row.phase === 'intermediate').length + 1;
    requireCondition(action.rowId === `intermediate-${number}` && action.kind === undefined && action.value === undefined,
      'Add the next intermediate reading row.');
    const row: ReadingRow = { id: action.rowId, phase: 'intermediate', staff: null, logger: null };
    return { ...state, readingRows: [...state.readingRows.filter(item => item.phase !== 'departure'), row,
      state.readingRows.find(item => item.phase === 'departure')!] };
  }
  const site = SITE[action.site];
  requireCondition(Number.isFinite(action.x) && Number.isFinite(action.z),'Invalid player position.');
  const physical=isPhysicalSurveyRun(state.runId),run=state.activeLevelRun;
  const occupationActions=['adjust-level-screw','check-level-bubble','adjust-staff-fore','adjust-staff-side','check-staff-plumb',
    'record-level-sight','record-level-water-depth','record-level-distance','complete-level-run','abandon-level-run'];
  if(physical&&action.type==='place-survey-occupation') {
    requireCondition(Object.keys(action).every(key=>['type','site','setup','instrumentHeightMm','x','z'].includes(key)), 'Invalid occupation fields.');
  } else if(physical&&occupationActions.includes(action.type)) {
    const liveSetup=run?.occupations?.[2]?2:1;
    if(action.type!=='abandon-level-run')requireCondition((action.site==='benchmark'?1:2)===liveSetup,
      'This saved setup is no longer occupied. Place the level again before observing it.');
    const occupation=run?.occupations?.[liveSetup];
    const nearOccupation=occupation&&Math.hypot(action.x-occupation.x,action.z-occupation.z)<=SURVEY_OCCUPATION_INTERACTION_RADIUS_M+.05;
    const nearMark=(['benchmark','benchmark-2'] as const).some(id=>Math.hypot(action.x-SITE[id].x,action.z-SITE[id].z)<=SITE[id].radius+.05);
    requireCondition(action.type==='abandon-level-run'?(nearOccupation||nearMark):nearOccupation,
      occupation?'Move closer to the level occupation.':'Place the level for this setup first.');
  } else requireCondition(Math.hypot(action.x-site.x,action.z-site.z)<=site.radius+.05,'Move closer to this object.');
  if(action.type==='record-level-distance')requireCondition(Object.keys(action).every(key=>['type','site','rowId','upperMm','lowerMm','x','z'].includes(key)), 'Invalid distance fields.');
  else if(action.type!=='place-survey-occupation')requireCondition(action.setup===undefined&&action.instrumentHeightMm===undefined&&action.upperMm===undefined&&action.lowerMm===undefined,'This action does not accept occupation or distance fields.');
  requireCondition(!permitted[action.type] || permitted[action.type].includes(action.site), 'This action belongs at another site location.');
  requireCondition(!(['survey', 'repeat-survey'].includes(action.type) && isObservedSurveyRun(state.runId)),
    'Use the level kit and record the observed staff sights.');
  let next = state;
  if (action.type === 'inspect') {
    requireCondition(isFieldSite(action.site), 'There is no site asset to inspect here.');
    return visit.inspectLandmark(state, action.site);
  }
  const observedChangePoint=usesGroundLevelBenchmark(state.runId)&&action.site==='benchmark-2'
    &&!!run?.occupations&&fieldSetupComplete(run,1)
    &&(occupationActions.includes(action.type)||action.type==='place-survey-occupation');
  requireCondition(action.site === 'fishing' || action.site === 'gco' || observedChangePoint || (isFieldSite(action.site) && state.inspected[action.site]), 'Inspect the object before using it.');
  switch (action.type) {
    case 'take-level-kit':
      requireCondition(!state.surveyKitCarried, 'The level kit is already carried.');
      next = { ...state, surveyKitCarried: true, timeMinutes: state.timeMinutes + 1 }; break;
    case 'return-level-kit':
      requireCondition(state.surveyKitCarried && !state.activeLevelRun, 'Finish or abandon the level run before returning the kit.');
      next = { ...state, surveyKitCarried: false, timeMinutes: state.timeMinutes + 1 }; break;
    case 'start-level-run':
      requireCondition(state.surveyKitCarried, 'Take the level kit from the vehicle.');
      requireCondition(!state.activeLevelRun, 'A level run is already open.');
      next = { ...state, timeMinutes: state.timeMinutes + 1, activeLevelRun: createFieldLevelRun(
        `field-run-${state.surveySnapshots.length + 1}`, state.observationRevision, state.timeMinutes,
        visit.currentWaterStageMm(state), visit.currentPlateGraduationMm(state),
        BED_DEPTH_RUN_PREFIXES.some(prefix => state.runId.startsWith(prefix)) ? 'bed-depth' : undefined,
        LEVELLING_RUN_PREFIXES.some(prefix => state.runId.startsWith(prefix)),
        STAFF_PLUMB_RUN_PREFIXES.some(prefix=>state.runId.startsWith(prefix)),physical,
        usesGroundLevelBenchmark(state.runId)?Math.round(SURVEY_MARKS.benchmark.contactElevation*1000):undefined) }; break;
    case 'place-survey-occupation': {
      const run=state.activeLevelRun;
      requireCondition(physical&&run?.occupations&&state.surveyKitCarried,'Start a current physical level run with the level kit.');
      requireCondition(run.revision===state.observationRevision,'The site changed during this run. Start a fresh run.');
      requireCondition((action.setup===1||action.setup===2)&&action.site===(action.setup===1?'benchmark':'benchmark-2'),'Choose the matching survey setup.');
      requireCondition(typeof action.instrumentHeightMm==='number','Enter the instrument height in millimetres.');
      const revision=Math.max(run.occupations[action.setup]?.revision??-1,...(run.supersededObservations??[])
        .filter(row=>row.kind==='occupation'&&row.setup===action.setup).map(row=>row.occupationRevision??-1))+1;
      const targets=fieldSurveyTargets(run.stageMm,run.plateMm,run.waterBedDepthMm??80,{x:action.x,z:action.z},run.benchmarkMm);
      const occupation=createSurveyOccupation(action.x,action.z,action.instrumentHeightMm,revision,targets,true,surveySceneObstacles(),run.benchmarkMm===undefined?legacyTerrainHeight:terrainHeight);
      if(run.benchmarkMm!==undefined&&action.setup===2)requireCondition(occupation.hiMm!==run.occupations[1]?.hiMm,'Choose a different telescope elevation for setup 2.');
      next={...state,timeMinutes:state.timeMinutes+1,activeLevelRun:placeSurveyOccupation(run,action.setup,occupation,state.timeMinutes,true)};break;
    }
    case 'adjust-staff-fore': case 'adjust-staff-side': case 'check-staff-plumb': {
      const run = state.activeLevelRun;
      requireCondition(run && run.staffPlumb && state.surveyKitCarried, 'Set up the staff for a current visit.');
      requireCondition(run.revision === state.observationRevision, 'The site changed during this run. Start a fresh run.');
      const sight = LEVEL_SIGHTS.find(s => s.id === action.rowId);
      requireCondition(sight && sight.site === action.site, 'This sight belongs at the other level setup.');
      requireCondition(sight.setup === 1 || fieldSetupComplete(run, 1), 'Record the first setup before moving the level.');
      requireCondition(levelSightChecked(run, sight.id), 'Centre and check the level bubble for this sight first.');
      requireCondition(action.kind === undefined, 'Choose a staff adjustment or plumb check.');
      if (action.type === 'check-staff-plumb') {
        requireCondition(action.value === undefined, 'Check staff plumb without entering a reading.');
        next = { ...state, timeMinutes: state.timeMinutes + 1, activeLevelRun: checkStaffPlumb(run, sight.id) }; break;
      }
      requireCondition(typeof action.value === 'number', 'Choose a staff angle from -5.0 to 5.0 degrees.');
      const staff = turnStaffPlumb(run.staffPlumb[sight.id], action.type === 'adjust-staff-fore' ? 'fore' : 'side', action.value);
      if (staff === run.staffPlumb[sight.id]) return state;
      next = { ...state, timeMinutes: state.timeMinutes + 1,
        activeLevelRun: { ...run, staffPlumb: { ...run.staffPlumb, [sight.id]: staff } } }; break;
    }
    case 'adjust-level-screw': {
      const run = state.activeLevelRun;
      requireCondition(run && run.levelling && state.surveyKitCarried, 'Set up the level for a current visit.');
      requireCondition(run.revision === state.observationRevision, 'The site changed during this run. Start a fresh run.');
      requireCondition(action.kind === undefined && /^screw-[012]$/.test(action.rowId ?? ''), 'Choose one of the three level screws.');
      requireCondition(typeof action.value === 'number', 'Choose a level screw setting from -12 to 12.');
      const setupId = action.site === 'benchmark' ? 1 : 2;
      requireCondition(setupId === 1 || fieldSetupComplete(run, 1), 'Record the first setup before moving the level.');
      const setup = turnSurveyScrew(run.levelling[setupId], Number(action.rowId!.slice(-1)) as SurveyScrewIndex, action.value);
      if (setup === run.levelling[setupId]) return state;
      next = { ...state, timeMinutes: state.timeMinutes + 1,
        activeLevelRun: { ...run, levelling: { ...run.levelling, [setupId]: setup } } }; break;
    }
    case 'check-level-bubble': {
      const run = state.activeLevelRun;
      requireCondition(run && run.levelling && state.surveyKitCarried, 'Set up the level for a current visit.');
      requireCondition(run.revision === state.observationRevision, 'The site changed during this run. Start a fresh run.');
      const sight = LEVEL_SIGHTS.find(s => s.id === action.rowId);
      requireCondition(sight && sight.site === action.site, 'This sight belongs at the other level setup.');
      requireCondition(action.value === undefined && action.kind === undefined, 'Check the bubble without entering a reading.');
      next = { ...state, timeMinutes: state.timeMinutes + 1, activeLevelRun: checkSurveyBubble(run, sight.id) }; break;
    }
    case 'record-level-sight': case 'record-level-water-depth': case 'record-level-distance': {
      const run = state.activeLevelRun;
      requireCondition(run && state.surveyKitCarried, 'Set up the level at the permanent mark.');
      requireCondition(run.revision === state.observationRevision, 'The site changed during this run. Start a fresh run.');
      const sight = LEVEL_SIGHTS.find(s => s.id === action.rowId);
      requireCondition(sight && sight.site === action.site, 'This sight belongs at the other level setup.');
      if(run.benchmarkMm!==undefined){
        const backsight=sight.setup===1?'bm-bs':'tbm-bs';
        requireCondition(sight.id===backsight||levelSightComplete(run,backsight),sight.setup===1?'Record the benchmark backsight first.':'Record the TBM 01 backsight first.');
      }
      next = { ...state, timeMinutes: state.timeMinutes + 1,
        activeLevelRun: action.type==='record-level-distance'
          ? (requireCondition(physical&&typeof action.upperMm==='number'&&typeof action.lowerMm==='number','Enter upper and lower staff hairs.'),recordLevelDistance(run,sight.id,action.upperMm,action.lowerMm,state.timeMinutes))
          : action.type === 'record-level-sight' ? recordLevelSight(run, sight.id, reading(action.value), state.timeMinutes)
          : recordLevelWaterDepth(run, sight.id, reading(action.value), state.timeMinutes) }; break;
    }
    case 'complete-level-run': {
      const run = state.activeLevelRun;
      requireCondition(run && run.revision === state.observationRevision, 'Finish a run observed under unchanged site conditions.');
      const result = fieldLevelResults(run);
      requireCondition(result.complete && result.plateMm !== null && result.stageMm !== null,
        run.occupations?'Record all eight staff sights, stadia distances and separate water depths before closing the run.':run.waterMethod === 'bed-depth' ? 'Record all eight staff sights and the separate water depths before closing the run.'
          : 'Record all eight staff sights before closing the run.');
      const snapshot = { id: run.id, kind: state.surveyPerformed ? 'repeat' as const : 'initial' as const,
        time: visit.formatTime(state.timeMinutes), visitDate: state.visitDate, waterGaugeReadingMm: result.stageMm,
        plateGraduationMm: result.plateMm, origin: 'BMGS000902' as const, timeMinutes: state.timeMinutes,
        revision: run.revision, fieldRun: run };
      const detail = `Eight observed sights${run.waterMethod === 'bed-depth' ? ' and two water depths' : ''}. Closure ${(result.closureMm! / 1000).toFixed(3)} m; SG1 ${(result.plateMm / 1000).toFixed(3)} m gauge.`;
      next = { ...state, activeLevelRun: null, surveyPerformed: true, surveyWaterGaugeReadingMm: result.stageMm,
        timeMinutes: state.timeMinutes + 1, surveySnapshots: [...state.surveySnapshots, snapshot],
        notes: [...state.notes, { id: run.id, time: snapshot.time, label: 'Level run', detail }],
        evidenceEvents: [...state.evidenceEvents, { id: run.id, category: 'datum', time: snapshot.time, label: 'Observed level run', detail }] }; break;
    }
    case 'abandon-level-run':
      requireCondition(state.activeLevelRun, 'No level run is open.');
      next = { ...state, activeLevelRun: null }; break;
    case 'take-raw-tape': case 'take-survey-staff':
      next = { ...state, rawHeadTool: action.type === 'take-raw-tape' ? 'tape' : 'staff', timeMinutes: state.timeMinutes + 1 }; break;
    case 'return-raw-tool':
      requireCondition(state.rawHeadTool !== null, 'No raw-head measuring tool is carried.');
      next = { ...state, rawHeadTool: null, timeMinutes: state.timeMinutes + 1 }; break;
    case 'record-raw-head':
      requireCondition(state.rawHeadTool !== null, 'Take a measuring tape or survey staff from the vehicle.');
      next = { ...state, rawHeadObservations: [...state.rawHeadObservations, {
        valueMm: reading(action.value), reference: RAW_HEAD_REFERENCE, method: state.rawHeadTool,
        timeMinutes: state.timeMinutes, stageMm: visit.currentWaterStageMm(state), revision: state.observationRevision,
      }], timeMinutes: state.timeMinutes + 1 }; break;
    case 'record-corrected-head': {
      const latest=state.rawHeadObservations.at(-1);
      requireCondition(latest&&latest.revision===state.observationRevision,'Record the current measurement to the GCO top first.');
      next={...state,rawHeadObservations:state.rawHeadObservations.map((item,index)=>index===state.rawHeadObservations.length-1?{...item,correctedHeadMm:reading(action.value)}:item)};break;
    }
    case 'record-instrument-raw': case 'record-battery': {
      const value=action.type==='record-battery'?Number(action.value):reading(action.value);
      requireCondition(Number.isInteger(value)&&value>=0&&value<=(action.type==='record-battery'?30000:10000),'Enter a valid instrument reading.');
      next={...state,instrumentChecks:[...(state.instrumentChecks??[]),{kind:action.type==='record-battery'?'battery' as const:'raw' as const,value,timeMinutes:state.timeMinutes,revision:state.observationRevision}]};break;
    }
    case 'record-reading':
      requireCondition(action.kind === 'staff' || action.kind === 'logger', 'Choose staff or logger.');
      requireCondition(action.site === (action.kind === 'staff' ? 'gauge' : 'shelter'), 'Read this instrument at its site location.');
      requireCondition(typeof action.rowId === 'string', 'Choose a reading row.');
      next = recordReading(state, action.rowId, action.kind, reading(action.value)); break;
    case 'arrival-reading':
      next = recordReading(state, 'arrival', 'staff', reading(action.value)); break;
    case 'logger-reading':
      next = recordReading(state, state.observationRevision === 0 ? 'arrival' : 'intermediate-1', 'logger', reading(action.value)); break;
    case 'survey': next = visit.recordSurvey(state, action.site === 'benchmark-2' ? 'TBM 01' : 'BMGS000902'); break;
    case 'repeat-survey': next = visit.repeatSurvey(state, action.site === 'benchmark-2' ? 'TBM 01' : 'BMGS000902'); break;
    case 'view-gauge-check': next = visit.viewGaugeCheck(state); break;
    case 'gauge-reading': next = recordReading(state, 'intermediate-1', 'staff', reading(action.value)); break;
    case 'adjust-up': case 'adjust-down':
      next = visit.applyGaugeAdjustment(state, action.type === 'adjust-up' ? 'up' : 'down'); break;
    case 'undo-adjustment':
      next = visit.undoLastAdjustment(state);
      if (next !== state) next = { ...next, departureReadingFresh: false };
      break;
    case 'departure-reading': next = recordReading(state, 'departure', 'staff', reading(action.value)); break;
    case 'inspect-instrument': next = visit.inspectInstrument(state); break;
    case 'select-spare': next = visit.selectSpareInstrument(state); break;
    case 'exchange-instrument': next = visit.exchangeInstrument(state); break;
    case 'return-instrument': next = visit.returnRemovedInstrument(state); break;
    case 'verify-instrument': next = visit.verifyInstrument(state); break;
    case 'select-adv': case 'select-adcp': next = visit.selectGaugingEquipment(state, action.type === 'select-adv' ? 'adv' : 'adcp'); break;
    case 'return-equipment': next = visit.returnGaugingEquipment(state); break;
    case 'take-field-meter': next = visit.takeFieldMeter(state); break;
    case 'observe-spot-check':
      next = visit.observeSpotCheck(state, action.site === 'deep-section' ? 'deep' : 'shallow'); break;
    case 'record-spot-check': {
      const { referenceTemperatureC, conductivityMicroSPerCm, instrumentTemperatureC, differenceC } = action;
      requireCondition([referenceTemperatureC, conductivityMicroSPerCm, instrumentTemperatureC, differenceC]
        .every(value => typeof value === 'number' && Number.isFinite(value)), 'Enter all four spot-check values.');
      next = visit.recordSpotCheck(state, action.site === 'deep-section' ? 'deep' : 'shallow', {
        referenceTemperatureC: referenceTemperatureC!, conductivityMicroSPerCm: conductivityMicroSPerCm!,
        instrumentTemperatureC: instrumentTemperatureC!, differenceC: differenceC!,
      }); break;
    }
    case 'check-adcp':
      requireCondition(state.carriedGaugingMethod === 'adcp', 'Bring the ADCP from the vehicle.');
      next = visit.checkAdcpConfiguration(state); break;
    case 'measure':
      requireCondition(state.carriedGaugingMethod !== null, 'Select gauging equipment at the vehicle.');
      next = visit.recordGaugingAttempt(state, action.site === 'shallow-section' ? 'shallow' : 'deep', state.carriedGaugingMethod); break;
    case 'compare-gauging': next = visit.recordIndependentGaugingCheck(state); break;
    case 'review-gauging': next = visit.reviewGauging(state); break;
    // Retain old action logs without restoring the removed checklist or points.
    case 'check-access': return visit.checkControlAccess(state);
    case 'clear-control': case 'report-control':
      next = visit.setControlDisposition(state, action.type === 'clear-control' ? 'clear' : 'report'); break;
    case 'settle-control': next = visit.settleControl(state); break;
    case 'verify-control': next = visit.verifyControl(state); break;
    case 'photo': {
      requireCondition(typeof action.value === 'string' && Object.prototype.hasOwnProperty.call(photoViews, action.value), 'Unknown evidence view.');
      const view = photoViews[action.value];
      requireCondition(view.site === action.site, 'Capture this evidence at its site location.');
      if (action.value.startsWith('cabinet-')) requireCondition(action.value === `cabinet-${state.instrument.installedId}`, 'The installed instrument has changed.');
      if (action.value === 'gauge-range') requireCondition(state.adjustmentMm === 0 && state.control.condition !== 'cleared', 'This view belongs to the plate before movement or control clearance.');
      if (action.value === 'gauge-corrected') requireCondition(state.adjustmentMm !== 0 && state.control.condition !== 'cleared', 'This view belongs to the moved plate before control clearance.');
      if (action.value === 'gauge-post-control') requireCondition(state.control.condition === 'cleared', 'The control has not been cleared.');
      next = visit.addPhoto(state, {
        id: action.value, location: view.label, thumbnail: '',
        state: `Fictional site view. Control: ${state.control.condition}; plate movement: ${state.adjustmentMm > 0 ? '+' : ''}${state.adjustmentMm} mm; installed sensor: ${state.instrument.installedId}.`,
      }); break;
    }
    case 'finish': next = visit.finishVisit(state); break;
    case 'fish': next = visit.cancelFishing(visit.startFishing(state)); break;
  }
  requireCondition(next !== state, 'This action is already recorded or its required evidence is incomplete.');
  if (['adjust-up', 'adjust-down', 'undo-adjustment', 'exchange-instrument', 'clear-control'].includes(action.type)) {
    const revision = state.observationRevision + 1;
    const kind = action.type === 'exchange-instrument' ? 'instrument' : action.type === 'clear-control' ? 'control' : 'plate';
    next = { ...next, observationRevision: revision,
      materialChanges: [...state.materialChanges, { kind, revision, timeMinutes: state.timeMinutes }],
      gaugeCheckVerified: false, departureReadingFresh: false, departureReadingAccurate: false };
  }
  return next;
}

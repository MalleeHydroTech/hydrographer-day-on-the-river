import { describe, expect, it } from 'vitest';
import { calculateScore, CLOSE_PAIR_MINUTES } from '../src/domain/score';
import { createInitialVisitState, currentGaugeReadingMm, currentWaterStageMm, dischargeFromStageMm, markScoreSubmitted } from '../src/domain/state';
import { calculateSurveyChecks, createLevelBookRows } from '../src/domain/survey';
import { SPOT_CHECK_FIXTURE } from '../src/domain/spot-check';
import { SITE, type SiteId } from '../src/site';
import { applyVisitAction, currentSectionDepthMetres, fieldObservations, loggerFace, readingRows, type VisitAction } from '../src/visit';
import { RUN_ID_PREFIX } from '../src/rules-version';
import { appendPhysicalSurveyRoute } from './fixtures/physical-survey-route';

const initial = (runId = 'test-run') => createInitialVisitState({ now: new Date('2026-09-19T03:00:00Z'), runId });
function action(type: string, site: SiteId, value?: number | string, extra: Partial<VisitAction> = {}): VisitAction {
  return { type, site, x: SITE[site].x, z: SITE[site].z, ...(value === undefined ? {} : { value }), ...extra };
}
function fixture(manualSurvey = false) {
  let state = initial(manualSurvey ? `${RUN_ID_PREFIX}maximum-route-test` : 'test-run');
  const actions: VisitAction[] = [];
  const take = (type: string, site: SiteId, value?: number | string, extra: Partial<VisitAction> = {}) => {
    const entry = action(type, site, value, extra); state = applyVisitAction(state, entry); actions.push(entry);
  };
  const inspect = (site: SiteId) => take('inspect', site);
  const read = (rowId: string, kind: 'staff' | 'logger', value: number) =>
    take('record-reading', kind === 'staff' ? 'gauge' : 'shelter', value, { rowId, kind });
  return { get state() { return state; }, actions, take, inspect, read };
}
interface RouteOptions { temporary?: boolean; second?: boolean; secondSame?: boolean; photos?: boolean; wrongFirst?: boolean; loggerFirst?: boolean; exchangeFirst?: boolean; postPair?: boolean; manualSurvey?: boolean }
function complete(options: RouteOptions = {}) {
  const f = fixture(options.manualSurvey);
  const photo = (site: SiteId, id: string) => { if (options.photos !== false) f.take('photo', site, id); };
  const spot = (sectionId: 'shallow' | 'deep') => {
    const site = sectionId === 'deep' ? 'deep-section' : 'shallow-section';
    const readings = SPOT_CHECK_FIXTURE[sectionId];
    f.take('observe-spot-check', site);
    f.take('record-spot-check', site, undefined, {
      referenceTemperatureC: readings.referenceTemperatureC,
      conductivityMicroSPerCm: readings.conductivityMicroSPerCm,
      instrumentTemperatureC: readings.instrumentTemperatureC,
      differenceC: Math.abs(readings.instrumentTemperatureC - readings.referenceTemperatureC),
    });
  };
  f.inspect('vehicle');
  f.take('take-field-meter', 'vehicle');
  if (options.manualSurvey) f.take('take-level-kit', 'vehicle');
  if (options.loggerFirst) {
    f.inspect('shelter'); f.read('arrival', 'logger', 456);
    f.inspect('gauge'); f.read('arrival', 'staff', 464);
  } else {
    f.inspect('gauge'); f.read('arrival', 'staff', 464);
    f.inspect('shelter'); f.read('arrival', 'logger', 456);
  }
  photo('gauge', 'gauge-range'); photo('shelter', 'cabinet-RV-101'); photo('shelter', 'shelter');
  f.take('inspect-instrument', 'shelter');
  const exchange = () => {
    f.take('select-spare', 'vehicle'); f.take('exchange-instrument', 'shelter');
    photo('shelter', 'cabinet-RV-204'); f.take('verify-instrument', 'shelter'); f.take('return-instrument', 'vehicle');
  };
  if (options.exchangeFirst) exchange();
  const mark = options.manualSurvey ? 'benchmark' : options.temporary ? 'benchmark-2' : 'benchmark';
  f.inspect(mark);
  if (options.manualSurvey) {
    appendPhysicalSurveyRoute(f.take);
  } else f.take('survey', mark);
  if (options.wrongFirst) { f.take('adjust-down', 'gauge'); f.take('undo-adjustment', 'gauge'); }
  f.take('adjust-up', 'gauge');
  f.read('intermediate-1', 'staff', 456); f.read('intermediate-1', 'logger', 456);
  photo('gauge', 'gauge-corrected');
  f.take('select-adv', 'vehicle'); f.inspect('shallow-section'); spot('shallow'); f.take('measure', 'shallow-section');
  photo('shallow-section', 'shallow-section'); f.take('review-gauging', 'shallow-section');
  if (options.second !== false) {
    if (options.secondSame) {
      f.take('measure', 'shallow-section'); f.take('compare-gauging', 'shallow-section');
    } else {
      f.take('select-adcp', 'vehicle'); f.inspect('deep-section'); spot('deep'); f.take('check-adcp', 'deep-section');
      f.take('measure', 'deep-section'); f.take('compare-gauging', 'deep-section');
    }
  }
  f.inspect('control'); photo('control', 'control-before');
  f.take('clear-control', 'control'); f.take('settle-control', 'control');
  photo('control', 'control-after'); f.take('verify-control', 'control'); photo('gauge', 'gauge-post-control');
  if (options.postPair !== false) {
    f.take('add-reading-row', 'gauge', undefined, { rowId: 'intermediate-2' });
    f.read('intermediate-2', 'staff', 406); f.read('intermediate-2', 'logger', 406);
  }
  if (!options.exchangeFirst) exchange();
  if (options.manualSurvey) {
    f.take('take-raw-tape', 'vehicle');
    f.take('record-raw-head', 'gco', 546);
    f.take('record-corrected-head', 'gco', 656);
    f.take('record-instrument-raw', 'shelter', 656);
    f.take('record-battery', 'shelter', 13200);
  }
  if (options.loggerFirst) { f.read('departure', 'logger', 406); f.read('departure', 'staff', 406); }
  else { f.read('departure', 'staff', 406); f.read('departure', 'logger', 406); }
  f.take('finish', 'vehicle');
  return f;
}
const earned = (state: ReturnType<typeof initial>, id: string) => calculateScore(state).items.find(item => item.id === id)!.earned;

describe('free-choice hydrometric visit rules', () => {
  it.each(['clear-control','report-control'])('allows %s after inspection without the removed access checklist',type=>{
    const f=fixture();f.inspect('control');
    expect(f.state.control.accessChecked).toBe(false);
    f.take(type,'control');
    expect(f.state.control.condition).toBe(type==='clear-control'?'cleared':'reported');
    expect(f.state.control.accessChecked).toBe(false);
    const score=calculateScore(f.state);
    expect(score.items.some(item=>item.id==='control-access')).toBe(false);
    expect(score.items.find(item=>item.id==='control-inspection')).toMatchObject({earned:20,maximum:20});
    expect(score.maximum).toBe(1000);
  });

  it('accepts a legacy access action without changing the visit or score',()=>{
    const f=fixture();f.inspect('control');
    const before=f.state,score=calculateScore(before);
    expect(()=>applyVisitAction(initial(),action('check-access','control'))).toThrow(/Inspect/);
    expect(()=>applyVisitAction(before,action('check-access','vehicle'))).toThrow(/another site/);
    f.take('check-access','control');
    expect(f.state).toBe(before);
    expect(calculateScore(f.state)).toEqual(score);
    f.take('clear-control','control');
    expect(f.state.control.condition).toBe('cleared');
  });

  it('does not award access points from an old replay flag',()=>{
    const state=initial(),legacy={...state,control:{...state.control,accessChecked:true}};
    expect(calculateScore(legacy)).toEqual(calculateScore(state));
  });

  it('retains the full 1000-point route without an access action',()=>{
    const f=complete();
    expect(f.actions.some(entry=>entry.type==='check-access')).toBe(false);
    expect(f.state.control.accessChecked).toBe(false);
    expect(calculateScore(f.state)).toMatchObject({total:1000,maximum:1000,missed:[]});
  });

  it('permits the full 1000-point modern visit with eight observed survey sights and identical replay', () => {
    const f = complete({ manualSurvey: true });
    expect(f.state.runId.startsWith(RUN_ID_PREFIX)).toBe(true);
    expect(f.actions.filter(entry => entry.type === 'record-level-sight')).toHaveLength(8);
    expect(f.actions.filter(entry=>entry.type==='record-level-water-depth')).toHaveLength(2);
    expect(f.actions.filter(entry => entry.type === 'check-level-bubble')).toHaveLength(8);
    expect(f.actions.filter(entry => entry.type === 'check-staff-plumb')).toHaveLength(8);
    expect(f.actions.some(entry => ['survey', 'repeat-survey'].includes(entry.type))).toBe(false);
    expect(f.state.surveySnapshots[0]).toMatchObject({ plateGraduationMm: 992, waterGaugeReadingMm: 456, origin: 'BMGS000902' });
    expect(f.state.finished).toBe(true);
    expect(calculateScore(f.state)).toMatchObject({ total: 1000, maximum: 1000, missed: [] });
    const replayed = f.actions.reduce(applyVisitAction, initial(f.state.runId));
    expect(replayed).toEqual(f.state);
    expect(calculateScore(replayed)).toMatchObject({ total: 1000, maximum: 1000, missed: [] });
  });

  it('retains the full server-confirmed Name, including one character and forty Unicode code points', () => {
    const finished = { ...initial(), finished: true };
    const longUnicodeName = Array.from({ length: 40 }, (_, index) => String.fromCodePoint(0x10400 + index)).join('');
    for (const name of ['李', 'Alexandria River-Smith', longUnicodeName]) {
      const submitted = markScoreSubmitted(finished, name, 240);
      expect(submitted.scoreSubmitted).toBe(true);
      expect(submitted.scoreAlias).toBe(name);
      expect(submitted.scoreSubmittedTotal).toBe(240);
      expect(markScoreSubmitted(submitted, 'Another Name', 999)).toBe(submitted);
    }
    expect(markScoreSubmitted(finished, longUnicodeName + 'A', 240)).toBe(finished);
    expect(markScoreSubmitted(finished, '', 240)).toBe(finished);
    const unfinished = initial();
    expect(markScoreSubmitted(unfinished, '李', 240)).toBe(unfinished);
  });

  it.each([false, true])('earns 1000 with either pair order (logger first: %s), no post-clear gauging and only the permanent mark', loggerFirst => {
    const f = complete({ loggerFirst });
    expect(calculateScore(f.state).total).toBe(1000);
    expect(calculateScore(f.state).missed).toEqual([]);
    expect(f.state.inspected['benchmark-2']).toBe(false);
    expect(f.state.gauging.attempts).toHaveLength(2);
    expect(f.state.gauging.attempts.every(attempt => attempt.controlState === 'original')).toBe(true);
    expect(f.state.arrivalReadingMm).toBe(464);
    expect(f.state.loggerReadingSnapshotMm).toBe(456);
    expect(f.state.departureReadingMm).toBe(406);
    expect(f.state.departureLoggerReadingMm).toBe(406);
    const replay = f.actions.reduce(applyVisitAction, initial());
    expect(replay).toEqual(f.state);
  });

  it('a single valid pre-clear measurement completes the visit and loses only the independent bonus', () => {
    const f = complete({ second: false });
    expect(calculateScore(f.state).total).toBe(990);
    expect(calculateScore(f.state).missed.map(item => item.id)).toEqual(['gauging-independent']);
    expect(f.state.control.postCheckComplete).toBe(true);
  });

  it('earns 1000 using two ADV measurements without requiring ADCP or the deep section', () => {
    const f = complete({ secondSame: true });
    expect(calculateScore(f.state).total).toBe(1000);
    expect(f.state.gauging.attempts.map(attempt => attempt.methodId)).toEqual(['adv', 'adv']);
    expect(f.state.inspected['deep-section']).toBe(false);
  });

  it('TBM-only survey is valid, closes on TBM 01 and earns partial reference credit', () => {
    const f = complete({ temporary: true });
    expect(calculateScore(f.state).total).toBe(975);
    expect(f.state.inspected.benchmark).toBe(false);
    expect(f.state.surveySnapshots[0].origin).toBe('TBM 01');
    const book = createLevelBookRows(456, 992, 'TBM 01');
    expect(book[0].point).toBe('TBM 01'); expect(book.at(-1)?.point).toBe('TBM 01');
    expect(book.some(row => row.point === 'BMGS000902')).toBe(false);
    expect(calculateSurveyChecks(book).closed).toBe(true);
    expect(calculateScore(f.state).missed[0].feedback).toContain('25 marks');
  });

  it('departure readings cannot replace the fresh lower-pool intermediate pair', () => {
    const f = complete({ postPair: false });
    expect(calculateScore(f.state).total).toBe(985);
    expect(calculateScore(f.state).missed.map(item => item.id)).toEqual(['control-intermediate']);
  });

  it('can repeat a temporary survey from the permanent mark without visiting both first', () => {
    const f = fixture(); f.inspect('benchmark-2'); f.take('survey', 'benchmark-2');
    expect(earned(f.state, 'datum-survey')).toBe(35);
    f.inspect('benchmark'); f.take('repeat-survey', 'benchmark');
    expect(earned(f.state, 'datum-survey')).toBe(60);
    expect(f.state.surveySnapshots.map(snapshot => snapshot.origin)).toEqual(['TBM 01', 'BMGS000902']);
  });

  it.each(['BMGS000902', 'TBM 01'] as const)('keeps a closed survey at changed stage and plate for %s', origin => {
    const rows = createLevelBookRows(406, 1000, origin);
    expect(calculateSurveyChecks(rows).closed).toBe(true);
    expect(rows.filter(row => row.point === 'WL1').every(row => row.rlGaugeMm === 406)).toBe(true);
    expect(rows.filter(row => row.point === 'SG1').every(row => row.rlGaugeMm === 1000)).toBe(true);
  });

  it('sensor exchange may occur before plate/control work without invalidating its completed installation check', () => {
    const f = complete({ exchangeFirst: true });
    expect(calculateScore(f.state).total).toBe(1000);
    expect(f.state.materialChanges.map(change => change.kind)).toEqual(['instrument', 'plate', 'control']);
  });

  it('allows a wrong direction and recovery while retaining an earned-rubric penalty', () => {
    const f = complete({ wrongFirst: true });
    expect(currentGaugeReadingMm(f.state)).toBe(406);
    expect(calculateScore(f.state).total).toBe(980);
    expect(calculateScore(f.state).missed.map(item => item.id)).toEqual(['datum-direction']);
  });

  it('starts with exactly three blank pairs and never records a logger by inspection', () => {
    const f = fixture(); f.inspect('shelter');
    expect(readingRows(f.state).map(row => [row.id, row.staff, row.logger])).toEqual([
      ['arrival', null, null], ['intermediate-1', null, null], ['departure', null, null],
    ]);
    expect(f.state.loggerReadingSnapshotMm).toBeNull();
    expect(f.state.loggerCurrentReadingMm).toBeNull();
    expect(fieldObservations(f.state)).toEqual([]);
  });

  it('adds ordered intermediate rows without requiring physical asset access or entering observations', () => {
    const f = fixture();
    for (let n = 2; n <= 25; n++) f.take('add-reading-row', 'vehicle', undefined, { rowId: 'intermediate-' + n, x: 70, z: 70 });
    expect(readingRows(f.state)).toHaveLength(27);
    expect(readingRows(f.state).at(-1)?.id).toBe('departure');
    expect(fieldObservations(f.state)).toHaveLength(0);
    expect(() => f.take('add-reading-row', 'vehicle', undefined, { rowId: 'intermediate-27' })).toThrow(/next/);
  });

  it('records explicitly selected destinations and derives each rated flow from the typed logger value', () => {
    const f = fixture(); f.inspect('shelter');
    f.read('departure', 'logger', 999);
    expect(readingRows(f.state).find(row => row.id === 'arrival')?.logger).toBeNull();
    const entry = readingRows(f.state).find(row => row.id === 'departure')!.logger!;
    expect(entry.valueMm).toBe(999);
    expect(entry.actualReadingMm).toBe(456);
    expect(entry.ratingQm3s).toBeCloseTo(dischargeFromStageMm(999), 12);
    expect(f.state.departureLoggerReadingMm).toBe(999);
  });

  it('preserves revisions and original readings when an editable cell is replaced', () => {
    const f = fixture(); f.inspect('gauge');
    f.read('arrival', 'staff', 888); f.read('arrival', 'staff', 464);
    expect(fieldObservations(f.state).map(entry => [entry.valueMm, entry.corrects])).toEqual([[888, null], [464, 'observation-1']]);
    const before = fieldObservations(f.state)[1];
    f.take('adjust-up', 'gauge'); f.read('arrival', 'staff', 456);
    expect(before.valueMm).toBe(464); expect(before.actualStageMm).toBe(456); expect(before.revision).toBe(0);
    expect(fieldObservations(f.state).at(-1)?.revision).toBe(1);
    expect(fieldObservations(f.state).at(-1)?.corrects).toBe('observation-2');
    expect(earned(f.state, 'arrival-staff')).toBe(0);
  });

  it('allows late entries in Arrival but does not give arrival marks to a changed-site observation', () => {
    const f = fixture(); f.inspect('gauge'); f.inspect('shelter');
    f.take('adjust-up', 'gauge'); f.read('arrival', 'staff', 456); f.read('arrival', 'logger', 456);
    expect(calculateScore(f.state).categories.find(item => item.id === 'arrival')?.earned).toBe(0);
    expect(readingRows(f.state)[0].staff?.actualReadingMm).toBe(456);
  });

  it('keeps intermediate readings distinct from explicit Departure entries', () => {
    const f = fixture(); f.inspect('gauge'); f.inspect('shelter');
    f.read('intermediate-1', 'logger', 456); f.read('departure', 'staff', 464);
    expect(f.state.departureLoggerReadingMm).toBeNull();
    expect(f.state.departureReadingAccurate).toBe(false);
    expect(earned(f.state, 'departure-logger')).toBe(0);
    expect(earned(f.state, 'departure-pair-time')).toBe(0);
  });

  it('scores pair timing in either order using the declared five-minute simulation window', () => {
    expect(CLOSE_PAIR_MINUTES).toBe(5);
    const f = fixture(); f.inspect('gauge'); f.inspect('shelter');
    f.read('arrival', 'logger', 456);
    f.inspect('benchmark'); f.take('survey', 'benchmark');
    f.read('arrival', 'staff', 464);
    expect(earned(f.state, 'arrival-staff')).toBe(20);
    expect(earned(f.state, 'arrival-logger')).toBe(20);
    expect(earned(f.state, 'arrival-pair-time')).toBe(0);
  });

  it('all material changes invalidate an earlier departure pair, including sensor exchange', () => {
    const f = fixture(); f.inspect('vehicle'); f.inspect('gauge'); f.inspect('shelter');
    f.read('departure', 'staff', 464); f.read('departure', 'logger', 456);
    expect(earned(f.state, 'departure-pair-time')).toBe(20);
    f.take('select-spare', 'vehicle'); f.take('exchange-instrument', 'shelter');
    expect(earned(f.state, 'departure-staff')).toBe(0);
    expect(earned(f.state, 'departure-logger')).toBe(0);
    expect(f.state.departureReadingFresh).toBe(false);
    f.read('departure', 'logger', 456); f.read('departure', 'staff', 464);
    expect(earned(f.state, 'departure-pair-time')).toBe(20);
  });

  it.each(['staff', 'logger'] as const)('a wrong replacement %s value invalidates the current comparison without erasing history', kind => {
    const f = fixture(); f.inspect('gauge'); f.inspect('shelter'); f.take('adjust-up', 'gauge');
    f.read('intermediate-1', 'staff', 456); f.read('intermediate-1', 'logger', 456);
    expect(f.state.gaugeCheckVerified).toBe(true);
    expect(earned(f.state, 'datum-comparison')).toBe(30);
    f.read('intermediate-1', kind, 500);
    expect(f.state.gaugeCheckVerified).toBe(false);
    expect(earned(f.state, 'datum-comparison')).toBe(0);
    expect(fieldObservations(f.state)).toHaveLength(3);
  });

  it('a wrong final staff entry cannot be revived by a later correct logger entry', () => {
    const f = fixture(); f.inspect('gauge'); f.inspect('shelter'); f.take('adjust-up', 'gauge');
    f.read('departure', 'staff', 456); f.read('departure', 'logger', 456);
    expect(f.state.departureReadingAccurate).toBe(true);
    f.read('departure', 'staff', 500); f.read('departure', 'logger', 456);
    expect(f.state.departureReadingAccurate).toBe(false);
    expect(f.state.gaugeCheckVerified).toBe(false);
  });

  it('physical adjustment, spare collection and exchange do not require previous evidence', () => {
    const f = fixture(); f.inspect('vehicle'); f.inspect('shelter'); f.inspect('gauge');
    f.take('adjust-down', 'gauge'); expect(currentGaugeReadingMm(f.state)).toBe(472);
    f.take('select-spare', 'vehicle'); f.take('exchange-instrument', 'shelter'); f.take('verify-instrument', 'shelter');
    expect(f.state.instrument.installedId).toBe('RV-204');
    expect(f.state.instrument.inspectionComplete).toBe(false);
    expect(earned(f.state, 'instrument-identify')).toBe(0);
  });

  it('preserves inventory conservation and will not exchange without a carried spare', () => {
    const f = fixture(); f.inspect('shelter');
    expect(() => f.take('exchange-instrument', 'shelter')).toThrow();
    f.inspect('vehicle'); f.take('select-spare', 'vehicle'); f.take('exchange-instrument', 'shelter');
    expect(f.state.instrument.records['RV-101'].location).toBe('carried');
    expect(f.state.instrument.records['RV-101'].operationalStatus).toBe('out-of-service');
    f.take('return-instrument', 'vehicle');
    expect(f.state.instrument.records['RV-101'].location).toBe('vehicle');
    expect(f.state.instrument.records['RV-204'].location).toBe('installed');
  });

  it('a pre-clear gauging is about20percent below the correct rating and preserves entered and actual stages separately', () => {
    const f = fixture(); f.inspect('vehicle'); f.inspect('shelter'); f.inspect('shallow-section');
    f.read('arrival', 'logger', 456); f.take('select-adv', 'vehicle'); f.take('measure', 'shallow-section');
    const attempt = f.state.gauging.attempts[0];
    expect(attempt.deviationPercent).toBeGreaterThan(-23);
    expect(attempt.deviationPercent).toBeLessThan(-18);
    expect(attempt.enteredLoggerMm).toBe(456);
    expect(attempt.enteredRatingQm3s).toBeCloseTo(dischargeFromStageMm(456), 12);
    expect(attempt.loggerObservationId).toBe('observation-1');
  });

  it('does not invent a typed logger height for a gauging without one', () => {
    const f = fixture(); f.inspect('vehicle'); f.inspect('shallow-section'); f.take('select-adv', 'vehicle'); f.take('measure', 'shallow-section');
    expect(f.state.gauging.attempts[0].enteredLoggerMm).toBeNull();
    expect(f.state.gauging.attempts[0].enteredRatingQm3s).toBeNull();
    f.take('review-gauging', 'shallow-section');
    expect(earned(f.state, 'gauging-obstructed')).toBe(60);
    expect(earned(f.state, 'gauging-rating')).toBe(0);
  });

  it('retains useful pre-clear flow evidence but loses chronology credit if datum work follows it', () => {
    const f = fixture(); f.inspect('vehicle'); f.inspect('gauge'); f.inspect('shelter'); f.inspect('shallow-section');
    f.take('select-adv', 'vehicle'); f.take('measure', 'shallow-section');
    f.inspect('benchmark'); f.take('survey', 'benchmark'); f.take('adjust-up', 'gauge');
    f.read('intermediate-1', 'staff', 456); f.read('intermediate-1', 'logger', 456);
    expect(earned(f.state, 'gauging-obstructed')).toBe(60);
    expect(earned(f.state, 'gauging-sequence')).toBe(0);
    expect(earned(f.state, 'datum-comparison')).toBe(30);
  });

  it('does not carry a prior-revision logger value or rating into a later gauging', () => {
    const f = fixture(); f.inspect('vehicle'); f.inspect('shelter'); f.inspect('gauge'); f.inspect('shallow-section');
    f.read('arrival', 'logger', 456); f.take('select-adv', 'vehicle'); f.take('adjust-up', 'gauge');
    f.take('measure', 'shallow-section');
    const attempt = f.state.gauging.attempts[0];
    expect(attempt.loggerObservationId).toBeNull();
    expect(attempt.enteredLoggerMm).toBeNull(); expect(attempt.enteredRatingQm3s).toBeNull();
  });

  it('inspecting the spare after exchange cannot stand in for identifying the original calibration-due sensor', () => {
    const f = fixture(); f.inspect('vehicle'); f.inspect('shelter');
    f.take('select-spare', 'vehicle'); f.take('exchange-instrument', 'shelter'); f.take('inspect-instrument', 'shelter');
    expect(f.state.instrument.identifiedInstalledId).toBe('RV-204');
    expect(earned(f.state, 'instrument-identify')).toBe(0);
  });

  it('allows measurement during drainage but it is unstable and cannot validate the rating', () => {
    const f = fixture(); f.inspect('vehicle'); f.take('select-adv', 'vehicle'); f.inspect('shallow-section');
    f.inspect('control'); f.take('clear-control', 'control');
    f.take('measure', 'shallow-section');
    const attempt = f.state.gauging.attempts[0];
    expect(attempt.controlSettled).toBe(false); expect(attempt.suitable).toBe(false);
    expect(attempt.outcome).toContain('non-steady');
    expect(attempt.numericalQm3s).toBeCloseTo(2.10);
    expect(earned(f.state, 'gauging-obstructed')).toBe(0);
    f.take('settle-control', 'control'); f.take('measure', 'shallow-section');
    expect(f.state.gauging.attempts[1].suitable).toBe(true);
    expect(earned(f.state, 'gauging-obstructed')).toBe(0);
    expect(earned(f.state, 'gauging-independent')).toBe(0);
  });

  it('awards the second-measurement bonus once for two suitable ADV attempts at the same section', () => {
    const f = fixture(); f.inspect('vehicle'); f.inspect('shallow-section'); f.take('select-adv', 'vehicle');
    f.take('measure', 'shallow-section'); f.take('measure', 'shallow-section'); f.take('compare-gauging', 'shallow-section');
    expect(f.state.gauging.independentCheckComplete).toBe(true);
    expect(earned(f.state, 'gauging-independent')).toBe(10);
    f.take('measure', 'shallow-section');
    expect(earned(f.state, 'gauging-independent')).toBe(10);
  });

  it('can inspect a cleared control without photos or a post-clear gauging', () => {
    const f = fixture(); f.inspect('control'); f.take('clear-control', 'control');
    f.take('settle-control', 'control'); f.take('verify-control', 'control');
    expect(earned(f.state, 'control-post-check')).toBe(15);
    expect(f.state.gauging.attempts).toHaveLength(0);
    expect(f.state.photos).toHaveLength(0);
  });

  it('a report is retained honestly but does not resolve the removable control fault', () => {
    const f = fixture(); f.inspect('control'); f.take('report-control', 'control');
    expect(f.state.control.condition).toBe('reported');
    expect(currentWaterStageMm(f.state)).toBe(456);
    expect(earned(f.state, 'control-clearance')).toBe(0);
  });

  it('returns a separate end-review explanation for every missing photographic element', () => {
    const f = complete({ photos: false });
    expect(calculateScore(f.state).total).toBe(900);
    const missed = calculateScore(f.state).missed;
    expect(missed).toHaveLength(9);
    expect(missed.every(item => item.category === 'photos' && item.feedback.length > 20)).toBe(true);
    expect(missed.map(item => item.id)).toContain('photo-gauge-final');
    expect(missed.map(item => item.id)).toContain('photo-cabinet-before');
  });

  it('allows the original gauge photograph after an earlier sensor exchange, before physical plate movement', () => {
    const f = fixture(); f.inspect('vehicle'); f.inspect('shelter'); f.inspect('gauge');
    f.take('select-spare', 'vehicle'); f.take('exchange-instrument', 'shelter'); f.take('photo', 'gauge', 'gauge-range');
    expect(earned(f.state, 'photo-gauge-initial')).toBe(15);
  });

  it('cannot capture a before-state photograph after that physical state no longer exists', () => {
    const f = fixture(); f.inspect('gauge'); f.take('adjust-up', 'gauge');
    expect(() => f.take('photo', 'gauge', 'gauge-range')).toThrow();
    expect(() => f.take('photo', 'gauge', 'gauge-post-control')).toThrow();
    f.inspect('control'); f.take('clear-control', 'control');
    expect(() => f.take('photo', 'control', 'control-before')).toThrow();
  });

  it('does not treat a photograph after undoing plate movement as original before-work evidence', () => {
    const f = fixture(); f.inspect('gauge'); f.take('adjust-down', 'gauge'); f.take('undo-adjustment', 'gauge');
    f.take('photo', 'gauge', 'gauge-range');
    expect(f.state.photos).toHaveLength(1);
    expect(earned(f.state, 'photo-gauge-initial')).toBe(0);
  });

  it('does not score a lower-pool gauge capture made while drainage continues', () => {
    const f = fixture(); f.inspect('gauge'); f.take('adjust-up', 'gauge');
    f.inspect('control'); f.take('clear-control', 'control');
    f.take('photo', 'gauge', 'gauge-post-control');
    expect(earned(f.state, 'photo-gauge-final')).toBe(0);
  });

  it('an empty visit may finish and explains every missed element instead of giving points for closing', () => {
    const f = fixture(); f.inspect('vehicle'); f.take('finish', 'vehicle');
    const score = calculateScore(f.state);
    expect(score.total).toBe(0);
    expect(score.missed).toHaveLength(score.items.length);
    expect(score.items.reduce((sum, item) => sum + item.maximum, 0)).toBe(1000);
    expect(score.categories.reduce((sum, item) => sum + item.maximum, 0)).toBe(1000);
    expect(score.missed.every(item => item.feedback.length > 0)).toBe(true);
  });

  it.each([NaN, Infinity, -1, 10001, 456.5, '0.456'])('rejects malformed readings %s, rather than treating them as mistakes', value => {
    const f = fixture(); f.inspect('gauge');
    expect(() => f.take('record-reading', 'gauge', value, { rowId: 'arrival', kind: 'staff' })).toThrow(/reading/);
    expect(fieldObservations(f.state)).toEqual([]);
  });

  it('rejects impossible locations, unknown rows and remote instrument observations', () => {
    const f = fixture(); f.inspect('gauge'); f.inspect('shelter');
    expect(() => f.take('record-reading', 'gauge', 464, { rowId: 'missing', kind: 'staff' })).toThrow(/row/);
    expect(() => f.take('record-reading', 'gauge', 456, { rowId: 'arrival', kind: 'logger' })).toThrow(/instrument/);
    expect(() => f.take('record-reading', 'gauge', 464, { rowId: 'arrival', kind: 'staff', x: 999 })).toThrow(/closer/);
    expect(() => f.take('set-score', 'vehicle', 1000)).toThrow(/Unknown/);
  });

  it('keeps the logger raw head physically consistent and the section depth tied to rendered terrain', () => {
    const f = fixture();
    expect(loggerFace(f.state)).toEqual({ batteryVolts: 13.2, solarVolts: 18.4, rawLevelMm: 706, waterLevelMm: 456 });
    const depth = currentSectionDepthMetres(f.state, 'shallow');
    f.inspect('control'); f.take('clear-control', 'control');
    expect(loggerFace(f.state).rawLevelMm).toBe(656);
    expect(depth - currentSectionDepthMetres(f.state, 'shallow')).toBeCloseTo(0.05);
  });

  it('closed visits reject further work', () => {
    const f = fixture(); f.inspect('vehicle'); f.take('finish', 'vehicle');
    expect(() => f.inspect('gauge')).toThrow(/closed/);
  });
});

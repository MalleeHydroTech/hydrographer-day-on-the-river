import { describe, expect, it } from 'vitest';
import { createFieldLevelRun, fieldLevelResults, fieldLevelRows, fieldSurveyIsAccurate, recordLevelSight,recordLevelWaterDepth,levelSightComplete,levelSightLabel,expectedLevelReading,expectedLevelWaterDepth,type LevelSightId,type WaterLevelSightId } from '../src/field-survey';
import { createInitialVisitState } from '../src/domain/state';
import { calculateScore } from '../src/domain/score';
import { RUN_ID_PREFIX } from '../src/rules-version';
import { SITE, type SiteId } from '../src/site';
import { applyVisitAction, type VisitAction } from '../src/visit';

const fixedNow = new Date('2026-09-30T11:00:00Z');
const initial = (runId = 'rd20260930-manual-survey-test') => createInitialVisitState({ now: fixedNow, runId });
const sightIds: LevelSightId[] = ['bm-bs', 'plate-a', 'water-a', 'tbm-fs', 'tbm-bs', 'plate-b', 'water-b', 'bm-fs'];
// Independent field-book fixture: BM RL 3.000, HI 4.500 / 4.000,
// TBM RL 2.500, physical plate graduation RL .992, stage RL .456.
const observed = [1500, 3508, 4044, 2000, 1500, 3008, 3544, 1000];
function action(type: string, site: SiteId, value?: number, rowId?: string): VisitAction {
  return { type, site, x: SITE[site].x, z: SITE[site].z, ...(value === undefined ? {} : { value }), ...(rowId ? { rowId } : {}) };
}
function fixture(runId?: string) {
  let state = initial(runId);
  const actions: VisitAction[] = [];
  const take = (type: string, site: SiteId, value?: number, rowId?: string) => {
    const entry = action(type, site, value, rowId);
    state = applyVisitAction(state, entry); actions.push(entry);
  };
  const inspect = (site: SiteId) => take('inspect', site);
  const start = () => {
    inspect('vehicle'); take('take-level-kit', 'vehicle'); inspect('benchmark'); take('start-level-run', 'benchmark');
  };
  const record = (values = observed,depths?:Partial<Record<WaterLevelSightId,number>>) => {
    values.forEach((value, index) => {
      const site = index < 4 ? 'benchmark' : 'benchmark-2';
      if (index === 4) inspect(site);
      take('record-level-sight', site, value, sightIds[index]);
      const id=sightIds[index];
      if((id==='water-a'||id==='water-b')&&depths?.[id]!==undefined)take('record-level-water-depth',site,depths[id],id);
    });
  };
  return { get state() { return state; }, actions, take, inspect, start, record };
}
const surveyCredit = (state: ReturnType<typeof initial>) => calculateScore(state).items.find(item => item.id === 'datum-survey')!.earned;

describe('observed two-setup level run', () => {
  it('reduces entered sights to independent known elevations and closes on the permanent mark', () => {
    const f = fixture(); f.start(); f.record();
    const result = fieldLevelResults(f.state.activeLevelRun!);
    expect(result).toMatchObject({ complete: true, closureMm: 0, plateMm: 992, stageMm: 456, plateRepeatDifferenceMm: 0 });
    expect(result.rows.map(row => row.rlGaugeMm)).toEqual([3000, 992, 456, 2500, 2500, 992, 456, 3000]);
    expect(result.rows.map(row => row.rlAhdMm)).toEqual([103000, 100992, 100456, 102500, 102500, 100992, 100456, 103000]);
    const sum = (key: 'bsMm' | 'fsMm' | 'riseMm' | 'fallMm') => result.rows.reduce((total, row) => total + (row[key] ?? 0), 0);
    expect(sum('bsMm') - sum('fsMm')).toBe(0);
    expect(sum('riseMm') - sum('fallMm')).toBe(0);
    expect(fieldSurveyIsAccurate(f.state.activeLevelRun!)).toBe(true);
    const completedAt = f.state.timeMinutes;
    f.take('complete-level-run', 'benchmark-2');
    expect(f.state).toMatchObject({ activeLevelRun: null, surveyPerformed: true, surveyWaterGaugeReadingMm: 456 });
    expect(f.state.surveySnapshots[0]).toMatchObject({ origin: 'BMGS425010', plateGraduationMm: 992, waterGaugeReadingMm: 456, timeMinutes: completedAt });
    expect(surveyCredit(f.state)).toBe(60);
    f.take('finish', 'vehicle');
    expect(f.state.finished).toBe(true);
  });

  it('does not award accurate-survey credit for matching wrong plate sights despite zero closure', () => {
    const f = fixture(); f.start();
    f.record([1500, 3518, 4044, 2000, 1500, 3018, 3544, 1000]);
    const result = fieldLevelResults(f.state.activeLevelRun!);
    expect(result).toMatchObject({ closureMm: 0, plateMm: 982, plateRepeatDifferenceMm: 0 });
    expect(fieldSurveyIsAccurate(f.state.activeLevelRun!)).toBe(false);
    f.take('complete-level-run', 'benchmark-2');
    expect(f.state.surveySnapshots[0].plateGraduationMm).toBe(982);
    expect(surveyCredit(f.state)).toBe(0);
  });

  it('reports a real closure error from entered turning-point and closing observations', () => {
    const f = fixture(); f.start(); f.record([1500, 3508, 4044, 2005, 1500, 3008, 3544, 1000]);
    expect(fieldLevelResults(f.state.activeLevelRun!)).toMatchObject({ closureMm: -5, plateRepeatDifferenceMm: -5, plateMm: 990 });
    expect(fieldSurveyIsAccurate(f.state.activeLevelRun!)).toBe(false);
    f.take('complete-level-run', 'benchmark-2');
    expect(surveyCredit(f.state)).toBe(0);
  });

  it('retains entered intermediate sights without inventing a backsight or reduced elevation', () => {
    const run = createFieldLevelRun('partial', 0, 0, 456, 992);
    const partial = recordLevelSight(run, 'plate-a', 3508, 1);
    expect(partial.readings['plate-a']?.valueMm).toBe(3508);
    expect(fieldLevelRows(partial)).toEqual([]);
    expect(fieldLevelResults(partial)).toMatchObject({ complete: false, closureMm: null, plateMm: null, stageMm: null });
    expect(fieldSurveyIsAccurate(partial)).toBe(false);
    const withBacksight = recordLevelSight(partial, 'bm-bs', 1500, 2);
    expect(fieldLevelRows(withBacksight).map(row => row.rlGaugeMm)).toEqual([3000, 992]);
    expect(run.readings).toEqual({});
  });

  it('rejects a missing kit, skipped setup and premature closure without altering the run', () => {
    const f = fixture(); f.inspect('benchmark');
    expect(() => f.take('start-level-run', 'benchmark')).toThrow(/kit/i);
    f.start(); f.inspect('benchmark-2');
    const original = f.state;
    expect(() => f.take('record-level-sight', 'benchmark-2', 1500, 'tbm-bs')).toThrow(/first setup/i);
    expect(() => f.take('complete-level-run', 'benchmark-2')).toThrow(/eight/i);
    expect(f.state).toBe(original);
    expect(f.state.surveySnapshots).toEqual([]);
  });

  it('rejects observations and closure from the wrong level setup or a distant player position', () => {
    const f = fixture(); f.start(); f.inspect('benchmark-2');
    expect(() => f.take('record-level-sight', 'benchmark-2', 1500, 'bm-bs')).toThrow(/other level setup/i);
    expect(() => applyVisitAction(f.state, { ...action('record-level-sight', 'benchmark', 1500, 'bm-bs'), x: SITE.benchmark.x + 100 })).toThrow(/closer/i);
    f.record();
    expect(() => f.take('complete-level-run', 'benchmark')).toThrow(/another site/i);
  });

  it.each([-1, 5001, 1500.1, Number.NaN])('rejects invalid staff observation %s', value => {
    const f = fixture(); f.start();
    expect(() => f.take('record-level-sight', 'benchmark', value, 'bm-bs')).toThrow();
    expect(f.state.activeLevelRun!.readings).toEqual({});
  });

  it('rejects a run interrupted by a physical site revision and can abandon it cleanly', () => {
    const f = fixture(); f.start(); f.take('record-level-sight', 'benchmark', 1500, 'bm-bs');
    f.inspect('control'); f.take('clear-control', 'control');
    expect(f.state.observationRevision).toBe(1);
    expect(() => f.take('record-level-sight', 'benchmark', 3508, 'plate-a')).toThrow(/changed/i);
    f.inspect('benchmark-2');
    expect(() => f.take('complete-level-run', 'benchmark-2')).toThrow(/unchanged/i);
    f.take('abandon-level-run', 'benchmark-2');
    expect(f.state.activeLevelRun).toBeNull();
    f.take('start-level-run', 'benchmark');
    expect(f.state.activeLevelRun).toMatchObject({ revision: 1, stageMm: 406, plateMm: 992, readings: {} });
  });

  it('replays the same action log to identical submitted observations and survey snapshots', () => {
    const f = fixture(); f.start(); f.record(); f.take('complete-level-run', 'benchmark-2');
    const replayed = f.actions.reduce(applyVisitAction, initial());
    expect(replayed).toEqual(f.state);
    expect(fieldLevelResults(replayed.surveySnapshots[0].fieldRun!)).toMatchObject({ closureMm: 0, plateMm: 992, stageMm: 456 });
  });

  it('keeps completed evidence fixed while later corrections and repeat runs use changed conditions', () => {
    const f = fixture(); f.start(); f.record(); f.take('complete-level-run', 'benchmark-2');
    const oldSnapshot = structuredClone(f.state.surveySnapshots[0]);
    f.inspect('gauge'); f.take('adjust-up', 'gauge');
    f.inspect('control'); f.take('clear-control', 'control');
    f.take('start-level-run', 'benchmark');
    f.record([1500, 3500, 4094, 2000, 1500, 3000, 3594, 1000]);
    f.take('complete-level-run', 'benchmark-2');
    expect(f.state.surveySnapshots[0]).toEqual(oldSnapshot);
    expect(f.state.surveySnapshots[1]).toMatchObject({ kind: 'repeat', plateGraduationMm: 1000, waterGaugeReadingMm: 406, revision: 2 });
    expect(fieldSurveyIsAccurate(f.state.surveySnapshots[1].fieldRun!)).toBe(true);
  });

  it('blocks automatic survey shortcuts for new rules while preserving historical logs', () => {
    const modern = fixture(); modern.inspect('benchmark');
    expect(() => modern.take('survey', 'benchmark')).toThrow(/observed|level|manual/i);
    expect(() => modern.take('repeat-survey', 'benchmark')).toThrow(/observed|level|manual/i);
    const historical = fixture('test-run'); historical.inspect('benchmark'); historical.take('survey', 'benchmark');
    expect(historical.state.surveyPerformed).toBe(true);
    expect(surveyCredit(historical.state)).toBe(60);
  });
});

describe('supported bed-contact water observations',()=>{
  const bedObserved=[1500,3508,4124,2000,1500,3008,3624,1000];
  // Preserve the first supported-water replay version independently of later levelling rules.
  const fixtureNew=()=>fixture('rd20261001-supported-water-test');
  it('requires separately entered water depths and derives water only from both observations',()=>{
    const f=fixtureNew();f.start();
    const blank=f.state.activeLevelRun!;
    expect(blank).toMatchObject({waterMethod:'bed-depth',waterBedDepthMm:80,waterDepths:{}});
    expect(expectedLevelReading(blank,'water-a')).toBe(4124);
    expect(expectedLevelWaterDepth(blank,'water-a')).toBe(80);
    expect(expectedLevelWaterDepth(blank,'plate-a')).toBeNull();
    expect(levelSightLabel(blank,'water-a')).toBe('Water bed');
    f.take('record-level-sight','benchmark',1500,'bm-bs');
    f.take('record-level-sight','benchmark',4124,'water-a');
    let run=f.state.activeLevelRun!;
    expect(levelSightComplete(run,'water-a')).toBe(false);
    expect(fieldLevelRows(run).map(row=>[row.point,row.rlGaugeMm])).toEqual([['BMGS425010',3000],['Water bed',376]]);
    expect(fieldLevelResults(run).stageMm).toBeNull();
    f.take('record-level-water-depth','benchmark',80,'water-a');
    run=f.state.activeLevelRun!;
    expect(levelSightComplete(run,'water-a')).toBe(true);
    expect(fieldLevelRows(run).at(-1)).toMatchObject({point:'Water surface',isMm:null,rlGaugeMm:456,remarks:'Depth 0.080 m observed on staff.'});
    expect(blank.waterDepths).toEqual({});
  });
  it('reduces ten book rows while retaining eight raw staff sights and replaying identical evidence',()=>{
    const f=fixtureNew();f.start();f.record(bedObserved,{'water-a':80,'water-b':80});
    const result=fieldLevelResults(f.state.activeLevelRun!);
    expect(result).toMatchObject({complete:true,stageMm:456,plateMm:992,closureMm:0});
    expect(result.rows.map(row=>row.rlGaugeMm)).toEqual([3000,992,376,456,2500,2500,992,376,456,3000]);
    expect(result.rows.filter(row=>row.point==='Water bed').map(row=>row.isMm)).toEqual([4124,3624]);
    expect(fieldSurveyIsAccurate(f.state.activeLevelRun!)).toBe(true);
    const sum=(key:'bsMm'|'fsMm'|'riseMm'|'fallMm')=>result.rows.reduce((total,row)=>total+(row[key]??0),0);
    expect(sum('bsMm')-sum('fsMm')).toBe(0);expect(sum('riseMm')-sum('fallMm')).toBe(0);
    f.take('complete-level-run','benchmark-2');expect(surveyCredit(f.state)).toBe(60);
    expect(f.actions.reduce(applyVisitAction,initial(f.state.runId))).toEqual(f.state);
  });
  it('does not accept compensating wrong bed and depth observations despite correct water levels and closure',()=>{
    const f=fixtureNew();f.start();f.record([1500,3508,4144,2000,1500,3008,3644,1000],{'water-a':100,'water-b':100});
    expect(fieldLevelResults(f.state.activeLevelRun!)).toMatchObject({stageMm:456,closureMm:0});
    expect(fieldSurveyIsAccurate(f.state.activeLevelRun!)).toBe(false);
    f.take('complete-level-run','benchmark-2');expect(surveyCredit(f.state)).toBe(0);
  });
  it('invalidates only the resighted water depth and recomputes reductions after a fresh observation',()=>{
    const f=fixtureNew();f.start();f.record(bedObserved,{'water-a':80,'water-b':80});
    const oldRun=f.state.activeLevelRun!;
    f.take('record-level-sight','benchmark',4125,'water-a');
    expect(f.state.activeLevelRun!.waterDepths).toEqual({'water-b':oldRun.waterDepths!['water-b']});
    expect(oldRun.waterDepths!['water-a']!.valueMm).toBe(80);
    expect(fieldLevelResults(f.state.activeLevelRun!).stageMm).toBeNull();
    expect(levelSightComplete(f.state.activeLevelRun!,'water-a')).toBe(false);
    expect(()=>f.take('complete-level-run','benchmark-2')).toThrow(/depth/i);
    f.take('record-level-water-depth','benchmark',80,'water-a');
    expect(fieldLevelResults(f.state.activeLevelRun!)).toMatchObject({complete:true,stageMm:456});
    expect(fieldLevelRows(f.state.activeLevelRun!).filter(row=>row.point==='Water surface').map(row=>row.rlGaugeMm)).toEqual([455,456]);
  });
  it('rejects missing depth, second-setup depth before setup one is complete, and wrong locations or targets',()=>{
    const f=fixtureNew();f.start();
    for(let i=0;i<4;i++)f.take('record-level-sight','benchmark',bedObserved[i],sightIds[i]);
    f.inspect('benchmark-2');
    expect(()=>f.take('record-level-sight','benchmark-2',1500,'tbm-bs')).toThrow(/first setup/i);
    expect(()=>f.take('record-level-water-depth','benchmark-2',80,'water-b')).toThrow(/first setup/i);
    expect(()=>f.take('record-level-water-depth','benchmark-2',80,'water-a')).toThrow(/other level setup/i);
    expect(()=>f.take('record-level-water-depth','benchmark',80,'plate-a')).toThrow(/water observation/i);
    expect(()=>applyVisitAction(f.state,{...action('record-level-water-depth','benchmark',80,'water-a'),x:SITE.benchmark.x+100})).toThrow(/closer/i);
    expect(()=>f.take('complete-level-run','benchmark-2')).toThrow(/depth/i);
    f.take('record-level-water-depth','benchmark',80,'water-a');
    for(let i=4;i<8;i++)f.take('record-level-sight','benchmark-2',bedObserved[i],sightIds[i]);
    expect(()=>f.take('complete-level-run','benchmark-2')).toThrow(/depth/i);
  });
  it.each([-1,5001,80.1,NaN])('rejects invalid entered depth %s without altering evidence',value=>{
    const f=fixtureNew();f.start();const before=f.state;
    expect(()=>f.take('record-level-water-depth','benchmark',value,'water-a')).toThrow();expect(f.state).toBe(before);
  });
  it('rejects depth after a revision, requires the kit, and keeps finished snapshots unchanged',()=>{
    const f=fixtureNew();f.start();f.record(bedObserved,{'water-a':80,'water-b':80});f.take('complete-level-run','benchmark-2');
    const snapshot=structuredClone(f.state.surveySnapshots[0]);
    f.take('start-level-run','benchmark');f.inspect('control');f.take('clear-control','control');
    expect(()=>f.take('record-level-water-depth','benchmark',80,'water-a')).toThrow(/changed/i);
    expect(f.state.surveySnapshots[0]).toEqual(snapshot);
    const noKit={...f.state,surveyKitCarried:false};
    expect(()=>applyVisitAction(noKit,action('record-level-water-depth','benchmark',80,'water-a'))).toThrow(/level/i);
  });
  it('preserves historical direct-water factories and rd20260930 replay semantics',()=>{
    const legacy=createFieldLevelRun('old',0,0,456,992);
    expect(legacy.waterMethod).toBeUndefined();expect(expectedLevelReading(legacy,'water-a')).toBe(4044);
    expect(expectedLevelWaterDepth(legacy,'water-a')).toBeNull();expect(levelSightLabel(legacy,'water-a')).toBe('Water surface');
    expect(()=>recordLevelWaterDepth(legacy,'water-a',80,1)).toThrow(/water observation/i);
    const f=fixture('rd20260930-retained-manual');f.start();f.record();f.take('complete-level-run','benchmark-2');
    expect(f.state.surveySnapshots[0].fieldRun!.waterMethod).toBeUndefined();expect(surveyCredit(f.state)).toBe(60);
    expect(f.actions.reduce(applyVisitAction,initial(f.state.runId))).toEqual(f.state);
    const guarded=fixtureNew();guarded.inspect('benchmark');
    expect(()=>guarded.take('survey','benchmark')).toThrow(/level/i);
    expect(()=>guarded.take('repeat-survey','benchmark')).toThrow(/level/i);
  });
});

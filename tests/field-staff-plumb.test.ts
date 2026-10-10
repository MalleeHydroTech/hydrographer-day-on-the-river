import { describe, expect, it } from 'vitest';
import { createInitialVisitState } from '../src/domain/state';
import { calculateScore } from '../src/domain/score';
import { createFieldLevelRun, fieldLevelResults, fieldSurveyIsAccurate, staffPlumbForSight, staffSightChecked,
  levelSightComplete, checkStaffPlumb, type LevelSightId } from '../src/field-survey';
import { applyVisitAction, type VisitAction } from '../src/visit';
import { SITE, type SiteId } from '../src/site';

const ids: LevelSightId[] = ['bm-bs', 'plate-a', 'water-a', 'tbm-fs', 'tbm-bs', 'plate-b', 'water-b', 'bm-fs'];
const values = [1500, 3508, 4124, 2000, 1500, 3008, 3624, 1000];
function fixture(runId = 'rd20261001c-staff-plumb-test') {
  const initial = createInitialVisitState({ runId, now: new Date('2026-10-01T00:00:00Z') });
  let state = initial;
  const actions: VisitAction[] = [];
  const take = (type: string, site: SiteId, value?: number, rowId?: string) => {
    const entry: VisitAction = { type, site, x: SITE[site].x, z: SITE[site].z,
      ...(value === undefined ? {} : { value }), ...(rowId === undefined ? {} : { rowId }) };
    state = applyVisitAction(state, entry); actions.push(entry);
  };
  const start = () => {
    take('inspect', 'vehicle'); take('take-level-kit', 'vehicle'); take('inspect', 'benchmark'); take('start-level-run', 'benchmark');
  };
  const level = (site: 'benchmark' | 'benchmark-2') => {
    (site === 'benchmark' ? [-4, 2, 2] : [3, 0, -3]).forEach((value, index) => take('adjust-level-screw', site, value, `screw-${index}`));
  };
  const plumb = (id: LevelSightId, site: 'benchmark' | 'benchmark-2') => {
    take('adjust-staff-fore', site, 0, id); take('adjust-staff-side', site, 0, id); take('check-staff-plumb', site, undefined, id);
  };
  const record = (readings = values) => ids.forEach((id, index) => {
    const site = index < 4 ? 'benchmark' : 'benchmark-2';
    if (index === 4) take('inspect', site);
    if (index === 0 || index === 4) level(site);
    take('check-level-bubble', site, undefined, id); plumb(id, site);
    take('record-level-sight', site, readings[index], id);
    if (id === 'water-a' || id === 'water-b') take('record-level-water-depth', site, 80, id);
  });
  return { initial, actions, take, start, level, plumb, record, get state() { return state; } };
}

describe('per-sight staff plumb practice', () => {
  it('requires a level check, a plumb staff and its explicit check before recording raw observations', () => {
    const f = fixture(); f.start();
    expect(staffPlumbForSight(f.state.activeLevelRun!, 'bm-bs')).toMatchObject({ fore: 20, side: 12, revision: 0, checkedRevision: null });
    expect(() => f.take('adjust-staff-fore', 'benchmark', 0, 'bm-bs')).toThrow(/level bubble/i);
    expect(() => f.take('check-staff-plumb', 'benchmark', undefined, 'bm-bs')).toThrow(/level bubble/i);
    f.level('benchmark'); f.take('check-level-bubble', 'benchmark', undefined, 'bm-bs');
    expect(() => f.take('check-staff-plumb', 'benchmark', undefined, 'bm-bs')).toThrow(/Hold.*plumb/i);
    expect(() => f.take('record-level-sight', 'benchmark', 1500, 'bm-bs')).toThrow(/check.*staff plumb/i);
    f.take('adjust-staff-fore', 'benchmark', 0, 'bm-bs'); f.take('adjust-staff-side', 'benchmark', 0, 'bm-bs');
    expect(staffSightChecked(f.state.activeLevelRun!, 'bm-bs')).toBe(false);
    f.take('check-staff-plumb', 'benchmark', undefined, 'bm-bs');
    f.take('record-level-sight', 'benchmark', 1501, 'bm-bs');
    expect(f.state.activeLevelRun!.readings['bm-bs']).toMatchObject({ valueMm: 1501, staffCheckRevision: 2, levelCheckRevision: 3 });
    expect(levelSightComplete(f.state.activeLevelRun!, 'bm-bs')).toBe(true);
  });

  it('invalidates only the adjusted sight and requires resighting, leaving level checks and other captures intact', () => {
    const f = fixture(); f.start(); f.record(); const old = f.state.activeLevelRun!;
    f.take('adjust-staff-fore', 'benchmark', 3, 'plate-a');
    const changed = f.state.activeLevelRun!;
    expect(changed.levelling).toBe(old.levelling);
    expect(changed.staffPlumb!['bm-bs']).toBe(old.staffPlumb!['bm-bs']);
    expect(changed.readings['plate-a']).toBe(old.readings['plate-a']);
    expect(levelSightComplete(changed, 'bm-bs')).toBe(true);
    expect(levelSightComplete(changed, 'plate-a')).toBe(false);
    expect(fieldSurveyIsAccurate(changed)).toBe(false);
    f.take('adjust-staff-fore', 'benchmark', 0, 'plate-a');
    f.take('check-staff-plumb', 'benchmark', undefined, 'plate-a');
    expect(levelSightComplete(f.state.activeLevelRun!, 'plate-a')).toBe(false);
    f.take('record-level-sight', 'benchmark', 3508, 'plate-a');
    expect(fieldSurveyIsAccurate(f.state.activeLevelRun!)).toBe(true);
    const before = f.state;
    f.take('adjust-staff-fore', 'benchmark', 0, 'plate-a'); expect(f.state).toBe(before);
  });

  it('requires a new independent water depth after the water-bed staff is disturbed and resighted', () => {
    const f = fixture(); f.start(); f.record();
    f.take('adjust-staff-side', 'benchmark', 3, 'water-a');
    expect(levelSightComplete(f.state.activeLevelRun!, 'water-a')).toBe(false);
    f.take('adjust-staff-side', 'benchmark', 0, 'water-a'); f.take('check-staff-plumb', 'benchmark', undefined, 'water-a');
    f.take('record-level-sight', 'benchmark', 4124, 'water-a');
    expect(f.state.activeLevelRun!.waterDepths!['water-a']).toBeUndefined();
    expect(f.state.activeLevelRun!.waterDepths!['water-b']?.valueMm).toBe(80);
    expect(levelSightComplete(f.state.activeLevelRun!, 'water-a')).toBe(false);
    f.take('record-level-water-depth', 'benchmark', 80, 'water-a');
    expect(levelSightComplete(f.state.activeLevelRun!, 'water-a')).toBe(true);
  });

  it('rejects depth before a checked bed capture and after disturbed staff or level evidence', () => {
    const f = fixture(); f.start(); f.level('benchmark');
    f.take('check-level-bubble', 'benchmark', undefined, 'water-a'); f.plumb('water-a', 'benchmark');
    const blank = f.state;
    expect(() => f.take('record-level-water-depth', 'benchmark', 80, 'water-a')).toThrow(/Resight.*bed/i);
    expect(f.state).toBe(blank);
    f.take('record-level-sight', 'benchmark', 4124, 'water-a');
    f.take('record-level-water-depth', 'benchmark', 80, 'water-a');
    f.take('adjust-staff-side', 'benchmark', 3, 'water-a');
    expect(() => f.take('record-level-water-depth', 'benchmark', 80, 'water-a')).toThrow(/Resight.*bed/i);
    f.take('adjust-staff-side', 'benchmark', 0, 'water-a'); f.take('check-staff-plumb', 'benchmark', undefined, 'water-a');
    expect(() => f.take('record-level-water-depth', 'benchmark', 80, 'water-a')).toThrow(/Resight.*bed/i);
    f.take('record-level-sight', 'benchmark', 4124, 'water-a');
    f.take('record-level-water-depth', 'benchmark', 80, 'water-a');
    f.take('adjust-level-screw', 'benchmark', -3, 'screw-0');
    expect(() => f.take('record-level-water-depth', 'benchmark', 80, 'water-a')).toThrow(/Resight.*bed/i);
    f.take('adjust-level-screw', 'benchmark', -4, 'screw-0'); f.take('check-level-bubble', 'benchmark', undefined, 'water-a');
    expect(() => f.take('record-level-water-depth', 'benchmark', 80, 'water-a')).toThrow(/Resight.*bed/i);
    f.take('record-level-sight', 'benchmark', 4124, 'water-a');
    f.take('record-level-water-depth', 'benchmark', 80, 'water-a');
    expect(f.state.activeLevelRun!.waterDepths!['water-a']?.valueMm).toBe(80);
  });

  it('enforces kit, mark, current site revision, setup order, signed integer angles and no-value checks', () => {
    const f = fixture(); f.start(); f.take('inspect', 'benchmark-2');
    expect(() => f.take('adjust-staff-fore', 'benchmark-2', 0, 'tbm-bs')).toThrow(/first setup/i);
    expect(() => f.take('adjust-staff-fore', 'benchmark-2', 0, 'bm-bs')).toThrow(/other level setup/i);
    f.level('benchmark'); f.take('check-level-bubble', 'benchmark', undefined, 'bm-bs');
    for (const value of [-51, 51, 0.1, NaN]) expect(() => f.take('adjust-staff-fore', 'benchmark', value, 'bm-bs')).toThrow();
    expect(() => f.take('adjust-staff-side', 'benchmark', 0, 'screw-0')).toThrow(/other level setup/i);
    expect(() => f.take('check-staff-plumb', 'benchmark', 1, 'bm-bs')).toThrow(/without entering/i);
    expect(() => applyVisitAction({ ...f.state, surveyKitCarried: false }, {
      type: 'adjust-staff-fore', site: 'benchmark', x: SITE.benchmark.x, z: SITE.benchmark.z, rowId: 'bm-bs', value: 0,
    })).toThrow(/current visit/i);
    const far: VisitAction = { type: 'adjust-staff-fore', site: 'benchmark', x: SITE.benchmark.x + 100, z: SITE.benchmark.z, rowId: 'bm-bs', value: 0 };
    expect(() => applyVisitAction(f.state, far)).toThrow(/closer/i);
    f.take('inspect', 'control'); f.take('clear-control', 'control');
    expect(() => f.take('adjust-staff-fore', 'benchmark', 0, 'bm-bs')).toThrow(/changed/i);
    expect(() => f.take('check-staff-plumb', 'benchmark', undefined, 'bm-bs')).toThrow(/changed/i);
  });

  it('closes and replays the current contract with eight accepted staff checks and immutable snapshots', () => {
    const f = fixture(); f.start(); f.record(); f.take('complete-level-run', 'benchmark-2');
    const snapshot = structuredClone(f.state.surveySnapshots[0]);
    expect(fieldLevelResults(snapshot.fieldRun!)).toMatchObject({ closureMm: 0, stageMm: 456, plateMm: 992, complete: true });
    expect(Object.values(snapshot.fieldRun!.readings).every(reading => reading.staffCheckRevision === 2)).toBe(true);
    expect(calculateScore(f.state).items.find(item => item.id === 'datum-survey')?.earned).toBe(60);
    expect(f.actions.reduce(applyVisitAction, f.initial)).toEqual(f.state);
    f.take('start-level-run', 'benchmark'); f.level('benchmark'); f.take('check-level-bubble', 'benchmark', undefined, 'bm-bs');
    f.take('adjust-staff-fore', 'benchmark', 0, 'bm-bs');
    expect(f.state.surveySnapshots[0]).toEqual(snapshot);
  });

  it('does not correct a wrong raw reading just because level and staff checks passed', () => {
    const f = fixture(); f.start(); f.record([1500, 3528, 4124, 2000, 1500, 3028, 3624, 1000]);
    expect(fieldLevelResults(f.state.activeLevelRun!)).toMatchObject({ closureMm: 0, plateMm: 972 });
    expect(fieldSurveyIsAccurate(f.state.activeLevelRun!)).toBe(false);
    f.take('complete-level-run', 'benchmark-2');
    expect(calculateScore(f.state).items.find(item => item.id === 'datum-survey')?.earned).toBe(0);
  });

  it('rejects forged captures without stored staff revision even when every reduction matches', () => {
    const f = fixture(); f.start(); f.record(); const run = f.state.activeLevelRun!;
    const raw = { ...run.readings['plate-a']! }; delete raw.staffCheckRevision;
    const forged = { ...run, readings: { ...run.readings, 'plate-a': raw } };
    expect(fieldLevelResults(forged).closureMm).toBe(0); expect(fieldSurveyIsAccurate(forged)).toBe(false);
  });

  it.each(['rd20260930-retained', 'rd20261001-retained', 'rd20261001b-retained'])('preserves historical %s without new staff checks', runId => {
    const f = fixture(runId); f.start(); const run = f.state.activeLevelRun!;
    expect(run.staffPlumb).toBeUndefined();
    expect(!!run.levelling).toBe(runId.startsWith('rd20261001b-'));
    if (run.levelling) { f.level('benchmark'); f.take('check-level-bubble', 'benchmark', undefined, 'bm-bs'); }
    f.take('record-level-sight', 'benchmark', 1500, 'bm-bs');
    expect(f.state.activeLevelRun!.readings['bm-bs']).not.toHaveProperty('staffCheckRevision');
    expect(() => f.take('adjust-staff-fore', 'benchmark', 0, 'bm-bs')).toThrow(/current visit/i);
    expect(() => checkStaffPlumb(f.state.activeLevelRun!, 'bm-bs')).toThrow(/historical/i);
    expect(f.actions.reduce(applyVisitAction, f.initial)).toEqual(f.state);
    expect(createFieldLevelRun('old', 0, 0, 456, 992, 'bed-depth', true).staffPlumb).toBeUndefined();
  });
});

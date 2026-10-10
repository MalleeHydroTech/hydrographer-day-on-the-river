import { describe, expect, it } from 'vitest';
import { initialSurveyLevelling, surveyBubble, turnSurveyScrew, type SurveyScrewIndex } from '../src/survey-levelling';
import { createFieldLevelRun, checkSurveyBubble, fieldLevelResults, fieldSurveyIsAccurate,
  levelSightChecked, levelSightComplete, recordLevelSight, type LevelSightId } from '../src/field-survey';
import { createInitialVisitState } from '../src/domain/state';
import { applyVisitAction, type VisitAction } from '../src/visit';
import { RUN_ID_PREFIX } from '../src/rules-version';
import { SITE, type SiteId } from '../src/site';

const ids: LevelSightId[] = ['bm-bs', 'plate-a', 'water-a', 'tbm-fs', 'tbm-bs', 'plate-b', 'water-b', 'bm-fs'];
const values = [1500, 3508, 4124, 2000, 1500, 3008, 3624, 1000];
function fixture(runId = 'rd20261001b-levelling-test') {
  const initial = createInitialVisitState({ runId, now: new Date('2026-10-01T00:00:00Z') });
  let state = initial;
  const actions: VisitAction[] = [];
  const take = (type: string, site: SiteId, value?: number, rowId?: string) => {
    const entry = { type, site, x: SITE[site].x, z: SITE[site].z,
      ...(value === undefined ? {} : { value }), ...(rowId === undefined ? {} : { rowId }) };
    state = applyVisitAction(state, entry); actions.push(entry);
  };
  const start = () => {
    take('inspect', 'vehicle'); take('take-level-kit', 'vehicle'); take('inspect', 'benchmark'); take('start-level-run', 'benchmark');
  };
  const centre = (site: 'benchmark' | 'benchmark-2') => {
    (site === 'benchmark' ? [-4, 2, 2] : [3, 0, -3]).forEach((step, index) => take('adjust-level-screw', site, step, `screw-${index}`));
  };
  const record = () => ids.forEach((id, index) => {
    const site = index < 4 ? 'benchmark' : 'benchmark-2';
    if (index === 4) take('inspect', site);
    if (index === 0 || index === 4) centre(site);
    take('check-level-bubble', site, undefined, id);
    take('record-level-sight', site, values[index], id);
    if (id === 'water-a' || id === 'water-b') take('record-level-water-depth', site, 80, id);
  });
  return { initial, actions, take, start, centre, record, get state() { return state; } };
}

describe('three-screw fine levelling', () => {
  it('derives independent initial plane offsets and centres equal effective screw heights', () => {
    const one = initialSurveyLevelling(1), two = initialSurveyLevelling(2);
    expect(one.bias).toEqual([4, -2, -2]); expect(two.bias).toEqual([-3, 0, 3]);
    expect(surveyBubble(one)).toEqual({ x: 2, y: 0, centred: false });
    expect(surveyBubble(two).x).toBeCloseTo(-1.5);
    expect(surveyBubble(two).y).toBeCloseTo(-Math.sqrt(3) / 2);
    for (const [setup, steps] of [[one, [-4, 2, 2]], [two, [3, 0, -3]]] as const) {
      const centred = steps.reduce((s, step, index) => turnSurveyScrew(s, index as SurveyScrewIndex, step), setup);
      expect(surveyBubble(centred)).toEqual({ x: 0, y: 0, centred: true });
    }
    expect(one.screws).toEqual([0, 0, 0]);
  });

  it('shows a visible uncentred offset from a one-step screw error and ignores common-mode height', () => {
    const centred = { ...initialSurveyLevelling(1), screws: [-4, 2, 2] as const };
    const offset = turnSurveyScrew(centred, 0, -3);
    expect(surveyBubble(offset).x).toBeCloseTo(1 / 3);
    expect(surveyBubble(offset).centred).toBe(false);
    const second = surveyBubble(turnSurveyScrew(centred, 1, 3));
    const third = surveyBubble(turnSurveyScrew(centred, 2, 3));
    expect(second.x).toBeCloseTo(-1 / 6); expect(third.x).toBeCloseTo(-1 / 6);
    expect(second.y).toBeCloseTo(Math.sqrt(3) / 6); expect(third.y).toBeCloseTo(-Math.sqrt(3) / 6);
    expect(second.centred).toBe(false); expect(third.centred).toBe(false);
    expect(surveyBubble({ ...centred, screws: [1, 7, 7] })).toEqual(surveyBubble(centred));
    const before = createFieldLevelRun('fixed-hi', 0, 0, 456, 992, 'bed-depth', true);
    const shifted = { ...before, levelling: { ...before.levelling!, 1: { ...before.levelling![1], screws: [1, 7, 7] as const } } };
    expect(shifted.stageMm).toBe(before.stageMm); expect(shifted.plateMm).toBe(before.plateMm);
  });

  it('changes revision and clears checks only for an actual valid setting change', () => {
    const setup = { ...initialSurveyLevelling(1), checks: { 'bm-bs': 0 } };
    expect(turnSurveyScrew(setup, 0, 0)).toBe(setup);
    const changed = turnSurveyScrew(setup, 0, -1);
    expect(changed).toMatchObject({ revision: 1, checks: {}, screws: [-1, 0, 0] });
    expect(setup.checks).toEqual({ 'bm-bs': 0 });
    for (const value of [-13, 13, 0.5, NaN]) expect(() => turnSurveyScrew(setup, 0, value)).toThrow(/setting/i);
    expect(() => turnSurveyScrew(setup, 3 as SurveyScrewIndex, 1)).toThrow(/setting/i);
  });
});

describe('checked level observations and replay', () => {
  it('rejects an uncentred check and an unchecked capture, then stores per-sight revision evidence', () => {
    const f = fixture(); f.start(); const initial = f.state;
    expect(() => f.take('check-level-bubble', 'benchmark', undefined, 'bm-bs')).toThrow(/Centre/i);
    expect(() => f.take('record-level-sight', 'benchmark', 1500, 'bm-bs')).toThrow(/check.*bubble/i);
    expect(f.state).toBe(initial);
    f.centre('benchmark');
    expect(() => f.take('record-level-sight', 'benchmark', 1500, 'bm-bs')).toThrow(/check.*bubble/i);
    f.take('check-level-bubble', 'benchmark', undefined, 'bm-bs');
    f.take('record-level-sight', 'benchmark', 1500, 'bm-bs');
    const run = f.state.activeLevelRun!;
    expect(run.readings['bm-bs']).toMatchObject({ valueMm: 1500, levelCheckRevision: 3 });
    expect(levelSightChecked(run, 'bm-bs')).toBe(true); expect(levelSightComplete(run, 'bm-bs')).toBe(true);
    expect(levelSightChecked(run, 'plate-a')).toBe(false);
    expect(() => f.take('record-level-sight', 'benchmark', 3508, 'plate-a')).toThrow(/check.*bubble/i);
  });

  it('invalidates disturbed setup captures, requiring rechecking and resighting without changing the other setup', () => {
    const f = fixture(); f.start(); f.record();
    const complete = f.state.activeLevelRun!;
    expect(fieldSurveyIsAccurate(complete)).toBe(true);
    const unchanged = f.state;
    f.take('adjust-level-screw', 'benchmark', -4, 'screw-0'); expect(f.state).toBe(unchanged);
    f.take('adjust-level-screw', 'benchmark', -3, 'screw-0');
    expect(f.state.activeLevelRun!.levelling![2]).toBe(complete.levelling![2]);
    expect(f.state.activeLevelRun!.readings['bm-bs']).toEqual(complete.readings['bm-bs']);
    expect(levelSightComplete(f.state.activeLevelRun!, 'bm-bs')).toBe(false);
    expect(fieldLevelResults(f.state.activeLevelRun!).complete).toBe(false);
    expect(() => f.take('complete-level-run', 'benchmark-2')).toThrow(/eight/i);
    f.take('adjust-level-screw', 'benchmark', -4, 'screw-0');
    f.take('check-level-bubble', 'benchmark', undefined, 'bm-bs');
    expect(levelSightComplete(f.state.activeLevelRun!, 'bm-bs')).toBe(false);
    f.take('record-level-sight', 'benchmark', 1500, 'bm-bs');
    expect(levelSightComplete(f.state.activeLevelRun!, 'bm-bs')).toBe(true);
    expect(levelSightComplete(f.state.activeLevelRun!, 'plate-a')).toBe(false);
  });

  it('enforces kit, revision, setup order, location and explicit no-value checks', () => {
    const f = fixture(); f.start(); f.take('inspect', 'benchmark-2');
    expect(() => f.centre('benchmark-2')).toThrow(/first setup/i);
    expect(() => f.take('check-level-bubble', 'benchmark-2', undefined, 'bm-bs')).toThrow(/other level setup/i);
    expect(() => f.take('adjust-level-screw', 'benchmark', -4, 'screw-3')).toThrow(/three/i);
    expect(() => f.take('adjust-level-screw', 'benchmark', -13, 'screw-0')).toThrow(/setting/i);
    f.centre('benchmark');
    expect(() => f.take('check-level-bubble', 'benchmark', 1, 'bm-bs')).toThrow(/without entering/i);
    expect(() => applyVisitAction({ ...f.state, surveyKitCarried: false }, {
      type: 'adjust-level-screw', site: 'benchmark', x: SITE.benchmark.x, z: SITE.benchmark.z, value: 0, rowId: 'screw-0',
    })).toThrow(/Set up/i);
    f.take('inspect', 'control'); f.take('clear-control', 'control');
    expect(() => f.take('check-level-bubble', 'benchmark', undefined, 'bm-bs')).toThrow(/changed/i);
    expect(() => f.take('adjust-level-screw', 'benchmark', 0, 'screw-0')).toThrow(/changed/i);
  });

  it('closes the current checked run and replays all captured evidence identically', () => {
    const f = fixture(); f.start(); f.record(); f.take('complete-level-run', 'benchmark-2');
    const snapshot = f.state.surveySnapshots[0];
    expect(snapshot).toMatchObject({ waterGaugeReadingMm: 456, plateGraduationMm: 992 });
    expect(fieldSurveyIsAccurate(snapshot.fieldRun!)).toBe(true);
    expect(Object.values(snapshot.fieldRun!.readings).every(entry => Number.isInteger(entry.levelCheckRevision))).toBe(true);
    expect(f.actions.reduce(applyVisitAction, f.initial)).toEqual(f.state);
  });

  it.each(['rd20260930-retained', 'rd20261001-retained'])('preserves historical %s capture without checks and rejects new levelling actions', runId => {
    const f = fixture(runId); f.start();
    expect(f.state.activeLevelRun!.levelling).toBeUndefined();
    expect(f.state.activeLevelRun!.waterMethod).toBe(runId.startsWith('rd20261001-') ? 'bed-depth' : undefined);
    f.take('record-level-sight', 'benchmark', 1500, 'bm-bs');
    expect(f.state.activeLevelRun!.readings['bm-bs']).not.toHaveProperty('levelCheckRevision');
    expect(() => f.take('adjust-level-screw', 'benchmark', -4, 'screw-0')).toThrow(/current visit/i);
    expect(() => f.take('check-level-bubble', 'benchmark', undefined, 'bm-bs')).toThrow(/current visit/i);
    expect(f.actions.reduce(applyVisitAction, f.initial)).toEqual(f.state);
    expect(() => checkSurveyBubble(f.state.activeLevelRun!, 'bm-bs')).toThrow(/historical/i);
  });

  it('rejects forged raw captures without accepted levelling evidence even when arithmetic closes', () => {
    const f = fixture(); f.start(); f.record();
    const run = f.state.activeLevelRun!;
    const forged = { ...run, readings: { ...run.readings, 'plate-a': { valueMm: 3508, timeMinutes: 0 } } };
    expect(fieldLevelResults(forged).closureMm).toBe(0);
    expect(fieldSurveyIsAccurate(forged)).toBe(false);
    expect(() => recordLevelSight(createFieldLevelRun('unlevelled', 0, 0, 456, 992, 'bed-depth', true), 'bm-bs', 1500, 1)).toThrow(/bubble/i);
  });
});

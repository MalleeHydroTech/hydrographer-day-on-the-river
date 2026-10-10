import { describe, expect, it } from 'vitest';
import { calculateScore } from '../src/domain/score';
import { createInitialVisitState } from '../src/domain/state';
import { SITE, type SiteId } from '../src/site';
import { applyVisitAction, type VisitAction } from '../src/visit';
import { RUN_ID_PREFIX, isObservedSurveyRun, isPhysicalSurveyRun, usesGroundLevelBenchmark } from '../src/rules-version';

function fixture(runId = `${RUN_ID_PREFIX}instrument-score-test`) {
  let state = createInitialVisitState({ now: new Date('2026-10-05T00:00:00Z'), runId });
  const actions: VisitAction[] = [];
  const take = (type: string, site: SiteId, value?: number) => {
    const action = { type, site, x: SITE[site].x, z: SITE[site].z, ...(value === undefined ? {} : { value }) };
    actions.push(action); state = applyVisitAction(state, action);
  };
  take('inspect', 'vehicle'); take('take-raw-tape', 'vehicle'); take('inspect', 'shelter');
  const top = (value = 596, corrected?: number) => {
    take('record-raw-head', 'gco', value);
    if (corrected !== undefined) take('record-corrected-head', 'gco', corrected);
  };
  const raw = (value = 706) => take('record-instrument-raw', 'shelter', value);
  const battery = (value = 13200) => take('record-battery', 'shelter', value);
  const earned = (id: string) => calculateScore(state).items.find(item => item.id === id)?.earned ?? 0;
  return { get state() { return state; }, actions, take, top, raw, battery, earned };
}

describe('current-rules instrument observations', () => {
  it('awards 20 for accurate manual observations and explicit GCO correction without changing the 1000 maximum', () => {
    const f = fixture(); f.top(596, 706); f.raw(); f.battery();
    expect(f.earned('instrument-independent-head')).toBe(10);
    expect(f.earned('instrument-raw')).toBe(5);
    expect(f.earned('instrument-battery')).toBe(5);
    const score = calculateScore(f.state);
    expect(score.items.find(item => item.id === 'instrument-exchange')?.maximum).toBe(120);
    expect(score.items.filter(item => item.category === 'instrument').reduce((sum, item) => sum + item.maximum, 0)).toBe(200);
    expect(score.items.reduce((sum, item) => sum + item.maximum, 0)).toBe(1000);
    const replay = f.actions.reduce(applyVisitAction, createInitialVisitState({ now: new Date('2026-10-05T00:00:00Z'), runId: f.state.runId }));
    expect(calculateScore(replay)).toEqual(score);
  });

  it('does not infer missing observations or fill in the correction', () => {
    const f = fixture();
    expect(f.earned('instrument-battery')).toBe(0);
    expect(f.earned('instrument-raw')).toBe(0);
    f.top(); f.raw();
    expect(f.earned('instrument-independent-head')).toBe(0);
    const withoutRaw = fixture(); withoutRaw.top(596, 706);
    expect(withoutRaw.earned('instrument-independent-head')).toBe(0);
  });

  it.each([
    [596, 651], // Old half-height correction.
    [606, 706], // A wrong top measurement cannot be hidden by a guessed correct raw value.
    [456, 566], // Gauge height is not the independent distance above the GCO top.
    [596, 707], // The manually entered correction must actually add 110 mm.
  ])('rejects incorrect independent components (%i -> %i mm)', (top, corrected) => {
    const f = fixture(); f.top(top, corrected); f.raw();
    expect(f.earned('instrument-independent-head')).toBe(0);
  });

  it('rejects gauge height or a wrong raw value even if two entered values agree', () => {
    const f = fixture(); f.top(346, 456); f.raw(456);
    expect(f.earned('instrument-raw')).toBe(0);
    expect(f.earned('instrument-independent-head')).toBe(0);
  });

  it('requires both accurate values and agreement within the authored 2 mm tolerance', () => {
    const f = fixture(); f.top(598, 708); f.raw(708); f.battery(13100);
    expect(f.earned('instrument-independent-head')).toBe(10);
    expect(f.earned('instrument-battery')).toBe(5);
    f.raw(704);
    expect(f.earned('instrument-raw')).toBe(5);
    expect(f.earned('instrument-independent-head')).toBe(0);
    f.battery(13099);
    expect(f.earned('instrument-battery')).toBe(0);
  });

  it('does not combine observations across physical revisions, even when the stage is unchanged', () => {
    const f = fixture(); f.top(596, 706);
    f.take('inspect', 'gauge'); f.take('adjust-up', 'gauge'); f.raw();
    expect(f.earned('instrument-raw')).toBe(5);
    expect(f.earned('instrument-independent-head')).toBe(0);
  });

  it('assesses the lower post-clear stage against the fixed orifice datum', () => {
    const f = fixture(); f.take('inspect', 'control'); f.take('clear-control', 'control'); f.take('settle-control', 'control');
    f.top(546, 656); f.raw(706);
    expect(f.earned('instrument-raw')).toBe(0);
    expect(f.earned('instrument-independent-head')).toBe(0);
    f.raw(656);
    expect(f.earned('instrument-raw')).toBe(5);
    expect(f.earned('instrument-independent-head')).toBe(10);
  });

  it('uses the last raw, battery and GCO amendment within each physical revision', () => {
    const f = fixture(); f.top(596, 706); f.raw(); f.battery();
    f.raw(456); f.battery(12000);
    expect(f.earned('instrument-raw')).toBe(0);
    expect(f.earned('instrument-independent-head')).toBe(0);
    expect(f.earned('instrument-battery')).toBe(0);
    f.raw(); f.top(600, 710);
    expect(f.earned('instrument-independent-head')).toBe(0);
    f.top(596, 706); f.take('record-corrected-head', 'gco', 651);
    expect(f.earned('instrument-independent-head')).toBe(0);
  });

  it('retains valid historical-revision evidence after a material change', () => {
    const f = fixture(); f.top(596, 706); f.raw(); f.battery();
    f.take('inspect', 'control'); f.take('clear-control', 'control'); f.take('settle-control', 'control');
    expect(f.earned('instrument-independent-head')).toBe(10);
    expect(f.earned('instrument-raw')).toBe(5);
  });

  it('preserves the earlier published scoring and physical survey classification', () => {
    const f = fixture('rd20261003-historical');
    const score = calculateScore(f.state);
    expect(score.items.find(item => item.id === 'instrument-exchange')?.maximum).toBe(140);
    expect(score.items.some(item => item.id === 'instrument-battery')).toBe(false);
    expect(score.items.reduce((sum, item) => sum + item.maximum, 0)).toBe(1000);
    expect(isObservedSurveyRun(f.state.runId)).toBe(true);
    expect(isPhysicalSurveyRun(f.state.runId)).toBe(true);
    expect(usesGroundLevelBenchmark(f.state.runId)).toBe(true);
  });
});

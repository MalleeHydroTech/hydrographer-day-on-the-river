import { describe, expect, it } from 'vitest';
import { createInitialVisitState } from '../src/domain/state';
import { calculateScore } from '../src/domain/score';
import { SPOT_CHECK_FIXTURE } from '../src/domain/spot-check';
import { SITE, type SiteId } from '../src/site';
import { applyVisitAction, type VisitAction } from '../src/visit';
import { validateActions } from '../server/api';

const initial = () => createInitialVisitState({ now: new Date('2026-09-24T02:00:00Z'), runId: 'spot-test' });
const action = (type: string, site: SiteId, fields: Partial<VisitAction> = {}): VisitAction =>
  ({ type, site, x: SITE[site].x, z: SITE[site].z, ...fields });
const points = (state: ReturnType<typeof initial>) => calculateScore(state).items.find(item => item.id === 'gauging-spot-check')?.earned;

function prepared(section: 'shallow' | 'deep') {
  const site: SiteId = section === 'deep' ? 'deep-section' : 'shallow-section';
  let state = initial();
  for (const next of [action('inspect', 'vehicle'), action('take-field-meter', 'vehicle'),
    action(section === 'deep' ? 'select-adcp' : 'select-adv', 'vehicle'), action('inspect', site)]) {
    state = applyVisitAction(state, next);
  }
  if (section === 'deep') state = applyVisitAction(state, action('check-adcp', site));
  return { site, state };
}

const entered = (section: 'shallow' | 'deep') => {
  const fixture = SPOT_CHECK_FIXTURE[section];
  return {
    referenceTemperatureC: fixture.referenceTemperatureC,
    conductivityMicroSPerCm: fixture.conductivityMicroSPerCm,
    instrumentTemperatureC: fixture.instrumentTemperatureC,
    differenceC: Number(Math.abs(fixture.instrumentTemperatureC - fixture.referenceTemperatureC).toFixed(1)),
  };
};

describe('independent acoustic spot check', () => {
  it.each(['shallow', 'deep'] as const)('records the %s field display separately from acoustic temperature before gauging', section => {
    const preparedVisit = prepared(section);
    let state = preparedVisit.state;
    state = applyVisitAction(state, action('observe-spot-check', preparedVisit.site));
    const observation = state.gauging.spotChecks[section]!;
    expect(observation.referenceTemperatureC).toBe(SPOT_CHECK_FIXTURE[section].referenceTemperatureC);
    expect(observation.instrumentTemperatureC).toBe(SPOT_CHECK_FIXTURE[section].instrumentTemperatureC);
    expect(observation.referenceTemperatureC).not.toBe(observation.instrumentTemperatureC);
    state = applyVisitAction(state, action('record-spot-check', preparedVisit.site, entered(section)));
    expect(state.gauging.spotChecks[section]?.records).toHaveLength(1);
    state = applyVisitAction(state, action('measure', preparedVisit.site));
    expect(points(state)).toBe(10);
    expect(state.gauging.attempts[0].suitable).toBe(true);
  });

  it('permits gauging with an omitted check but explains the lost marks', () => {
    const { site, state } = prepared('shallow');
    const measured = applyVisitAction(state, action('measure', site));
    expect(measured.gauging.attempts[0].suitable).toBe(true);
    expect(points(measured)).toBe(0);
    expect(calculateScore(measured).missed.find(item => item.id === 'gauging-spot-check')?.feedback).toContain('independent water temperature');
  });

  it('does not backdate a check made after the first gauging', () => {
    const { site, state } = prepared('shallow');
    let next = applyVisitAction(state, action('measure', site));
    next = applyVisitAction(next, action('observe-spot-check', site));
    next = applyVisitAction(next, action('record-spot-check', site, entered('shallow')));
    next = applyVisitAction(next, action('measure', site));
    expect(points(next)).toBe(0);
  });

  it('preserves an incorrect entry and accepts an amendment before measurement', () => {
    const { site, state } = prepared('deep');
    let next = applyVisitAction(state, action('observe-spot-check', site));
    next = applyVisitAction(next, action('record-spot-check', site,
      { ...entered('deep'), instrumentTemperatureC: 24.4, differenceC: 4.3 }));
    expect(next.gauging.spotChecks.deep?.records[0].instrumentTemperatureC).toBe(24.4);
    next = applyVisitAction(next, action('record-spot-check', site, entered('deep')));
    expect(next.gauging.spotChecks.deep?.records).toHaveLength(2);
    next = applyVisitAction(next, action('measure', site));
    expect(points(next)).toBe(10);
  });

  it('scores the latest field-book amendment before gauging', () => {
    const { site, state } = prepared('shallow');
    let next = applyVisitAction(state, action('observe-spot-check', site));
    next = applyVisitAction(next, action('record-spot-check', site, entered('shallow')));
    next = applyVisitAction(next, action('record-spot-check', site,
      { ...entered('shallow'), instrumentTemperatureC: 24.2, differenceC: 4.3 }));
    next = applyVisitAction(next, action('measure', site));
    expect(points(next)).toBe(0);
  });

  it('does not accept a record without observing the field meter or accept forged replay fields', () => {
    const { site, state } = prepared('deep');
    expect(() => applyVisitAction(state, action('record-spot-check', site, entered('deep')))).toThrow(/required evidence/);
    const record = action('record-spot-check', site, entered('deep'));
    expect(validateActions([record])).toEqual([record]);
    expect(() => validateActions([{ ...record, fakeCalibration: true }])).toThrow(/Invalid request fields/);
    expect(() => validateActions([{ ...record, referenceTemperatureC: Infinity }])).toThrow(/Invalid spot-check/);
    expect(() => validateActions([{ ...action('measure', site), ...entered('deep') }])).toThrow(/does not accept spot-check/);
  });
});

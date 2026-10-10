import { describe, expect, it } from 'vitest';
import { MAX_ACTIONS, MAX_BODY_BYTES, validateActions } from '../server/api';
import { calculateScore } from '../src/domain/score';
import { createInitialVisitState } from '../src/domain/state';
import { applyVisitAction } from '../src/visit';
import { createMaxActionVisit } from './max-action-fixture';
import { RULES_VERSION, RUN_ID_PREFIX } from '../src/rules-version';

describe('deployment replay-limit fixture', () => {
  it.each([false, true])('replays all 600 valid actions with manual survey %s to a full-score finish within the request body limit', manualSurvey => {
    const fixture = createMaxActionVisit(manualSurvey);
    const actions = validateActions(fixture.actions);
    expect(actions).toHaveLength(MAX_ACTIONS);
    expect(actions.some(action=>action.type==='check-access')).toBe(false);
    const state = actions.reduce(applyVisitAction, createInitialVisitState({
      now: new Date('2026-09-19T03:00:00Z'), runId: `${manualSurvey ? RUN_ID_PREFIX : ''}synthetic-replay-limit-qa`,
    }));
    expect(state.finished).toBe(true);
    // Occupation and stadia actions share the same 600-action budget. Verify
    // every remaining measurement rather than assuming the old survey length.
    expect(state.gauging.attempts).toHaveLength(actions.filter(action => action.type === 'measure').length);
    expect(state.gauging.attempts.every(attempt => attempt.suitable && attempt.controlState === 'original')).toBe(true);
    expect(calculateScore(state).total).toBe(1000);
    expect(state.control.accessChecked).toBe(false);
    expect(calculateScore(state).maximum).toBe(1000);
    expect(calculateScore(state).missed).toEqual([]);
    if (manualSurvey) {
      expect(state.surveySnapshots[0].fieldRun?.waterDepths).toMatchObject({ 'water-a': { valueMm: 80 }, 'water-b': { valueMm: 80 } });
      expect(actions.filter(action => action.type === 'record-level-sight')).toHaveLength(8);
      expect(actions.filter(action => action.type === 'record-level-water-depth')).toHaveLength(2);
    }
    const body = JSON.stringify({ runId: RUN_ID_PREFIX + '00000000-0000-4000-8000-000000000000', token: '0'.repeat(64), rulesVersion: RULES_VERSION, ...fixture });
    expect(new TextEncoder().encode(body).length).toBeLessThan(MAX_BODY_BYTES);
  });
});

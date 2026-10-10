import { describe, expect, it } from 'vitest';
import {
  LEVEL_SIGHTS, checkStaffPlumb, checkSurveyBubble, createFieldLevelRun,
  expectedLevelReading, fieldLevelDistances, fieldLevelResults, fieldLevelRows,
  fieldSetupComplete, fieldSightBalance, fieldSightTarget, fieldSurveyIsAccurate,
  levelSightChecked, levelSightComplete, placeSurveyOccupation, recordLevelDistance,
  recordLevelSight, recordLevelWaterDepth, staffSightChecked,
  type FieldLevelRun, type LevelSightId,
} from '../src/field-survey';
import { createSurveyOccupation } from '../src/survey-occupation';
import { fieldSurveyTargets } from '../src/survey-contacts';
import { turnSurveyScrew } from '../src/survey-levelling';
import { turnStaffPlumb } from '../src/staff-plumb';

const newRun = (checks = true) => createFieldLevelRun('physical', 0, 0, 456, 992, 'bed-depth', checks, checks, true);
// These are verified terrain-only positions, not a production tree-clearance fixture.
const occupation = (height = 1800, revision = 0) => createSurveyOccupation(-14, -4, height, revision,
  fieldSurveyTargets(456, 992, 80, { x: -14, z: -4 }));
const contactMm: Record<LevelSightId, number> = {
  'bm-bs': 3000, 'plate-a': 992, 'water-a': 376, 'tbm-fs': 2500,
  'tbm-bs': 2500, 'plate-b': 992, 'water-b': 376, 'bm-fs': 3000,
};
function checkSight(run: FieldLevelRun, id: LevelSightId) {
  const setup = LEVEL_SIGHTS.find(s => s.id === id)!.setup;
  if (run.levelling) {
    let level = run.levelling[setup];
    for (const index of [0, 1, 2] as const) level = turnSurveyScrew(level, index, -level.bias[index]);
    run = { ...run, levelling: { ...run.levelling, [setup]: level } };
    run = checkSurveyBubble(run, id);
  }
  if (run.staffPlumb) {
    let staff = turnStaffPlumb(run.staffPlumb[id], 'fore', 0);
    staff = turnStaffPlumb(staff, 'side', 0);
    run = { ...run, staffPlumb: { ...run.staffPlumb, [id]: staff } };
    run = checkStaffPlumb(run, id);
  }
  return run;
}
function recordSight(run: FieldLevelRun, id: LevelSightId, error = 0, distanceErrorMm = 0) {
  run = checkSight(run, id);
  const setup = LEVEL_SIGHTS.find(s => s.id === id)!.setup, origin = run.occupations![setup]!;
  const reading = origin.hiMm - contactMm[id] + error;
  run = recordLevelSight(run, id, reading, 1);
  if (id === 'water-a' || id === 'water-b') run = recordLevelWaterDepth(run, id, 80, 1);
  // Independent stadia observation rounded to the staff's millimetre graduation.
  const target = fieldSightTarget(run, id);
  const intercept = Math.round(Math.hypot(origin.x - target.x, origin.z - target.z) * 10) + distanceErrorMm / 100;
  const upper = reading + Math.floor(intercept / 2), lower = upper - intercept;
  return recordLevelDistance(run, id, upper, lower, 1);
}
function firstSetup(run = newRun(), errors: Partial<Record<LevelSightId, number>> = {}) {
  run = placeSurveyOccupation(run, 1, occupation(), 0);
  for (const sight of LEVEL_SIGHTS.filter(s => s.setup === 1)) run = recordSight(run, sight.id, errors[sight.id]);
  return run;
}
function circuit(errors: Partial<Record<LevelSightId, number>> = {}) {
  let run = firstSetup(newRun(), errors);
  run = placeSurveyOccupation(run, 2, occupation(1790), 1);
  for (const sight of LEVEL_SIGHTS.filter(s => s.setup === 2)) run = recordSight(run, sight.id, errors[sight.id]);
  return run;
}

describe('opt-in physical level occupations', () => {
  it('requires an occupation before checking or recording and keeps an empty book empty', () => {
    const run = newRun();
    expect(run.occupations).toEqual({});
    expect(fieldLevelRows(run)).toEqual([]);
    expect(fieldLevelDistances(run)).toEqual([]);
    expect(fieldSightBalance(run).cumulativeDifferenceMm).toBeNull();
    expect(levelSightChecked(run, 'bm-bs')).toBe(false);
    expect(staffSightChecked(run, 'bm-bs')).toBe(false);
    expect(() => expectedLevelReading(run, 'bm-bs')).toThrow(/place the level/i);
    expect(() => checkSurveyBubble(run, 'bm-bs')).toThrow(/place the level/i);
    expect(() => checkStaffPlumb(run, 'bm-bs')).toThrow(/place the level/i);
    expect(() => recordLevelSight(run, 'bm-bs', 1500, 1)).toThrow(/place the level/i);
    expect(() => recordLevelDistance(run, 'bm-bs', 1600, 1400, 1)).toThrow(/place the level/i);
    expect(fieldLevelResults(run).complete).toBe(false);
  });

  it('uses each physical HI while reducing only independent entered observations', () => {
    const run = circuit(), a = run.occupations![1]!, b = run.occupations![2]!;
    expect(a.hiMm - b.hiMm).toBe(10);
    for (const sight of LEVEL_SIGHTS) {
      expect(expectedLevelReading(run, sight.id)).toBe(run.occupations![sight.setup]!.hiMm - contactMm[sight.id]);
      expect(run.readings[sight.id]!.occupationRevision).toBe(run.occupations![sight.setup]!.revision);
    }
    expect(fieldLevelResults(run)).toMatchObject({ complete: true, closureMm: 0, plateMm: 992, stageMm: 456 });
    expect(fieldLevelRows(run).map(row => row.rlGaugeMm)).toEqual([3000, 992, 376, 456, 2500, 2500, 992, 376, 456, 3000]);
    expect(fieldLevelDistances(run)).toHaveLength(8);
    expect(fieldSurveyIsAccurate(run)).toBe(true);
    expect(fieldLevelResults(JSON.parse(JSON.stringify(run)))).toEqual(fieldLevelResults(run));
  });

  it('propagates an entered turning-point error without substituting physical HI into the book', () => {
    const run = circuit({ 'tbm-fs': 5 });
    expect(fieldLevelResults(run)).toMatchObject({ complete: true, closureMm: -5, plateMm: 990, stageMm: 454, plateRepeatDifferenceMm: -5 });
    expect(fieldLevelRows(run).filter(row => row.setup === '2').map(row => row.rlGaugeMm)).toEqual([2495, 987, 371, 451, 2995]);
    expect(fieldSurveyIsAccurate(run)).toBe(false);
  });

  it('requires all eight manually entered distances and never fills them from geometry', () => {
    let run = firstSetup();
    const missing = { ...run.distances }; delete missing['tbm-fs'];
    run = { ...run, distances: missing };
    expect(fieldSetupComplete(run, 1)).toBe(false);
    expect(fieldSightBalance(run).setups[0].signedDifferenceMm).toBeNull();
    expect(() => placeSurveyOccupation(run, 2, occupation(1790), 1)).toThrow(/first setup/i);
    expect(fieldLevelRows(run)).toHaveLength(5);
    const finished = circuit(), incomplete = { ...finished, distances: { ...finished.distances } };
    delete incomplete.distances['plate-b'];
    expect(fieldLevelResults(incomplete).complete).toBe(false);
    expect(fieldSurveyIsAccurate(incomplete)).toBe(false);
    expect(fieldLevelDistances(incomplete)).toHaveLength(7);
  });

  it('retains manual stadia and sight balance values, rejecting authored distance error without correcting it', () => {
    let run = circuit();
    const raw = run.distances!['bm-bs']!;
    run = recordLevelDistance(run, 'bm-bs', raw.upperMm + 4, raw.lowerMm, 2);
    const entered = fieldLevelDistances(run).find(row => row.id === 'bm-bs')!;
    expect(entered.distanceMm).toBe(100 * (raw.upperMm + 4 - raw.lowerMm));
    expect(fieldLevelResults(run).complete).toBe(true);
    expect(fieldSurveyIsAccurate(run)).toBe(false);
    const balance = fieldSightBalance(run), distances = fieldLevelDistances(run);
    const distance = (id: LevelSightId) => distances.find(row => row.id === id)!.distanceMm;
    expect(balance.setups[0].signedDifferenceMm).toBe(distance('bm-bs') - distance('tbm-fs'));
    expect(balance.cumulativeDifferenceMm).toBe(distance('bm-bs') - distance('tbm-fs') + distance('tbm-bs') - distance('bm-fs'));
  });

  it('replacing setup two preserves setup one and archives every displaced observation and check', () => {
    const old = circuit(), oldSnapshot = structuredClone(old);
    const next = placeSurveyOccupation(old, 2, occupation(1800, 1), 2);
    expect(next.occupations![1]).toBe(old.occupations![1]);
    expect(next.readings['bm-bs']).toBe(old.readings['bm-bs']);
    expect(fieldSetupComplete(next, 1)).toBe(true);
    expect(fieldSetupComplete(next, 2)).toBe(false);
    expect(fieldLevelRows(next)).toHaveLength(5);
    const archived = next.supersededObservations!.filter(row => row.setup === 2);
    expect(archived.filter(row => row.kind === 'reading')).toHaveLength(4);
    expect(archived.filter(row => row.kind === 'distance')).toHaveLength(4);
    expect(archived.filter(row => row.kind === 'water-depth')).toHaveLength(1);
    expect(archived.filter(row => row.kind === 'level-check')).toHaveLength(4);
    expect(archived.filter(row => row.kind === 'staff-check')).toHaveLength(4);
    expect(archived.every(row => row.reason === 'occupation-changed' && row.timeMinutes === 2)).toBe(true);
    expect(old).toEqual(oldSnapshot);
  });

  it('moving setup one invalidates the dependent setup and retains old raw evidence with its original revision', () => {
    const old = circuit(), next = placeSurveyOccupation(old, 1, occupation(1790, 1), 2);
    expect(next.occupations![2]).toBeUndefined();
    expect(next.readings).toEqual({}); expect(next.waterDepths).toEqual({}); expect(next.distances).toEqual({});
    expect(fieldLevelRows(next)).toEqual([]); expect(fieldLevelDistances(next)).toEqual([]);
    expect(next.supersededObservations!.filter(row => row.kind === 'reading')).toHaveLength(8);
    expect(next.supersededObservations!.filter(row => row.kind === 'distance')).toHaveLength(8);
    expect(next.supersededObservations!.filter(row => row.kind === 'water-depth')).toHaveLength(2);
    expect(next.supersededObservations!.find(row => row.kind === 'occupation' && row.setup === 2)).toMatchObject({ reason: 'setup-1-changed', occupationRevision: 0, observation: old.occupations![2] });
    expect(next.levelling![1].checks).toEqual({}); expect(next.levelling![2].checks).toEqual({});
    expect(next.staffPlumb!['bm-bs'].checkedRevision).toBeNull();
    expect(expectedLevelReading(next, 'bm-bs')).toBe(expectedLevelReading(old, 'bm-bs') - 10);
    let rebuilt = next;
    for (const sight of LEVEL_SIGHTS.filter(s => s.setup === 1)) rebuilt = recordSight(rebuilt, sight.id);
    expect(() => placeSurveyOccupation(rebuilt, 2, occupation(1790, 0), 3)).toThrow(/fresh occupation revision/i);
    expect(placeSurveyOccupation(rebuilt, 2, occupation(1790, 1), 3).occupations![2]!.revision).toBe(1);
  });

  it('rejects stale occupation tokens even if forged numeric check revisions match', () => {
    const old = firstSetup(), moved = placeSurveyOccupation(old, 1, occupation(1790, 1), 2);
    const id = 'bm-bs', level = moved.levelling![1], staff = moved.staffPlumb![id];
    const forged: FieldLevelRun = { ...moved,
      levelling: { ...moved.levelling!, 1: { ...level, checks: { [id]: level.revision }, occupationChecks: { [id]: 0 } } },
      staffPlumb: { ...moved.staffPlumb!, [id]: { ...staff, checkedRevision: staff.revision, checkedOccupationRevision: 0 } },
      readings: { [id]: { ...old.readings[id]!, levelCheckRevision: level.revision, staffCheckRevision: staff.revision } },
      distances: { [id]: { ...old.distances![id]!, levelCheckRevision: level.revision, staffCheckRevision: staff.revision } },
    };
    expect(levelSightChecked(forged, id)).toBe(false); expect(staffSightChecked(forged, id)).toBe(false);
    expect(levelSightComplete(forged, id)).toBe(false); expect(fieldLevelRows(forged)).toEqual([]);
    expect(fieldLevelDistances(forged)).toEqual([]);
    const checked = checkSight(forged, id);
    expect(levelSightChecked(checked, id)).toBe(true); expect(staffSightChecked(checked, id)).toBe(true);
    expect(fieldLevelRows(checked)).toEqual([]); expect(levelSightComplete(checked, id)).toBe(false);
  });

  it('disturbing screws or the staff makes readings, depths and distances stale even after rechecking', () => {
    const run = firstSetup();
    let disturbed: FieldLevelRun = { ...run, levelling: { ...run.levelling!, 1: turnSurveyScrew(run.levelling![1], 0, -3) } };
    expect(fieldLevelRows(disturbed)).toEqual([]); expect(fieldLevelDistances(disturbed)).toEqual([]);
    disturbed = checkSight(disturbed, 'water-a');
    expect(levelSightComplete(disturbed, 'water-a')).toBe(false);
    expect(disturbed.waterDepths!['water-a']).toEqual(run.waterDepths!['water-a']);
    let tilted: FieldLevelRun = { ...run, staffPlumb: { ...run.staffPlumb!, 'water-a': turnStaffPlumb(run.staffPlumb!['water-a'], 'fore', 10) } };
    tilted = checkSight(tilted, 'water-a');
    expect(levelSightComplete(tilted, 'water-a')).toBe(false);
    expect(fieldLevelRows(tilted).some(row => row.point === 'Water surface')).toBe(false);
    expect(fieldLevelDistances(tilted).some(row => row.id === 'water-a')).toBe(false);
  });

  it('archives replaced reading, depth and distance without mutating the earlier run', () => {
    const old = firstSetup(), oldSnapshot = structuredClone(old);
    let next = recordLevelWaterDepth(old, 'water-a', 81, 2);
    next = recordLevelSight(next, 'water-a', old.readings['water-a']!.valueMm + 1, 3);
    const raw = next.distances!['water-a']!;
    next = recordLevelDistance(next, 'water-a', raw.upperMm + 1, raw.lowerMm, 4);
    expect(next.waterDepths!['water-a']).toBeUndefined();
    expect(next.supersededObservations!.map(row => [row.kind, row.reason, row.timeMinutes])).toEqual([
      ['water-depth', 'depth-replaced', 2], ['reading', 'reading-replaced', 3],
      ['water-depth', 'reading-replaced', 3], ['distance', 'distance-replaced', 4],
    ]);
    expect(next.supersededObservations![0].observation).toMatchObject({ valueMm: 80, occupationRevision: 0 });
    expect(old).toEqual(oldSnapshot);
  });

  it('rejects invalid observations, stale occupation revisions and inconsistent HI without altering evidence', () => {
    const run = firstSetup(), snapshot = structuredClone(run);
    expect(placeSurveyOccupation(run, 1, occupation(), 2)).toBe(run);
    expect(() => placeSurveyOccupation(run, 1, occupation(1790, 0), 2)).toThrow(/fresh occupation revision/i);
    expect(() => placeSurveyOccupation(run, 1, { ...occupation(1790, 1), hiMm: 1 }, 2)).toThrow(/physical ground/i);
    for (const [upper, lower] of [[-1, 0], [5001, 0], [100, 100], [100, 101], [100.1, 0], [NaN, 0]])
      expect(() => recordLevelDistance(run, 'bm-bs', upper, lower, 2)).toThrow();
    expect(() => recordLevelSight(run, 'bm-bs', 1000, NaN)).toThrow(/time/i);
    expect(() => recordLevelDistance(run, 'bm-bs', 2000, 1800, -1)).toThrow(/time/i);
    expect(run).toEqual(snapshot);
  });

  it.each([
    ['one-millimetre instrument', (value: ReturnType<typeof occupation>) => ({ ...value, instrumentHeightMm: 1, groundMm: value.hiMm - 1 })],
    ['invented ground and matching HI', (value: ReturnType<typeof occupation>) => ({ ...value, groundMm: value.groundMm + 100, hiMm: value.hiMm + 100 })],
    ['unquantised coordinates', (value: ReturnType<typeof occupation>) => ({ ...value, x: value.x + .001 })],
    ['inaccessible position', (value: ReturnType<typeof occupation>) => ({ ...value, x: 999, z: 999 })],
  ] as const)('rejects a plain submitted occupation with %s through canonical terrain recomputation', (_label, forge) => {
    const run = newRun(), snapshot = structuredClone(run);
    // A TypeScript shape and arithmetic-consistent HI do not prove physical validity.
    expect(() => placeSurveyOccupation(run, 1, forge(occupation()), 1)).toThrow();
    expect(run).toEqual(snapshot);
  });

  it('validates opt-in direct-water sights against water-surface contact without changing historical defaults', () => {
    const run = createFieldLevelRun('physical-direct-water', 0, 0, 456, 992, undefined, false, false, true);
    const origin = { x: -14, z: -4 };
    const targets = fieldSurveyTargets(456, 992, 80, origin)
      .map(target => target.id === 'water' ? { ...target, contactMm: 456 } : target);
    const physical = createSurveyOccupation(origin.x, origin.z, 1800, 0, targets);
    const placed = placeSurveyOccupation(run, 1, physical, 0);
    expect(fieldSightTarget(placed, 'water-a').contactMm).toBe(456);
    expect(expectedLevelReading(placed, 'water-a')).toBe(physical.hiMm - 456);
    expect(placed.waterMethod).toBeUndefined();
    expect(createFieldLevelRun('historical', 0, 0, 456, 992).occupations).toBeUndefined();
  });

  it('keeps historical fixed-HI factories and complete reductions unchanged without distances', () => {
    let run = createFieldLevelRun('historical', 0, 0, 456, 992);
    expect(run.occupations).toBeUndefined(); expect(run.distances).toBeUndefined(); expect(run.supersededObservations).toBeUndefined();
    const observations = [1500, 3508, 4044, 2000, 1500, 3008, 3544, 1000];
    LEVEL_SIGHTS.forEach((sight, index) => { run = recordLevelSight(run, sight.id, observations[index], 1); });
    expect(fieldLevelResults(run)).toMatchObject({ complete: true, closureMm: 0, plateMm: 992, stageMm: 456 });
    expect(fieldSurveyIsAccurate(run)).toBe(true); expect(fieldLevelDistances(run)).toEqual([]);
    expect(() => placeSurveyOccupation(run, 1, occupation(), 2)).toThrow(/historical/i);
    expect(() => recordLevelDistance(run, 'bm-bs', 1600, 1400, 2)).toThrow(/historical/i);
    const noChecks = firstSetup(newRun(false));
    expect(fieldSetupComplete(noChecks, 1)).toBe(true);
    expect(noChecks.readings['bm-bs']).toMatchObject({ occupationRevision: 0 });
  });
});

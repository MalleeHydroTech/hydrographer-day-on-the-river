import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {FieldInterface} from '../src/ui';
import {createInitialVisitState} from '../src/domain/state';
import {createFieldLevelRun, recordLevelSight, recordLevelWaterDepth, type FieldLevelRun} from '../src/field-survey';
import {SITE} from '../src/site';
import {createSurveyScope} from '../src/survey-scope';
import {createSurveyWaterDepth} from '../src/survey-water-depth';

vi.mock('../src/survey-scope', () => ({createSurveyScope: vi.fn()}));
vi.mock('../src/survey-water-depth', () => ({createSurveyWaterDepth: vi.fn()}));

// Read table contents independently of cell classes, heading semantics and spacing.
const tableRows = (html: string): string[][] => Array.from(html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g), row =>
  Array.from(row[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/g), cell => cell[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()));

function fixture(method?: 'bed-depth') {
  const run = createFieldLevelRun('test-level-run', 0, 0, 456, 992, method);
  const ui = Object.create(FieldInterface.prototype) as Record<string, any>;
  const state = createInitialVisitState({runId: '20261001-ui-test', now: new Date('2026-10-01T00:00:00Z')});
  Object.assign(ui, {
    state: {...state, surveyKitCarried: true, activeLevelRun: run, observationRevision: 0,
      inspected: {...state.inspected, benchmark: true, 'benchmark-2': true}},
    actions: [], active: true, photoPending: false, visitGeneration: 0,
    openSite: SITE.benchmark, nearby: SITE.benchmark,
    surveyScope: null, surveyWaterDepth: null,
    dialog: {querySelector: () => ({})},
    world: {getPosition: () => ({x: ui.openSite.x, z: ui.openSite.z}), setVisit: vi.fn(),
      inspectSurveyMark: vi.fn(), setSurveySight: vi.fn(), inspectSurvey:vi.fn(id=>{if(id)ui.world.setSurveySight(id);})},
    updateHud: vi.fn(), renderPanel: vi.fn(), toast: vi.fn(), showNotebook: vi.fn(),
    showDialog: vi.fn((kind, title, body) => {
      ui.disposeSurveyScope(); ui.dialogKind = kind; ui.dialogBody = body;
    }),
  });
  return ui;
}
function primeWater(ui: Record<string, any>) {
  let run = ui.state.activeLevelRun as FieldLevelRun;
  run = recordLevelSight(run, 'bm-bs', 1500, 0);
  run = recordLevelSight(run, 'plate-a', 3508, 1);
  ui.state = {...ui.state, activeLevelRun: run};
}

beforeEach(() => {
  vi.mocked(createSurveyScope).mockImplementation(() => ({setSight: vi.fn(), dispose: vi.fn()}));
  vi.mocked(createSurveyWaterDepth).mockImplementation(() => ({setObservation: vi.fn(), dispose: vi.fn()}));
});
afterEach(() => vi.clearAllMocks());

describe('supported-water survey capture UI', () => {
  it('records an independent bed sight and depth before advancing to the next target', () => {
    const ui = fixture('bed-depth'); primeWater(ui);
    ui.showLevelScope();
    const bed = vi.mocked(createSurveyScope).mock.calls.at(-1)![1];
    expect(bed.readingMm).toBe(4124);
    expect(bed.targetLabel).toBe('Water bed');
    expect(createSurveyWaterDepth).not.toHaveBeenCalled();
    // An imperfect player observation stays imperfect, rather than being replaced by the fixture.
    bed.onRecord(4123);
    expect(ui.state.activeLevelRun.readings['water-a'].valueMm).toBe(4123);
    expect(ui.state.activeLevelRun.waterDepths?.['water-a']).toBeUndefined();
    const depth = vi.mocked(createSurveyWaterDepth).mock.calls.at(-1)![1];
    expect(depth.expectedDepthMm).toBe(80);
    expect(ui.world.setSurveySight).toHaveBeenLastCalledWith('water-a');
    depth.onRecord(79);
    expect(ui.state.activeLevelRun.waterDepths['water-a'].valueMm).toBe(79);
    expect(ui.actions.at(-1)).toMatchObject({type: 'record-level-water-depth', value: 79, rowId: 'water-a'});
    expect(ui.world.setSurveySight).toHaveBeenLastCalledWith('tbm-fs');
    expect(vi.mocked(createSurveyScope).mock.calls.at(-1)![1].targetLabel).toBe('TBM 01');
  });

  it('resumes at a pending depth and permits bed resighting or independent depth rereading', () => {
    const ui = fixture('bed-depth'); primeWater(ui);
    ui.state.activeLevelRun = recordLevelSight(ui.state.activeLevelRun, 'water-a', 4124, 2);
    ui.showLevelScope();
    expect(createSurveyWaterDepth).toHaveBeenCalledOnce();
    expect(createSurveyScope).not.toHaveBeenCalled();
    expect(ui.dialogBody).toContain('Resight bed');
    ui.showLevelScope('water-a');
    expect(createSurveyScope).toHaveBeenCalledOnce();
    expect(ui.dialogBody).toContain('Read water depth');
    ui.showLevelScope('water-a', 'depth');
    expect(createSurveyWaterDepth).toHaveBeenCalledTimes(2);
  });

  it('keeps historical direct-water sights unchanged', () => {
    const ui = fixture(); primeWater(ui);
    ui.showLevelScope();
    const sight = vi.mocked(createSurveyScope).mock.calls.at(-1)![1];
    expect(sight.readingMm).toBe(4044);
    expect(sight.targetLabel).toBe('Water surface');
    sight.onRecord(4044);
    expect(createSurveyWaterDepth).not.toHaveBeenCalled();
    expect(ui.world.setSurveySight).toHaveBeenLastCalledWith('tbm-fs');
    expect(ui.fieldLevelTable(ui.state.activeLevelRun)).not.toContain('<th>Depth m</th>');
  });

  it('requires a fresh independent depth after resighting a previously completed bed target', () => {
    const ui = fixture('bed-depth'); primeWater(ui);
    let run = recordLevelSight(ui.state.activeLevelRun, 'water-a', 4124, 2);
    run = recordLevelWaterDepth(run, 'water-a', 80, 3);
    ui.state.activeLevelRun = run;
    ui.showLevelScope('water-a');
    vi.mocked(createSurveyScope).mock.calls.at(-1)![1].onRecord(4125);
    expect(ui.state.activeLevelRun.readings['water-a'].valueMm).toBe(4125);
    expect(ui.state.activeLevelRun.waterDepths['water-a']).toBeUndefined();
    expect(createSurveyWaterDepth).toHaveBeenCalledOnce();
    expect(ui.world.setSurveySight).toHaveBeenLastCalledWith('water-a');
  });

  it('shows raw bed sight, separate depth and derived water RL in the active book', () => {
    const ui = fixture('bed-depth'); primeWater(ui);
    ui.state.activeLevelRun = recordLevelSight(ui.state.activeLevelRun, 'water-a', 4124, 2);
    const incomplete = ui.fieldLevelTable(ui.state.activeLevelRun);
    expect(tableRows(incomplete)).toContainEqual(['Water bed', '1', '', '4.124', '', '', '0.376']);
    expect(tableRows(incomplete)).toContainEqual(['Water surface', '1', '', '', '', '', '']);
    ui.state.activeLevelRun = recordLevelWaterDepth(ui.state.activeLevelRun, 'water-a', 80, 3);
    const book = ui.fieldLevelTable(ui.state.activeLevelRun);
    expect(tableRows(book)[0]).toContain('Depth m');
    expect(tableRows(book)).toContainEqual(['Water surface', '1', '', '', '', '0.080', '0.456']);
  });

  it('keeps depth out of IS in the retained completed-book layout', () => {
    const ui = fixture('bed-depth'); primeWater(ui);
    let run = recordLevelSight(ui.state.activeLevelRun, 'water-a', 4124, 2);
    run = recordLevelWaterDepth(run, 'water-a', 80, 3);
    ui.state = {...ui.state, activeLevelRun: null, surveySnapshots: [{time: '09:00',
      fieldRun: run, waterGaugeReadingMm: 456, plateGraduationMm: 992, origin: 'BMGS425010'}]};
    ui.snapshotIndex = -1;
    const book = ui.levelPage();
    expect(tableRows(book)[0]).toContain('Depth');
    const surface = tableRows(book).find(row => row[0] === 'Water surface' && row[1] === '1')!;
    expect(surface.slice(0, 6)).toEqual(['Water surface', '1', '', '', '', '0.080']);
    expect(surface[8]).toBe('0.456');
  });

  it('disposes both views and refuses callbacks after a reset or physical change', () => {
    const ui = fixture('bed-depth'); primeWater(ui);
    ui.showLevelScope();
    const bed = vi.mocked(createSurveyScope).mock.calls.at(-1)![1];
    const scopeDispose = ui.surveyScope.dispose;
    ui.visitGeneration++;
    bed.onRecord(4124);
    expect(ui.actions).toHaveLength(0);
    expect(scopeDispose).toHaveBeenCalledOnce();
    ui.state.activeLevelRun = recordLevelSight(ui.state.activeLevelRun, 'water-a', 4124, 2);
    ui.showLevelScope();
    const depth = vi.mocked(createSurveyWaterDepth).mock.calls.at(-1)![1];
    const depthDispose = ui.surveyWaterDepth.dispose;
    ui.state.observationRevision++;
    depth.onRecord(80);
    expect(ui.actions).toHaveLength(0);
    expect(depthDispose).toHaveBeenCalledOnce();
  });

  it.each(['close', 'reset'])('disposes both instrument components on %s', mode => {
    const ui = fixture('bed-depth');
    const scopeDispose = vi.fn(), depthDispose = vi.fn();
    ui.surveyScope = {dispose: scopeDispose}; ui.surveyWaterDepth = {dispose: depthDispose};
    ui.disposeMeterViewer = vi.fn(); ui.syncPause = vi.fn();
    ui.dialogKind = 'survey'; ui.dialog.close = vi.fn();
    ui.panel = {querySelector: () => null};
    ui.toastElement = {hidden: false};
    if (mode === 'close') ui.closeDialog(); else ui.invalidatePendingVisit();
    expect(scopeDispose).toHaveBeenCalledOnce();
    expect(depthDispose).toHaveBeenCalledOnce();
    expect(ui.surveyScope).toBeNull(); expect(ui.surveyWaterDepth).toBeNull();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FieldInterface } from '../src/ui';
import { createInitialVisitState } from '../src/domain/state';
import { SITE } from '../src/site';
import { capturePhoto } from '../src/photography';
import { RULES_VERSION, RULES_UPDATE_MESSAGE, RUN_ID_PREFIX } from '../src/rules-version';

vi.mock('../src/photography', () => ({ capturePhoto: vi.fn() }));
const run = (id: string) => ({ runId: id, token: id + '-token', startedAt: '2026-09-19T03:00:00Z', rulesVersion: RULES_VERSION });
const response = (value: unknown) => ({ ok: true, json: async () => value }) as Response;
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
// Only asynchronous boundaries and DOM output are stubbed. The real visit
// reducer, photo commit, restart, encounter and score methods run below.
function fixture() {
  const ui = Object.create(FieldInterface.prototype) as Record<string, any>;
  Object.assign(ui, {
    state: createInitialVisitState({ now: new Date('2026-09-19T03:00:00Z'), runId: 'old' }),
    run: run('old'), actions: [], active: true, visitGeneration: 0, photoPending: false,
    openSite: null, nearby: SITE.vehicle, entryDrafts: {}, moderation: null,
    toastTimer: 0, toastElement: { hidden: true }, panel: { hidden: true },
    dialog: { querySelector: () => null }, dialogKind: 'review',
    soundEnabled: true, soundVolume: .65,
    minimap: { setVisible: vi.fn() }, currentMeterViewer: null, meterViewerRequest: 0,
    world: { unlockAudio: vi.fn(), setAudioEnabled: vi.fn(), setAudioVolume: vi.fn(),
      inspectGauge: vi.fn(), setVisit: vi.fn(), setHs40State: vi.fn(), setPaused: vi.fn(), setRenderingSuspended:vi.fn(),
      getPosition: () => ({ x: SITE.vehicle.x, z: SITE.vehicle.z }), capture: () => '' },
    updateHud: vi.fn(), renderPanel: vi.fn(), closeDialog: vi.fn(),
    toast: vi.fn(), showReview: vi.fn(), showNotebook: vi.fn(),
    showDialog: vi.fn((kind: string) => { ui.dialogKind = kind; }),
    thumbnail: vi.fn(async (image: string) => image),
  });
  return ui;
}
function scoreForm() {
  return { classList: { add: vi.fn(), remove: vi.fn() }, querySelector: () => ({ disabled: false }) } as unknown as HTMLFormElement;
}
beforeEach(() => {
  vi.stubGlobal('document', { baseURI: 'http://127.0.0.1:4193/' });
  vi.stubGlobal('fetch', vi.fn(async () => response(run('new'))));
  vi.stubGlobal('FormData', class {
    get() { return 'Red Gum'; }
    has() { return false; }
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe('visit async lifecycle', () => {
  it('opens the cabinet with one inspection update',()=>{
    const ui=fixture();
    ui.nearby=SITE.shelter;
    ui.dialog.open=false;
    ui.panel={hidden:true,querySelector:()=>null};
    ui.bubble={hidden:false};
    ui.act=vi.fn();ui.syncPause=vi.fn();ui.positionPanel=vi.fn();
    ui.world.inspectStation=vi.fn();
    ui.openContext();
    expect(ui.world.inspectStation).toHaveBeenCalledOnce();
    expect(ui.world.inspectGauge).not.toHaveBeenCalled();
  });
  it.each([['snakeEncounter','snake'],['dropBearEncounter','drop-bear']])('ends and clears the visit after %s', (method,kind) => {
    const ui=fixture();
    ui.actions=[{type:'inspect',site:'vehicle',x:SITE.vehicle.x,z:SITE.vehicle.z}];
    ui.entryDrafts={reading:'0.456'};
    ui[method]();
    expect(ui.active).toBe(false);
    expect(ui.run).toBeNull();
    expect(ui.actions).toEqual([]);
    expect(ui.entryDrafts).toEqual({});
    expect(ui.dialogKind).toBe(kind);
  });
  it('sends the current rules version when starting a scored visit', async () => {
    const ui = fixture(); await ui.beginVisit();
    expect(JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body))).toEqual({ rulesVersion: RULES_VERSION });
    expect(ui.active).toBe(true); expect(ui.run.rulesVersion).toBe(RULES_VERSION);
  });
  it.each(['rejected', 'wrong-response-version'])('requires a reload for %s instead of silently starting an unscored visit', async mode => {
    const ui = fixture();
    vi.mocked(fetch).mockResolvedValueOnce(mode === 'rejected'
      ? { ok: false, json: async () => ({ error: RULES_UPDATE_MESSAGE }) } as Response
      : response({ ...run('new'), rulesVersion: '20260919' }));
    await ui.beginVisit();
    expect(ui.active).toBe(false); expect(ui.run).toBeNull();
    expect(ui.world.setVisit).not.toHaveBeenCalled(); expect(ui.closeDialog).not.toHaveBeenCalled();
    expect(ui.showDialog).toHaveBeenCalledWith('updated', 'Game updated', expect.stringContaining(RULES_UPDATE_MESSAGE), true);
    expect(ui.toast).not.toHaveBeenCalled();
  });
  it('starts the current survey contract during an outage without granting shared-score access', async () => {
    const ui = fixture(); vi.mocked(fetch).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await ui.beginVisit();
    expect(ui.active).toBe(true); expect(ui.run).toBeNull();
    expect(ui.state.runId).toMatch(new RegExp(`^${RUN_ID_PREFIX}`));
    expect(ui.toast).toHaveBeenCalledWith('Shared scores are unavailable. You can still play.');
    expect(ui.act('inspect', undefined, false)).toBe(true);
    expect(ui.act('take-level-kit', undefined, false)).toBe(true);
    ui.nearby = SITE.benchmark;
    ui.world.getPosition = () => ({ x: SITE.benchmark.x, z: SITE.benchmark.z });
    expect(ui.act('inspect', undefined, false)).toBe(true);
    expect(ui.act('start-level-run', undefined, false)).toBe(true);
    const fieldRun = ui.state.activeLevelRun;
    expect(fieldRun.waterMethod).toBe('bed-depth');
    expect(fieldRun.waterDepths).toEqual({});
    expect(fieldRun.levelling[1]).toMatchObject({ bias: [4, -2, -2], revision: 0 });
    expect(fieldRun.staffPlumb['bm-bs']).toMatchObject({ fore: 20, side: 12, checkedRevision: null });
    expect(ui.act('record-level-sight', 1500, false, { rowId: 'bm-bs' })).toBe(false);
    expect(ui.state.activeLevelRun.readings).toEqual({});
    ui.state = { ...ui.state, finished: true };
    vi.mocked(fetch).mockClear();
    await ui.submitScore(scoreForm());
    expect(fetch).not.toHaveBeenCalled();
    expect(ui.state.scoreSubmitted).toBe(false);
  });
  it('does not replace a restarted visit with a late offline fallback', async () => {
    const ui = fixture(), oldStart = deferred<Response>();
    vi.mocked(fetch).mockImplementationOnce(() => oldStart.promise);
    const pending = ui.beginVisit();
    await ui.beginVisit();
    const fresh = ui.state;
    oldStart.reject(new TypeError('Failed to fetch'));
    await pending;
    expect(ui.state).toBe(fresh);
    expect(ui.state.runId).toBe('new');
    expect(ui.run).toEqual(run('new'));
    expect(ui.world.setVisit).toHaveBeenCalledOnce();
    expect(ui.toast).not.toHaveBeenCalled();
  });
  it('disposes an open model inspector and invalidates pending loading when a visit restarts', () => {
    const ui=fixture(),dispose=vi.fn();
    ui.currentMeterViewer={dispose};ui.meterViewerRequest=4;
    ui.invalidatePendingVisit();
    expect(dispose).toHaveBeenCalledOnce();
    expect(ui.currentMeterViewer).toBeNull();
    expect(ui.meterViewerRequest).toBe(5);
  });
  it('ignores a late score response after a new visit starts', async () => {
    const ui = fixture(), score = deferred<Response>();
    ui.state = { ...ui.state, finished: true };
    vi.mocked(fetch).mockImplementationOnce(() => score.promise);
    const submit = ui.submitScore(scoreForm());
    await ui.beginVisit();
    const fresh = ui.state;
    score.resolve(response({ name: 'Red Gum', score: 1000, moderation: 'approved' }));
    await submit;
    expect(ui.state).toBe(fresh);
    expect(ui.state.finished).toBe(false);
    expect(ui.state.scoreSubmitted).toBe(false);
    expect(ui.showReview).not.toHaveBeenCalled();
  });

  it('keeps a late submission error out of the new visit', async () => {
    const ui = fixture(), score = deferred<Response>();
    ui.state = { ...ui.state, finished: true };
    vi.mocked(fetch).mockImplementationOnce(() => score.promise);
    const submit = ui.submitScore(scoreForm());
    await ui.beginVisit(); ui.toast.mockClear();
    score.reject(new Error('Old request failed')); await submit;
    expect(ui.toast).not.toHaveBeenCalled();
  });

  it('records a current score without taking over a different open page', async () => {
    const ui = fixture(), score = deferred<Response>();
    ui.state = { ...ui.state, finished: true };
    vi.mocked(fetch).mockImplementationOnce(() => score.promise);
    const submit = ui.submitScore(scoreForm());
    ui.dialogKind = 'notebook';
    score.resolve(response({ name: 'Red Gum', score: 240, moderation: 'approved' })); await submit;
    expect(ui.state.scoreSubmitted).toBe(true);
    expect(ui.state.scoreSubmittedTotal).toBe(240);
    expect(ui.showReview).not.toHaveBeenCalled();
  });

  it('allows Try again during a pending photo and quarantines its old commit and cleanup', async () => {
    const ui = fixture(), old = deferred<string>(), current = deferred<string>();
    vi.mocked(capturePhoto).mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise);
    const oldCapture = ui.captureNearby('surroundings');
    expect(ui.photoPending).toBe(true);
    ui.yowieEncounter();
    expect(ui.photoPending).toBe(false);
    expect(ui.run).toBeNull();
    expect(ui.actions).toEqual([]);
    expect(ui.dialogKind).toBe('yowie');
    await ui.beginVisit();
    expect(ui.state.runId).toBe('new');
    expect(ui.active).toBe(true);
    const newCapture = ui.captureNearby('surroundings');
    old.resolve('data:image/jpeg;base64,b2xk'); await oldCapture;
    expect(ui.photoPending).toBe(true);
    expect(ui.state.photos).toEqual([]);
    expect(ui.actions.some((action: { type: string }) => action.type === 'photo')).toBe(false);
    current.resolve('data:image/jpeg;base64,bmV3'); await newCapture;
    expect(ui.photoPending).toBe(false);
    expect(ui.state.photos).toHaveLength(1);
    expect(ui.state.photos[0].image).toBe('data:image/jpeg;base64,bmV3');
    expect(ui.actions.filter((action: { type: string }) => action.type === 'photo')).toHaveLength(1);
  });

  it('ignores a failed old photo after the encounter', async () => {
    const ui = fixture(), photo = deferred<string>();
    vi.mocked(capturePhoto).mockReturnValueOnce(photo.promise);
    const capture = ui.captureNearby('surroundings');
    ui.yowieEncounter(); ui.toast.mockClear();
    photo.reject(new Error('Old image failed')); await capture;
    expect(ui.toast).not.toHaveBeenCalled();
    expect(ui.state.photos).toEqual([]);
    expect(ui.dialogKind).toBe('yowie');
  });
});

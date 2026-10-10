import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { createScoreService, MAX_ACTIONS, MAX_BODY_BYTES, RUN_LIFETIME_MS } from "../server/api";
import { SqliteScoreDatabase } from "../server/sqlite";
import { normaliseAlias, normaliseName, fallbackNickname } from "../server/aliases";
import { D1ScoreDatabase, type D1Binding, type D1Statement } from "../server/d1";
import { applyVisitAction, type VisitAction } from "../src/visit";
import { createInitialVisitState } from "../src/domain/state";
import { calculateScore } from "../src/domain/score";
import { SITE, type SiteId } from "../src/site";
import { localPreviewEndpoint } from "../server/vite-plugin";
import { RULES_VERSION, RUN_ID_PREFIX, RULES_UPDATE_MESSAGE } from "../src/rules-version";
import { createMaxActionVisit } from './max-action-fixture';

const ORIGIN = "http://127.0.0.1:4193";
const SECRET = "test-only-admin-secret-not-used-by-preview";
const SALT = "test-only-private-rate-limit-salt";
interface Run { runId: string; token: string; startedAt: string }

describe("bounded preview origin", () => {
  it('accepts an explicitly configured private Wi-Fi address', () => {
    expect(localPreviewEndpoint('5198', '192.168.1.201')).toEqual({port:5198,expectedHost:'192.168.1.201:5198',origin:'http://192.168.1.201:5198'});
  });
  it.each(['0.0.0.0', '8.8.8.8', '192.168.1.256', '172.32.1.2', 'evil.example', '192.168.1.201:5198'])('rejects non-private or malformed host %j', host => {
    expect(() => localPreviewEndpoint('5198', host)).toThrow(/private IPv4/);
  });
  it("keeps a literal loopback host for the selected preview port", () => {
    expect(localPreviewEndpoint("4193")).toEqual({ port: 4193, expectedHost: "127.0.0.1:4193", origin: "http://127.0.0.1:4193" });
    expect(localPreviewEndpoint("49221")).toEqual({ port: 49221, expectedHost: "127.0.0.1:49221", origin: "http://127.0.0.1:49221" });
  });
  it.each(["", "1023", "65536", "4193.5", "-4193", "Infinity", "http://evil.example", "4193/anything"])("rejects invalid configured port %j", value => {
    expect(() => localPreviewEndpoint(value)).toThrow(/integer/);
  });
});

function action(type: string, site: SiteId, value?: number | string): VisitAction {
  return { type, site, x: SITE[site].x, z: SITE[site].z, ...(value === undefined ? {} : { value }) };
}

function completedActions(reading = 464): VisitAction[] {
  return [action("inspect", "vehicle"), action("inspect", "shelter"), action("inspect", "gauge"),
    action("arrival-reading", "gauge", reading), action("photo", "gauge", "gauge-range"), action("finish", "vehicle")];
}

function request(path: string, body?: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`${ORIGIN}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

describe("shared score service", () => {
  let database: SqliteScoreDatabase;
  let service: ReturnType<typeof createScoreService>;
  let time = Date.parse("2026-09-19T03:00:00Z");
  beforeEach(() => {
    time = Date.parse("2026-09-19T03:00:00Z");
    database = new SqliteScoreDatabase(":memory:");
    service = createScoreService({ database, scope: "local", allowedOrigin: ORIGIN, rateLimitSalt: SALT, adminSecret: SECRET, now: () => time });
  });
  afterEach(() => database.close());

  async function start(client = "first-browser"): Promise<Run> {
    const response = await service.fetch(request("/api/runs", { rulesVersion: RULES_VERSION }), client);
    expect(response.status).toBe(201);
    return response.json() as Promise<Run>;
  }
  async function submit(run: Run, name = "Calm Wombat", actions = completedActions(), client = "first-browser") {
    return service.fetch(request("/api/scores", { runId: run.runId, token: run.token, rulesVersion: RULES_VERSION, name, actions }), client);
  }
  async function legacyPending(run: Run, name: string) {
    await submit(run, name);
    await database.run("UPDATE scores SET display_alias = ?, requested_alias = ?, moderation = 'pending' WHERE run_id = ?", [fallbackNickname(run.runId), name, run.runId]);
  }

  async function olderRun(id = randomUUID()): Promise<Run> {
    const current = await start();
    await database.run("INSERT INTO score_runs (id, token_hash, started_at, expires_at) SELECT ?, token_hash, started_at, expires_at FROM score_runs WHERE id = ?", [id, current.runId]);
    return { ...current, runId: id };
  }

  it("creates only explicitly matched rules versions and binds that version into run IDs", async () => {
    for (const body of [{}, { rulesVersion: "20260919" }, { rulesVersion: 20260923 }]) {
      const response = await service.fetch(request("/api/runs", body), "older-client");
      expect(response.status).toBe(410); expect(await response.json()).toEqual({ error: RULES_UPDATE_MESSAGE });
    }
    expect((await database.get<{ count: number }>("SELECT COUNT(*) AS count FROM score_runs"))?.count).toBe(0);
    const response = await service.fetch(request("/api/runs", { rulesVersion: RULES_VERSION }), "current-client");
    expect(response.status).toBe(201);
    const run = await response.json();
    expect(run.rulesVersion).toBe(RULES_VERSION); expect(run.runId.startsWith(RUN_ID_PREFIX)).toBe(true);
    expect(run.runId.slice(RUN_ID_PREFIX.length)).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
  });

  it("rejects unsaved legacy or mismatched runs before replay without changing the board", async () => {
    const saved = await start(); await submit(saved, "Existing Player");
    const before = await database.all("SELECT * FROM scores");
    for (const old of [await olderRun(), await olderRun(`rd20260922-${randomUUID()}`)]) {
      const response = await submit(old);
      expect(response.status).toBe(410); expect(await response.json()).toEqual({ error: RULES_UPDATE_MESSAGE });
    }
    const current = await start();
    for (const version of [undefined, "20260919"]) {
      const response = await service.fetch(request("/api/scores", { runId: current.runId, token: current.token, name: "Calm Wombat", actions: completedActions(), ...(version ? { rulesVersion: version } : {}) }), "client");
      expect(response.status).toBe(410); expect(await response.json()).toEqual({ error: RULES_UPDATE_MESSAGE });
    }
    expect(await database.all("SELECT * FROM scores")).toEqual(before);
  });

  it("returns an identical authenticated legacy retry without replaying old coordinates and allows its removal", async () => {
    const run = await olderRun(), actions = completedActions();
    actions[0] = { ...actions[0], x: 80, z: -80 };
    const requestHash = createHash("sha256").update(JSON.stringify({ alias: "Calm Wombat", actions })).digest("hex");
    await database.run("INSERT INTO scores (run_id, score, display_alias, requested_alias, moderation, request_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", [run.runId, 777, "Calm Wombat", null, "approved", requestHash, new Date(time).toISOString()]);
    const payload = { runId: run.runId, token: run.token, alias: "Calm Wombat", actions };
    const retry = await service.fetch(request("/api/scores", payload), "legacy-browser");
    expect(retry.status).toBe(200); expect(await retry.json()).toMatchObject({ score: 777, name: "Calm Wombat" });
    expect((await service.fetch(request("/api/scores", { ...payload, alias: "Golden Emu" }), "legacy-browser")).status).toBe(409);
    expect((await service.fetch(request("/api/scores", { ...payload, token: "0".repeat(64) }), "legacy-browser")).status).toBe(403);
    expect((await database.all("SELECT * FROM scores"))).toHaveLength(1);
    const removed = await service.fetch(request(`/api/admin/scores/${run.runId}`, { action: "remove" }, { Authorization: `Bearer ${SECRET}` }), "moderator");
    expect(removed.status).toBe(200);
    expect((await database.get<{ removed: number }>("SELECT removed FROM scores WHERE run_id = ?", [run.runId]))?.removed).toBe(1);
  });

  it("derives the score by replay, and a second browser sees the shared result", async () => {
    const run = await start();
    let state = createInitialVisitState({ now: new Date(run.startedAt), runId: run.runId });
    for (const entry of completedActions()) state = applyVisitAction(state, entry);
    const response = await submit(run);
    expect(response.status).toBe(201);
    const result = await response.json();
    expect(result).toEqual({ score: calculateScore(state).total, name: "Calm Wombat", alias: "Calm Wombat", moderation: "approved" });
    const table = await (await service.fetch(request("/api/scores"), "second-browser")).json();
    expect(table.scope).toBe("local");
    expect(table.scores).toEqual([{ name: "Calm Wombat", alias: "Calm Wombat", score: result.score, createdAt: new Date(time).toISOString() }]);
  });

  it("stores only a hashed run token and publishes no run credentials", async () => {
    const run = await start();
    const stored = await database.get<{ token_hash: string }>("SELECT token_hash FROM score_runs WHERE id = ?", [run.runId]);
    expect(stored?.token_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(stored?.token_hash).not.toBe(run.token);
    await submit(run);
    const publicText = await (await service.fetch(request("/api/scores"), "reader")).text();
    expect(publicText).not.toContain(run.token);
    expect(publicText).not.toContain(run.runId);
  });

  it('submits a complete modern manual survey through the server replay at 1000 points and retries identically', async () => {
    const run = await start();
    const actions = createMaxActionVisit(true).actions;
    const state = actions.reduce(applyVisitAction, createInitialVisitState({ now: new Date(run.startedAt), runId: run.runId }));
    expect(state.surveySnapshots[0].fieldRun?.waterMethod).toBe('bed-depth');
    expect(calculateScore(state).total).toBe(1000);
    const saved = await submit(run, 'Survey QA', actions);
    expect(saved.status).toBe(201);
    expect(await saved.json()).toMatchObject({ score: 1000, name: 'Survey QA' });
    const retry = await submit(run, 'Survey QA', actions);
    expect(retry.status).toBe(200);
    expect(await retry.json()).toMatchObject({ score: 1000 });
    expect(await database.all('SELECT score FROM scores')).toEqual([{ score: 1000 }]);
  });

  it('withholds survey credit for compensating wrong bed and depth entries even when closure and derived water match', async () => {
    const run = await start();
    const actions = createMaxActionVisit(true).actions.map(entry =>
      (entry.type === 'record-level-sight' || entry.type === 'record-level-water-depth') && (entry.rowId === 'water-a' || entry.rowId === 'water-b')
        ? { ...entry, value: (entry.value as number) + 20 } : entry);
    const state = actions.reduce(applyVisitAction, createInitialVisitState({ now: new Date(run.startedAt), runId: run.runId }));
    expect(state.surveySnapshots[0]).toMatchObject({ waterGaugeReadingMm: 456 });
    expect(calculateScore(state).items.find(item => item.id === 'datum-survey')?.earned).toBe(0);
    const saved = await submit(run, 'Survey QA', actions);
    expect(saved.status).toBe(201);
    expect(await saved.json()).toMatchObject({ score: calculateScore(state).total });
    expect(calculateScore(state).total).toBeLessThan(1000);
  });

  it('rejects missing depths and wrong-setup survey records by replay without adding a score', async () => {
    const actions = createMaxActionVisit(true).actions;
    const run = await start();
    expect((await submit(run, 'Survey QA', actions.filter(entry => entry.type !== 'record-level-water-depth'))).status).toBe(422);
    const wrongSetup = actions.map(entry => entry.type === 'record-level-water-depth' && entry.rowId === 'water-a'
      ? { ...entry, site: 'benchmark-2' as const, x: SITE['benchmark-2'].x, z: SITE['benchmark-2'].z } : entry);
    expect((await submit(run, 'Survey QA', wrongSetup)).status).toBe(422);
    expect(await database.all('SELECT * FROM scores')).toEqual([]);
  });

  it('rejects malformed or fabricated survey observation fields before replay', async () => {
    const actions = createMaxActionVisit(true).actions;
    const index = actions.findIndex(entry => entry.type === 'record-level-water-depth');
    const run = await start();
    const changes = [{ rowId: 'plate-a' }, { rowId: '__proto__' }, { kind: 'staff' }, { value: '80' },
      { value: 80.1 }, { waterMethod: 'bed-depth' }, { waterBedDepthMm: 80 }, { revision: 0 }, { timeMinutes: 1 }];
    for (const changed of changes) {
      const invalid = [...actions]; invalid[index] = { ...invalid[index], ...changed } as VisitAction;
      expect((await submit(run, 'Survey QA', invalid)).status).toBe(400);
    }
    expect(await database.all('SELECT * FROM scores')).toEqual([]);
  });

  it('rejects unchecked, uncentred or disturbed level evidence during current server replay', async () => {
    const actions = createMaxActionVisit(true).actions;
    const run = await start();
    const unchecked = actions.filter(entry => entry.type !== 'check-level-bubble');
    expect((await submit(run, 'Level QA', unchecked)).status).toBe(422);
    const uncentred = actions.filter(entry => entry.type !== 'adjust-level-screw');
    expect((await submit(run, 'Level QA', uncentred)).status).toBe(422);
    const stale = [...actions];
    // Leave room for the two disturbance actions inside the 600-action limit.
    for (let index = 0; index < 2; index++) stale.splice(stale.findIndex(entry => entry.type === 'measure'), 1);
    const readIndex = stale.findIndex(entry => entry.type === 'record-level-sight');
    const position={x:stale[readIndex].x,z:stale[readIndex].z};
    stale.splice(readIndex, 0, { ...action('adjust-level-screw', 'benchmark', -3),...position, rowId: 'screw-0' },
      { ...action('adjust-level-screw', 'benchmark', -4),...position, rowId: 'screw-0' });
    expect((await submit(run, 'Level QA', stale)).status).toBe(422);
    expect(await database.all('SELECT * FROM scores')).toEqual([]);
  });

  it('rejects malformed screw and bubble-check schemas without accepting fabricated check evidence', async () => {
    const actions = createMaxActionVisit(true).actions;
    const screw = actions.findIndex(entry => entry.type === 'adjust-level-screw');
    const check = actions.findIndex(entry => entry.type === 'check-level-bubble');
    const read = actions.findIndex(entry => entry.type === 'record-level-sight');
    const run = await start();
    const cases = [[screw, { value: -13 }], [screw, { value: 13 }], [screw, { value: -3.5 }],
      [screw, { rowId: 'screw-3' }], [screw, { rowId: 'bm-bs' }], [screw, { kind: 'staff' }],
      [check, { value: 0 }], [check, { rowId: 'screw-0' }], [check, { revision: 3 }],
      [read, { levelCheckRevision: 3 }]] as const;
    for (const [index, changed] of cases) {
      const malformed = [...actions]; malformed[index] = { ...malformed[index], ...changed } as VisitAction;
      expect((await submit(run, 'Level QA', malformed)).status).toBe(400);
    }
    expect(await database.all('SELECT * FROM scores')).toEqual([]);
  });

  it('rejects missing or disturbed staff-plumb evidence during current score replay', async () => {
    const actions = createMaxActionVisit(true).actions;
    const run = await start();
    expect((await submit(run, 'Staff QA', actions.filter(entry => entry.type !== 'check-staff-plumb'))).status).toBe(422);
    expect((await submit(run, 'Staff QA', actions.filter(entry => !entry.type.startsWith('adjust-staff-')))).status).toBe(422);
    const stale = [...actions];
    for (let index = 0; index < 2; index++) stale.splice(stale.findIndex(entry => entry.type === 'measure'), 1);
    const readIndex = stale.findIndex(entry => entry.type === 'record-level-sight');
    const position={x:stale[readIndex].x,z:stale[readIndex].z};
    stale.splice(readIndex, 0, { ...action('adjust-staff-fore', 'benchmark', 3),...position, rowId: 'bm-bs' },
      { ...action('adjust-staff-fore', 'benchmark', 0),...position, rowId: 'bm-bs' });
    expect((await submit(run, 'Staff QA', stale)).status).toBe(422);
    expect(await database.all('SELECT * FROM scores')).toEqual([]);
  });

  it('rejects malformed staff angles, target IDs, check values and fabricated staff check revisions', async () => {
    const actions = createMaxActionVisit(true).actions;
    const fore = actions.findIndex(entry => entry.type === 'adjust-staff-fore');
    const side = actions.findIndex(entry => entry.type === 'adjust-staff-side');
    const check = actions.findIndex(entry => entry.type === 'check-staff-plumb');
    const read = actions.findIndex(entry => entry.type === 'record-level-sight');
    const run = await start();
    const cases = [[fore, { value: -51 }], [side, { value: 51 }], [fore, { value: 0.1 }],
      [side, { value: '0' }], [fore, { rowId: 'screw-0' }], [side, { kind: 'staff' }],
      [check, { value: 0 }], [check, { rowId: '__proto__' }], [check, { checkedRevision: 2 }],
      [read, { staffCheckRevision: 2 }]] as const;
    for (const [index, changed] of cases) {
      const malformed = [...actions]; malformed[index] = { ...malformed[index], ...changed } as VisitAction;
      expect((await submit(run, 'Staff QA', malformed)).status).toBe(400);
    }
    expect(await database.all('SELECT * FROM scores')).toEqual([]);
  });

  it('rejects current water depth before its bed capture or after a disturbed bed sight without adding scores', async () => {
    const actions = createMaxActionVisit(true).actions;
    const run = await start();
    const early = [...actions];
    const depth = early.splice(early.findIndex(entry => entry.type === 'record-level-water-depth'), 1)[0];
    early.splice(early.findIndex(entry => entry.type === 'record-level-sight' && entry.rowId === 'water-a'), 0, depth);
    expect((await submit(run, 'Depth QA', early)).status).toBe(422);
    for (const level of [false, true]) {
      const disturbed = [...actions];
      for (let index = 0; index < 3; index++) disturbed.splice(disturbed.findIndex(entry => entry.type === 'measure'), 1);
      const depthIndex = disturbed.findIndex(entry => entry.type === 'record-level-water-depth');
      const position={x:disturbed[depthIndex].x,z:disturbed[depthIndex].z};
      const changes = level ? [
        { ...action('adjust-level-screw', 'benchmark', -3),...position, rowId: 'screw-0' },
        { ...action('adjust-level-screw', 'benchmark', -4),...position, rowId: 'screw-0' },
        { ...action('check-level-bubble', 'benchmark'),...position, rowId: 'water-a' },
      ] : [
        { ...action('adjust-staff-side', 'benchmark', 3),...position, rowId: 'water-a' },
        { ...action('adjust-staff-side', 'benchmark', 0),...position, rowId: 'water-a' },
        { ...action('check-staff-plumb', 'benchmark'),...position, rowId: 'water-a' },
      ];
      disturbed.splice(depthIndex, 0, ...changes);
      expect((await submit(run, 'Depth QA', disturbed)).status).toBe(422);
    }
    expect(await database.all('SELECT * FROM scores')).toEqual([]);
  });

  it("rejects a supplied score or state instead of trusting it", async () => {
    const run = await start();
    const payload = { runId: run.runId, token: run.token, alias: "Calm Wombat", actions: completedActions(), score: 1000 };
    expect((await service.fetch(request("/api/scores", payload), "first-browser")).status).toBe(400);
    expect((await service.fetch(request("/api/scores", { runId: run.runId, token: run.token, alias: "Calm Wombat", actions: completedActions(), state: { finished: true } }), "first-browser")).status).toBe(400);
    expect((await (await service.fetch(request("/api/scores"), "reader")).json()).scores).toEqual([]);
  });

  it("reduces the earned score for incorrect observations", async () => {
    const good = await (await submit(await start())).json();
    const wrong = await (await submit(await start(), "Brisk Bilby", completedActions(900))).json();
    expect(good.score - wrong.score).toBe(20);
  });

  it("replays explicit row destinations and both instruments without accepting derived observation facts", async () => {
    const actions: VisitAction[] = [action("inspect", "vehicle"), action("inspect", "gauge"), action("inspect", "shelter"),
      { ...action("record-reading", "gauge", 464), rowId: "arrival", kind: "staff" },
      { ...action("record-reading", "shelter", 456), rowId: "arrival", kind: "logger" }, action("finish", "vehicle")];
    const response = await submit(await start(), "Calm Wombat", actions);
    expect(response.status).toBe(201);
    expect((await response.json()).score).toBe(60);
    for (const forged of [
      { timeMinutes: 0 }, { revision: 0 }, { actualReadingMm: 464 },
      { actualStageMm: 456 }, { ratingQm3s: 1000 }, { corrects: "observation-0" },
    ]) {
      const changed = [...actions]; changed[3] = { ...actions[3], ...forged };
      expect((await submit(await start(), "Calm Wombat", changed)).status).toBe(400);
    }
  });

  it("preserves an intermediate logger entry without treating it as Arrival or Departure", async () => {
    const actions: VisitAction[] = [action("inspect", "vehicle"), action("inspect", "shelter"), action("inspect", "gauge"),
      { ...action("add-reading-row", "vehicle"), rowId: "intermediate-2" },
      { ...action("record-reading", "gauge", 464), rowId: "arrival", kind: "staff" },
      { ...action("record-reading", "shelter", 456), rowId: "intermediate-2", kind: "logger" }, action("finish", "vehicle")];
    const result = await submit(await start(), "Calm Wombat", actions);
    expect(result.status).toBe(201); expect((await result.json()).score).toBe(20);
  });

  it("rejects malformed, uncreated or cross-instrument row actions before publishing a score", async () => {
    const prefix = [action("inspect", "vehicle"), action("inspect", "gauge"), action("inspect", "shelter")];
    const invalid = [
      { ...action("record-reading", "gauge", 464), rowId: "arrival", kind: "unknown" },
      { ...action("record-reading", "gauge", 464), rowId: "intermediate-500", kind: "staff" },
      { ...action("record-reading", "shelter", 464), rowId: "arrival", kind: "staff" },
      { ...action("record-reading", "gauge", 464), rowId: "__proto__", kind: "staff" },
      { ...action("add-reading-row", "vehicle"), rowId: "departure" },
      { ...action("inspect", "vehicle"), rowId: "arrival" },
    ];
    for (const entry of invalid) {
      const result = await submit(await start(), "Calm Wombat", [...prefix, entry as VisitAction, action("finish", "vehicle")]);
      expect(result.status).toBeGreaterThanOrEqual(400); expect(result.status).toBeLessThan(500);
    }
    expect((await (await service.fetch(request("/api/scores"), "reader")).json()).scores).toEqual([]);
  });

  it("makes retries idempotent, including concurrent requests, and rejects changes to a submitted record", async () => {
    const run = await start();
    const results = await Promise.all([submit(run), submit(run), submit(run)]);
    for (const result of results) expect([200, 201]).toContain(result.status);
    expect((await database.get<{ count: number }>("SELECT COUNT(*) AS count FROM scores"))?.count).toBe(1);
    expect((await submit(run, "Golden Emu")).status).toBe(409);
    time += RUN_LIFETIME_MS + 1;
    expect((await submit(run)).status).toBe(200);
  });

  it("publishes an accepted typed Name directly and permits authenticated removal", async () => {
    const run = await start();
    const saved = await (await submit(run, "  Example   Hydro ")).json();
    expect(saved).toMatchObject({ name: "Example Hydro", alias: "Example Hydro", moderation: "approved" });
    const stored = await database.get<{ requested_alias: string | null; moderation: string }>("SELECT requested_alias, moderation FROM scores WHERE run_id = ?", [run.runId]);
    expect(stored).toEqual({ requested_alias: null, moderation: "approved" });
    const publicResult = await (await service.fetch(request("/api/scores"), "another-browser")).json();
    expect(publicResult.scores[0].name).toBe("Example Hydro");
    expect((await service.fetch(request("/api/admin/scores"), "reader")).status).toBe(401);
    const entries = await (await service.fetch(request("/api/admin/scores", undefined, { Authorization: `Bearer ${SECRET}` }), "moderator")).json();
    expect(entries.scores[0]).toMatchObject({ runId: run.runId, displayName: "Example Hydro", requestedAlias: null, moderation: "approved" });
    expect((await service.fetch(request(`/api/admin/scores/${run.runId}`, { action: "remove" }), "reader")).status).toBe(401);
    const removed = await service.fetch(request(`/api/admin/scores/${run.runId}`, { action: "remove" }, { Authorization: `Bearer ${SECRET}` }), "moderator");
    expect(removed.status).toBe(200);
    expect((await (await service.fetch(request("/api/scores"), "reader")).json()).scores).toEqual([]);
    expect((await submit(run, "Example Hydro")).status).toBe(410);
  });

  it("preserves legacy pending privacy and idempotent retries until explicit authenticated approval", async () => {
    const run = await start();
    await legacyPending(run, "Older Name");
    const retry = await (await submit(run, "Older Name")).json();
    expect(retry).toMatchObject({ name: fallbackNickname(run.runId), moderation: "pending" });
    const publicResult = await (await service.fetch(request("/api/scores"), "reader")).text();
    expect(publicResult).not.toContain("Older Name");
    const approved = await service.fetch(request(`/api/admin/scores/${run.runId}`, { action: "approve" }, { Authorization: `Bearer ${SECRET}` }), "moderator");
    expect(approved.status).toBe(200);
    expect((await (await service.fetch(request("/api/scores"), "reader")).json()).scores[0].name).toBe("Older Name");
  });

  it("keeps rejected legacy names private and discards old pending names", async () => {
    const run = await start();
    await legacyPending(run, "Unreviewed Name");
    const rejected = await service.fetch(request(`/api/admin/scores/${run.runId}`, { action: "reject" }, { Authorization: `Bearer ${SECRET}` }), "moderator");
    expect(rejected.status).toBe(200);
    expect((await (await service.fetch(request("/api/scores"), "reader")).json()).scores[0].name).toBe(fallbackNickname(run.runId));
    const second = await start();
    await legacyPending(second, "Another Name");
    time += 31 * RUN_LIFETIME_MS;
    await start("new-client");
    expect((await database.get<{ requested_alias: string | null }>("SELECT requested_alias FROM scores WHERE run_id = ?", [second.runId]))?.requested_alias).toBeNull();
  });

  it.each(["http://bad.example", "www example", "n\u0000ame", "in\u202evisible", "f u c k", "sh1t", "<script>", "", " ".repeat(125), "A".repeat(41), "aaaaa", "Buy Buy Buy"])("rejects unsuitable or malformed Names without publishing a fallback: %j", async (name) => {
    const run = await start();
    const response = await submit(run, name);
    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatch(/name/i);
    expect((await (await service.fetch(request("/api/scores"), "reader")).json()).scores).toEqual([]);
  });

  it.each(["A", "李", "Amélie", "Anne-Marie", "O\u2019Neill", "Scunthorpe", "Shital", "Nazia", "Dickinson"])("publishes ordinary or international Name %s without substring false positives", async name => {
    const response = await submit(await start(), name);
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ name, moderation: "approved" });
  });

  it("normalises whitespace while counting Unicode code points and preserving typed casing", () => {
    expect(normaliseName("  Ｅｘａｍｐｌｅ\t  Participant\n ")).toBe("Example Participant");
    expect(normaliseName("calm wombat")).toBe("calm wombat");
    expect(normaliseAlias("  calm   wombat ")).toEqual({ alias: "Calm Wombat", approved: true });
    const fortyLetters = Array.from({ length: 40 }, (_, index) => String.fromCodePoint(0x10400 + index)).join("");
    expect(fortyLetters.length).toBe(80);
    expect(normaliseName(fortyLetters)).toBe(fortyLetters);
    expect(() => normaliseName(fortyLetters + "A")).toThrow(/1 to 40/);
  });

  it("requires one Name and keeps legacy alias-only requests and retries compatible", async () => {
    const run = await start();
    const credentials = { runId: run.runId, token: run.token, rulesVersion: RULES_VERSION, actions: completedActions() };
    expect((await service.fetch(request("/api/scores", credentials), "browser")).status).toBe(400);
    expect((await service.fetch(request("/api/scores", { ...credentials, name: "Example", alias: "Someone Else" }), "browser")).status).toBe(400);
    const saved = await service.fetch(request("/api/scores", { ...credentials, alias: "calm wombat" }), "browser");
    expect(saved.status).toBe(201);
    expect(await saved.json()).toMatchObject({ name: "Calm Wombat", alias: "Calm Wombat", moderation: "approved" });
    const retry = await service.fetch(request("/api/scores", { ...credentials, name: "Calm Wombat" }), "browser");
    expect(retry.status).toBe(200);
    expect((await database.get<{ count: number }>("SELECT COUNT(*) AS count FROM scores"))?.count).toBe(1);
  });

  it("limits invalid Name submissions without blocking another client", async () => {
    const run = await start();
    for (let index = 0; index < 120; index++) expect((await submit(run, "", completedActions(), "busy-client")).status).toBe(400);
    const limited = await submit(run, "Example", completedActions(), "busy-client");
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect((await submit(run, "Example", completedActions(), "another-client")).status).toBe(201);
  });

  it("refuses incomplete, impossible and altered action records", async () => {
    const run = await start();
    expect((await submit(run, "Calm Wombat", completedActions().slice(0, -1))).status).toBe(422);
    expect((await submit(run, "Calm Wombat", [action("measure", "deep-section"), action("finish", "vehicle")])).status).toBe(422);
    const farAway = completedActions(); farAway[0] = { ...farAway[0], x: 80 };
    expect((await submit(run, "Calm Wombat", farAway)).status).toBe(422);
    const invalid = completedActions(); invalid[3] = action("arrival-reading", "gauge", -1);
    expect((await submit(run, "Calm Wombat", invalid)).status).toBe(400);
    const unexpected = { ...completedActions()[0], finished: true };
    expect((await submit(run, "Calm Wombat", [unexpected, ...completedActions().slice(1)])).status).toBe(400);
    expect((await submit(run, "Calm Wombat", Array.from({ length: MAX_ACTIONS + 1 }, () => action("inspect", "vehicle")))).status).toBe(400);
  });

  it("rejects incorrect tokens and expires unfinished run credentials", async () => {
    const run = await start();
    expect((await submit({ ...run, token: "0".repeat(64) })).status).toBe(403);
    time += RUN_LIFETIME_MS + 1;
    expect((await submit(run)).status).toBe(410);
  });

  it("checks origin, content type, malformed JSON and the actual streamed body limit", async () => {
    expect((await service.fetch(request("/api/runs", {}, { Origin: "https://other.example" }), "attacker")).status).toBe(403);
    expect((await service.fetch(request("/api/runs", {}, { "Content-Type": "text/plain" }), "browser")).status).toBe(415);
    const malformed = new Request(`${ORIGIN}/api/runs`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{" });
    expect((await service.fetch(malformed, "browser")).status).toBe(400);
    const oversize = new Request(`${ORIGIN}/api/scores`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "x".repeat(MAX_BODY_BYTES + 1) });
    expect((await service.fetch(oversize, "browser")).status).toBe(413);
    expect((await service.fetch(request("/api/scores"), "reader")).headers.has("Access-Control-Allow-Origin")).toBe(false);
  });

  it("limits run creation per client without preventing a separate client", async () => {
    for (let index = 0; index < 120; index++) await start("busy-client");
    const limited = await service.fetch(request("/api/runs", { rulesVersion: RULES_VERSION }), "busy-client");
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("Retry-After"))).toBeGreaterThan(0);
    await start("separate-client");
  });

  it("expires bounded rate-limit buckets during board-only traffic without resetting live limits", async () => {
    for (let index = 0; index < 1005; index++) {
      await database.run("INSERT INTO score_rate_limits (bucket_key, request_count, expires_at) VALUES (?, ?, ?)", [`expired-${index}`, 1, time]);
    }
    expect((await service.fetch(request("/api/scores"), "reader")).status).toBe(200);
    expect((await database.get<{ count: number }>("SELECT COUNT(*) AS count FROM score_rate_limits WHERE expires_at <= ?", [time]))?.count).toBe(5);
    expect((await service.fetch(request("/api/scores"), "reader")).status).toBe(200);
    expect((await database.get<{ count: number }>("SELECT COUNT(*) AS count FROM score_rate_limits"))?.count).toBe(1);
    expect((await database.get<{ request_count: number }>("SELECT request_count FROM score_rate_limits"))?.request_count).toBe(2);
    time += 60_000;
    expect((await service.fetch(request("/api/scores"), "reader")).status).toBe(200);
    expect((await database.get<{ count: number }>("SELECT COUNT(*) AS count FROM score_rate_limits"))?.count).toBe(1);
    expect((await database.get<{ count: number }>("SELECT COUNT(*) AS count FROM score_runs"))?.count).toBe(0);
  });

  it("shares durable scores after closing and reopening the database", async () => {
    const directory = mkdtempSync(join(tmpdir(), "river-duty-scores-"));
    const filename = join(directory, "scores.sqlite");
    let persistent: SqliteScoreDatabase | undefined;
    try {
      persistent = new SqliteScoreDatabase(filename);
      const writer = createScoreService({ database: persistent, scope: "local", allowedOrigin: ORIGIN, rateLimitSalt: SALT });
      const run = await (await writer.fetch(request("/api/runs", { rulesVersion: RULES_VERSION }), "browser-one")).json();
      expect((await writer.fetch(request("/api/scores", { runId: run.runId, token: run.token, rulesVersion: RULES_VERSION, alias: "Keen Echidna", actions: completedActions() }), "browser-one")).status).toBe(201);
      persistent.close(); persistent = undefined;
      persistent = new SqliteScoreDatabase(filename);
      const reader = createScoreService({ database: persistent, scope: "local", allowedOrigin: ORIGIN, rateLimitSalt: SALT });
      expect((await (await reader.fetch(request("/api/scores"), "browser-two")).json()).scores[0].alias).toBe("Keen Echidna");
    } finally { persistent?.close(); rmSync(directory, { recursive: true, force: true }); }
  });

  it("executes the same API through the D1 prepared-statement adapter", async () => {
    const binding: D1Binding = {
      prepare(sql: string): D1Statement {
        let values: (string | number | null)[] = [];
        const statement: D1Statement = {
          bind(...args) { values = args; return statement; },
          async first<T>() { return (await database.get<T>(sql, values)) ?? null; },
          async all<T>() { return { results: await database.all<T>(sql, values) }; },
          async run() { return { meta: await database.run(sql, values) }; },
        };
        return statement;
      },
    };
    const globalService = createScoreService({ database: new D1ScoreDatabase(binding), scope: "global", allowedOrigin: ORIGIN, rateLimitSalt: SALT });
    const run = await (await globalService.fetch(request("/api/runs", { rulesVersion: RULES_VERSION }), "one")).json();
    expect((await globalService.fetch(request("/api/scores", { runId: run.runId, token: run.token, rulesVersion: RULES_VERSION, alias: "River Bilby", actions: completedActions() }), "one")).status).toBe(201);
    const result = await (await globalService.fetch(request("/api/scores"), "two")).json();
    expect(result.scope).toBe("global"); expect(result.scores[0].alias).toBe("River Bilby");
  });
});

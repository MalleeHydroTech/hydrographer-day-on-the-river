import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker, { type ScoreWorkerEnvironment } from '../server/worker';
import { SqliteScoreDatabase } from '../server/sqlite';
import type { D1Binding, D1Statement } from '../server/d1';
import { SITE } from '../src/site';
import { RULES_VERSION } from '../src/rules-version';

const ORIGIN = 'https://training.malleehydrotech.com.au';
const SALT = 'worker-test-private-rate-limit-salt';

describe('score Worker behind the training hub', () => {
  let database: SqliteScoreDatabase;
  let env: ScoreWorkerEnvironment;
  beforeEach(() => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-09-19T03:00:00Z'));
    database = new SqliteScoreDatabase(':memory:');
    const binding: D1Binding = {
      prepare(sql): D1Statement {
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
    env = { SCORES_DB: binding, SCORE_ORIGIN: ORIGIN, SCORE_RATE_LIMIT_SALT: SALT };
  });
  afterEach(() => { database.close(); vi.restoreAllMocks(); });

  // The hub removes only /river-duty from the URL and forwards the original method, body and headers.
  function proxied(path: string, body?: unknown, ip = '192.0.2.1', headers: Record<string, string> = {}) {
    const publicUrl = new URL(`${ORIGIN}/river-duty${path}`);
    publicUrl.pathname = publicUrl.pathname.slice('/river-duty'.length);
    return new Request(publicUrl, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Origin: ORIGIN, 'CF-Connecting-IP': ip, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }

  it('accepts a preserved-origin POST body and shares its verified named score with another client', async () => {
    const started = await worker.fetch(proxied('/api/runs', { rulesVersion: RULES_VERSION }), env);
    expect(started.status).toBe(201);
    const run = await started.json();
    const atVehicle = { site: 'vehicle', x: SITE.vehicle.x, z: SITE.vehicle.z };
    const saved = await worker.fetch(proxied('/api/scores', {
      runId: run.runId, token: run.token, rulesVersion: RULES_VERSION, name: 'River Fieldworker',
      actions: [{ type: 'inspect', ...atVehicle }, { type: 'finish', ...atVehicle }],
    }), env);
    expect(saved.status).toBe(201);
    expect(await saved.json()).toMatchObject({ name: 'River Fieldworker', moderation: 'approved' });
    const board = await worker.fetch(proxied('/api/scores', undefined, '192.0.2.2'), env);
    expect(board.headers.get('Cache-Control')).toBe('no-store');
    expect(board.headers.has('Access-Control-Allow-Origin')).toBe(false);
    const result = await board.json();
    expect(result.scope).toBe('global');
    expect(result.scores[0].name).toBe('River Fieldworker');
  });

  it('keeps origin and browser cross-site checks through the service binding', async () => {
    const foreignUrl = new Request('https://internal-worker.example/api/scores', { headers: { 'CF-Connecting-IP': '192.0.2.1' } });
    expect((await worker.fetch(foreignUrl, env)).status).toBe(403);
    expect((await worker.fetch(proxied('/api/runs', {}, '192.0.2.1', { Origin: 'https://other.example' }), env)).status).toBe(403);
    expect((await worker.fetch(proxied('/api/scores', undefined, '192.0.2.1', { 'Sec-Fetch-Site': 'cross-site' }), env)).status).toBe(403);
    expect((await database.get<{ count: number }>('SELECT COUNT(*) AS count FROM score_rate_limits'))?.count).toBe(0);
  });

  it('keys limits from the preserved Cloudflare address, ignoring spoofable forwarded headers', async () => {
    for (let index = 0; index < 180; index++) {
      expect((await worker.fetch(proxied('/api/scores', undefined, '192.0.2.1', { 'X-Forwarded-For': `198.51.100.${index}` }), env)).status).toBe(200);
    }
    expect((await worker.fetch(proxied('/api/scores', undefined, '192.0.2.1', { 'X-Forwarded-For': '203.0.113.1' }), env)).status).toBe(429);
    expect((await worker.fetch(proxied('/api/scores', undefined, '192.0.2.2'), env)).status).toBe(200);
  });

  it('requires backend configuration for API traffic and keeps static requests out of the score database', async () => {
    const assets = vi.fn(async () => new Response('asset'));
    const staticEnv = { ...env, ASSETS: { fetch: assets }, SCORE_RATE_LIMIT_SALT: '' };
    expect((await worker.fetch(proxied('/api/scores'), staticEnv)).status).toBe(503);
    const response = await worker.fetch(proxied('/models/river-duty-kit.glb'), staticEnv);
    expect(await response.text()).toBe('asset');
    expect(assets).toHaveBeenCalledOnce();
    expect((await database.get<{ count: number }>('SELECT COUNT(*) AS count FROM score_rate_limits'))?.count).toBe(0);
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { FieldInterface, resolveApiUrl } from '../src/ui';

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('app-relative score API URLs', () => {
  it.each([
    ['http://127.0.0.1:4193/', '/api/runs', 'http://127.0.0.1:4193/api/runs'],
    ['http://127.0.0.1:4193/index.html', '/api/scores', 'http://127.0.0.1:4193/api/scores'],
    ['https://example.test/river-duty/', '/api/runs', 'https://example.test/river-duty/api/runs'],
    ['https://example.test/river-duty/', '/api/scores', 'https://example.test/river-duty/api/scores'],
    ['https://example.test/river-duty/index.html', '/api/scores', 'https://example.test/river-duty/api/scores'],
    ['https://example.test/river-duty/?preview=1#river', '/api/scores', 'https://example.test/river-duty/api/scores'],
  ])('resolves %s and %s to the same app', (page, api, expected) => {
    expect(resolveApiUrl(api, page)).toBe(expected);
  });

  it('also honours an explicit Vite app base', () => {
    expect(resolveApiUrl('/api/runs', 'https://example.test/', '/river-duty/'))
      .toBe('https://example.test/river-duty/api/runs');
  });

  it('uses the resolved subpath for the actual score request', async () => {
    vi.stubGlobal('document', { baseURI: 'https://example.test/river-duty/' });
    vi.stubEnv('BASE_URL', './');
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ scores: [], scope: 'global' }) })));
    const ui = Object.create(FieldInterface.prototype) as Record<string, any>;
    Object.assign(ui, {
      state: { finished: false }, scope: 'local',
      showDialog: vi.fn((kind: string) => { ui.dialogKind = kind; }),
    });
    await ui.showScores();
    expect(fetch).toHaveBeenCalledWith('https://example.test/river-duty/api/scores',
      expect.objectContaining({ headers: { 'Content-Type': 'application/json' } }));
    expect(ui.scope).toBe('global');
    expect(ui.scoresAvailable).toBe(true);
  });
});

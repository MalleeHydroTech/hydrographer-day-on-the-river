import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FieldInterface } from '../src/ui';
import { createInitialVisitState } from '../src/domain/state';
import { RULES_VERSION } from '../src/rules-version';

let enteredName = '';
const response = (value: unknown, ok = true) => ({ ok, json: async () => value }) as Response;
function fixture() {
  const ui = Object.create(FieldInterface.prototype) as Record<string, any>;
  Object.assign(ui, {
    state: { ...createInitialVisitState({ runId: 'name-test' }), finished: true },
    run: { runId: 'name-test', token: 'name-test-token' }, actions: [],
    visitGeneration: 0, dialogKind: 'review', toast: vi.fn(), showReview: vi.fn(),
  });
  const submit = { disabled: false };
  const form = { classList: { add: vi.fn(), remove: vi.fn() }, querySelector: () => submit } as unknown as HTMLFormElement;
  return { ui, form, submit };
}
beforeEach(() => {
  enteredName = '';
  vi.stubGlobal('document', { baseURI: 'http://127.0.0.1:4193/' });
  vi.stubGlobal('FormData', class { get(key: string) { return key === 'name' ? enteredName : null; } });
  vi.stubGlobal('fetch', vi.fn(async () => response({ score: 240, name: 'Accepted name', moderation: 'approved' })));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('typed score name', () => {
  it.each(['', '  ', '\t\n', 'A'.repeat(41)])('rejects a blank or overlength name before submitting: %j', async name => {
    enteredName = name;
    const { ui, form } = fixture(); await ui.submitScore(form);
    expect(fetch).not.toHaveBeenCalled();
    expect(ui.state.scoreSubmitted).toBe(false);
    expect(ui.toast).toHaveBeenCalledWith('Enter a name of 1 to 40 characters.', true);
  });

  it.each(['R', '𐐀'.repeat(40)])('accepts one to forty Unicode code points: %s', async name => {
    enteredName = name;
    const { ui, form } = fixture(); await ui.submitScore(form);
    const body = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
    expect(body.name).toBe(name);
    expect(Object.keys(body).sort()).toEqual(['actions', 'name', 'rulesVersion', 'runId', 'token']);
    expect(body.rulesVersion).toBe(RULES_VERSION);
    expect(ui.state.scoreAlias).toBe('Accepted name');
  });

  it('normalises typed spacing and compatibility characters, then displays the server name', async () => {
    enteredName = "  Ｒｏｂ  O'Connor\t ";
    const { ui, form } = fixture(); await ui.submitScore(form);
    const body = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
    expect(body.name).toBe("Rob O'Connor");
    expect(ui.state.scoreAlias).toBe('Accepted name');
    expect(ui.state.scoreSubmitted).toBe(true);
  });

  it('keeps a rejected name editable without inventing a replacement', async () => {
    enteredName = 'Rejected input';
    vi.mocked(fetch).mockResolvedValueOnce(response({ error: 'Choose a different name.' }, false));
    const { ui, form, submit } = fixture(); await ui.submitScore(form);
    expect(ui.state.scoreSubmitted).toBe(false);
    expect(ui.state.scoreAlias).toBeNull();
    expect(submit.disabled).toBe(false);
    expect(ui.showReview).not.toHaveBeenCalled();
    expect(ui.toast).toHaveBeenCalledWith('Choose a different name.', true);
  });
});

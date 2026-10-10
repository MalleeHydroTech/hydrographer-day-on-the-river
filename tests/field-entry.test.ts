import { describe, expect, it, vi } from 'vitest';
import { FieldInterface } from '../src/ui';
import { createInitialVisitState } from '../src/domain/state';
import { SITE } from '../src/site';

function fixture() {
  const ui = Object.create(FieldInterface.prototype) as Record<string, any>;
  Object.assign(ui, {
    state: createInitialVisitState({ runId: 'field-entry' }), openSite: SITE.shelter,
    entryDrafts: {}, bookSections: new Map(), act: vi.fn(() => true),
    showNotebook: vi.fn(), toast: vi.fn(), entryError: vi.fn(),
    dialog: { querySelector: vi.fn(() => ({ focus: vi.fn() })) },
  });
  return ui;
}
function submit(ui: Record<string, any>, action: string, value: string) {
  const input = { value, focus: vi.fn() };
  const form = { dataset: { instrumentObservation: action }, hasAttribute: () => false,
    elements: { namedItem: () => input } };
  ui.handleSubmit({ preventDefault: vi.fn(), target: form });
  return input;
}

describe('manual field-book entry', () => {
  it.each(['', ' ', 'abc', '-1', '30.1', 'Infinity'])('does not turn invalid battery entry %j into an observation', value => {
    const ui = fixture(); ui.entryDrafts['record-battery'] = value;
    const input = submit(ui, 'record-battery', value);
    expect(ui.act).not.toHaveBeenCalled();
    expect(ui.entryError).toHaveBeenCalledWith(input, 'Enter a battery voltage from 0 to 30 V.');
    expect(ui.entryDrafts['record-battery']).toBe(value);
    expect(ui.showNotebook).not.toHaveBeenCalled();
  });
  it('saves entered volts as millivolts and retains other unfinished entries', () => {
    const ui = fixture(); ui.entryDrafts = { 'record-battery': '13.2', 'arrival-logger': '0.7' };
    submit(ui, 'record-battery', '13.2');
    expect(ui.act).toHaveBeenCalledWith('record-battery', 13200, false);
    expect(ui.entryDrafts).toEqual({ 'arrival-logger': '0.7' });
    expect(ui.dialog.querySelector).toHaveBeenCalledWith('#record-instrument-raw');
  });
  it('keeps rejected observations and drafts unchanged', () => {
    const ui = fixture(); ui.act.mockReturnValue(false); ui.entryDrafts['record-instrument-raw'] = '0.706';
    submit(ui, 'record-instrument-raw', '0.706');
    expect(ui.entryDrafts['record-instrument-raw']).toBe('0.706');
    expect(ui.showNotebook).not.toHaveBeenCalled();
  });
  it('does not silently pad an imprecise head measurement', () => {
    const ui = fixture(); const input = submit(ui, 'record-instrument-raw', '0.7');
    expect(ui.act).not.toHaveBeenCalled();
    expect(ui.entryError).toHaveBeenCalledWith(input, expect.stringContaining('three decimal places'));
  });
  it('uses the entered corrected head, without inserting the expected answer', () => {
    const ui = fixture(); submit(ui, 'record-corrected-head', '0.703');
    expect(ui.act).toHaveBeenCalledWith('record-corrected-head', 703, false);
  });
  it('retains zero volts as a recorded value rather than an empty field', () => {
    const ui = fixture();
    ui.state.instrumentChecks = [{ kind: 'battery', value: 0, timeMinutes: 3, revision: 0 }];
    expect(ui.recordPage()).toContain('value="0.0" data-saved-value="0.0"');
  });
});

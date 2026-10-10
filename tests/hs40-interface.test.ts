import { describe, expect, it, vi } from 'vitest';
import { initialHs40State, operateHs40 } from '../src/hs40-operations';
import { hs40LiveView, renderHs40Panel } from '../src/hs40-interface';
import { FieldInterface } from '../src/ui';

describe('HS40 cabinet interaction', () => {
  it('shows discoverable valves and only the available test setup', () => {
    const initial = renderHs40Panel(initialHs40State(), 0, false);
    expect(initial).toContain('class="hs40-readout"');
    expect(initial).toContain('<strong>HS40 bubbler</strong>');
    expect(initial).toContain('<summary>Keyboard controls</summary>');
    expect(initial).toContain('data-ui="hs40-river" data-value="purge"');
    expect(initial).toContain('data-ui="hs40-calibrate" data-value="calibrate"');
    expect(initial).toContain('Connect HS23QC');
    expect(initial).not.toContain('Immerse test orifice');
    expect(initial).not.toContain('data-hs40-rate');
    expect(initial).toContain('>Manual</a>');
  });

  it('shows receiver pressure during purge and the five-second recovery', () => {
    const purge = operateHs40(initialHs40State(), { type: 'river-valve', position: 'purge' }, 0).state;
    expect(hs40LiveView(purge, 4000).pressure).toBe('590 kPa');
    expect(hs40LiveView(purge, 9000).timing).toContain('Close River Line now');
    const stopped = operateHs40(purge, { type: 'river-valve', position: 'close' }, 4000).state;
    expect(hs40LiveView(stopped, 5000).timing).toContain('4 s');
    expect(hs40LiveView(stopped, 9000).timing).toBe('');
  });

  it('shows an automatic recharge after a low-pressure purge', () => {
    const purge = operateHs40(initialHs40State(), { type: 'river-valve', position: 'purge' }, 0).state;
    const stopped = operateHs40(purge, { type: 'river-valve', position: 'close' }, 9000).state;
    expect(hs40LiveView(stopped, 10000)).toEqual(expect.objectContaining({ pressure: '419 kPa', compressor: 'Charging' }));
    expect(hs40LiveView(stopped, 26000)).toEqual(expect.objectContaining({ pressure: '750 kPa', compressor: 'Idle' }));
    expect(renderHs40Panel(stopped, 10000, false)).toContain('A purge ran below 400 kPa');
    const empty = operateHs40(purge, { type: 'river-valve', position: 'close' }, 50_000).state;
    expect(hs40LiveView(empty, 55_000).timing).toContain('wait for 400 kPa');
  });

  it('exposes rate adjustment only after the test orifice is immersed and the lock is loose', () => {
    let state = operateHs40(initialHs40State(), { type: 'river-valve', position: 'close' }, 0).state;
    state = operateHs40(state, { type: 'connect-test-port' }, 0).state;
    expect(renderHs40Panel(state, 0, true)).toContain('Immerse test orifice');
    state = operateHs40(state, { type: 'immerse-test-orifice', immersed: true }, 0).state;
    expect(hs40LiveView(state, 5000).timing).toContain('5 s');
    expect(renderHs40Panel(state, 10000, true)).toContain('Loosen lock screw');
    state = operateHs40(state, { type: 'rate-lock', loose: true }, 10000).state;
    const html = renderHs40Panel(state, 10000, true, '<script>alert(1)</script>');
    expect(html).toContain('data-hs40-rate');
    expect(html).toContain('max="45"');
    expect(html).not.toContain('<script>');
  });

  it('sends accepted actions to the 3D cabinet without changing visit readings', () => {
    const ui = Object.create(FieldInterface.prototype) as Record<string, any>;
    ui.active = true;
    ui.state = { finished: false, observations: [{ staffMm: 690 }] };
    ui.openSite = { id: 'shelter' };
    ui.hs40 = initialHs40State();
    ui.world = { setHs40State: vi.fn() };
    ui.renderPanel = vi.fn();
    ui.toast = vi.fn();
    const visit = ui.state;
    expect(ui.performHs40({ type: 'river-valve', position: 'close' })).toBe(true);
    expect(ui.hs40.riverValve).toBe('close');
    expect(ui.world.setHs40State).toHaveBeenCalledWith(ui.hs40);
    expect(ui.state).toBe(visit);
    ui.performHs40({ type: 'river-valve', position: 'open' });
    expect(ui.hs40.riverValve).toBe('open');
    expect(ui.performHs40({ type: 'connect-test-port' })).toBe(false);
    expect(ui.hs40.testPortConnected).toBe(false);
    expect(ui.toast).toHaveBeenCalled();
  });

  it('returns from instrument zoom before closing the station on Escape', () => {
    const ui = Object.create(FieldInterface.prototype) as Record<string, any>;
    ui.dialog = { open: false };
    ui.openSite = { id: 'shelter' };
    ui.world = { isHs40Zoomed: vi.fn(() => true), setHs40Zoomed: vi.fn() };
    ui.closePanel = vi.fn();
    ui.closeOverlay();
    expect(ui.world.setHs40Zoomed).toHaveBeenCalledWith(false);
    expect(ui.closePanel).not.toHaveBeenCalled();
  });
});

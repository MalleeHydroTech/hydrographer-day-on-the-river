import {
  HS40_PURGE_STOP_KPA, HS40_MAX_BPM, hs40CompressorRunning, hs40PressureKpa,
  type Hs40State, type RiverValvePosition, type CalibrateValvePosition,
} from './hs40-operations';

const safe = (value: string) => value.replace(/[&<>"']/g, character =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]!));

function valveButton(kind: 'river' | 'calibrate', value: RiverValvePosition | CalibrateValvePosition, selected: boolean): string {
  return `<button type="button" class="quiet small" data-ui="hs40-${kind}" data-value="${value}" aria-pressed="${selected}">${value[0].toUpperCase()}${value.slice(1)}</button>`;
}

export function hs40LiveView(state: Hs40State, nowMs: number): { pressure: string; compressor: string; timing: string } {
  const pressure = `${Math.round(hs40PressureKpa(state, nowMs))} kPa`;
  const compressor = hs40CompressorRunning(state, nowMs) ? 'Charging' : 'Idle';
  if (state.riverValve === 'purge') {
    return { pressure, compressor, timing: hs40PressureKpa(state, nowMs) <= HS40_PURGE_STOP_KPA
      ? 'Close River Line now. Receiver pressure is at or below 400 kPa.'
      : 'Close River Line before receiver pressure falls below 400 kPa.' };
  }
  if (state.safeToOpenAtMs !== null && nowMs < state.safeToOpenAtMs)
    return { pressure, compressor, timing: `Pressure normalising: ${Math.ceil((state.safeToOpenAtMs - nowMs) / 1000)} s` };
  if (hs40PressureKpa(state, nowMs) < HS40_PURGE_STOP_KPA)
    return { pressure, compressor, timing: 'Receiver charging: wait for 400 kPa before opening River Line.' };
  if (state.testOrificeImmersed && state.testStableAtMs !== null && nowMs < state.testStableAtMs)
    return { pressure, compressor, timing: `Test rate settling: ${Math.ceil((state.testStableAtMs - nowMs) / 1000)} s` };
  return { pressure, compressor, timing: '' };
}

/** Cabinet controls are local to the visit. They do not change the level fixture. */
export function renderHs40Panel(state: Hs40State, nowMs: number, expanded: boolean, feedback = ''): string {
  const live = hs40LiveView(state, nowMs);
  const river = (['open', 'close', 'purge'] as const)
    .map(position => valveButton('river', position, state.riverValve === position)).join('');
  const calibrate = (['open', 'calibrate'] as const)
    .map(position => valveButton('calibrate', position, state.calibrateValve === position)).join('');
  const test = !state.testPortConnected
    ? '<button type="button" class="secondary small" data-ui="hs40-connect">Connect HS23QC</button>'
    : `<div class="hs40-test-actions">
        <button type="button" class="secondary small" data-ui="hs40-immerse">${state.testOrificeImmersed ? 'Lift test orifice' : 'Immerse test orifice'}</button>
        <button type="button" class="secondary small" data-ui="hs40-count">Count bubbles</button>
        ${state.testOrificeImmersed ? `<button type="button" class="quiet small" data-ui="hs40-lock">${state.rateLockLoose ? 'Tighten lock screw' : 'Loosen lock screw'}</button>` : ''}
        <button type="button" class="quiet small" data-ui="hs40-disconnect">Disconnect HS23QC</button>
      </div>
      ${state.rateLockLoose ? `<form data-hs40-rate class="hs40-rate-form"><label for="hs40-rate">Bubble rate</label><div class="input-row"><input id="hs40-rate" name="rate" type="number" min="1" max="${HS40_MAX_BPM}" step="1" value="${state.bubbleRateBpm}" required><span>/min</span><button type="submit" class="small">Set rate</button></div></form>` : ''}`;
  const result = state.lastTestBpm === null ? '' : `<dt>Last test</dt><dd>${state.lastTestBpm}/min${state.retestRequired ? ' (retest)' : ''}</dd>`;
  const line = state.linePurged ? '<dt>Line status</dt><dd>Purged</dd>' : '';
  const low = state.purgeBelowMinimum ? '<p class="hs40-alert">A purge ran below 400 kPa. Check the river line.</p>' : '';
  return `<div class="hs40-readout" aria-label="HS40 bubbler status">
    <div class="hs40-readout-head"><strong>HS40 bubbler</strong><a class="hs40-manual" href="https://cdnhydrometproducts.kisters.eu/fileadmin/Water_Level/HS40_3100_Series_II/Downloads/UG-HS40S2_01-03-002_12-2023_EN.pdf" target="_blank" rel="noopener noreferrer">Manual</a></div>
    <dl class="data-list"><dt>River Line</dt><dd>${state.riverValve.toUpperCase()}</dd><dt>Receiver</dt><dd><output data-hs40-pressure>${live.pressure}</output></dd><dt>Compressor</dt><dd><output data-hs40-compressor>${live.compressor}</output></dd><dt>Bubble rate</dt><dd>${state.bubbleRateBpm}/min</dd>${line}${result}</dl>
    <p class="hs40-timing" data-hs40-timing aria-live="polite">${safe(live.timing)}</p>${low}
    ${feedback ? `<p class="hs40-feedback" role="status">${safe(feedback)}</p>` : ''}
    <details class="hs40-controls" data-hs40${expanded ? ' open' : ''}>
      <summary>Keyboard controls</summary><div class="hs40-body">
      <div class="hs40-control" data-hs40-group="river"><strong>River Line</strong><div role="group" aria-label="River Line valve">${river}</div></div>
      <div class="hs40-control" data-hs40-group="calibrate"><strong>Calibrate</strong><div role="group" aria-label="Calibrate valve">${calibrate}</div></div>
      <div class="hs40-test" data-hs40-group="rate"><strong>Test port and bubble rate</strong>${test}</div>
      </div>
    </details>
  </div>`;
}

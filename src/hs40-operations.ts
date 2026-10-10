/** HS40 Series II field actions for the River Duty training simulation.
 *
 * KISTERS HS40 Series II User Manual (June 2026), sections 2.2 and 3.1:
 * https://hydromet-products.kisters-group.com/wp-content/uploads/HS40-Series-II_User-Manual_KISTERS_EN_2606.pdf
 * The pneumatic drain rate and 10-second game wait are authored simulation
 * values. They are not manufacturer timings or instructions for field work.
 */

export const HS40_GCO_TARGET_BPM = 10;
export const HS40_INITIAL_BPM = 30; // Authored visual rate: one bubble about every 2 s.
export const HS40_MAX_BPM = 45;
export const HS40_RECEIVER_FULL_KPA = 750;
export const HS40_PURGE_STOP_KPA = 400;
export const HS40_CLOSE_RECOVERY_MS = 5_000;
export const HS40_TEST_SETTLE_GAME_MS = 10_000;
const PURGE_DRAIN_KPA_PER_SECOND = 40; // Authored simulation value.
const COMPRESSOR_PURGE_KPA_PER_SECOND = 30; // Authored estimate while purging.
const COMPRESSOR_CHARGE_KPA_PER_SECOND = 350 / 16; // Approximate 16 s game recharge.
const EFFECTIVE_PURGE_GAME_MS = 2_000; // Authored line-clearing threshold.

export type RiverValvePosition = 'open' | 'close' | 'purge';
export type CalibrateValvePosition = 'open' | 'calibrate';

export interface Hs40State {
  riverValve: RiverValvePosition;
  calibrateValve: CalibrateValvePosition;
  receiverKpa: number;
  pressureAnchorMs: number;
  compressorStartedMs: number | null;
  purgeStartedMs: number | null;
  safeToOpenAtMs: number | null;
  linePurged: boolean;
  purgeBelowMinimum: boolean;
  bubbleRateBpm: number;
  rateLockLoose: boolean;
  testPortConnected: boolean;
  testOrificeImmersed: boolean;
  testStableAtMs: number | null;
  lastTestBpm: number | null;
  lastTestAtMs: number | null;
  retestRequired: boolean;
}

export type Hs40Action =
  | { type: 'river-valve'; position: RiverValvePosition }
  | { type: 'calibrate-valve'; position: CalibrateValvePosition }
  | { type: 'connect-test-port' }
  | { type: 'immerse-test-orifice'; immersed: boolean }
  | { type: 'rate-lock'; loose: boolean }
  | { type: 'set-bubble-rate'; bpm: number }
  | { type: 'count-bubbles' }
  | { type: 'disconnect-test-port' };

export interface Hs40Outcome {
  state: Hs40State;
  accepted: boolean;
  code: string;
  message: string;
  observedBpm?: number;
}

export function initialHs40State(): Hs40State {
  return {
    riverValve: 'open', calibrateValve: 'open', receiverKpa: HS40_RECEIVER_FULL_KPA,
    pressureAnchorMs: 0, compressorStartedMs: null, purgeStartedMs: null, safeToOpenAtMs: null,
    linePurged: false, purgeBelowMinimum: false,
    bubbleRateBpm: HS40_INITIAL_BPM, rateLockLoose: false,
    testPortConnected: false, testOrificeImmersed: false, testStableAtMs: null,
    lastTestBpm: null, lastTestAtMs: null, retestRequired: false,
  };
}

export function hs40PressureKpa(state: Hs40State, nowMs: number): number {
  if (state.riverValve === 'purge') {
    const elapsed = Math.max(0, nowMs - state.pressureAnchorMs) / 1000;
    const untilStart = Math.max(0, state.receiverKpa - HS40_PURGE_STOP_KPA) / PURGE_DRAIN_KPA_PER_SECOND;
    if (elapsed <= untilStart) return Math.max(0, state.receiverKpa - elapsed * PURGE_DRAIN_KPA_PER_SECOND);
    // The switch starts the compressor below 400 kPa, but a continuing purge
    // still consumes air. Both flow rates are authored simulation values.
    return Math.max(0, HS40_PURGE_STOP_KPA - (elapsed - untilStart) *
      (PURGE_DRAIN_KPA_PER_SECOND - COMPRESSOR_PURGE_KPA_PER_SECOND));
  }
  if (state.compressorStartedMs !== null)
    return Math.min(HS40_RECEIVER_FULL_KPA, state.receiverKpa +
      Math.max(0, nowMs - state.compressorStartedMs) / 1000 * COMPRESSOR_CHARGE_KPA_PER_SECOND);
  return state.receiverKpa;
}

export function hs40CompressorRunning(state: Hs40State, nowMs: number): boolean {
  if (state.riverValve === 'purge') return hs40PressureKpa(state, nowMs) < HS40_PURGE_STOP_KPA;
  return state.compressorStartedMs !== null && hs40PressureKpa(state, nowMs) < HS40_RECEIVER_FULL_KPA;
}

export function operateHs40(state: Hs40State, action: Hs40Action, nowMs: number): Hs40Outcome {
  const result = (next: Hs40State, code: string, message: string, observedBpm?: number): Hs40Outcome =>
    ({ state: next, accepted: true, code, message, ...(observedBpm === undefined ? {} : { observedBpm }) });
  const reject = (code: string, message: string): Hs40Outcome =>
    ({ state, accepted: false, code, message });
  if (!Number.isFinite(nowMs) || nowMs < 0) return reject('invalid_time', 'Invalid simulation time.');

  switch (action.type) {
    case 'river-valve': {
      const position = action.position;
      if (position === state.riverValve) return result(state, 'valve_unchanged', 'Valve already in that position.');
      if (position === 'purge') {
        if (state.testPortConnected || state.calibrateValve !== 'open')
          return reject('purge_test_connected', 'Disconnect the test port and open the Calibrate valve before purging.');
        const pressure = hs40PressureKpa(state, nowMs);
        if (pressure <= HS40_PURGE_STOP_KPA)
          return reject('receiver_pressure_low', 'Receiver pressure is too low to start a river-line purge.');
        return result({ ...state, riverValve: 'purge', receiverKpa: pressure,
          pressureAnchorMs: nowMs, compressorStartedMs: null,
          purgeStartedMs: nowMs, safeToOpenAtMs: null },
        'purge_started', 'Receiver air is purging the river line.');
      }
      if (position === 'close') {
        if (state.riverValve !== 'purge')
          return result({ ...state, riverValve: 'close' }, 'river_closed', 'River line closed.');
        const pressure = hs40PressureKpa(state, nowMs);
        const belowMinimum = pressure < HS40_PURGE_STOP_KPA;
        const elapsed = Math.max(0, nowMs - (state.purgeStartedMs ?? nowMs));
        const linePurged = elapsed >= EFFECTIVE_PURGE_GAME_MS && !belowMinimum;
        return result({ ...state, riverValve: 'close', receiverKpa: pressure,
          pressureAnchorMs: nowMs, compressorStartedMs: belowMinimum ? nowMs : null,
          purgeStartedMs: null,
          safeToOpenAtMs: nowMs + HS40_CLOSE_RECOVERY_MS,
          linePurged: state.linePurged || linePurged,
          purgeBelowMinimum: state.purgeBelowMinimum || belowMinimum },
        belowMinimum ? 'purge_below_400' : 'purge_stopped',
        belowMinimum ? 'Receiver pressure fell below 400 kPa. Water may enter the river line.'
          : 'River line closed. Allow the pressure to return to normal before opening.');
      }
      if (state.testPortConnected)
        return reject('test_port_connected', 'Disconnect the test port before opening the river line.');
      if (state.calibrateValve !== 'open')
        return reject('calibrate_valve_set', 'Return the Calibrate valve to Open first.');
      if (state.safeToOpenAtMs !== null && nowMs < state.safeToOpenAtMs)
        return reject('purge_pressure_high', 'Wait about five seconds after purging before opening the river line.');
      if (hs40PressureKpa(state, nowMs) < HS40_PURGE_STOP_KPA)
        return reject('receiver_pressure_low', 'Wait for receiver pressure to recover above 400 kPa before opening the river line.');
      return result({ ...state, riverValve: 'open', safeToOpenAtMs: null },
        'river_open', 'River line open.');
    }
    case 'calibrate-valve': {
      if (action.position === state.calibrateValve)
        return result(state, 'valve_unchanged', 'Valve already in that position.');
      if (action.position === 'calibrate' && state.riverValve !== 'close')
        return reject('river_must_close', 'Close the river line before selecting Calibrate.');
      return result({ ...state, calibrateValve: action.position },
        'calibrate_valve_set', `Calibrate valve ${action.position}.`);
    }
    case 'connect-test-port': {
      if (state.riverValve !== 'close' || state.calibrateValve !== 'open')
        return reject('test_setup', 'Set River Line to Close and Calibrate to Open for the bubble-rate test.');
      if (state.testPortConnected) return result(state, 'test_already_connected', 'Test port already connected.');
      return result({ ...state, testPortConnected: true, testOrificeImmersed: false,
        testStableAtMs: null }, 'test_connected', 'HS23QC connected to the test port.');
    }
    case 'immerse-test-orifice': {
      if (!state.testPortConnected) return reject('test_not_connected', 'Connect the HS23QC first.');
      return result({ ...state, testOrificeImmersed: action.immersed,
        testStableAtMs: action.immersed ? nowMs + HS40_TEST_SETTLE_GAME_MS : null },
      action.immersed ? 'test_immersed' : 'test_lifted',
      action.immersed ? 'Test orifice immersed. Bubble rate is settling.' : 'Test orifice removed from the beaker.');
    }
    case 'rate-lock': {
      if (!state.testPortConnected || !state.testOrificeImmersed)
        return reject('test_not_ready', 'Connect and immerse the test orifice first.');
      if (action.loose === state.rateLockLoose)
        return result(state, 'lock_unchanged', 'Rate lock already in that position.');
      return result({ ...state, rateLockLoose: action.loose },
        action.loose ? 'lock_loosened' : 'lock_tightened',
        action.loose ? 'Bubble-rate lock screw loosened.' : 'Bubble-rate lock screw tightened. Retest the rate.');
    }
    case 'set-bubble-rate': {
      if (!state.rateLockLoose) return reject('rate_locked', 'Loosen the bubble-rate lock screw first.');
      if (!state.testPortConnected || !state.testOrificeImmersed || state.testStableAtMs === null || nowMs < state.testStableAtMs)
        return reject('rate_not_stable', 'Connect and immerse the test orifice, then allow the rate to settle.');
      if (!Number.isInteger(action.bpm) || action.bpm < 1 || action.bpm > HS40_MAX_BPM)
        return reject('rate_out_of_range', 'Set a whole-number rate from 1 to 45 bubbles per minute.');
      return result({ ...state, bubbleRateBpm: action.bpm, retestRequired: true },
        'rate_adjusted', `Bubble rate set to ${action.bpm} per minute. Tighten the lock screw and retest.`);
    }
    case 'count-bubbles': {
      if (!state.testPortConnected || !state.testOrificeImmersed || state.testStableAtMs === null || nowMs < state.testStableAtMs)
        return reject('rate_not_stable', 'Wait for the immersed test orifice to settle.');
      if (state.riverValve !== 'close' || state.calibrateValve !== 'open')
        return reject('test_setup', 'Set River Line to Close and Calibrate to Open for the bubble-rate test.');
      if (state.rateLockLoose)
        return reject('rate_unlocked', 'Tighten the bubble-rate lock screw before the final count.');
      return result({ ...state, lastTestBpm: state.bubbleRateBpm,
        lastTestAtMs: nowMs, retestRequired: false }, 'bubble_counted',
        `${state.bubbleRateBpm} bubbles per minute at the test port.`, state.bubbleRateBpm);
    }
    case 'disconnect-test-port': {
      if (!state.testPortConnected) return result(state, 'test_already_disconnected', 'Test port already disconnected.');
      if (state.rateLockLoose) return reject('rate_unlocked', 'Tighten the bubble-rate lock screw first.');
      if (state.retestRequired) return reject('retest_required', 'Retest the bubble rate after tightening the lock screw.');
      return result({ ...state, testPortConnected: false, testOrificeImmersed: false,
        testStableAtMs: null }, 'test_disconnected', 'HS23QC disconnected.');
    }
  }
}

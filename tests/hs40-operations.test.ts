import {describe,it,expect} from 'vitest';
import {
  HS40_GCO_TARGET_BPM,HS40_INITIAL_BPM,HS40_MAX_BPM,
  hs40CompressorRunning,hs40PressureKpa,initialHs40State,operateHs40,
  type Hs40Action,type Hs40State,
} from '../src/hs40-operations';

function step(state:Hs40State,action:Hs40Action,timeMs:number){
  return operateHs40(state,action,timeMs);
}

describe('HS40 Series II training controls',()=>{
  it('starts at the authored visible rate but keeps the manual GCO target distinct',()=>{
    const state=initialHs40State();
    expect(state.riverValve).toBe('open');
    expect(state.calibrateValve).toBe('open');
    expect(state.bubbleRateBpm).toBe(HS40_INITIAL_BPM);
    expect(HS40_INITIAL_BPM).toBe(30);
    expect(HS40_GCO_TARGET_BPM).toBe(10);
    expect(hs40PressureKpa(state,0)).toBe(750);
  });

  it('requires CLOSE and about five seconds before OPEN after a safe purge',()=>{
    let state=initialHs40State();
    state=step(state,{type:'river-valve',position:'purge'},0).state;
    expect(hs40PressureKpa(state,4_000)).toBe(590);
    const stop=step(state,{type:'river-valve',position:'close'},4_000);
    expect(stop.code).toBe('purge_stopped');
    expect(stop.state.linePurged).toBe(true);
    expect(stop.state.receiverKpa).toBe(590);
    expect(step(stop.state,{type:'river-valve',position:'open'},8_999).code).toBe('purge_pressure_high');
    const ready=step(stop.state,{type:'river-valve',position:'open'},9_000);
    expect(ready.accepted).toBe(true);
    expect(ready.state.riverValve).toBe('open');
  });

  it('records a purge below the 400 kPa receiver limit',()=>{
    const purge=step(initialHs40State(),{type:'river-valve',position:'purge'},0).state;
    const stop=step(purge,{type:'river-valve',position:'close'},9_000);
    expect(stop.code).toBe('purge_below_400');
    expect(stop.state.receiverKpa).toBe(397.5);
    expect(stop.state.linePurged).toBe(false);
    expect(stop.state.purgeBelowMinimum).toBe(true);
    expect(hs40CompressorRunning(purge,9_000)).toBe(true);
    expect(hs40CompressorRunning(stop.state,10_000)).toBe(true);
    expect(hs40PressureKpa(stop.state,10_000)).toBe(419.375);
    expect(hs40PressureKpa(stop.state,26_000)).toBe(750);
    expect(hs40CompressorRunning(stop.state,26_000)).toBe(false);
    expect(stop.state.purgeBelowMinimum).toBe(true); // Keep the error in the visit evidence.
  });

  it('keeps the river line closed while a depleted receiver recharges',()=>{
    const purge=step(initialHs40State(),{type:'river-valve',position:'purge'},0).state;
    const stopped=step(purge,{type:'river-valve',position:'close'},50_000).state;
    expect(stopped.receiverKpa).toBe(0);
    expect(step(stopped,{type:'river-valve',position:'open'},55_000).code).toBe('receiver_pressure_low');
    expect(step(stopped,{type:'river-valve',position:'open'},69_000).accepted).toBe(true);
  });

  it('tests, adjusts and retests through the actual Series II ports and valves',()=>{
    let state=initialHs40State();
    expect(step(state,{type:'connect-test-port'},0).accepted).toBe(false);
    state=step(state,{type:'river-valve',position:'close'},0).state;
    state=step(state,{type:'connect-test-port'},0).state;
    state=step(state,{type:'immerse-test-orifice',immersed:true},0).state;
    expect(step(state,{type:'count-bubbles'},9_999).accepted).toBe(false);
    const first=step(state,{type:'count-bubbles'},10_000);
    expect(first.observedBpm).toBe(30);
    state=step(first.state,{type:'rate-lock',loose:true},10_000).state;
    expect(step(state,{type:'set-bubble-rate',bpm:HS40_MAX_BPM+1},10_000).code).toBe('rate_out_of_range');
    state=step(state,{type:'set-bubble-rate',bpm:HS40_GCO_TARGET_BPM},10_000).state;
    expect(state.retestRequired).toBe(true);
    expect(step(state,{type:'count-bubbles'},10_001).code).toBe('rate_unlocked');
    state=step(state,{type:'rate-lock',loose:false},10_001).state;
    expect(step(state,{type:'disconnect-test-port'},10_001).code).toBe('retest_required');
    const final=step(state,{type:'count-bubbles'},10_001);
    expect(final.observedBpm).toBe(10);
    state=step(final.state,{type:'disconnect-test-port'},10_002).state;
    expect(step(state,{type:'river-valve',position:'open'},10_003).accepted).toBe(true);
  });

  it('keeps the calibration branch separate from a normal bubble-rate test',()=>{
    let state=step(initialHs40State(),{type:'river-valve',position:'close'},0).state;
    state=step(state,{type:'calibrate-valve',position:'calibrate'},0).state;
    expect(step(state,{type:'connect-test-port'},0).code).toBe('test_setup');
    expect(step(state,{type:'river-valve',position:'purge'},0).code).toBe('purge_test_connected');
    state=step(state,{type:'calibrate-valve',position:'open'},0).state;
    expect(step(state,{type:'connect-test-port'},0).accepted).toBe(true);
  });
});

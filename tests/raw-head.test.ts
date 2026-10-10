import { describe, expect, it } from 'vitest';
import { createInitialVisitState } from '../src/domain/state';
import { calculateScore } from '../src/domain/score';
import { SITE, nearestSite, walkable } from '../src/site';
import { applyVisitAction, loggerFace, type VisitAction } from '../src/visit';
import { ORIFICE_INSTALLATION } from '../src/orifice-installation';
import { createRawHeadModel } from '../src/raw-head-model';
import { GCO_TOP_ABOVE_ORIFICE_MM, GCO_TOP_GAUGE_MM, rawHeadScaleSvg, waterAboveGcoTopMm } from '../src/raw-head';
import { validateActions } from '../server/api';

const at = (type: string, site: keyof typeof SITE, value?: number): VisitAction => ({
  type, site, x: SITE[site].x, z: SITE[site].z, ...(value === undefined ? {} : { value }),
});
const initial = () => createInitialVisitState({now:new Date('2026-09-24T00:00:00Z'),runId:'raw-head-test'});

describe('independent raw-head observation', () => {
  it('retains the manually entered correction, requires a current measurement and replays without autofilling',()=>{
    const actions=[at('inspect','vehicle'),at('take-raw-tape','vehicle'),at('record-raw-head','gco',594)];
    const measured=actions.reduce(applyVisitAction,initial());
    expect(measured.rawHeadObservations[0].correctedHeadMm).toBeUndefined();
    expect(()=>applyVisitAction(initial(),at('record-corrected-head','gco',704))).toThrow(/measurement/);
    const corrected=applyVisitAction(measured,at('record-corrected-head','gco',703));
    expect(corrected.rawHeadObservations[0]).toMatchObject({valueMm:594,correctedHeadMm:703});
    expect(measured.rawHeadObservations[0].correctedHeadMm).toBeUndefined();
    expect(validateActions([...actions,at('record-corrected-head','gco',703)]).reduce(applyVisitAction,initial())).toEqual(corrected);
    const changed=applyVisitAction(applyVisitAction(applyVisitAction(corrected,at('inspect','control')),at('clear-control','control')),at('settle-control','control'));
    expect(()=>applyVisitAction(changed,at('record-corrected-head','gco',653))).toThrow(/current measurement/);
  });

  it('records raw millimetres and battery millivolts independently and replays exact manual values',()=>{
    const actions=[at('inspect','shelter'),at('record-instrument-raw','shelter',705),at('record-battery','shelter',13100)];
    const state=actions.reduce(applyVisitAction,initial());
    expect(state.instrumentChecks?.map(({kind,value})=>({kind,value}))).toEqual([{kind:'raw',value:705},{kind:'battery',value:13100}]);
    expect(state.readingRows).toEqual(initial().readingRows);
    expect(validateActions(actions).reduce(applyVisitAction,initial())).toEqual(state);
    for(const type of ['record-instrument-raw','record-battery','record-corrected-head']){
      const site=type==='record-corrected-head'?'gco':'shelter';
      for(const value of [-1,1.5,NaN,Infinity,type==='record-battery'?30001:10001])
        expect(()=>validateActions([at(type,site,value)])).toThrow();
      expect(()=>validateActions([at(type,site)])).toThrow();
    }
    expect(()=>applyVisitAction(initial(),at('record-battery','gauge',13200))).toThrow(/another site/);
  });

  it('uses the surveyed physical top, distinct from the pressure orifice datum', () => {
    const state=initial();
    expect(ORIFICE_INSTALLATION.datum*1000).toBe(-250);
    expect(ORIFICE_INSTALLATION.chamber.y*1000).toBe(-195);
    expect(ORIFICE_INSTALLATION.datum*1000+GCO_TOP_ABOVE_ORIFICE_MM).toBe(GCO_TOP_GAUGE_MM);
    expect(waterAboveGcoTopMm(state)).toBe(596);
    expect(loggerFace(state).rawLevelMm).toBe(706);
    const tape=createRawHeadModel('tape');
    expect(tape.position.y*1000).toBeCloseTo(GCO_TOP_GAUGE_MM,8);
    expect(tape.position.x).toBeCloseTo(ORIFICE_INSTALLATION.chamber.x,8);
    expect(rawHeadScaleSvg(651,'tape')).toContain('Metric measuring tape');
    expect(rawHeadScaleSvg(651,'staff')).toContain('Metric survey staff');
  });

  it('makes the GCO accessible but requires a measuring tool and the correct location', () => {
    const state=initial();
    expect(walkable(SITE.gco.x,SITE.gco.z,true)).toBe(true);
    expect(nearestSite(SITE.gco.x,SITE.gco.z)?.id).toBe('gco');
    expect(()=>applyVisitAction(state,at('record-raw-head','gco',651))).toThrow(/tape or survey staff/);
    const withTape=applyVisitAction(applyVisitAction(state,at('inspect','vehicle')),at('take-raw-tape','vehicle'));
    expect(()=>applyVisitAction(withTape,at('record-raw-head','gauge',651))).toThrow(/another site/);
    expect(()=>applyVisitAction(withTape,{...at('record-raw-head','gco',651),x:SITE.vehicle.x})).toThrow(/Move closer/);
    expect(()=>applyVisitAction(withTape,at('record-raw-head','gco',-1))).toThrow(/three decimal places/);
  });

  it('retains successive manual observations without changing logger or 1000-point score', () => {
    let state=initial();
    state=applyVisitAction(state,at('inspect','vehicle'));
    state=applyVisitAction(state,at('take-survey-staff','vehicle'));
    state=applyVisitAction(state,at('record-raw-head','gco',651));
    expect(state.rawHeadObservations[0]).toMatchObject({valueMm:651,method:'staff',stageMm:456,reference:'Top of fixed GCO chamber'});
    state=applyVisitAction(state,at('inspect','control'));
    state=applyVisitAction(state,at('clear-control','control'));
    state=applyVisitAction(state,at('settle-control','control'));
    expect(waterAboveGcoTopMm(state)).toBe(546);
    state=applyVisitAction(state,at('record-raw-head','gco',601));
    expect(state.rawHeadObservations.map(o=>o.valueMm)).toEqual([651,601]);
    expect(state.rawHeadObservations[0].stageMm).toBe(456);
    expect(loggerFace(state).rawLevelMm).toBe(656);
    expect(ORIFICE_INSTALLATION.datum).toBe(-.25);
    expect(calculateScore(state).maximum).toBe(1000);
  });

  it('allows the same actions through the shared score-service validator', () => {
    expect(validateActions([at('take-raw-tape','vehicle'),at('record-raw-head','gco',651)])).toHaveLength(2);
    expect(()=>validateActions([at('record-raw-head','gco')])).toThrow(/reading value/);
    expect(()=>validateActions([{...at('take-raw-tape','vehicle'),value:651}])).toThrow(/does not accept a value/);
  });
});

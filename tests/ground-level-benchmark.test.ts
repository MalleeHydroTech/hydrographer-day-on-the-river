import {describe,expect,it} from 'vitest';
import {SITE,SURVEY_MARKS,LEGACY_SURVEY_MARKS,naturalTerrainHeight,terrainHeight,legacyTerrainHeight} from '../src/site';
import {createSurveyOccupation} from '../src/survey-occupation';
import {fieldSurveyTargets} from '../src/survey-contacts';
import {createInitialVisitState} from '../src/domain/state';
import {applyVisitAction,type VisitAction} from '../src/visit';
import {fieldLevelResults,fieldSurveyIsAccurate} from '../src/field-survey';
import {appendPhysicalSurveyRoute} from './fixtures/physical-survey-route';

describe('ground-level benchmark installation',()=>{
  it('removes the mound without moving the TBM, gauge or water contacts',()=>{
    const mark=SITE.benchmark;
    expect(terrainHeight(mark.x,mark.z)).toBeCloseTo(naturalTerrainHeight(mark.x,mark.z),3);
    expect(legacyTerrainHeight(mark.x,mark.z)).toBe(3.09);
    expect(SURVEY_MARKS.benchmark.terrainElevation-SURVEY_MARKS.benchmark.contactElevation).toBeCloseTo(.09,12);
    const contacts=fieldSurveyTargets(456,992,80,undefined,1382);
    expect(contacts.map(target=>target.contactMm)).toEqual([1382,2500,992,376]);
    expect(SURVEY_MARKS['benchmark-2']).toEqual(LEGACY_SURVEY_MARKS['benchmark-2']);
  });
  it('permits a lower 1.4 m telescope at the tree-clear bank occupations',()=>{
    for(const z of [6,6.3]){
      const targets=fieldSurveyTargets(456,992,80,{x:-18.9,z},1382);
      const occupation=createSurveyOccupation(-18.9,z,1400,0,targets);
      expect(occupation.hiMm).toBe(occupation.groundMm+1400);
      expect(occupation.hiMm-2500).toBeGreaterThan(500);
    }
  });
  it('replays the former 3.000 m installation with its original readings and closure',()=>{
    const actions:VisitAction[]=[];
    const take=(type:string,site:keyof typeof SITE,value?:number|string,extra?:Partial<VisitAction>)=>actions.push({type,site,x:SITE[site].x,z:SITE[site].z,...(value===undefined?{}:{value}),...extra});
    take('inspect','vehicle');take('take-level-kit','vehicle');take('inspect','benchmark');
    appendPhysicalSurveyRoute(take,3000);
    const state=actions.reduce(applyVisitAction,createInitialVisitState({runId:'rd20261001d-historical-ground-proof'}));
    const run=state.surveySnapshots[0].fieldRun!;
    expect(run.benchmarkMm).toBeUndefined();expect(run.readings['bm-bs']!.valueMm).toBe(466);
    expect(fieldLevelResults(run)).toMatchObject({closureMm:0,stageMm:456,plateMm:992});
    expect(fieldSurveyIsAccurate(run)).toBe(true);
  });
});

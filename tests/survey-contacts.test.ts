import {describe,it,expect} from 'vitest';
import * as T from 'three';
import {fieldSurveyTargets,surveyWaterBedTarget} from '../src/survey-contacts';
import {surveyPlateTarget} from '../src/survey-targets';
import {SITE,westBank,terrainHeight} from '../src/site';

describe('shared scene and replay survey contacts',()=>{
  it.each([0,8])('matches the actual yawed plate face after %i mm adjustment',adjustment=>{
    const plate=new T.Group();
    plate.position.set(westBank(SITE.gauge.z)+.22,adjustment/1000,SITE.gauge.z);
    plate.rotation.y=-.3;
    const visual=surveyPlateTarget(plate,992+adjustment);
    const contact=fieldSurveyTargets(456,992+adjustment,80).find(target=>target.id==='plate')!;
    expect(contact.x).toBeCloseTo(visual.x,12);
    expect(contact.z).toBeCloseTo(visual.z,12);
    expect(contact.contactMm).toBe(visual.y*1000);
  });
  it.each([456,406])('keeps calibrated contacts and supported water bed at stage %i',stage=>{
    const origin={x:-19.81,z:6.9};
    const targets=fieldSurveyTargets(stage,992,80,origin);
    expect(targets.map(target=>[target.id,target.contactMm])).toEqual([
      ['benchmark',3000],['benchmark-2',2500],['plate',992],['water',stage-80],
    ]);
    const bed=surveyWaterBedTarget(stage,80,origin)!;
    expect(targets[3].x).toBe(bed.x);
    expect(targets[3].z).toBe(bed.z);
    expect(terrainHeight(bed.x,bed.z)).toBeLessThanOrEqual(bed.y);
    expect(fieldSurveyTargets(stage,992,80,{x:-23,z:9}).slice(0,3)).toEqual(targets.slice(0,3));
  });
  it('rejects unsupported or non-metric snapshot contacts',()=>{
    expect(()=>fieldSurveyTargets(NaN,992,80)).toThrow();
    expect(()=>fieldSurveyTargets(456,992.1,80)).toThrow();
    expect(()=>fieldSurveyTargets(456,992,0)).toThrow();
    expect(()=>fieldSurveyTargets(-5000,992,80)).toThrow('supported bed');
  });
});

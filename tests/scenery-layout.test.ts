import {describe,it,expect} from 'vitest';
import {createHash} from 'node:crypto';
import {createSceneryLayout,surveySceneObstacles} from '../src/scenery-layout';
import {createSurveyOccupation} from '../src/survey-occupation';
import {fieldSurveyTargets} from '../src/survey-contacts';

describe('shared scenery and survey clearance',()=>{
  it('preserves all ordered pre-extraction tree envelopes and subsequent randomness',()=>{
    const layout=createSceneryLayout();
    expect(layout.trees).toHaveLength(691);
    expect([0,1,2].map(variant=>layout.trees.filter(t=>t.variant===variant).length)).toEqual([274,226,191]);
    const hash=createHash('sha256').update(JSON.stringify(layout.trees.map(({x,z,radius})=>({x,z,radius})))).digest('hex');
    expect(hash).toBe('322b5fee6fd14f53c4c40f41b69988d366b1d6df3610064b886eed3f7d56a5aa');
    const another=createSceneryLayout();
    expect(another.water).toEqual(layout.water);expect(another.foam).toEqual(layout.foam);expect(another.rocks).toEqual(layout.rocks);
    expect(Array.from({length:30},()=>layout.rnd())).toEqual(Array.from({length:30},()=>another.rnd()));
  });
  it('uses immutable actual tree envelopes with cabinet and vehicle clearance',()=>{
    expect(surveySceneObstacles()).toHaveLength(693);
    expect(Object.isFrozen(surveySceneObstacles())).toBe(true);
    const {x,z,radius}=createSceneryLayout().trees[0];
    expect(surveySceneObstacles()[0]).toEqual({x,z,radius});
  });
  it('permits two distinct physical occupations without changing mark heights',()=>{
    const targets=fieldSurveyTargets(456,992,80);
    const a=createSurveyOccupation(-18.9,6,1800,0,targets,true,surveySceneObstacles());
    const b=createSurveyOccupation(-18.9,6.3,1800,1,targets,true,surveySceneObstacles());
    expect(a.groundMm).toBe(1666);expect(b.groundMm).toBe(1653);
    expect(a.hiMm).toBe(3466);expect(b.hiMm).toBe(3453);
    expect(targets.map(t=>t.contactMm)).toEqual([3000,2500,992,376]);
  });
});

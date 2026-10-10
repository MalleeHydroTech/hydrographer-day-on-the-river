import { describe, expect, it } from 'vitest';
import { validateActions } from '../server/api';
import { createInitialVisitState } from '../src/domain/state';
import { calculateScore } from '../src/domain/score';
import { fieldLevelResults, fieldSurveyIsAccurate } from '../src/field-survey';
import { RUN_ID_PREFIX } from '../src/rules-version';
import { SITE, SURVEY_MARKS, type SiteId } from '../src/site';
import { applyVisitAction, type VisitAction } from '../src/visit';
import { appendPhysicalSurveyRoute } from './fixtures/physical-survey-route';

const initial=(runId=`${RUN_ID_PREFIX}occupation-replay`)=>createInitialVisitState({runId,now:new Date('2026-10-01T00:00:00Z')});
const at=(type:string,site:SiteId,extra:Partial<VisitAction>={}):VisitAction=>({type,site,x:SITE[site].x,z:SITE[site].z,...extra});
const prepare=[at('inspect','vehicle'),at('take-level-kit','vehicle'),at('inspect','benchmark')];
function actions(){
  const log=[...prepare];
  appendPhysicalSurveyRoute((type,site,value,extra)=>log.push(at(type,site,{...(value===undefined?{}:{value}),...extra})));
  return log;
}
const placement=():VisitAction=>({type:'place-survey-occupation',site:'benchmark',setup:1,instrumentHeightMm:1800,x:-18.9,z:6});
const start=()=>[...prepare,at('start-level-run','benchmark')].reduce(applyVisitAction,initial());

describe('versioned physical survey action replay',()=>{
  it('enables physical occupations only for new rules while retaining every prior survey contract',()=>{
    for(const [prefix,water,level,staff,physical] of [
      ['rd20260930-',false,false,false,false],['rd20261001-',true,false,false,false],
      ['rd20261001b-',true,true,false,false],['rd20261001c-',true,true,true,false],
      ['rd20261001d-',true,true,true,true],[RUN_ID_PREFIX,true,true,true,true],
    ] as const){
      const state=[...prepare,at('start-level-run','benchmark')].reduce(applyVisitAction,initial(`${prefix}retained-contract`));
      expect(!!state.activeLevelRun!.waterMethod).toBe(water);expect(!!state.activeLevelRun!.levelling).toBe(level);
      expect(!!state.activeLevelRun!.staffPlumb).toBe(staff);expect(!!state.activeLevelRun!.occupations).toBe(physical);
      if(!physical)expect(()=>applyVisitAction(state,placement())).toThrow();
    }
  });

  it('replays two independently authored physical occupations, eight stadia entries and exact datum reductions',()=>{
    const submitted=validateActions(actions()),state=submitted.reduce(applyVisitAction,initial());
    const run=state.surveySnapshots[0].fieldRun!;
    expect(state.activeLevelRun).toBeNull();expect(state.surveyPerformed).toBe(true);
    expect(run.occupations![1]).toMatchObject({z:6,groundMm:1666,instrumentHeightMm:1800,hiMm:3466,revision:0});
    expect(run.occupations![2]).toMatchObject({z:6.3,groundMm:1653,instrumentHeightMm:1800,hiMm:3453,revision:0});
    expect(fieldLevelResults(run)).toMatchObject({complete:true,closureMm:0,plateMm:992,stageMm:456});
    expect(fieldSurveyIsAccurate(run)).toBe(true);
    expect(calculateScore(state).items.find(item=>item.id==='datum-survey')!.earned).toBe(60);
    expect(submitted.reduce(applyVisitAction,initial())).toEqual(state);
  });

  it('derives position, ground, HI and revision without accepting client state fields',()=>{
    const state=start(),placed=applyVisitAction(state,placement());
    expect(placed.activeLevelRun!.occupations![1]!.x).toBe(Math.round(-18.9/.01)*.01);
    for(const field of ['groundMm','hiMm','revision','occupations','levelling','distances']){
      const forged={...placement(),[field]:0};
      expect(()=>validateActions([forged])).toThrow(/fields/i);
      expect(()=>applyVisitAction(state,forged as VisitAction)).toThrow(/fields/i);
    }
    expect(state.activeLevelRun!.occupations).toEqual({});
  });

  it('requires the opening backsight before other new-rule observations',()=>{
    const state=applyVisitAction(start(),placement()),before=structuredClone(state);
    expect(()=>applyVisitAction(state,at('record-level-sight','benchmark',{x:-18.9,z:6,rowId:'plate-a',value:2474}))).toThrow('Record the benchmark backsight first.');
    expect(state).toEqual(before);
  });

  it('requires a fresh optical elevation for the second setup without moving any staff contact',()=>{
    const log=actions(),second=log.findIndex(entry=>entry.type==='place-survey-occupation'&&entry.setup===2);
    const state=log.slice(0,second).reduce(applyVisitAction,initial()),before=structuredClone(state);
    expect(()=>applyVisitAction(state,{...log[second],z:6})).toThrow('Choose a different telescope elevation for setup 2.');
    expect(state).toEqual(before);
    const moved=applyVisitAction(state,log[second]);
    expect(()=>applyVisitAction(moved,at('record-level-sight','benchmark-2',{x:-18.9,z:6.3,rowId:'plate-b',value:2461}))).toThrow('Record the TBM 01 backsight first.');
  });

  it('checks the authoritative forest and structure layout, rather than trusting a terrain-only location',()=>{
    const state=start(),before=structuredClone(state);
    expect(()=>applyVisitAction(state,{...placement(),x:-14,z:-4})).toThrow(/tree/i);
    expect(()=>applyVisitAction(state,{...placement(),x:SITE.shelter.x,z:SITE.shelter.z})).toThrow();
    expect(state).toEqual(before);
  });

  it('uses stored occupations for survey proximity while retaining landmark inspection restrictions',()=>{
    let state=applyVisitAction(start(),placement());
    const screw=at('adjust-level-screw','benchmark',{rowId:'screw-0',value:-4});
    expect(()=>applyVisitAction(state,screw)).toThrow(/closer.*occupation/i);
    state=applyVisitAction(state,{...screw,x:-18.9,z:6});
    expect(state.activeLevelRun!.levelling![1].screws[0]).toBe(-4);
    expect(()=>applyVisitAction(state,at('inspect','benchmark',{x:-18.9,z:6}))).toThrow(/closer.*object/i);
    expect(()=>applyVisitAction(state,at('photo','benchmark',{value:'benchmark',x:-18.9,z:6}))).toThrow(/closer.*object/i);
  });

  it('requires the kit, matching setup, completed setup one and an observed change point before placing setup two',()=>{
    expect(()=>applyVisitAction(initial(),placement())).toThrow(/inspect/i);
    const state=start();
    expect(()=>applyVisitAction(state,{...placement(),setup:2})).toThrow(/matching/i);
    const inspected=applyVisitAction(state,at('inspect','benchmark-2'));
    expect(()=>applyVisitAction(inspected,{...placement(),site:'benchmark-2',setup:2,z:6.3})).toThrow(/first setup/i);
    const log=actions(),second=log.findIndex(entry=>entry.type==='place-survey-occupation'&&entry.setup===2);
    const firstOnly=log.slice(0,second).filter(entry=>!(entry.type==='inspect'&&entry.site==='benchmark-2')).reduce(applyVisitAction,initial());
    expect(applyVisitAction(firstOnly,log[second]).activeLevelRun!.occupations![2]).toBeDefined();
  });

  it('allows abandonment at an unplaced benchmark or placed occupation without opening general remote actions',()=>{
    expect(applyVisitAction(start(),at('abandon-level-run','benchmark')).activeLevelRun).toBeNull();
    const placed=applyVisitAction(start(),placement());
    expect(applyVisitAction(placed,at('abandon-level-run','benchmark',{x:-18.9,z:6})).activeLevelRun).toBeNull();
    expect(()=>applyVisitAction(placed,at('abandon-level-run','benchmark',{x:50,z:50}))).toThrow(/closer/i);
  });

  it('owns monotonically increasing occupation revisions and archives dependent setup evidence',()=>{
    const state=actions().slice(0,-1).reduce(applyVisitAction,initial());
    const moved=applyVisitAction(state,{...placement(),z:6.3});
    expect(moved.activeLevelRun!.occupations![1]!.revision).toBe(1);
    expect(moved.activeLevelRun!.occupations![2]).toBeUndefined();
    expect(moved.activeLevelRun!.readings).toEqual({});expect(moved.activeLevelRun!.distances).toEqual({});
    expect(moved.activeLevelRun!.supersededObservations!.filter(row=>row.kind==='reading')).toHaveLength(8);
    expect(state.activeLevelRun!.occupations![1]!.revision).toBe(0);
    expect(state.activeLevelRun!.occupations![2]!.revision).toBe(0);
  });

  it.each([
    {type:'adjust-level-screw',rowId:'screw-0',value:-4},
    {type:'check-level-bubble',rowId:'bm-bs'},
    {type:'adjust-staff-fore',rowId:'bm-bs',value:0},
    {type:'adjust-staff-side',rowId:'bm-bs',value:0},
    {type:'check-staff-plumb',rowId:'bm-bs'},
    {type:'record-level-sight',rowId:'bm-bs',value:466},
    {type:'record-level-water-depth',rowId:'water-a',value:80},
    {type:'record-level-distance',rowId:'bm-bs',upperMm:560,lowerMm:371},
  ])('rejects $type at saved setup one once the physical level occupies setup two',fields=>{
    const state=actions().slice(0,-1).reduce(applyVisitAction,initial()),before=structuredClone(state);
    // The two valid fixture occupations are close enough that proximity alone
    // would allow this. The active setup must also match the action's setup.
    expect(()=>applyVisitAction(state,{site:'benchmark',x:-18.9,z:6,...fields})).toThrow(/no longer occupied/i);
    expect(state).toEqual(before);
  });

  it('abandons a run at the live occupation or either mark while retaining saved setup-one evidence',()=>{
    const state=actions().slice(0,-1).reduce(applyVisitAction,initial());
    expect(state.activeLevelRun!.readings['bm-bs']!.valueMm).toBe(3466-Math.round(SURVEY_MARKS.benchmark.contactElevation*1000));
    for(const entry of [
      at('abandon-level-run','benchmark',{x:-18.9,z:6.3}),
      at('abandon-level-run','benchmark'),
      at('abandon-level-run','benchmark-2'),
    ])expect(applyVisitAction(state,entry).activeLevelRun).toBeNull();
  });

  it('rejects missing distances and site changes without completing or rewriting the visit',()=>{
    const withoutDistance=actions().filter(entry=>entry.type!=='record-level-distance');
    expect(()=>withoutDistance.reduce(applyVisitAction,initial())).toThrow(/backsight first/i);
    let changed=applyVisitAction(start(),at('inspect','control'));
    changed=applyVisitAction(changed,at('clear-control','control'));
    expect(()=>applyVisitAction(changed,placement())).toThrow(/site changed/i);
    expect(changed.activeLevelRun!.occupations).toEqual({});
  });

  it.each([
    {instrumentHeightMm:1},{instrumentHeightMm:1801},{instrumentHeightMm:1799.5},{instrumentHeightMm:'1800'},
    {setup:0},{setup:2},{value:1},{rowId:'bm-bs'},{kind:'staff'},{upperMm:100},
  ])('rejects invalid placement schema %j before replay',change=>{
    expect(()=>validateActions([{...placement(),...change}])).toThrow();
  });

  it.each([
    {upperMm:5001},{lowerMm:-1},{upperMm:1000.1},{lowerMm:'900'},{upperMm:900},{upperMm:899},
    {value:1},{kind:'staff'},{setup:1},{instrumentHeightMm:1800},{rowId:'__proto__'},{distanceMm:10000},{occupationRevision:0},
  ])('rejects malformed or fabricated stadia schema %j before replay',change=>{
    const distance={type:'record-level-distance',site:'benchmark',rowId:'bm-bs',upperMm:1000,lowerMm:900,x:-18.9,z:6};
    expect(()=>validateActions([{...distance,...change}])).toThrow();
  });

  it('rejects occupation fields on unrelated actions and exact hair values survive schema validation',()=>{
    expect(()=>validateActions([at('inspect','benchmark',{setup:1})])).toThrow(/does not accept/i);
    const raw={type:'record-level-distance',site:'benchmark',rowId:'bm-bs',upperMm:560,lowerMm:371,x:-18.9,z:6};
    expect(validateActions([raw])).toEqual([raw]);
  });
});

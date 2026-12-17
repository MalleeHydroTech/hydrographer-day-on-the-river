import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {FieldInterface} from '../src/ui';
import {createInitialVisitState} from '../src/domain/state';
import {createFieldLevelRun,checkSurveyBubble,checkStaffPlumb,recordLevelSight,recordLevelWaterDepth,type FieldLevelRun,type LevelSightId} from '../src/field-survey';
import {turnSurveyScrew} from '../src/survey-levelling';
import {turnStaffPlumb} from '../src/staff-plumb';
import {createSurveySetup} from '../src/survey-setup';
import {createSurveyScope} from '../src/survey-scope';
import {createSurveyWaterDepth} from '../src/survey-water-depth';
import {SITE} from '../src/site';
vi.mock('../src/survey-setup',()=>({createSurveySetup:vi.fn()}));
vi.mock('../src/survey-scope',()=>({createSurveyScope:vi.fn()}));
vi.mock('../src/survey-water-depth',()=>({createSurveyWaterDepth:vi.fn()}));
const tableRows=(html:string):string[][]=>Array.from(html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g),row=>
  Array.from(row[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/g),cell=>cell[1].replace(/<[^>]+>/g,'').replace(/\s+/g,' ').trim()));
function fixture(plumb=true){
  const state=createInitialVisitState({runId:'rd20261001c-ui',now:new Date('2026-10-01T00:00:00Z')});
  const ui=Object.create(FieldInterface.prototype) as Record<string,any>;
  Object.assign(ui,{state:{...state,surveyKitCarried:true,observationRevision:0,
    inspected:{...state.inspected,benchmark:true},activeLevelRun:createFieldLevelRun('run',0,0,456,992,'bed-depth',true,plumb)},
    actions:[],visitGeneration:0,active:true,photoPending:false,openSite:SITE.benchmark,nearby:SITE.benchmark,
    surveyScope:null,surveyWaterDepth:null,surveySetup:null,surveyViewRevision:0,
    dialog:{querySelector:()=>null},world:{getPosition:()=>({x:SITE.benchmark.x,z:SITE.benchmark.z}),setVisit:vi.fn(),
      inspectSurveyMark:vi.fn(),setSurveySight:vi.fn(),inspectSurvey:vi.fn(id=>{if(id)ui.world.setSurveySight(id);}),setRenderingSuspended:vi.fn()},
    updateHud:vi.fn(),renderPanel:vi.fn(),toast:vi.fn(),showNotebook:vi.fn(),
    showDialog:vi.fn((kind,title,body)=>{ui.disposeSurveyScope();ui.dialogKind=kind;ui.body=body;})});
  return ui;
}
function centreLevel(ui:Record<string,any>){
  const settings=vi.mocked(createSurveySetup).mock.calls.at(-1)![1];
  settings.onTurn(0,-4);settings.onTurn(1,2);settings.onTurn(2,2);settings.onCheck();
}
const scope=()=>vi.mocked(createSurveyScope).mock.calls.at(-1)![1];
function verticalAndChecked(ui:Record<string,any>){const sight=scope();sight.onStaffTurn!('fore',0);sight.onStaffTurn!('side',0);sight.onStaffCheck!();return sight;}
function prime(run:FieldLevelRun,id:LevelSightId,value:number):FieldLevelRun{
  run=checkSurveyBubble(run,id);
  if(run.staffPlumb){let staff=run.staffPlumb[id];staff=turnStaffPlumb(staff,'fore',0);staff=turnStaffPlumb(staff,'side',0);run={...run,staffPlumb:{...run.staffPlumb,[id]:staff}};run=checkStaffPlumb(run,id);}
  return recordLevelSight(run,id,value,0);
}
function centredRun(ui:Record<string,any>):FieldLevelRun{
  let run=ui.state.activeLevelRun as FieldLevelRun;
  for(const [index,step] of [[0,-4],[1,2],[2,2]] as const)run={...run,levelling:{...run.levelling!,1:turnSurveyScrew(run.levelling![1],index,step)}};
  return run;
}
beforeEach(()=>{
  vi.clearAllMocks();
  vi.mocked(createSurveySetup).mockImplementation(()=>({setSetup:vi.fn(),dispose:vi.fn()}));
  vi.mocked(createSurveyScope).mockImplementation(()=>({setSight:vi.fn(),setStaffPlumb:vi.fn(),dispose:vi.fn()}));
  vi.mocked(createSurveyWaterDepth).mockImplementation(()=>({setObservation:vi.fn(),dispose:vi.fn()}));
});
afterEach(()=>vi.clearAllMocks());
describe('manual staff-plumb survey UI',()=>{
  it('opens staff controls only after the level check and requires an explicit plumb check before a reading',()=>{
    const ui=fixture();ui.showLevelScope();expect(createSurveyScope).not.toHaveBeenCalled();
    centreLevel(ui);const handle=ui.surveyScope,sight=scope();
    expect(sight.staffPlumb).toMatchObject({fore:20,side:12,checkedRevision:null});
    sight.onStaffCheck!();sight.onRecord(1500);
    expect(ui.state.activeLevelRun.readings['bm-bs']).toBeUndefined();
    expect(ui.toast).toHaveBeenCalledWith(expect.stringContaining('plumb'),true);
    verticalAndChecked(ui);
    expect(ui.surveyScope).toBe(handle);expect(createSurveyScope).toHaveBeenCalledOnce();
    expect(handle.setStaffPlumb).toHaveBeenCalledTimes(3);expect(handle.dispose).not.toHaveBeenCalled();
    expect(ui.world.setSurveySight).toHaveBeenLastCalledWith('bm-bs');
    expect(ui.state.activeLevelRun.readings['bm-bs']).toBeUndefined();
    sight.onRecord(1500);expect(ui.state.activeLevelRun.readings['bm-bs']).toMatchObject({valueMm:1500,staffCheckRevision:2});
    expect(ui.world.setSurveySight).toHaveBeenLastCalledWith('plate-a');
    expect(createSurveySetup).toHaveBeenCalledTimes(2);
  });
  it('uses signed absolute settings and rejects invalid steps without replacing the scope',()=>{
    const ui=fixture();ui.showLevelScope();centreLevel(ui);const sight=scope(),handle=ui.surveyScope;
    sight.onStaffTurn!('fore',-10);expect(ui.state.activeLevelRun.staffPlumb['bm-bs'].fore).toBe(-10);
    const before=ui.state;sight.onStaffTurn!('side',51);sight.onStaffTurn!('side',1.5);
    expect(ui.state).toBe(before);expect(ui.surveyScope).toBe(handle);expect(createSurveyScope).toHaveBeenCalledOnce();
  });
  it('passes the actual support lift after refreshing the world staff geometry',()=>{
    const ui=fixture();ui.world.surveyStaffLiftM=vi.fn(()=>.0008);
    ui.showLevelScope();centreLevel(ui);const sight=scope(),handle=ui.surveyScope;
    expect(sight.staffContactLiftM).toBe(.0008);
    ui.world.surveyStaffLiftM.mockReturnValue(.0011);sight.onStaffTurn!('fore',0);
    expect(handle.setStaffPlumb).toHaveBeenLastCalledWith(ui.state.activeLevelRun.staffPlumb['bm-bs'],.0011);
    expect(ui.world.setSurveySight.mock.invocationCallOrder.at(-1)).toBeLessThan(handle.setStaffPlumb.mock.invocationCallOrder.at(-1));
  });
  it('retains old raw values visibly but requires rechecking and resighting after a staff adjustment',()=>{
    const ui=fixture();ui.state.activeLevelRun=prime(centredRun(ui),'bm-bs',1500);
    ui.showLevelScope('bm-bs');const sight=scope();sight.onStaffTurn!('fore',10);
    expect(ui.state.activeLevelRun.readings['bm-bs'].valueMm).toBe(1500);
    const rows=tableRows(ui.fieldLevelTable(ui.state.activeLevelRun));
    expect(rows[0]).toContain('Staff');
    const observed=rows.find(row=>row[0]==='BMGS000902'&&row[1]==='1')!;
    expect(observed[2]).toBe('1.500');
    expect(observed.at(-1)).toBe('Unchecked');
    sight.onStaffTurn!('fore',0);sight.onStaffCheck!();
    expect(tableRows(ui.fieldLevelTable(ui.state.activeLevelRun)).find(row=>row[0]==='BMGS000902'&&row[1]==='1')!.at(-1)).toBe('Resight');
    sight.onRecord(1499);
    expect(ui.state.activeLevelRun.readings['bm-bs'].valueMm).toBe(1499);
  });
  it('resights the changed water bed before a fresh separate water depth',()=>{
    const ui=fixture();let run=centredRun(ui);
    for(const [id,value] of [['bm-bs',1500],['plate-a',3508],['water-a',4124]] as const)run=prime(run,id,value);
    ui.state.activeLevelRun=recordLevelWaterDepth(run,'water-a',80,0);
    ui.showLevelScope('water-a','bed');const old=scope();old.onStaffTurn!('fore',10);old.onStaffTurn!('fore',0);old.onStaffCheck!();
    ui.showLevelScope('water-a','depth');
    expect(createSurveyWaterDepth).not.toHaveBeenCalled();expect(scope().targetLabel).toBe('Water bed');
    const nextHandle=ui.surveyScope,actions=ui.actions.length;old.onStaffTurn!('fore',20);old.onRecord(4000);
    expect(ui.actions).toHaveLength(actions);expect(nextHandle.dispose).not.toHaveBeenCalled();
    scope().onRecord(4124);
    expect(createSurveyWaterDepth).toHaveBeenCalledOnce();expect(ui.state.activeLevelRun.waterDepths['water-a']).toBeUndefined();
    expect(vi.mocked(createSurveyWaterDepth).mock.calls.at(-1)![1]).not.toHaveProperty('staffPlumb');
    vi.mocked(createSurveyWaterDepth).mock.calls.at(-1)![1].onRecord(80);
    expect(ui.state.activeLevelRun.waterDepths['water-a'].valueMm).toBe(80);
  });
  it('ignores callbacks when the level check is stale or the visit has finished',()=>{
    const ui=fixture();ui.showLevelScope();centreLevel(ui);const sight=scope();
    const run=ui.state.activeLevelRun;ui.state.activeLevelRun={...run,levelling:{...run.levelling,1:turnSurveyScrew(run.levelling[1],0,-3)}};
    const actions=ui.actions.length;sight.onStaffTurn!('fore',0);sight.onStaffCheck!();expect(ui.actions).toHaveLength(actions);
    ui.state.finished=true;const handle=ui.surveyScope;sight.onStaffTurn!('side',0);sight.onStaffCheck!();sight.onRecord(1500);
    expect(ui.actions).toHaveLength(actions);expect(handle.dispose).toHaveBeenCalledOnce();
  });
  it('disposes controls on reset and blocks their stale callbacks',()=>{
    const ui=fixture();ui.showLevelScope();centreLevel(ui);const old=scope(),handle=ui.surveyScope;
    ui.disposeSurveyScope();const actions=ui.actions.length;old.onStaffTurn!('fore',0);old.onStaffCheck!();old.onRecord(1500);
    expect(ui.actions).toHaveLength(actions);expect(handle.dispose).toHaveBeenCalledOnce();expect(ui.surveyScope).toBeNull();
  });
  it('preserves historical levelling-only runs without adding staff controls or a staff column',()=>{
    const ui=fixture(false);ui.showLevelScope();centreLevel(ui);
    expect(scope()).not.toHaveProperty('staffPlumb');expect(scope()).not.toHaveProperty('onStaffTurn');
    expect(tableRows(ui.fieldLevelTable(ui.state.activeLevelRun))[0]).not.toContain('Staff');scope().onRecord(1500);
    expect(ui.state.activeLevelRun.readings['bm-bs'].valueMm).toBe(1500);
  });
});

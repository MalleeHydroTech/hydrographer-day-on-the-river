import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {FieldInterface} from '../src/ui';
import {createInitialVisitState} from '../src/domain/state';
import {createFieldLevelRun,fieldSightTarget,placeSurveyOccupation,recordLevelDistance,recordLevelSight,type FieldLevelRun} from '../src/field-survey';
import {createSurveyOccupation,horizontalSightDistance} from '../src/survey-occupation';
import {fieldSurveyTargets} from '../src/survey-contacts';
import {createSurveyScope} from '../src/survey-scope';
import {createSurveyWaterDepth} from '../src/survey-water-depth';
import {SITE} from '../src/site';
import {applyVisitAction,type VisitAction} from '../src/visit';
import {appendPhysicalSurveyRoute} from './fixtures/physical-survey-route';
vi.mock('../src/survey-scope',()=>({createSurveyScope:vi.fn()}));
vi.mock('../src/survey-water-depth',()=>({createSurveyWaterDepth:vi.fn()}));

const occupation=()=>createSurveyOccupation(-14,-4,1800,0,fieldSurveyTargets(456,992,80,{x:-14,z:-4}));
function fixture(placed=true){
  const ui=Object.create(FieldInterface.prototype) as Record<string,any>;
  let run=createFieldLevelRun('ui-occupation',0,0,456,992,'bed-depth',false,false,true);
  if(placed)run=placeSurveyOccupation(run,1,occupation(),0);
  const state=createInitialVisitState({runId:'20261001d-ui-test'});
  Object.assign(ui,{state:{...state,surveyKitCarried:true,activeLevelRun:run,observationRevision:0,
    inspected:{...state.inspected,benchmark:true,'benchmark-2':true}},actions:[],active:true,photoPending:false,visitGeneration:0,
    openSite:null,nearby:null,surveyScope:null,surveyWaterDepth:null,surveySetup:null,
    world:{getPosition:()=>({x:-14,z:-4}),nearbySurveyOccupation:vi.fn(()=>placed?1:null),
      setVisit:vi.fn(),inspectSurvey:vi.fn(),setSurveySight:vi.fn()},dialog:{querySelector:()=>null},
    updateHud:vi.fn(),renderPanel:vi.fn(),toast:vi.fn(),showNotebook:vi.fn(),closeDialog:vi.fn(),closePanel:vi.fn(),
    showDialog:vi.fn((kind,title,body)=>{ui.disposeSurveyScope();ui.dialogKind=kind;ui.dialogBody=body;})});
  ui.act=vi.fn((type,_value,_notify,fields)=>{
    let next=ui.state.activeLevelRun as FieldLevelRun;
    if(type==='record-level-sight')next=recordLevelSight(next,fields.rowId,_value,1);
    else if(type==='record-level-distance')next=recordLevelDistance(next,fields.rowId,fields.upperMm,fields.lowerMm,1);
    ui.state={...ui.state,activeLevelRun:next};return true;
  });
  return ui;
}
beforeEach(()=>{
  vi.mocked(createSurveyScope).mockImplementation(()=>({setSight:vi.fn(),dispose:vi.fn()}));
  vi.mocked(createSurveyWaterDepth).mockImplementation(()=>({setObservation:vi.fn(),dispose:vi.fn()}));
});
afterEach(()=>vi.clearAllMocks());

describe('player-selected survey occupations',()=>{
  it('hands over at the observed change point without sending the player to inspect it again',()=>{
    const ui=fixture(),actions:VisitAction[]=[];
    const take=(type:string,site:keyof typeof SITE,value?:number|string,extra?:Partial<VisitAction>)=>actions.push({type,site,x:SITE[site].x,z:SITE[site].z,...(value===undefined?{}:{value}),...extra});
    take('inspect','vehicle');take('take-level-kit','vehicle');take('inspect','benchmark');appendPhysicalSurveyRoute(take);
    const second=actions.findIndex(action=>action.type==='place-survey-occupation'&&action.setup===2);
    ui.state=actions.slice(0,second).filter(action=>!(action.type==='inspect'&&action.site==='benchmark-2')).reduce(applyVisitAction,createInitialVisitState({runId:'rd20261003-ui-handover'}));
    ui.showLevelScope();
    expect(ui.dialogBody).toContain('Move level to setup 2');expect(ui.dialogBody).toContain('Keep the staff on the same bolt.');
    expect(ui.world.inspectSurvey).toHaveBeenCalledWith('tbm-fs');
    ui.chooseSurveyPosition(2);expect(ui.placingSurveySetup).toBe(2);
    expect(ui.toast).toHaveBeenLastCalledWith('Keep the staff on TBM 01. Walk to a new level position.');
    ui.showSurveyPlacement(2);expect(ui.dialogBody).toContain('data-survey-placement="2"');
  });
  it('cancels walking placement with Escape while retaining the open run',()=>{
    const ui=fixture(false),run=ui.state.activeLevelRun;ui.placingSurveySetup=1;ui.dialog.open=false;
    ui.closeOverlay();expect(ui.placingSurveySetup).toBeNull();expect(ui.state.activeLevelRun).toBe(run);
  });

  it('opens the scope at the actual tripod without a nearby benchmark landmark',()=>{
    const ui=fixture();ui.showLevelScope('bm-bs');
    const sight=vi.mocked(createSurveyScope).mock.calls.at(-1)![1],run=ui.state.activeLevelRun as FieldLevelRun;
    expect(sight.distanceM).toBeCloseTo(horizontalSightDistance(run.occupations![1]!,fieldSightTarget(run,'bm-bs')),10);
    expect(sight.onRecordDistance).toBeTypeOf('function');expect(ui.world.inspectSurvey).toHaveBeenCalledWith('bm-bs');
    expect(ui.toast).not.toHaveBeenCalled();
  });
  it('requires returning to the tripod and explains the blocked return control',()=>{
    const ui=fixture();ui.world.nearbySurveyOccupation.mockReturnValue(null);ui.openSite=SITE.benchmark;
    ui.showLevelScope();expect(createSurveyScope).not.toHaveBeenCalled();
    expect(ui.toast).toHaveBeenCalledWith(expect.stringContaining('placed tripod'),true);
    expect(ui.levelPage()).toContain('disabled aria-describedby="level-return-reason"');
    expect(ui.levelPage()).toContain('Return to the placed tripod to observe.');
  });
  it('starts placement with a chosen height and no survey reading or suggested coordinates',()=>{
    const ui=fixture(false);ui.showLevelScope();
    expect(ui.placingSurveySetup).toBe(1);expect(ui.toast).toHaveBeenCalledWith('Walk to firm ground with clear sights.');
    ui.showSurveyPlacement(1);
    expect(ui.dialogKind).toBe('survey-placement');expect(ui.dialogBody).toContain('Telescope height above ground (m)');
    expect(ui.dialogBody).toContain('value="1.400"');expect(ui.dialogBody).toContain('min="1.2" max="1.8"');expect(ui.dialogBody).toContain('Choose another position');
    expect(ui.dialogBody).not.toContain('HI');expect(ui.dialogBody).not.toContain('-14');
    expect(createSurveyScope).not.toHaveBeenCalled();
  });
  it('submits the manual height and setup label while leaving coordinates to the action recorder',()=>{
    const ui=fixture(false);ui.showLevelScope=vi.fn();
    const input={value:'1.800',focus:vi.fn()},form={hasAttribute:(name:string)=>name==='data-survey-placement',
      dataset:{surveyPlacement:'1',run:'ui-occupation'},elements:{namedItem:()=>input}};
    ui.handleSubmit({preventDefault:vi.fn(),target:form});
    expect(ui.act).toHaveBeenCalledWith('place-survey-occupation',undefined,false,{setup:1,instrumentHeightMm:1800,site:'benchmark'});
    expect(ui.closePanel).toHaveBeenCalledOnce();expect(ui.showLevelScope).toHaveBeenCalledOnce();
    input.value='1.801';ui.handleSubmit({preventDefault:vi.fn(),target:form});
    expect(ui.act).toHaveBeenCalledTimes(1);expect(input.focus).toHaveBeenCalledOnce();
  });
  it('records entered hairs independently and waits for them before opening water depth',()=>{
    const ui=fixture();ui.showLevelScope('water-a');
    let sight=vi.mocked(createSurveyScope).mock.calls.at(-1)![1];
    sight.onRecord(sight.readingMm-1);
    expect(createSurveyWaterDepth).not.toHaveBeenCalled();
    sight=vi.mocked(createSurveyScope).mock.calls.at(-1)![1];
    sight.onRecordDistance!(sight.readingMm+60,sight.readingMm-60);
    expect(ui.act).toHaveBeenLastCalledWith('record-level-distance',undefined,false,{rowId:'water-a',site:'benchmark',upperMm:sight.readingMm+60,lowerMm:sight.readingMm-60});
    expect(ui.state.activeLevelRun.distances['water-a'].upperMm).toBe(sight.readingMm+60);
    expect(ui.state.activeLevelRun.readings['water-a'].valueMm).toBe(sight.readingMm-1);
    expect(ui.fieldLevelTable(ui.state.activeLevelRun)).toContain('12.000');
    expect(createSurveyWaterDepth).toHaveBeenCalledOnce();
  });
  it('rejects stale eyepiece callbacks after the tripod revision changes',()=>{
    const ui=fixture();ui.showLevelScope('bm-bs');const sight=vi.mocked(createSurveyScope).mock.calls.at(-1)![1];
    const run=ui.state.activeLevelRun as FieldLevelRun;
    ui.state={...ui.state,activeLevelRun:{...run,occupations:{1:{...run.occupations![1]!,revision:1}}}};
    sight.onRecordDistance!(400,200);expect(ui.act).not.toHaveBeenCalled();
  });
  it('keeps setup 2 unavailable while setup 1 is incomplete',()=>{
    const ui=fixture();ui.showSurveyPlacement(2);
    expect(ui.showDialog).not.toHaveBeenCalled();expect(ui.toast).toHaveBeenCalledWith('The first setup is incomplete.',true);
    expect(ui.levelPage()).toContain('data-setup="2" disabled');
  });
});

import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {FieldInterface} from '../src/ui';
import {createInitialVisitState} from '../src/domain/state';
import {createFieldLevelRun,checkSurveyBubble,recordLevelSight,recordLevelWaterDepth} from '../src/field-survey';
import {turnSurveyScrew} from '../src/survey-levelling';
import {createSurveySetup} from '../src/survey-setup';
import {createSurveyScope} from '../src/survey-scope';
import {createSurveyWaterDepth} from '../src/survey-water-depth';
import {SITE} from '../src/site';
vi.mock('../src/survey-setup',()=>({createSurveySetup:vi.fn()}));
vi.mock('../src/survey-scope',()=>({createSurveyScope:vi.fn()}));
vi.mock('../src/survey-water-depth',()=>({createSurveyWaterDepth:vi.fn()}));
function fixture(enabled=true){
  const state=createInitialVisitState({runId:'rd20261001b-ui',now:new Date('2026-10-01T00:00:00Z')});
  const ui=Object.create(FieldInterface.prototype) as Record<string,any>;
  Object.assign(ui,{state:{...state,surveyKitCarried:true,observationRevision:0,
    inspected:{...state.inspected,benchmark:true},activeLevelRun:createFieldLevelRun('run',0,0,456,992,'bed-depth',enabled)},
    actions:[],visitGeneration:0,active:true,photoPending:false,openSite:SITE.benchmark,nearby:SITE.benchmark,
    surveyScope:null,surveyWaterDepth:null,surveySetup:null,surveyViewRevision:0,
    dialog:{querySelector:()=>null},world:{getPosition:()=>({x:SITE.benchmark.x,z:SITE.benchmark.z}),setVisit:vi.fn(),
    inspectSurveyMark:vi.fn(),setSurveySight:vi.fn(),inspectSurvey:vi.fn(id=>{if(id)ui.world.setSurveySight(id);}),setRenderingSuspended:vi.fn()},
    updateHud:vi.fn(),renderPanel:vi.fn(),toast:vi.fn(),showNotebook:vi.fn(),
    showDialog:vi.fn((kind,title,body)=>{ui.disposeSurveyScope();ui.dialogKind=kind;ui.body=body;})});
  return ui;
}
function centre(ui:Record<string,any>){
  const settings=vi.mocked(createSurveySetup).mock.calls.at(-1)![1];
  settings.onTurn(0,-4);settings.onTurn(1,2);settings.onTurn(2,2);return settings;
}
beforeEach(()=>{
  vi.mocked(createSurveySetup).mockImplementation(()=>({setSetup:vi.fn(),dispose:vi.fn()}));
  vi.mocked(createSurveyScope).mockImplementation(()=>({setSight:vi.fn(),dispose:vi.fn()}));
  vi.mocked(createSurveyWaterDepth).mockImplementation(()=>({setObservation:vi.fn(),dispose:vi.fn()}));
});
afterEach(()=>vi.clearAllMocks());
describe('operable survey levelling UI',()=>{
  it('requires a centred check before opening the first blank manual sight',()=>{
    const ui=fixture();ui.showLevelScope();
    expect(createSurveySetup).toHaveBeenCalledOnce();expect(createSurveyScope).not.toHaveBeenCalled();
    expect(ui.world.setRenderingSuspended).toHaveBeenLastCalledWith(true);
    const settings=vi.mocked(createSurveySetup).mock.calls.at(-1)![1];settings.onCheck();
    expect(createSurveyScope).not.toHaveBeenCalled();expect(ui.toast).toHaveBeenCalledWith(expect.stringContaining('Centre'),true);
    centre(ui).onCheck();
    expect(ui.actions.at(-1)).toMatchObject({type:'check-level-bubble',rowId:'bm-bs'});
    expect(createSurveyScope).toHaveBeenCalledOnce();
    expect(ui.world.setRenderingSuspended).toHaveBeenLastCalledWith(false);
    expect(ui.state.activeLevelRun.readings['bm-bs']).toBeUndefined();
  });
  it('updates the mounted setup in place and asks for a fresh check at the next target',()=>{
    const ui=fixture();ui.showLevelScope();const handle=ui.surveySetup;
    const settings=centre(ui);
    expect(createSurveySetup).toHaveBeenCalledOnce();expect(handle.setSetup).toHaveBeenCalledTimes(3);
    expect(handle.dispose).not.toHaveBeenCalled();
    settings.onCheck();vi.mocked(createSurveyScope).mock.calls.at(-1)![1].onRecord(1500);
    expect(ui.state.activeLevelRun.readings['bm-bs'].valueMm).toBe(1500);
    expect(ui.world.setSurveySight).toHaveBeenLastCalledWith('plate-a');
    expect(createSurveySetup).toHaveBeenCalledTimes(2);
    expect(vi.mocked(createSurveySetup).mock.calls.at(-1)![1].setup.screws).toEqual([-4,2,2]);
  });
  it('resights an invalidated water bed before allowing another depth',()=>{
    const ui=fixture();let run=ui.state.activeLevelRun;
    for(const [index,step] of [[0,-4],[1,2],[2,2]] as const)run={...run,levelling:{...run.levelling,1:turnSurveyScrew(run.levelling[1],index,step)}};
    for(const [id,value] of [['bm-bs',1500],['plate-a',3508],['water-a',4124]] as const){run=checkSurveyBubble(run,id);run=recordLevelSight(run,id,value,0);}
    run=recordLevelWaterDepth(run,'water-a',80,0);ui.state.activeLevelRun=run;
    ui.showLevelScope('water-a','depth',true);const settings=vi.mocked(createSurveySetup).mock.calls.at(-1)![1];
    settings.onTurn(0,-3);settings.onTurn(0,-4);settings.onCheck();
    expect(createSurveyWaterDepth).not.toHaveBeenCalled();
    expect(vi.mocked(createSurveyScope).mock.calls.at(-1)![1].targetLabel).toBe('Water bed');
    expect(ui.fieldLevelTable(ui.state.activeLevelRun)).toContain('Resight');
    vi.mocked(createSurveyScope).mock.calls.at(-1)![1].onRecord(4124);
    expect(createSurveyWaterDepth).toHaveBeenCalledOnce();
    expect(ui.state.activeLevelRun.waterDepths['water-a']).toBeUndefined();
  });
  it('preserves the historical direct manual capture path',()=>{
    const ui=fixture(false);ui.showLevelScope();
    expect(createSurveySetup).not.toHaveBeenCalled();expect(createSurveyScope).toHaveBeenCalledOnce();
    expect(ui.body).not.toContain('Level bubble');expect(ui.body).not.toContain('<th>Level</th>');
  });
  it('ignores callbacks from a replaced setup without disposing its replacement',()=>{
    const ui=fixture();ui.showLevelScope();const old=vi.mocked(createSurveySetup).mock.calls.at(-1)![1];
    ui.showLevelScope('plate-a');const current=ui.surveySetup;
    old.onTurn(0,-4);old.onCheck();
    expect(ui.actions).toHaveLength(0);expect(current.dispose).not.toHaveBeenCalled();
    expect(ui.world.setRenderingSuspended).toHaveBeenLastCalledWith(true);
  });
  it('disposes the setup and restores the main renderer on unmount',()=>{
    const ui=fixture();ui.showLevelScope();const handle=ui.surveySetup;
    ui.disposeSurveyScope();ui.disposeSurveyScope();
    expect(handle.dispose).toHaveBeenCalledOnce();expect(ui.surveySetup).toBeNull();
    expect(ui.world.setRenderingSuspended).toHaveBeenLastCalledWith(false);
  });
});

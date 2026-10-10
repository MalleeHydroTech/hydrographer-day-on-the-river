import {describe,expect,it,vi} from 'vitest';
import * as T from 'three';
import {RiverWorld} from '../src/world3d';
import {FieldInterface} from '../src/ui';
import {createFieldLevelRun,LEVEL_SIGHTS} from '../src/field-survey';
import {createSurveyEquipment} from '../src/survey-equipment';
import {surveyInstrumentSetup} from '../src/survey-targets';
import {createSurveyPlateContact} from '../src/survey-plate-contact';
import {SITE,westBank} from '../src/site';

function fixture(){
  const world=Object.create(RiverWorld.prototype) as Record<string,any>;
  const scene=new T.Scene(),player=new T.Group(),plate=new T.Group();
  player.position.set(SITE.benchmark.x,3,SITE.benchmark.z);player.rotation.y=.72;scene.add(player);
  plate.position.set(westBank(SITE.gauge.z)+.22,0,SITE.gauge.z);plate.rotation.y=-.3;
  const equipment=createSurveyEquipment({staffFace:false});scene.add(equipment.group);
  const assistant=new T.Group();scene.add(assistant);
  const state={activeLevelRun:createFieldLevelRun('inspection',0,0,456,992,'bed-depth',true,true),finished:false};
  Object.assign(world,{scene,player,plate,state,surveyEquipment:equipment,surveyPlateContact:createSurveyPlateContact(plate),
    surveyAssistant:{group:assistant,setStaff:vi.fn(staff=>{assistant.visible=!!staff;})},
    surveyHumanSource:null,inspectSurveySight:null,inspect:false,inspectMark:null,inspectFind:null,inspectGco:false,inspectCabinet:false,
    humanReview:null,surfbeeReview:null,flowReviewStart:-1,deploymentTime:0,discoveryProps:new Map([['field-diary',new T.Group()]]),
    wildlife:{setVisible:vi.fn()},flowTagline:{setActive:vi.fn()},fogMaterials:new Set(),
    camera:new T.OrthographicCamera(-2,2,1.35,-1.35,.1,180),renderer:{shadowMap:{needsUpdate:false}},resize:vi.fn()});
  return {world,player,assistant,equipment,state};
}

describe('survey inspection role',()=>{
  it.each(LEVEL_SIGHTS.map(s=>s.id))('uses the %s instrument eye while preserving the walking transform and calibrated run',id=>{
    const {world,player,assistant,equipment,state}=fixture();
    const position=player.position.clone(),rotation=player.quaternion.clone(),snapshot=JSON.stringify(state);
    world.inspectSurvey(id);
    expect(world.inspectSurveySight).toBe(id);expect(player.visible).toBe(false);
    expect(equipment.group.visible).toBe(true);expect(assistant.visible).toBe(true);
    const setup=surveyInstrumentSetup(LEVEL_SIGHTS.find(s=>s.id===id)!.setup);
    expect(world.camera.position.y).toBe(setup.hi);
    const direction=world.camera.getWorldDirection(new T.Vector3());
    const zero=equipment.group.getObjectByName('survey-staff-zero')!.getWorldPosition(new T.Vector3());
    const target=new T.Vector3(zero.x,setup.hi,zero.z);
    expect(direction.y).toBeCloseTo(0,12);
    expect(direction.distanceTo(target.sub(world.camera.position).normalize())).toBeLessThan(1e-12);
    expect(player.position.equals(position)).toBe(true);expect(player.quaternion.equals(rotation)).toBe(true);
    expect(world.getMinimapState().inspecting).toBe(true);expect(JSON.stringify(state)).toBe(snapshot);
    world.inspectSurvey(null);
    expect(player.visible).toBe(true);expect(equipment.group.visible).toBe(false);expect(assistant.visible).toBe(false);
    expect(world.inspectSurveySight).toBeNull();expect(world.getMinimapState().inspecting).toBe(false);
    expect(player.position.equals(position)).toBe(true);expect(player.quaternion.equals(rotation)).toBe(true);
    expect(JSON.stringify(state)).toBe(snapshot);equipment.dispose();
  });

  it.each(['gauge','station','mark','discovery'] as const)('exits the crew role before %s inspection',kind=>{
    const {world,player,assistant,equipment}=fixture();world.inspectSurvey('bm-bs');
    if(kind==='gauge')world.inspectGauge(true);
    else if(kind==='station')world.inspectStation();
    else if(kind==='mark')world.inspectSurveyMark('benchmark-2');
    else world.inspectDiscovery('field-diary');
    expect(world.inspectSurveySight).toBeNull();expect(equipment.group.visible).toBe(false);expect(assistant.visible).toBe(false);
    expect(player.visible).toBe(false);world.inspectGauge(false);expect(player.visible).toBe(true);equipment.dispose();
  });

  it('does not leave survey crew in the walking world when only the sight geometry is refreshed',()=>{
    const {world,player,assistant,equipment}=fixture();world.setSurveySight('water-b');
    expect(player.visible).toBe(true);expect(equipment.group.visible).toBe(false);expect(assistant.visible).toBe(false);
    equipment.dispose();
  });

  it('rejects inspection without a live run and restores the avatar when a current sight is invalidated',()=>{
    const {world,player,assistant,equipment}=fixture();world.state.finished=true;world.inspectSurvey('bm-bs');
    expect(world.inspectSurveySight).toBeNull();expect(player.visible).toBe(true);
    world.state.finished=false;world.inspectSurvey('bm-bs');world.state.activeLevelRun=null;world.setSurveySight(null);
    expect(world.inspectSurveySight).toBeNull();expect(player.visible).toBe(true);expect(assistant.visible).toBe(false);
    equipment.dispose();
  });

  it('exits the runtime role when UI survey handles are disposed, including a suspended levelling view',()=>{
    const ui=Object.create(FieldInterface.prototype) as Record<string,any>;
    const setup={dispose:vi.fn()},scope={dispose:vi.fn()},depth={dispose:vi.fn()};
    Object.assign(ui,{surveyInspectionActive:true,surveyViewRevision:2,surveySetup:setup,surveyScope:scope,surveyWaterDepth:depth,
      world:{inspectSurvey:vi.fn(),setRenderingSuspended:vi.fn()}});
    ui.disposeSurveyScope();
    expect(ui.world.inspectSurvey).toHaveBeenCalledWith(null);expect(ui.world.setRenderingSuspended).toHaveBeenCalledWith(false);
    expect(ui.surveyInspectionActive).toBe(false);expect(ui.surveyViewRevision).toBe(3);
    for(const handle of [setup,scope,depth])expect(handle.dispose).toHaveBeenCalledOnce();
    ui.disposeSurveyScope();expect(ui.world.inspectSurvey).toHaveBeenCalledOnce();
  });
});

import {beforeAll,describe,expect,it,vi} from 'vitest';
import * as T from 'three';
import {createSurveyAssistant} from '../src/survey-assistant';
import {HUMAN_SOLES} from '../src/human-rig';
import {animateHuman} from '../src/human-motion';
import {loadGeometryModel} from './load-model';
import {terrainHeight,SITE,SURVEY_MARKS,westBank} from '../src/site';
import {surveyInstrumentSetup,surveyWaterBedTarget} from '../src/survey-targets';
import {createSurveyEquipment} from '../src/survey-equipment';
import {createSurveyPlateContact} from '../src/survey-plate-contact';
import {LEVEL_SIGHTS} from '../src/field-survey';
import {initialStaffPlumb} from '../src/staff-plumb';
let source:T.Group;
beforeAll(async()=>{source=await loadGeometryModel('hydrographer-hands-boots-20261005.glb');});
function staffAt(point:{x:number;y:number;z:number},yaw:number){const staff=new T.Group();staff.position.set(point.x,point.y,point.z);staff.rotation.y=yaw;staff.updateMatrixWorld(true);return staff;}
function meshes(root:T.Object3D){const result:T.SkinnedMesh[]=[];root.traverse(o=>{if(o instanceof T.SkinnedMesh)result.push(o);});return result;}
describe('exported survey staff assistant',()=>{
  it('reuses source mesh resources and owns independent bones without adding model geometry',()=>{
    const original=meshes(source),first=createSurveyAssistant(source),second=createSurveyAssistant(source);
    const a=meshes(first.group),b=meshes(second.group);
    expect(a).toHaveLength(original.length);expect(a.length).toBeLessThanOrEqual(9);
    const triangles=a.reduce((sum,mesh)=>sum+(mesh.geometry.index?.count??mesh.geometry.attributes.position.count)/3,0);
    expect(triangles).toBe(original.reduce((sum,mesh)=>sum+(mesh.geometry.index?.count??mesh.geometry.attributes.position.count)/3,0));
    expect(triangles).toBeLessThanOrEqual(45000);
    for(let i=0;i<a.length;i++){
      expect(a[i].geometry).toBe(b[i].geometry);
      expect(a[i].geometry.index).toBe(original[i].geometry.index);
      for(const name of Object.keys(original[i].geometry.attributes))expect(a[i].geometry.getAttribute(name)).toBe(original[i].geometry.getAttribute(name));
      expect(a[i].material).toBe(original[i].material);
      expect(a[i].skeleton).not.toBe(original[i].skeleton);
      expect(original[i].skeleton.bones).toHaveLength(12);
      expect(a[i].skeleton.bones).toHaveLength(original[i].skeleton.bones.length);
      expect(a[i].skeleton.bones[0]).not.toBe(b[i].skeleton.bones[0]);
    }
    first.dispose();second.dispose();
  });
  it('resets articulated torso and head before gripping the survey staff',()=>{
    const assistant=createSurveyAssistant(source),names=['spine','chest','head'];
    const rest=names.map(name=>assistant.group.getObjectByName(name)!.quaternion.clone());
    animateHuman(assistant.group,.14,true);
    expect(assistant.group.getObjectByName('chest')!.quaternion.angleTo(rest[1])).toBeGreaterThan(.01);
    const staff=staffAt({x:0,y:0,z:0},.5);
    assistant.setStaff(staff,()=>0);
    names.forEach((name,index)=>expect(assistant.group.getObjectByName(name)!.quaternion.angleTo(rest[index])).toBeLessThan(1e-7));
    expect(Math.max(...assistant.diagnostics().gripErrorsM)).toBeLessThan(.025);
    expect(Math.min(...assistant.diagnostics().soleClearancesM)).toBeCloseTo(0,8);
    assistant.dispose();
  });
  it('plants the existing soles and reaches the staff with actual skinned palm vertices at the authored supports',()=>{
    const assistant=createSurveyAssistant(source);
    const points=[
      {x:SITE.benchmark.x,y:SURVEY_MARKS.benchmark.contactElevation,z:SITE.benchmark.z},
      {x:SITE['benchmark-2'].x,y:SURVEY_MARKS['benchmark-2'].contactElevation,z:SITE['benchmark-2'].z},
      {x:SITE.gauge.x,y:.992,z:SITE.gauge.z},
      surveyWaterBedTarget(456,80,surveyInstrumentSetup(1).origin)!,
    ];
    for(const point of points)for(const yaw of [-2.2,.9])for(const lean of [0,.035,-.087]){
      const staff=staffAt(point,yaw);staff.quaternion.multiply(new T.Quaternion().setFromEuler(new T.Euler(lean,0,lean*.6)));staff.updateMatrixWorld(true);
      const position=staff.position.clone(),quaternion=staff.quaternion.clone();
      assistant.setStaff(staff,terrainHeight);const result=assistant.diagnostics();
      expect(result.visible).toBe(true);
      expect(result.gripErrorsM,JSON.stringify({point,yaw,result})).toEqual(expect.arrayContaining([expect.any(Number),expect.any(Number)]));
      expect(Math.max(...result.gripErrorsM),JSON.stringify({point,yaw,result})).toBeLessThan(.025);
      expect(Math.min(...result.soleClearancesM)).toBeCloseTo(0,8);
      expect(Math.max(...result.bootContactClearancesM),JSON.stringify({point,yaw,result})).toBeLessThan(.01);
      expect(result.soleClearancesM.every(gap=>gap>=-1e-8)).toBe(true);
      expect(result.heightM).toBeGreaterThan(1.7);expect(result.heightM).toBeLessThan(2);
      expect(staff.position.equals(position)).toBe(true);expect(staff.quaternion.equals(quaternion)).toBe(true);
      expect(HUMAN_SOLES.every(name=>assistant.group.getObjectByName(name))).toBe(true);
    }
    assistant.dispose();
  });
  it('poses repeatably, hides between sights and releases only owned skeleton resources',()=>{
    const assistant=createSurveyAssistant(source),staff=staffAt({x:0,y:0,z:0},.5),ground=()=>0;
    const original=meshes(source),disposeGeometry=vi.spyOn(original[0].geometry,'dispose');
    const material=original[0].material as T.Material,disposeMaterial=vi.spyOn(material,'dispose');
    assistant.setStaff(staff,ground);const first=assistant.group.getObjectByName('arm_L')!.quaternion.clone();
    for(let i=0;i<5;i++)assistant.setStaff(staff,ground);
    expect(assistant.group.getObjectByName('arm_L')!.quaternion.angleTo(first)).toBeLessThan(1e-7);
    expect(Math.max(...assistant.diagnostics().gripErrorsM)).toBeLessThan(.025);
    assistant.setStaff(null,ground);expect(assistant.group.visible).toBe(false);
    const skeletons=meshes(assistant.group).map(mesh=>vi.spyOn(mesh.skeleton,'dispose'));
    assistant.dispose();assistant.dispose();assistant.setStaff(staff,ground);
    expect(assistant.group.visible).toBe(false);expect(disposeGeometry).not.toHaveBeenCalled();expect(disposeMaterial).not.toHaveBeenCalled();
    for(const spy of skeletons)expect(spy).toHaveBeenCalledOnce();
    disposeGeometry.mockRestore();disposeMaterial.mockRestore();
  });
  it('uses all eight exact runtime targets and headings, including the plate seat and both bed stages',()=>{
    const assistant=createSurveyAssistant(source),equipment=createSurveyEquipment(),plate=new T.Group();
    plate.position.set(westBank(SITE.gauge.z)+.22,0,SITE.gauge.z);plate.rotation.y=-.3;
    const reference=createSurveyPlateContact(plate);
    for(const stage of [456,406])for(const [index,sight] of LEVEL_SIGHTS.entries()){
      const {origin,hi}=surveyInstrumentSetup(sight.setup);
      const water=sight.id==='water-a'||sight.id==='water-b';
      const target=water?surveyWaterBedTarget(stage,80,origin)!:sight.id==='plate-a'||sight.id==='plate-b'?reference.target():
        sight.id==='bm-bs'||sight.id==='bm-fs'?{x:SITE.benchmark.x,y:3,z:SITE.benchmark.z}:{x:SITE['benchmark-2'].x,y:2.5,z:SITE['benchmark-2'].z};
      for(const state of [initialStaffPlumb(index),{fore:0,side:0,revision:0,checkedRevision:null},
        {fore:50,side:50,revision:0,checkedRevision:null},{fore:-50,side:-50,revision:0,checkedRevision:null}]){
        equipment.setSight(origin,target,hi,terrainHeight);equipment.setStaffPlumb(state,water?terrainHeight:undefined);
        const staff=equipment.group.getObjectByName('survey-staff')!;
        assistant.setStaff(staff,terrainHeight);const result=assistant.diagnostics(),context=JSON.stringify({sight:sight.id,stage,state,
          grip:result.gripErrorsM,boots:result.bootContactClearancesM,minSole:Math.min(...result.soleClearancesM)});
        expect(Math.max(...result.gripErrorsM),context).toBeLessThan(.025);
        expect(Math.max(...result.bootContactClearancesM),context).toBeLessThan(.01);
        expect(Math.min(...result.soleClearancesM),context).toBeGreaterThanOrEqual(-1e-8);
      }
    }
    assistant.dispose();equipment.dispose();reference.dispose();
  });
});

import {describe,it,expect} from 'vitest';
import * as T from 'three';
import {RiverWorld} from '../src/world3d';
import {surveyInstrumentSetup} from '../src/survey-targets';
import {createSurveyOccupation} from '../src/survey-occupation';
import {fieldSurveyTargets} from '../src/survey-contacts';
import {createFieldLevelRun,placeSurveyOccupation,expectedLevelReading} from '../src/field-survey';
import {createSurveyPlateContact} from '../src/survey-plate-contact';
import {SITE,westBank,terrainHeight} from '../src/site';

describe('physical occupation and rendered survey rig',()=>{
  it('requires explicit placement while preserving the historical fallback',()=>{
    const run=createFieldLevelRun('physical',0,0,456,992,'bed-depth',true,true,true);
    expect(()=>surveyInstrumentSetup(1,run)).toThrow('Place the tripod');
    expect(surveyInstrumentSetup(1).hi).toBe(4.5);
    expect(surveyInstrumentSetup(2).hi).toBe(4);
  });
  it('uses the stored position and physical HI without moving the plate or marks',()=>{
    const targets=fieldSurveyTargets(456,992,80,{x:-14,z:-4});
    const occupation=createSurveyOccupation(-14,-4,1800,0,targets);
    const run=placeSurveyOccupation(createFieldLevelRun('physical',0,0,456,992,'bed-depth',true,true,true),1,occupation,0);
    // Compare nominal contacts with a plumb staff. Lean-induced shoe lift is
    // tested separately and must not be mistaken for a changed datum here.
    for(const staff of Object.values(run.staffPlumb!)){staff.fore=0;staff.side=0;}
    const plate=new T.Group();plate.position.set(westBank(SITE.gauge.z)+.22,0,SITE.gauge.z);plate.rotation.y=-.3;
    const reference=createSurveyPlateContact(plate),world=Object.create(RiverWorld.prototype) as RiverWorld;
    const scene=new T.Scene();
    Object.assign(world,{state:{activeLevelRun:run},scene,camera:new T.OrthographicCamera(-2,2,2,-2,.01,100),surveyEquipment:null,surveyPlateContact:reference,
      surveyHumanSource:null,surveyAssistant:null,fogMaterials:new Set<T.Material>(),renderer:{shadowMap:{needsUpdate:false}}});
    for(const id of ['bm-bs','plate-a','water-a','tbm-fs'] as const){
      world.setSurveySight(id);
      const equipment=scene.getObjectByName('survey-equipment')!;
      const axis=equipment.getObjectByName('survey-optical-axis')!.getWorldPosition(new T.Vector3());
      const zero=equipment.getObjectByName('survey-staff-zero')!.getWorldPosition(new T.Vector3());
      expect(axis.x).toBe(occupation.x);expect(axis.z).toBe(occupation.z);expect(axis.y).toBe(occupation.hiMm/1000);
      expect((axis.y-zero.y)*1000).toBeCloseTo(expectedLevelReading(run,id),8);
      Object.assign(world,{inspectSurveySight:id});
      (world as unknown as {positionSurveyCamera():void}).positionSurveyCamera();
      expect(world.camera.position.y).toBe(occupation.hiMm/1000);
      expect(world.camera.getWorldDirection(new T.Vector3()).y).toBeCloseTo(0,12);
      const expectedDirection=new T.Vector3(zero.x-axis.x,0,zero.z-axis.z).normalize();
      expect(world.camera.position.distanceTo(axis.clone().addScaledVector(expectedDirection,.25))).toBeLessThan(1e-12);
      for(let index=0;index<3;index++){
        const foot=equipment.getObjectByName(`tripod-foot-${index}`)!;
        const p=foot.getWorldPosition(new T.Vector3());
        expect(new T.Box3().setFromObject(foot).min.y).toBeCloseTo(terrainHeight(p.x,p.z),8);
      }
    }
    expect(reference.target().y).toBe(.992);expect(run.plateMm).toBe(992);expect(run.stageMm).toBe(456);
    const equipment=(world as unknown as {surveyEquipment:{dispose():void}}).surveyEquipment;
    equipment.dispose();reference.dispose();
  });
});

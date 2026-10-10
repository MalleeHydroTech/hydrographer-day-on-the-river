import {describe,expect,it} from 'vitest';
import * as T from 'three';
import {staffApparentReadingMm,staffContactLiftM,staffEyepieceMatrix,staffLeanBasis,type StaffPlumbState} from '../src/staff-plumb';
import {createSurveyEquipment} from '../src/survey-equipment';
import {surveyInstrumentSetup,surveyWaterBedTarget} from '../src/survey-targets';
import {terrainHeight} from '../src/site';
import {buildSurveyScopeSvg} from '../src/survey-scope';
const pose=(fore=0,side=0):StaffPlumbState=>({fore,side,revision:0,checkedRevision:null});
describe('physical staff contact and projected observations',()=>{
  it('retains the CC8 cosine relation for a point-contact forward lean, then accounts for the real shoe and front face separately',()=>{
    for(const reading of [842,2147,3418,4124])for(const fore of [-50,-20,0,20,50]){
      expect(staffApparentReadingMm(reading,pose(fore),0,0)).toBeCloseTo(reading/Math.cos(fore*Math.PI/1800),10);
      const lift=staffContactLiftM(pose(fore),{x:0,y:0,z:0},0);
      expect(lift).toBeCloseTo(.008*Math.abs(Math.sin(fore*Math.PI/1800)),12);
      expect(staffApparentReadingMm(reading,pose(fore),lift)).toBeCloseTo((reading-lift*1000)/Math.cos(fore*Math.PI/1800)+7*Math.tan(fore*Math.PI/1800),10);
    }
  });
  it('does not falsely equate the lowest flat-shoe rocking reading with the upright datum',()=>{
    const reading=staffApparentReadingMm(4124,pose(0,4));
    expect(reading).toBeLessThan(4124);expect(4124-reading).toBeLessThan(.2);
    expect(staffApparentReadingMm(4124,pose())).toBe(4124);
  });
  it.each([456,406])('keeps all sampled bed shoes supported at stage %s while matching the actual face sight to the optical axis',stage=>{
    const equipment=createSurveyEquipment({staffFace:false});
    for(const setupIndex of [1,2] as const){
      const setup=surveyInstrumentSetup(setupIndex),target=surveyWaterBedTarget(stage,80,setup.origin)!;
      for(const fore of [-50,-20,0,20,50])for(const side of [-50,-20,0,20,50]){
        equipment.setSight(setup.origin,target,setup.hi,terrainHeight);
        const state=pose(fore,side),staff=equipment.group.getObjectByName('survey-staff')!;
        equipment.setStaffPlumb(state,terrainHeight);
        expect(staff.userData.contact).toEqual(target);
        const lift=staff.userData.contactLiftM as number;
        let minGap=Infinity;
        for(let ix=0;ix<=32;ix++)for(let iz=0;iz<=16;iz++){
          const sole=new T.Vector3(-.032+ix*.064/32,0,-.008+iz*.016/16).applyMatrix4(staff.matrixWorld);
          minGap=Math.min(minGap,sole.y-terrainHeight(sole.x,sole.z));
        }
        expect(Math.abs(minGap)).toBeLessThan(1e-9);
        const plumbMm=(setup.hi-target.y)*1000,observed=staffApparentReadingMm(plumbMm,state,lift);
        const face=new T.Vector3(0,observed/1000,.007).applyMatrix4(staff.matrixWorld);
        expect(face.y).toBeCloseTo(setup.hi,12);
        expect(equipment.group.getObjectByName('survey-optical-axis')!.getWorldPosition(new T.Vector3()).y).toBe(setup.hi);
      }
    }
    equipment.dispose();
  });
  it('projects the same physical front face into the fixed central hair without modifying the face graduations',()=>{
    const reading=4124,state=pose(20,-12),lift=staffContactLiftM(state,{x:0,y:0,z:0},0);
    const [a,b,c,d,e,f]=staffEyepieceMatrix(reading,state,lift),observed=staffApparentReadingMm(reading,state,lift);
    const y=360+(reading-observed)*1.8;
    expect(b*360+d*y+f).toBeCloseTo(360,9);
    const basis=staffLeanBasis(state),physicalX=basis.yx*observed/1000+basis.zx*.007;
    expect(a*360+c*y+e).toBeCloseTo(360+physicalX*1800,9);
    const svg=buildSurveyScopeSvg(reading,2,60,'plumb-sight',{staff:state,liftM:lift});
    expect(svg).toContain('data-staff-pose="true"');expect(svg).toContain('data-central-hair="true"');
    expect(svg).toContain('data-decimetre="41"');expect(svg).not.toContain('4.124');
  });
  it('rejects invalid support before changing the existing staff or optical axis',()=>{
    const equipment=createSurveyEquipment(),staff=equipment.group.getObjectByName('survey-staff')!;
    const before=staff.matrixWorld.clone();
    expect(()=>equipment.setStaffPlumb(pose(20,12),()=>NaN)).toThrow(RangeError);
    expect(staff.matrixWorld.elements).toEqual(before.elements);
    expect(()=>staffLeanBasis(pose(51))).toThrow(RangeError);
    expect(()=>staffLeanBasis(pose(1.5))).toThrow(RangeError);
    equipment.dispose();
  });
});

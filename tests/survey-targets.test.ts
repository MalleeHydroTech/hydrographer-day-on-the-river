import {describe,expect,it} from 'vitest';
import * as T from 'three';
import {surveyPlateTarget,surveyWaterFootprint,surveyWaterTarget,surveyWaterBedTarget,surveyInstrumentSetup} from '../src/survey-targets';
import {SITE,westBank,legacyTerrainHeight as terrainHeight,walkable} from '../src/site';
import {createSurveyEquipment} from '../src/survey-equipment';
import {RiverWorld} from '../src/world3d';
import {createSurveyPlateContact} from '../src/survey-plate-contact';

function actualPlate(adjustmentMm=0) {
  const plate=new T.Group();
  plate.position.set(westBank(SITE.gauge.z)+.22,adjustmentMm/1000,SITE.gauge.z);
  plate.rotation.y=-.3;
  const mark=new T.Object3D();mark.position.set(0,.992,.018);plate.add(mark);
  plate.updateMatrixWorld(true);
  return {plate,mark};
}

describe('survey display contacts',()=>{
  it.each([1,2] as const)('keeps occupation %i clear of its mark, with a usable eye height and grounded feet',setup=>{
    const {origin,hi}=surveyInstrumentSetup(setup);
    const mark=SITE[setup===1?'benchmark':'benchmark-2'];
    const distance=Math.hypot(origin.x-mark.x,origin.z-mark.z);
    expect(distance).toBeGreaterThanOrEqual(1);
    expect(hi-origin.y).toBeGreaterThan(1.4);
    expect(hi-origin.y).toBeLessThan(1.75);
    expect(walkable(origin.x,origin.z,false)).toBe(true);
    const equipment=createSurveyEquipment();
    equipment.setSight(origin,{x:mark.x,y:setup===1?3:2.5,z:mark.z},hi,terrainHeight);
    for(let i=0;i<3;i++){
      const foot=equipment.group.getObjectByName(`tripod-foot-${i}`)!;
      const p=foot.getWorldPosition(new T.Vector3());
      expect(walkable(p.x,p.z,false)).toBe(true);
      expect(new T.Box3().setFromObject(foot).min.y).toBeCloseTo(terrainHeight(p.x,p.z),8);
      expect(Math.hypot(p.x-mark.x,p.z-mark.z)).toBeGreaterThan(.6);
    }
    const axis=equipment.group.getObjectByName('survey-optical-axis')!;
    expect(axis.getWorldPosition(new T.Vector3()).y).toBe(hi);
    expect(new T.Vector3(0,0,1).applyQuaternion(axis.getWorldQuaternion(new T.Quaternion())).y).toBeCloseTo(0,12);
    equipment.dispose();
  });
  it.each([0,8])('puts the staff zero on the actual yawed enamel graduation after %i mm adjustment',adjustment=>{
    const {plate,mark}=actualPlate(adjustment);
    const physical=mark.getWorldPosition(new T.Vector3());
    const target=surveyPlateTarget(plate,992+adjustment);
    expect(target.x).toBeCloseTo(physical.x,12);
    expect(target.z).toBeCloseTo(physical.z,12);
    expect(target.y).toBe((992+adjustment)/1000);
    expect(Math.abs(target.x-SITE.gauge.x)).toBeGreaterThan(1.7);
    const equipment=createSurveyEquipment();
    equipment.setSight({x:-17.6,y:3.08,z:-12.1},target,4.5);
    const staffZero=equipment.group.getObjectByName('survey-staff-zero')!.getWorldPosition(new T.Vector3());
    expect(staffZero.distanceTo(physical)).toBeLessThan(1e-12);
    equipment.dispose();
  });

  it.each([{stage:456,x:-.8154888310751958},{stage:406,x:-.7586149333214294}])('places the $stage mm water sight at the wetted edge with its toe exactly on the water',({stage,x})=>{
    const target=surveyWaterTarget(stage)!;
    expect(target).not.toBeNull();
    expect(target.x).toBeCloseTo(x,10);
    expect(target.y).toBe(stage/1000);expect(target.z).toBe(SITE.gauge.z);
    expect(terrainHeight(target.x,target.z)).toBeCloseTo(stage/1000-.08,10);
    const footprint=surveyWaterFootprint(target.z);
    expect(target.x).toBeGreaterThan(footprint.west+.4);
    expect(target.x).toBeLessThan(footprint.east);
    // The old water display point was below dry ground and cannot be reused.
    expect(terrainHeight(SITE.gauge.x+.4,SITE.gauge.z+.4)).toBeGreaterThan(target.y+.3);
  });

  it('updates world sight targets without changing either setup HI or authored readings',()=>{
    const {plate}=actualPlate();
    const world=Object.create(RiverWorld.prototype) as RiverWorld;
    const state={activeLevelRun:{stageMm:456,plateMm:992}};
    const fogMaterials=new Set<T.Material>();
    const reference=createSurveyPlateContact(plate);
    Object.assign(world,{plate,state,scene:new T.Scene(),surveyEquipment:null,surveyPlateContact:reference,fogMaterials,renderer:{shadowMap:{needsUpdate:false}}});
    world.setSurveySight('plate-a');
    const equipment=world.scene.getObjectByName('survey-equipment')!;
    const equipmentMaterials=new Set<T.Material>();
    equipment.traverse(object=>{if(object instanceof T.Mesh)for(const material of Array.isArray(object.material)?object.material:[object.material])equipmentMaterials.add(material);});
    expect(fogMaterials).toEqual(equipmentMaterials);
    const zero=equipment.getObjectByName('survey-staff-zero')!;
    const point=zero.getWorldPosition(new T.Vector3());
    expect(point.y).toBe(.992);expect(point.distanceTo(new T.Vector3(reference.target().x,reference.target().y,reference.target().z))).toBeLessThan(1e-12);
    expect(equipment.getObjectByName('survey-optical-axis')!.getWorldPosition(new T.Vector3()).y).toBe(4.5);
    world.setSurveySight('water-b');zero.getWorldPosition(point);
    expect(point.y).toBe(.456);expect(terrainHeight(point.x,point.z)).toBeCloseTo(.376,10);
    expect(equipment.getObjectByName('survey-optical-axis')!.getWorldPosition(new T.Vector3()).y).toBe(4);
    expect(fogMaterials).toEqual(equipmentMaterials);
    expect(state).toEqual({activeLevelRun:{stageMm:456,plateMm:992}});
    Object.assign(state.activeLevelRun,{waterMethod:'bed-depth',waterBedDepthMm:80});
    world.setSurveySight('water-b');zero.getWorldPosition(point);
    expect(point.y).toBe(.376);expect(terrainHeight(point.x,point.z)).toBeLessThan(point.y);
    world.setSurveySight(null);expect(equipment.visible).toBe(false);
  });

  it.each([456,406])('supports the new %i mm water staff on its bed, with the depth above its zero',stage=>{
    const target=surveyWaterBedTarget(stage,80)!;
    expect(target.y).toBe((stage-80)/1000);
    expect(terrainHeight(target.x,target.z)).toBeCloseTo(target.y,10);
    const kit=createSurveyEquipment();
    kit.setSight({x:-17,y:3,z:-12},target,4.5,terrainHeight);
    const staff=kit.group.getObjectByName('survey-staff')!;
    expect(new T.Box3().setFromObject(staff).min.y).toBeCloseTo(target.y,8);
    expect(stage/1000-target.y).toBeCloseTo(.08,12);
    kit.dispose();
  });
  it.each([1,2] as const)('rests the whole water staff shoe above the sloping bed in setup %i',setup=>{
    const {origin,hi}=surveyInstrumentSetup(setup),kit=createSurveyEquipment();
    for(const stage of [456,406]){
      const target=surveyWaterBedTarget(stage,80,origin)!;
      kit.setSight(origin,target,hi,terrainHeight);
      const shoe=kit.group.getObjectByName('staff-foot')!;
      let smallestGap=Infinity;
      // Dense independent sole sample, not just the nine points used to place it.
      for(let ix=0;ix<=16;ix++)for(let iz=0;iz<=8;iz++){
        const point=new T.Vector3(ix/16-.5,-.5,iz/8-.5).applyMatrix4(shoe.matrixWorld);
        const gap=point.y-terrainHeight(point.x,point.z);
        expect(gap).toBeGreaterThanOrEqual(-1e-10);
        smallestGap=Math.min(smallestGap,gap);
      }
      expect(smallestGap).toBeCloseTo(0,10);
      expect(target.y).toBe((stage-80)/1000);
      expect(stage/1000-target.y).toBeCloseTo(.08,12);
    }
    kit.dispose();
  });
  it('declines stages without a shallow wetted edge instead of embedding a staff',()=>{
    expect(surveyWaterTarget(-5000)).toBeNull();
    expect(surveyWaterTarget(5000)).toBeNull();
    expect(()=>surveyWaterTarget(NaN)).toThrow(RangeError);
    expect(()=>surveyWaterFootprint(129)).toThrow(RangeError);
  });
});

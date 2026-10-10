import {describe,it,expect} from 'vitest';
import {Vector3,SkinnedMesh,Object3D,Group} from 'three';
import {prepareHuman} from '../src/human-rig';
import {animateHuman,plantHumanFeet} from '../src/human-motion';
import {animateHumanLocomotion,inspectHumanLocomotion,poseHumanLocomotionReview} from '../src/human-locomotion';
import {loadGeometryModel} from './load-model';
const flat=()=>0;
describe('player distance-driven stance',()=>{
  it('holds actual rig sole centres during steady stance instead of sliding with the body',async()=>{
    const source=await loadGeometryModel('hydrographer-hands-boots-20261005.glb');
    const model=prepareHuman(source),legacy=prepareHuman(source);
    const legacySoles:Object3D[]=[];legacy.traverse(o=>{if(/^sole_L_/.test(o.name))legacySoles.push(o);});
    let error=0,steps=0,legacyDistance=0,newDistance=0;const last=new Vector3(),lastNew=new Vector3(),temp=new Vector3();let lastStance=false;
    for(let i=0;i<240;i++){
      const time=i/60,z=time*3.5;model.position.set(0,0,z);legacy.position.set(0,0,z);
      animateHumanLocomotion(model,time,i>0,flat);
      animateHuman(legacy,time,true);plantHumanFeet(legacy,flat);legacy.updateMatrixWorld(true);
      const state=inspectHumanLocomotion(model)!;
      for(const foot of state.feet)if(i>60&&foot.stance&&foot.phase>.03&&foot.phase<.30){
        error=Math.max(error,Math.hypot(foot.point.x-foot.anchor.x,foot.point.z-foot.anchor.z));steps++;
      }
      const foot=state.feet[0];
      const p=new Vector3();for(const sole of legacySoles)p.add(sole.getWorldPosition(temp));p.multiplyScalar(1/legacySoles.length);
      if(i>60&&foot.stance&&lastStance){
        legacyDistance+=Math.hypot(p.x-last.x,p.z-last.z);
        newDistance+=Math.hypot(foot.point.x-lastNew.x,foot.point.z-lastNew.z);
      }
      last.copy(p);lastNew.copy(foot.point);lastStance=foot.stance;
      expect(Number.isFinite(model.position.y)).toBe(true);
    }
    console.log('LOCOMOTION_DRIFT',JSON.stringify({maximumStanceErrorM:error,stanceSamples:steps,legacySupportPathM:legacyDistance,newSupportPathM:newDistance}));
    expect(steps).toBeGreaterThan(60);expect(error).toBeLessThan(.015);expect(legacyDistance).toBeGreaterThan(1);expect(newDistance).toBeLessThan(.015);
  });
  it('uses accepted travel, settles after a stop, and safely resets turns and teleports',async()=>{
    const model=prepareHuman(await loadGeometryModel('hydrographer-hands-boots-20261005.glb'));
    for(let i=0;i<90;i++){
      model.position.set(0,0,i/60*3.5);animateHumanLocomotion(model,i/60,i>0,flat);
    }
    const distance=inspectHumanLocomotion(model)!.distance;
    let stopStep=0;let previous=inspectHumanLocomotion(model)!.feet.map(foot=>foot.point.clone());
    for(let i=90;i<150;i++){
      model.position.y=0;animateHumanLocomotion(model,i/60,false,flat);
      const feet=inspectHumanLocomotion(model)!.feet;
      for(let k=0;k<2;k++)stopStep=Math.max(stopStep,feet[k].point.distanceTo(previous[k]));
      previous=feet.map(foot=>foot.point.clone());
    }
    expect(inspectHumanLocomotion(model)!.distance).toBe(distance);
    expect(inspectHumanLocomotion(model)!.blend).toBe(0);
    console.log('LOCOMOTION_STOP',JSON.stringify({maximumFootTravelPerFrameM:stopStep}));
    expect(stopStep).toBeLessThan(.09);
    const neutral=prepareHuman(await loadGeometryModel('hydrographer-hands-boots-20261005.glb'));
    animateHuman(neutral,149/60,false);
    for(const name of ['leg_L','leg_R','knee_L','knee_R'])expect(model.getObjectByName(name)!.quaternion.angleTo(neutral.getObjectByName(name)!.quaternion)).toBeLessThan(1e-7);
    model.rotation.y=Math.PI/2;model.position.x+=.058;model.position.y=0;
    animateHumanLocomotion(model,150/60,true,flat);
    expect(inspectHumanLocomotion(model)!.distance).toBe(0);
    model.position.set(25,0,20);animateHumanLocomotion(model,151/60,true,flat);
    expect(inspectHumanLocomotion(model)!.distance).toBe(0);
    for(const name of ['leg_L','leg_R','knee_L','knee_R'])expect(model.getObjectByName(name)!.quaternion.toArray().every(Number.isFinite)).toBe(true);
  });
  it('keeps planted feet stable through gradual turns and actual skin above sloping ground',async()=>{
    const model=prepareHuman(await loadGeometryModel('hydrographer-hands-boots-20261005.glb'));
    const ground=(x:number,z:number)=>x*.12+z*.04;
    let x=0,z=0,maxSlip=0,minSkin=Infinity,lowest={time:0,name:'',x:0,y:0,z:0};
    for(let i=0;i<180;i++){
      const angle=i<60?0:(i-60)*Math.PI/240;
      x+=Math.sin(angle)*3.5/60;z+=Math.cos(angle)*3.5/60;
      model.position.set(x,ground(x,z),z);model.rotation.y=angle;
      animateHumanLocomotion(model,i/60,i>0,ground);
      const state=inspectHumanLocomotion(model)!;
      if(i>60)for(const foot of state.feet)if(foot.stance)maxSlip=Math.max(maxSlip,Math.hypot(foot.point.x-foot.anchor.x,foot.point.z-foot.anchor.z));
      if(i%15===0)model.traverse(object=>{
        if(!(object instanceof SkinnedMesh))return;object.skeleton.update();const p=new Vector3();
        for(let v=0;v<object.geometry.attributes.position.count;v++){
          object.getVertexPosition(v,p).applyMatrix4(object.matrixWorld);
          const clearance=p.y-ground(p.x,p.z);if(clearance<minSkin){minSkin=clearance;lowest={time:i/60,name:object.name,x:p.x,y:p.y,z:p.z};}
        }
      });
    }
    console.log('LOCOMOTION_TURN',JSON.stringify({maxSlip,minSkin,lowest}));
    expect(maxSlip).toBeLessThan(.02);expect(minSkin).toBeGreaterThan(-.002);
  });
  it('falls back safely without a rig or one side of the sole references',async()=>{
    for(const model of [new Group(),prepareHuman(await loadGeometryModel('hydrographer-hands-boots-20261005.glb'))]){
      const remove:Object3D[]=[];model.traverse(o=>{if(/^sole_L_/.test(o.name))remove.push(o);});remove.forEach(o=>o.removeFromParent());
      expect(()=>animateHumanLocomotion(model,.5,true,flat)).not.toThrow();
      expect(model.position.toArray().every(Number.isFinite)).toBe(true);
      expect(inspectHumanLocomotion(model)).toBeNull();
    }
  });
  it('recreates actual turn/stop review poses deterministically after arbitrary seeks',async()=>{
    const model=prepareHuman(await loadGeometryModel('hydrographer-hands-boots-20261005.glb'));
    const first=poseHumanLocomotionReview(model,1.4,{x:0,z:0},flat,'turn-stop')!;
    const joints=['leg_L','leg_R','knee_L','knee_R'].map(name=>model.getObjectByName(name)!.quaternion.toArray());
    poseHumanLocomotionReview(model,3.9,{x:0,z:0},flat,'turn-stop');
    const repeat=poseHumanLocomotionReview(model,1.4,{x:0,z:0},flat,'turn-stop')!;
    expect(repeat.distance).toBe(first.distance);
    expect(['leg_L','leg_R','knee_L','knee_R'].map(name=>model.getObjectByName(name)!.quaternion.toArray())).toEqual(joints);
  });
  it('opposes shoulder swing to the leading leg, bends elbows and settles the upper body to idle',async()=>{
    const source=await loadGeometryModel('hydrographer-hands-boots-20261005.glb');
    const model=prepareHuman(source),idle=prepareHuman(source);animateHuman(idle,1.2,false);idle.updateMatrixWorld(true);
    const pose=poseHumanLocomotionReview(model,1.2,{x:0,z:0},flat)!;
    expect(pose.feet[0].point.z).toBeGreaterThan(pose.feet[1].point.z);
    const left=model.getObjectByName('elbow_L')!,right=model.getObjectByName('elbow_R')!;
    // Left foot leads, while the right upper arm leads, not same-side marching.
    expect(right.getWorldPosition(new Vector3()).z-left.getWorldPosition(new Vector3()).z).toBeGreaterThan(.12);
    for(const name of ['elbow_L','elbow_R']){
      const angle=model.getObjectByName(name)!.quaternion.angleTo(idle.getObjectByName(name)!.quaternion);
      expect(angle).toBeGreaterThan(.55);expect(angle).toBeLessThan(.85);
    }
    const head=model.getObjectByName('head')!.getWorldPosition(new Vector3());
    expect(head.z-model.position.z).toBeGreaterThan(.02);expect(head.z-model.position.z).toBeLessThan(.12);
    poseHumanLocomotionReview(model,4.2,{x:0,z:0},flat,'turn-stop');animateHuman(idle,4.2,false);
    for(const name of ['arm_L','arm_R','elbow_L','elbow_R','spine','chest','head'])
      expect(model.getObjectByName(name)!.quaternion.angleTo(idle.getObjectByName(name)!.quaternion)).toBeLessThan(1e-7);
  });
});

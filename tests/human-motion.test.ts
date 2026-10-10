import {describe,expect,it} from 'vitest';
import {Group, Object3D, Quaternion, Vector3} from 'three';
import {animateHuman,humanPose,plantHumanFeet} from '../src/human-motion';
import {terrainHeight,westBank,walkable} from '../src/site';

function metricHydrographer(){
  const model=new Group();
  const soles:Object3D[]=[];
  for(const [suffix,side] of [['L',-1],['R',1]] as const){
    // Exact glTF translations preserved by browser_human_refinement.py.
    // Blender coordinates (x,y,z) export as glTF (x,z,-y).
    const hip=new Group();hip.name=`leg_${suffix}`;hip.position.set(side*.11,.96,0);model.add(hip);
    const knee=new Group();knee.name=`knee_${suffix}`;knee.position.set(0,-.405,.012);hip.add(knee);
    const shoulder=new Group();shoulder.name=`arm_${suffix}`;shoulder.position.set(side*.29,1.42,0);model.add(shoulder);
    const elbow=new Group();elbow.name=`elbow_${suffix}`;elbow.position.set(-side*.06,-.245,.025);shoulder.add(elbow);
    // Toe and heel are independent scene nodes at the model's sole datum.
    // Reading their world positions exercises the actual nested transforms.
    for(const [name,z] of [['toe',.183],['heel',-.05]] as const){
      const sole=new Object3D();sole.name=`${suffix}_${name}`;sole.position.set(0,-.547,z);knee.add(sole);soles.push(sole);
    }
  }
  return {model,soles};
}

function soleClearances(soles:Object3D[],heightAt:(x:number,z:number)=>number){
  return soles.map(sole=>{
    const world=sole.getWorldPosition(new Vector3());
    return world.y-heightAt(world.x,world.z);
  });
}

function articulatedHydrographer(){
  const rig=metricHydrographer(),spine=new Group(),chest=new Group(),head=new Group();
  spine.name='spine';chest.name='chest';head.name='head';
  spine.position.y=1.07;chest.position.y=.22;head.position.y=.20;
  rig.model.add(spine);spine.add(chest);chest.add(head);
  rig.model.updateMatrixWorld(true);
  for(const name of ['arm_L','arm_R'])chest.attach(rig.model.getObjectByName(name)!);
  return {...rig,spine,chest,head};
}

describe('field walking pose',()=>{
  it('keeps cached runtime poses private from public pose queries and other actors',()=>{
    const reference=articulatedHydrographer().model,player=articulatedHydrographer().model;
    const assistant=articulatedHydrographer().model;
    for(let frame=0;frame<90;frame++){
      const time=frame/60,walking=frame>10&&frame<45;
      animateHuman(reference,time,walking);
      const returned=humanPose(time,walking);returned.hipL=99;returned.chestYaw=99;
      expect(humanPose(time,walking).hipL).not.toBe(99);
      animateHuman(assistant,frame%2?0:time+20,false);
      animateHuman(player,time,walking);
      for(const name of ['leg_L','knee_R','arm_L','spine','chest','head']){
        expect(player.getObjectByName(name)!.quaternion.angleTo(reference.getObjectByName(name)!.quaternion)).toBeLessThan(1e-7);
      }
    }
  });
  it('keeps optional torso joints neutral at the survey pose, even after animation',()=>{
    const {model,spine,chest,head}=articulatedHydrographer();
    const joints=[spine,chest,head];
    for(const [index,joint] of joints.entries())joint.rotation.set(.05*index,-.02,.04);
    const rest=joints.map(joint=>joint.quaternion.clone());
    animateHuman(model,0,true);
    animateHuman(model,0,false);
    joints.forEach((joint,index)=>expect(joint.quaternion.angleTo(rest[index])).toBeLessThan(1e-7));
    animateHuman(model,.2,true);animateHuman(model,0,false);
    joints.forEach((joint,index)=>expect(joint.quaternion.angleTo(rest[index])).toBeLessThan(1e-7));
  });
  it('articulates restrained torso and head movement without moving the model root',()=>{
    const {model,spine,chest,head,soles}=articulatedHydrographer();
    model.position.set(2,0,3);model.rotation.y=.4;
    const initialPosition=model.position.clone(),initialRotation=model.quaternion.clone();
    const rest=[spine,chest,head].map(joint=>joint.quaternion.clone());
    for(const walking of [true,false])for(let i=0;i<160;i++){
      const time=i/60;
      animateHuman(model,time,walking);
      expect(model.position.equals(initialPosition)).toBe(true);
      expect(model.quaternion.angleTo(initialRotation)).toBeLessThan(1e-7);
      for(const [index,joint] of [spine,chest,head].entries()){
        expect(joint.quaternion.toArray().every(Number.isFinite)).toBe(true);
        expect(joint.quaternion.angleTo(rest[index])).toBeLessThan(.065);
      }
    }
    animateHuman(model,.14,true);
    expect(spine.rotation.z*chest.rotation.z).toBeLessThan(0);
    plantHumanFeet(model,()=>0);
    expect(Math.min(...soleClearances(soles,()=>0))).toBeCloseTo(0,10);
    animateHuman(model,2,false);
    expect(chest.quaternion.angleTo(rest[1])).toBeGreaterThan(0);
    expect(head.quaternion.angleTo(rest[2])).toBeGreaterThan(.001);
  });
  it('blends optional torso joints equally at different frame rates',()=>{
    const slow=articulatedHydrographer().model,fast=articulatedHydrographer().model;
    animateHuman(slow,0,false);animateHuman(fast,0,false);
    for(let i=1;i<=6;i++)animateHuman(slow,i/30,true);
    for(let i=1;i<=24;i++)animateHuman(fast,i/120,true);
    for(const name of ['spine','chest','head'])expect(slow.getObjectByName(name)!.quaternion
      .angleTo(fast.getObjectByName(name)!.quaternion)).toBeLessThan(1e-7);
  });
  it('eases knee speed through foot contact rather than snapping into swing',()=>{
    const h=.0001;
    const at=humanPose(0,true).kneeL;
    const before=(at-humanPose(-h,true).kneeL)/h;
    const after=(humanPose(h,true).kneeL-at)/h;
    expect(Math.abs(after-before)).toBeLessThan(.01);
  });
  it('blends stopping over several frames while preserving sole contact',()=>{
    const {model,soles}=metricHydrographer();
    const heightAt=()=>0;
    animateHuman(model,.15,true);
    const before=model.getObjectByName('leg_L')!.rotation.x;
    animateHuman(model,.15+1/60,false);
    const after=model.getObjectByName('leg_L')!.rotation.x;
    expect(after).toBeGreaterThan(0);
    expect(Math.abs(after-before)).toBeLessThan(.1);
    for(let i=2;i<=40;i++){
      animateHuman(model,.15+i/60,false);
      plantHumanFeet(model,heightAt);
      expect(Math.min(...soleClearances(soles,heightAt))).toBeCloseTo(0,10);
    }
    expect(model.getObjectByName('leg_L')!.rotation.x).toBeCloseTo(0,10);
    expect(model.getObjectByName('knee_L')!.rotation.x).toBeCloseTo(0,10);
  });
  it('gives the same start transition at 30 and 120 frames per second',()=>{
    const slow=metricHydrographer().model,fast=metricHydrographer().model;
    animateHuman(slow,0,false);animateHuman(fast,0,false);
    for(let i=1;i<=6;i++)animateHuman(slow,i/30,true);
    for(let i=1;i<=24;i++)animateHuman(fast,i/120,true);
    for(const name of ['leg_L','knee_L','arm_R','elbow_R']){
      expect(slow.getObjectByName(name)!.quaternion.angleTo(fast.getObjectByName(name)!.quaternion)).toBeLessThan(1e-7);
    }
  });
  it('preserves an imported joint rest orientation without accumulating bends',()=>{
    const model=new Group(),knee=new Group();knee.name='knee_L';model.add(knee);
    knee.rotation.set(.3,.12,-.08);const rest=knee.quaternion.clone();
    for(const time of [.1,.2,.1]){
      animateHuman(model,time,true);
      const expected=rest.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(1,0,0),humanPose(time,true).kneeL));
      expect(knee.quaternion.angleTo(expected)).toBeLessThan(1e-7);
    }
    animateHuman(model,0,false);expect(knee.quaternion.angleTo(rest)).toBeLessThan(1e-7);
  });
  it('bends the trailing knee, counter-swings the arms and never reverses a knee',()=>{
    for(let t=0;t<2;t+=.03){
      const pose=humanPose(t,true);
      expect(pose.kneeL).toBeGreaterThanOrEqual(0);expect(pose.kneeR).toBeGreaterThanOrEqual(0);
      expect(pose.hipL*pose.armL).toBeLessThanOrEqual(0);
      expect(pose.kneeL).toBeLessThan(.63);expect(pose.kneeR).toBeLessThan(.63);
    }
  });
  it('returns feet to a grounded resting pose while hands stay relaxed',()=>{
    const pose=humanPose(1,false);
    expect([pose.hipL,pose.hipR,pose.kneeL,pose.kneeR,pose.rise].every(v=>v===0)).toBe(true);
    expect(pose.elbowL).toBeLessThan(0);expect(pose.elbowR).toBeLessThan(0);
  });

  it.each([
    {name:'flat ground',heightAt:(_x:number,_z:number)=>.72},
    {name:'sloping river bank',heightAt:(x:number,z:number)=>.72+x*.18-z*.12},
  ])('plants a sole on $name across the full stride and different headings',({heightAt})=>{
    const {model,soles}=metricHydrographer();
    for(const heading of [0,Math.PI/3,Math.PI,Math.PI*1.7]){
      model.rotation.y=heading;
      for(let sample=0;sample<=80;sample++){
        const time=sample/80*Math.PI*2/10.2;
        const x=2.3+sample*.015,z=-1.7+sample*.011;
        model.position.set(x,heightAt(x,z),z);
        model.position.y+=animateHuman(model,time,true);
        plantHumanFeet(model,heightAt);
        const clearances=soleClearances(soles,heightAt);
        expect(Math.min(...clearances)).toBeCloseTo(0,10);
        expect(clearances.every(clearance=>clearance>=-1e-10)).toBe(true);
        for(const suffix of ['L','R']){
          const knee=model.getObjectByName(`knee_${suffix}`)!;
          const hip=model.getObjectByName(`leg_${suffix}`)!;
          // Quaternion-to-Euler conversion can differ by floating-point roundoff.
          expect(knee.rotation.x).toBeGreaterThanOrEqual(-1e-12);
          expect(knee.rotation.x).toBeLessThanOrEqual(.62+1e-12);
          // Positive hip pitch is the trailing leg in this exported rig.
          if(hip.rotation.x<=0)expect(knee.rotation.x).toBeCloseTo(0,10);
        }
        // A second correction must neither sink nor lift an already planted rig.
        const plantedY=model.position.y;
        plantHumanFeet(model,heightAt);
        expect(model.position.y).toBeCloseTo(plantedY,10);
      }
    }
  });

  it('returns an animated hierarchy to a planted standing pose without accumulated offsets',()=>{
    const {model,soles}=metricHydrographer();
    const heightAt=()=>1.3;
    model.position.set(-3,1.3,4);model.rotation.y=.73;
    model.position.y+=animateHuman(model,.15,true);
    plantHumanFeet(model,heightAt);
    model.position.y=heightAt();
    animateHuman(model,123,false);
    plantHumanFeet(model,heightAt);
    expect(Math.min(...soleClearances(soles,heightAt))).toBeCloseTo(0,10);
    for(const name of ['leg_L','leg_R','knee_L','knee_R'])expect(model.getObjectByName(name)!.rotation.x).toBeCloseTo(0,10);
    expect(model.getObjectByName('elbow_L')!.rotation.x).toBeCloseTo(-.14,10);
    expect(model.getObjectByName('elbow_R')!.rotation.x).toBeCloseTo(-.14,10);
  });

  it('keeps a sole planted along the actual walkable river bank',()=>{
    const {model,soles}=metricHydrographer();
    for(const z of [-21,-16,-10,-4,2,8,12,16,22]){
      const x=westBank(z)-.65;
      if(!walkable(x,z,true))continue;
      for(const heading of [0,Math.PI/2,Math.PI,Math.PI*1.5]){
        model.rotation.y=heading;
        for(let phase=0;phase<16;phase++){
          model.position.set(x,terrainHeight(x,z),z);
          model.position.y+=animateHuman(model,phase/16*Math.PI*2/10.2,true);
          plantHumanFeet(model,terrainHeight);
          const clearance=Math.min(...soleClearances(soles,terrainHeight));
          expect(clearance,`bank z=${z}, heading=${heading}, phase=${phase}`).toBeCloseTo(0,8);
        }
      }
    }
  });
});

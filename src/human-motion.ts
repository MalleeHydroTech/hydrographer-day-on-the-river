import { Quaternion, Vector3, type Object3D } from 'three';
import { animateHumanExpression } from './human-expression';

const bendAxis=new Vector3(1,0,0),splayAxis=new Vector3(0,0,1),leanAxis=new Vector3(0,1,0);
const bend=new Quaternion(),splay=new Quaternion(),lean=new Quaternion();
const leftClearance=new Quaternion().setFromAxisAngle(splayAxis,-.065);
const rightClearance=new Quaternion().setFromAxisAngle(splayAxis,.065);
type HumanPose={
  hipL:number;hipR:number;kneeL:number;kneeR:number;armL:number;armR:number;elbowL:number;elbowR:number;rise:number;
  spinePitch:number;spineRoll:number;spineYaw:number;chestPitch:number;chestRoll:number;chestYaw:number;
  headPitch:number;headRoll:number;headYaw:number;
};
type JointSpec=readonly [name:string,pitch:keyof HumanPose,roll?:keyof HumanPose,yaw?:keyof HumanPose];
const jointSpecs:readonly JointSpec[]=[
  ['leg_L','hipL'],['leg_R','hipR'],['knee_L','kneeL'],['knee_R','kneeR'],
  ['arm_L','armL'],['arm_R','armR'],['elbow_L','elbowL'],['elbow_R','elbowR'],
  ['spine','spinePitch','spineRoll','spineYaw'],['chest','chestPitch','chestRoll','chestYaw'],
  ['head','headPitch','headRoll','headYaw'],
];
type JointBinding={joint:Object3D;rest:Quaternion;pitch:keyof HumanPose;roll?:keyof HumanPose;yaw?:keyof HumanPose;clearance?:Quaternion};
type MotionState={time:number;stride:number;idle:HumanPose;walking:HumanPose;bindings:JointBinding[]};
const motionStates=new WeakMap<Object3D,MotionState>();

/** Secondary joints make the field walk read as steps, not swinging rigid rods. */
export function humanPose(time: number, walking: boolean) {
  return writeHumanPose(time,walking,{} as HumanPose);
}

/** Public pose queries remain independent; runtime poses reuse two local buffers. */
function writeHumanPose(time:number,walking:boolean,pose:HumanPose){
  const phase=time*10.2;
  const amount=walking?1:0;
  const swing=Math.sin(phase);
  // Ease the knee into swing and back into extension. Squaring the positive
  // half-wave avoids the abrupt knee-speed change at toe-off and heel strike.
  const kneeL=Math.max(0,swing)**2,kneeR=Math.max(0,-swing)**2;
  const breath=Math.sin(time*1.55)*.006*(1-amount);
  const spinePitch=.010*amount+breath*.3;
  const chestPitch=-.004*amount+breath;
    pose.hipL=swing*.38*amount;pose.hipR=-swing*.38*amount;
    pose.kneeL=kneeL*.62*amount;pose.kneeR=kneeR*.62*amount;
    pose.armL=-swing*.24*amount+breath;pose.armR=swing*.24*amount+breath;
    pose.elbowL=-.14-kneeR*.19*amount;
    pose.elbowR=-.14-kneeL*.19*amount;
    // Two weight transfers per full left/right stride, not four sharp bounces.
    pose.rise=(1-Math.cos(phase*2))*.008*amount;
    // The waist and thorax turn against each other as weight changes feet.
    // Small opposing lateral bends avoid moving the whole figure as a plank.
    pose.spinePitch=spinePitch;pose.spineRoll=swing*.014*amount;pose.spineYaw=swing*.022*amount;
    pose.chestPitch=chestPitch;pose.chestRoll=-swing*.010*amount;pose.chestYaw=-swing*.050*amount;
    // Keep the gaze quieter than the torso. Slow idle movement stays neutral
    // at time zero, the survey assistant's fixed equipment-handling pose.
    pose.headPitch=-(spinePitch+chestPitch)*.8+Math.sin(phase*2)*.003*amount;
    pose.headRoll=-swing*.004*amount;
    pose.headYaw=swing*.018*amount+Math.sin(time*.43)*.009*(1-amount);
  return pose;
}

export function animateHuman(model: Object3D, time: number, walking: boolean) {
  animateHumanExpression(model,time);
  let state=motionStates.get(model);
  if(!state){
    const bindings:JointBinding[]=[];
    for(const [name,pitch,roll,yaw] of jointSpecs){
      const joint=model.getObjectByName(name);
      if(joint)bindings.push({joint,rest:joint.quaternion.clone(),pitch,roll,yaw,
        clearance:name==='arm_L'?leftClearance:name==='arm_R'?rightClearance:undefined});
    }
    state={time,stride:walking?1:0,idle:humanPose(time,false),walking:humanPose(time,true),bindings};
    motionStates.set(model,state);
  }
  const dt=time-state.time;
  // Preview seeks and resumed/background tabs initialise at the requested pose.
  // Ordinary start/stop frames blend, independent of the rendering frame rate.
  if(dt<0||dt>.5||(time===0&&!walking))state.stride=walking?1:0;
  else {
    const target=walking?1:0;
    state.stride=target+(state.stride-target)*Math.exp(-dt/ .075);
    if(Math.abs(state.stride-target)<.001)state.stride=target;
  }
  state.time=time;
  const idle=writeHumanPose(time,false,state.idle),stride=writeHumanPose(time,true,state.walking),amount=state.stride;
  for(let index=0;index<state.bindings.length;index++){
    const binding=state.bindings[index],pitch=binding.pitch;
    const angle=idle[pitch]+(stride[pitch]-idle[pitch])*amount;
    binding.joint.quaternion.copy(binding.rest).multiply(bend.setFromAxisAngle(bendAxis,angle));
    // A slight arm clearance exposes the shirt's waist and avoids a rigid,
    // straight-down mannequin stance. The existing shoulder heads stay fixed.
    if(binding.clearance)binding.joint.quaternion.multiply(binding.clearance);
    // Optional torso axes retain authored Blender Y lean and Z axial rotation.
    if(binding.roll){const key=binding.roll;binding.joint.quaternion.multiply(
      lean.setFromAxisAngle(leanAxis,idle[key]+(stride[key]-idle[key])*amount));}
    if(binding.yaw){const key=binding.yaw;binding.joint.quaternion.multiply(
      splay.setFromAxisAngle(splayAxis,idle[key]+(stride[key]-idle[key])*amount));}
  }
  return idle.rise+(stride.rise-idle.rise)*amount;
}

const footBindings=new WeakMap<Object3D,{joint:Object3D;local:Vector3}[]>();
const worldFoot=new Vector3();
/** Plant the lowest sole on the actual bank, including during a bent-knee step. */
export function plantHumanFeet(model:Object3D,heightAt:(x:number,z:number)=>number){
  let anchors=footBindings.get(model);
  if(!anchors){
    anchors=[];
    // The authored boot support envelope includes the toe edges that become
    // lowest during a bent-knee step, as well as the eight named sole corners.
    model.traverse(joint=>{if(/^sole_[LR]_/.test(joint.name))anchors!.push({joint,local:new Vector3()});});
    if(!anchors.length)for(const name of ['knee_L','knee_R']){const joint=model.getObjectByName(name);if(joint)for(const z of [.183,-.05])anchors.push({joint,local:new Vector3(0,-.547,z)});}
    footBindings.set(model,anchors);
  }
  if(!anchors.length)return;
  model.updateMatrixWorld(true);
  let clearance=Infinity;
  for(const {joint,local} of anchors){worldFoot.copy(local).applyMatrix4(joint.matrixWorld);clearance=Math.min(clearance,worldFoot.y-heightAt(worldFoot.x,worldFoot.z));}
  if(Number.isFinite(clearance))model.position.y-=clearance;
}

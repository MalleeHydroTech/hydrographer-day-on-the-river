import {Object3D,Quaternion,Vector3} from 'three';
import {animateHuman,plantHumanFeet} from './human-motion';

// 3.5 m/s is a brisk jog. A 2.1 m cycle gives 200 alternating steps/minute.
const STRIDE=2.1,STANCE=.34,REACH=STRIDE*STANCE*.5;
const up=new Vector3(0,1,0),xAxis=new Vector3(1,0,0),rollAxis=new Vector3(0,1,0),yawAxis=new Vector3(0,0,1);
const a=new Vector3(),b=new Vector3(),c=new Vector3(),d=new Vector3(),forward=new Vector3();
const q=new Quaternion(),r=new Quaternion();
type Foot={hip:Object3D;knee:Object3D;hipRest:Quaternion;kneeRest:Quaternion;anchorLocal:Vector3;
  upper:number;lower:number;side:number;anchor:Vector3;start:Vector3;target:Vector3;
  cycle:number;stance:boolean;phase:number;hipIdle:Quaternion;kneeIdle:Quaternion};
type State={feet:Foot[];time:number;x:number;z:number;heading:number;distance:number;blend:number;
  soles:Object3D[];arms:{joint:Object3D;rest:Quaternion;side:number;elbow?:Object3D}[];
  torso:{joint:Object3D;pitch:number;roll:number;yaw:number}[]};
const states=new WeakMap<Object3D,State|null>();
const smooth=(t:number)=>{t=Math.max(0,Math.min(1,t));return t*t*(3-2*t);};

function bind(model:Object3D,time:number):State|null{
  if(['leg_L','leg_R','knee_L','knee_R','arm_L','arm_R'].some(name=>!model.getObjectByName(name)))return null;
  animateHuman(model,0,false);model.updateMatrixWorld(true);
  const soles:Object3D[]=[];model.traverse(o=>{if(/^sole_[LR]_/.test(o.name))soles.push(o);});
  if(!soles.some(o=>o.name.startsWith('sole_L_'))||!soles.some(o=>o.name.startsWith('sole_R_')))return null;
  const feet:Foot[]=[];
  for(const [side,name] of [[-1,'L'],[1,'R']] as const){
    const hip=model.getObjectByName(`leg_${name}`)!,knee=model.getObjectByName(`knee_${name}`)!;
    const anchorLocal=new Vector3();let count=0;
    for(const sole of soles)if(sole.name.startsWith(`sole_${name}_`)){
      sole.getWorldPosition(a);knee.worldToLocal(a);anchorLocal.add(a);count++;
    }
    anchorLocal.multiplyScalar(1/count);
    hip.getWorldPosition(a);knee.getWorldPosition(b);
    const upper=a.distanceTo(b),lower=anchorLocal.length();
    feet.push({hip,knee,hipRest:hip.quaternion.clone(),kneeRest:knee.quaternion.clone(),anchorLocal,
      upper,lower,side,anchor:new Vector3(),start:new Vector3(),target:new Vector3(),
      cycle:-Infinity,stance:false,phase:0,hipIdle:new Quaternion(),kneeIdle:new Quaternion()});
  }
  return {feet,time,x:model.position.x,z:model.position.z,heading:model.rotation.y,distance:0,blend:0,soles,
    arms:['L','R'].map((name,i)=>{const joint=model.getObjectByName(`arm_${name}`)!;
      return {joint,rest:joint.quaternion.clone(),side:i===0?-1:1,elbow:model.getObjectByName(`elbow_${name}`)};}),
    torso:[['spine',.055,.012,.018],['chest',.015,-.009,-.044],['head',-.060,-.003,.018]]
      .flatMap(([name,pitch,roll,yaw])=>{const joint=model.getObjectByName(name as string);
        return joint?[{joint,pitch:pitch as number,roll:roll as number,yaw:yaw as number}]:[];})};
}

/** Solve in world space from the actual rig lengths, retaining its rest bases. */
function solve(foot:Foot,target:Vector3,heading:number,weight:number){
  const {hip,knee}=foot;
  hip.quaternion.copy(foot.hipRest);knee.quaternion.copy(foot.kneeRest);
  hip.updateWorldMatrix(true,true);
  hip.getWorldPosition(a);b.copy(target).sub(a);
  const distance=Math.max(Math.abs(foot.upper-foot.lower)+.002,Math.min(foot.upper+foot.lower-.002,b.length()));
  b.normalize();forward.set(Math.sin(heading),0,Math.cos(heading));
  c.copy(forward).addScaledVector(b,-forward.dot(b)).normalize();
  const along=(foot.upper**2-foot.lower**2+distance**2)/(2*distance);
  const height=Math.sqrt(Math.max(0,foot.upper**2-along**2));
  // Desired thigh direction. Forward bend keeps the knee anatomical.
  c.multiplyScalar(height).addScaledVector(b,along).normalize();
  knee.getWorldPosition(d).sub(a).normalize();
  q.setFromUnitVectors(d,c);hip.getWorldQuaternion(r);q.multiply(r);
  hip.parent!.getWorldQuaternion(r).invert();hip.quaternion.copy(r.multiply(q));
  hip.updateWorldMatrix(true,true);
  knee.getWorldPosition(a);b.copy(target).sub(a).normalize();
  d.copy(foot.anchorLocal).applyMatrix4(knee.matrixWorld).sub(a).normalize();
  q.setFromUnitVectors(d,b);knee.getWorldQuaternion(r);q.multiply(r);
  knee.parent!.getWorldQuaternion(r).invert();knee.quaternion.copy(r.multiply(q));
  hip.quaternion.slerp(foot.hipIdle,1-weight);knee.quaternion.slerp(foot.kneeIdle,1-weight);
}

/** Player only. World position has already advanced through collision handling. */
export function animateHumanLocomotion(model:Object3D,time:number,moving:boolean,heightAt:(x:number,z:number)=>number){
  let state=states.get(model);if(state===undefined){state=bind(model,time);states.set(model,state);}
  if(!state){model.position.y+=animateHuman(model,time,moving);plantHumanFeet(model,heightAt);model.updateMatrixWorld(true);return;}
  const dt=Math.max(0,time-state.time),dx=model.position.x-state.x,dz=model.position.z-state.z;
  const travelled=Math.hypot(dx,dz),turn=Math.abs(Math.atan2(Math.sin(model.rotation.y-state.heading),Math.cos(model.rotation.y-state.heading)));
  const reset=time<state.time||dt>.25||travelled>.6||turn>Math.PI*.35;
  if(reset){state.distance=0;state.blend=0;for(const foot of state.feet)foot.cycle=-Infinity;}
  else state.distance+=travelled;
  const active=moving&&travelled>1e-6&&dt>0;
  state.blend+=(Number(active)-state.blend)*(1-Math.exp(-dt/(active?.085:.12)));
  if(state.blend<.001)state.blend=0;if(state.blend>.999)state.blend=1;
  state.time=time;state.x=model.position.x;state.z=model.position.z;state.heading=model.rotation.y;
  animateHuman(model,time,false);
  if(state.blend===0){plantHumanFeet(model,heightAt);model.updateMatrixWorld(true);return;}
  model.position.y-=.105*state.blend;
  model.updateMatrixWorld(true);
  const phase=state.distance/STRIDE;
  for(const foot of state.feet){
    foot.hipIdle.copy(foot.hip.quaternion);foot.kneeIdle.copy(foot.knee.quaternion);
    const offset=foot.side<0?0:.5,cycle=Math.floor(phase+offset),fraction=phase+offset-cycle;
    const stance=fraction<STANCE;
    foot.phase=fraction;
    if(cycle!==foot.cycle){
      // New contact lies ahead of the moving pelvis. Anchors stay world-fixed
      // throughout stance, including partial movement along an obstruction.
      a.set(foot.side*.11,0,REACH).applyAxisAngle(up,model.rotation.y).add(model.position);
      foot.anchor.set(a.x,heightAt(a.x,a.z)+.075,a.z);foot.cycle=cycle;
    }
    if(stance)foot.target.copy(foot.anchor);
    else{
      if(foot.stance||foot.start.lengthSq()===0)foot.start.copy(foot.anchor);
      const progress=(fraction-STANCE)/(1-STANCE),u=smooth(progress);
      a.set(foot.side*.11,0,REACH).applyAxisAngle(up,model.rotation.y).add(model.position);
      foot.target.copy(foot.start).lerp(a,u);
      foot.target.y=heightAt(foot.target.x,foot.target.z)+.075+Math.sin(Math.PI*progress)*.16;
    }
    foot.stance=stance;
    solve(foot,foot.target,model.rotation.y,state.blend);
  }
  // Shoulders oppose the leading foot. Flexed elbows and a modest forward
  // torso inclination distinguish the retained brisk pace from a stiff walk.
  const cycleAngle=phase*Math.PI*2,swing=Math.cos(cycleAngle),transfer=Math.sin(cycleAngle);
  for(const part of state.torso){
    part.joint.quaternion.multiply(q.setFromAxisAngle(xAxis,part.pitch*state.blend));
    part.joint.quaternion.multiply(q.setFromAxisAngle(rollAxis,part.roll*transfer*state.blend));
    part.joint.quaternion.multiply(q.setFromAxisAngle(yawAxis,part.yaw*swing*state.blend));
  }
  for(const arm of state.arms){
    q.setFromAxisAngle(xAxis,-swing*.32*arm.side*state.blend);
    arm.joint.quaternion.copy(arm.rest).multiply(q);
    arm.elbow?.quaternion.multiply(q.setFromAxisAngle(xAxis,(-.70+.07*swing*arm.side)*state.blend));
  }
  model.updateMatrixWorld(true);
  // Prevent penetration, but retain the short flight phase of the brisk gait.
  let clearance=Infinity;
  for(const sole of state.soles){sole.getWorldPosition(a);clearance=Math.min(clearance,a.y-heightAt(a.x,a.z));}
  if(clearance<0)model.position.y-=clearance;
  model.updateMatrixWorld(true);
}

/** Read-only inspection for motion tests and development trajectory reviews. */
export function inspectHumanLocomotion(model:Object3D){
  const state=states.get(model);if(!state)return null;
  return {distance:state.distance,blend:state.blend,feet:state.feet.map(foot=>({
    side:foot.side,stance:foot.stance,phase:foot.phase,anchor:foot.anchor.clone(),
    point:foot.anchorLocal.clone().applyMatrix4(foot.knee.matrixWorld),
  }))};
}

/** Deterministic development poses using the actual controller, not sine previews. */
export function poseHumanLocomotionReview(model:Object3D,elapsed:number,origin:{x:number;z:number},
  heightAt:(x:number,z:number)=>number,mode:'straight'|'turn-stop'='straight'){
  states.delete(model);animateHuman(model,0,false);
  const end=Math.max(0,Math.min(8,Number.isFinite(elapsed)?elapsed:0));
  for(let frame=0;frame<=Math.ceil(end*60);frame++){
    stepHumanLocomotionReview(model,Math.min(end,frame/60),origin,heightAt,mode);
  }
  return inspectHumanLocomotion(model);
}

/** Incremental counterpart for the live development review. Resets on loop-back. */
export function stepHumanLocomotionReview(model:Object3D,time:number,origin:{x:number;z:number},
  heightAt:(x:number,z:number)=>number,mode:'straight'|'turn-stop'='straight'){
  const omega=Math.PI/2;let x=0,z=3.5*time,heading=0,moving=time>0;
  if(mode==='turn-stop'&&time>1){
    const turn=Math.min(time-1,1)*omega;
    x=3.5/omega*(1-Math.cos(turn));z=3.5+3.5/omega*Math.sin(turn);heading=turn;
    if(time>2)x+=Math.min(time-2,1)*3.5;
    moving=time<3;
  }
  model.position.set(origin.x+x,heightAt(origin.x+x,origin.z+z),origin.z+z);model.rotation.y=heading;
  animateHumanLocomotion(model,time,moving,heightAt);
}

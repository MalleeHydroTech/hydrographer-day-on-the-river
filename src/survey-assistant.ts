import * as T from 'three';
import {prepareHuman} from './human-rig';
import {animateHuman,plantHumanFeet} from './human-motion';

type Ground=(x:number,z:number)=>number;
type Hand={shoulder:T.Object3D;elbow:T.Object3D;mesh:T.SkinnedMesh;vertex:number;local:T.Vector3;target:T.Vector3;marker:T.Object3D};
export interface SurveyAssistantDiagnostics {
  gripErrorsM:readonly number[];
  soleClearancesM:readonly number[];
  bootContactClearancesM:readonly number[];
  heightM:number;
  visible:boolean;
}

/** Reuse the exported skin. Its relaxed fingers have no independent bones;
 * the pose is a stabilising palm hold, not a finger-closing animation. */
export function createSurveyAssistant(source:T.Object3D){
  const group=prepareHuman(source);group.name='Survey staff assistant';group.visible=false;
  const hands:Hand[]=[],skins:T.SkinnedMesh[]=[];
  group.traverse(object=>{if(object instanceof T.SkinnedMesh)skins.push(object);});
  group.updateMatrixWorld(true);
  for(const side of ['L','R']){
    const shoulder=group.getObjectByName(`arm_${side}`)!,elbow=group.getObjectByName(`elbow_${side}`)!;
    // Bone-local axes retain Blender's Z-up basis inside the exported body.
    const inverse=elbow.matrixWorld.clone().invert(),preferred=new T.Vector3(0,-.043,-.267);
    let best:{mesh:T.SkinnedMesh;vertex:number;local:T.Vector3}|null=null,distance=Infinity;
    for(const mesh of skins){
      const bone=mesh.skeleton.bones.indexOf(elbow as T.Bone);
      const position=mesh.geometry.attributes.position,indices=mesh.geometry.attributes.skinIndex,weights=mesh.geometry.attributes.skinWeight;
      for(let index=0;index<position.count;index++){
        let weight=0;for(let component=0;component<4;component++)if(indices.getComponent(index,component)===bone)weight+=weights.getComponent(index,component);
        if(weight<.999)continue;
        const local=new T.Vector3().fromBufferAttribute(position,index).applyMatrix4(mesh.matrixWorld).applyMatrix4(inverse);
        if(local.z<-.285||local.z>-.25||Math.abs(local.x)>.033)continue;
        const delta=local.distanceToSquared(preferred);
        if(delta<distance){distance=delta;best={mesh,vertex:index,local};}
      }
    }
    if(!best)throw new Error(`The exported ${side} hand has no rigid palm contact vertex.`);
    const marker=new T.Object3D();marker.name=`survey-palm-${side}`;marker.position.copy(best.local);elbow.add(marker);
    hands.push({shoulder,elbow,...best,target:new T.Vector3(),marker});
  }
  const soles:T.Object3D[]=[];group.traverse(object=>{if(/^sole_[LR]_/.test(object.name))soles.push(object);});
  const world=new T.Vector3(),base=new T.Vector3(),front=new T.Vector3(),offset=new T.Vector3();
  const parentQ=new T.Quaternion(),desiredQ=new T.Quaternion(),direction=new T.Vector3(),shoulderWorld=new T.Vector3(),elbowWorld=new T.Vector3();
  const upper=new T.Vector3(),normal=new T.Vector3(),bendPoint=new T.Vector3(),hint=new T.Vector3();
  let disposed=false,lastGround:Ground=()=>0;
  const palmErrors=()=>hands.map(hand=>{hand.mesh.skeleton.update();hand.mesh.getVertexPosition(hand.vertex,world);world.applyMatrix4(hand.mesh.matrixWorld);return world.distanceTo(hand.target);});
  const clearance=()=>soles.map(sole=>{sole.getWorldPosition(world);return world.y-lastGround(world.x,world.z);});
  const bootClearance=(gaps:number[])=>['L','R'].map(side=>Math.min(...gaps.filter((_gap,index)=>soles[index].name.startsWith(`sole_${side}_`))));
  const solveHand=(hand:Hand,side:number)=>{
    hand.shoulder.getWorldPosition(shoulderWorld);
    direction.copy(hand.target).sub(shoulderWorld);const distance=direction.length();direction.normalize();
    const upperLength=hand.elbow.position.length(),lowerLength=hand.local.length();
    const reach=Math.min(upperLength+lowerLength-.00001,Math.max(Math.abs(upperLength-lowerLength)+.00001,distance));
    const along=(upperLength*upperLength-lowerLength*lowerLength+reach*reach)/(2*reach);
    const bend=Math.sqrt(Math.max(0,upperLength*upperLength-along*along));
    hint.set(side,-.7,0).applyQuaternion(group.quaternion);
    normal.copy(hint).addScaledVector(direction,-hint.dot(direction)).normalize();
    bendPoint.copy(shoulderWorld).addScaledVector(direction,along).addScaledVector(normal,bend);
    upper.copy(bendPoint).sub(shoulderWorld);
    hand.shoulder.parent!.getWorldQuaternion(parentQ).invert();upper.applyQuaternion(parentQ).normalize();
    hand.shoulder.quaternion.setFromUnitVectors(offset.copy(hand.elbow.position).normalize(),upper);
    group.updateMatrixWorld(true);hand.elbow.getWorldPosition(elbowWorld);
    direction.copy(hand.target).sub(elbowWorld).normalize();
    desiredQ.setFromUnitVectors(offset.copy(hand.local).normalize(),direction);
    hand.elbow.parent!.getWorldQuaternion(parentQ).invert();hand.elbow.quaternion.copy(parentQ.multiply(desiredQ));
    group.updateMatrixWorld(true);
  };
  const setStaff=(staff:T.Object3D|null,ground:Ground)=>{
    if(disposed)return;
    if(!staff){group.visible=false;return;}
    lastGround=ground;staff.updateWorldMatrix(true,false);staff.getWorldPosition(base);
    staff.getWorldQuaternion(parentQ);front.set(0,0,1).applyQuaternion(parentQ);front.y=0;front.normalize();
    const yaw=Math.atan2(front.x,front.z);
    const axis=new T.Vector3(0,1,0).transformDirection(staff.matrixWorld);
    const axisPoint=new T.Vector3();
    let score=Infinity,bestAngle=Math.PI;
    const stance=(angle:number)=>{
      offset.set(Math.sin(angle)*.34,0,Math.cos(angle)*.34).applyAxisAngle(T.Object3D.DEFAULT_UP,yaw);
      group.position.copy(base).add(offset);group.position.y=ground(group.position.x,group.position.z);
      // Follow the leaned shaft at hand height, while independently sampling
      // the bank beneath the boots. The surveyed foot remains untouched.
      for(let iteration=0;iteration<3;iteration++){
        axisPoint.set(0,(group.position.y+1.23-base.y)/axis.y,0).applyMatrix4(staff.matrixWorld);
        group.position.x=axisPoint.x+offset.x;group.position.z=axisPoint.z+offset.z;
        group.position.y=ground(group.position.x,group.position.z);
      }
      group.rotation.y=Math.atan2(-offset.x,-offset.z);animateHuman(group,0,false);plantHumanFeet(group,ground);
      const gaps=bootClearance(clearance());return gaps[0]-gaps[1];
    };
    // Stay behind the face. Select the least uneven reachable stance, rather
    // than moving the staff or floating its assistant on the mark elevation.
    const sideLimit=Math.PI/2-.015,step=sideLimit/10;
    let previousAngle=Math.PI-sideLimit,previousGap=stance(previousAngle);
    for(let sample=0;sample<=20;sample++){
      const angle=Math.PI-sideLimit+sample*step,gap=stance(angle),variation=Math.abs(gap);
      if(variation<score){score=variation;bestAngle=angle;}
      if(sample>0&&gap*previousGap<0){
        let low=previousAngle,high=angle,lowGap=previousGap;
        for(let iteration=0;iteration<16;iteration++){
          const middle=(low+high)/2,middleGap=stance(middle);
          if(Math.abs(middleGap)<score){score=Math.abs(middleGap);bestAngle=middle;}
          if(middleGap*lowGap>0){low=middle;lowGap=middleGap;}else high=middle;
        }
      }
      previousAngle=angle;previousGap=gap;
    }
    stance(bestAngle);group.updateMatrixWorld(true);
    // The actual rigid palm vertices, not an invented wrist endpoint, meet
    // the back corners. Grip height follows the grounded assistant's reach.
    for(const [index,hand] of hands.entries()){
      const height=(group.position.y+1.23+(index===0?.025:-.025)-base.y)/axis.y;
      hand.target.set(index===0?-.035:.035,height,-.012).applyMatrix4(staff.matrixWorld);
      solveHand(hand,index===0?-1:1);
    }
    group.visible=true;
    const errors=palmErrors();
    group.userData.gripErrorsM=errors;group.userData.stanceClearancesM=clearance();
    // An unreachable pose is reported, not silently presented as a grip.
    group.userData.gripReachValid=errors.every(error=>error<.025);
  };
  return {group,setStaff,diagnostics:():SurveyAssistantDiagnostics=>({gripErrorsM:palmErrors(),soleClearancesM:clearance(),bootContactClearancesM:bootClearance(clearance()),
    heightM:new T.Box3().setFromObject(group,true).getSize(new T.Vector3()).y,visible:group.visible}),
    dispose:()=>{if(disposed)return;disposed=true;group.visible=false;group.removeFromParent();for(const hand of hands)hand.marker.removeFromParent();
      // SkeletonUtils gives each instance its own bone texture. Geometry,
      // materials and their embedded images still belong to the loaded asset.
      for(const skeleton of new Set(skins.map(mesh=>mesh.skeleton)))skeleton.dispose();},
  };
}

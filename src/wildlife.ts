import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { terrainHeight, walkable, findPath, westBank, eastBank, visibilityAt } from './site';
import { random } from './scenery';
import { fishPosition, initialFishMotion, stepFishMotion, type FishMotion, type FishStimulus } from './fish-movement';
import { redGumSnagSite } from './river-snag-site';
import { fallenTimberBarkMaterial } from './fallen-timber';

type GroundAnimal = { object:T.Object3D; start:T.Vector3; route:{x:number;z:number}[]; phase:number; nextMove:number; kind:'roo'|'snake'; escaped:boolean; alertElapsed:number; head:T.Object3D|null; headRestY:number; joints:{object:T.Object3D;base:number;restY:number;name:string}[] };
type Bird = { object:T.Object3D; start:T.Vector3; from:T.Vector3; to:T.Vector3; perch:number; progress:number; flying:boolean; nextMove:number; wings:T.Object3D[] };
type Fish = { object:T.Object3D; homeZ:number; homeFraction:number; motion:FishMotion; phase:number; tail?:T.Object3D; fins:T.Object3D[] };
type DropBear = { object:T.Group; start:T.Vector3; groundY:number; phase:'perched'|'falling'|'landed'|'returning'|'cooldown'; elapsed:number; head:T.Object3D; arms:T.Object3D[] };

const SNAKE_Z=-15;
const DROP_BEAR_Z=42;

/** Fictional bush encounter. A small koala-like silhouette and its perch are original game geometry. */
function createDropBear(scene:T.Scene, treeKit:T.Object3D):DropBear {
  const x=eastBank(DROP_BEAR_Z)+12.5,z=DROP_BEAR_Z,groundY=terrainHeight(x,z);
  const bark=fallenTimberBarkMaterial(treeKit);
  const perch=new T.Mesh(roostGeometry(3.2,9),bark);
  perch.name='Drop bear perch';perch.position.set(x,groundY,z);perch.castShadow=true;perch.receiveShadow=true;scene.add(perch);
  const fur=new T.MeshStandardMaterial({name:'fictional_drop_bear_fur',color:'#73766b',roughness:.98});
  const pale=new T.MeshStandardMaterial({name:'fictional_drop_bear_chest',color:'#c5bea8',roughness:1});
  const dark=new T.MeshStandardMaterial({name:'fictional_drop_bear_nose',color:'#282b29',roughness:.8});
  const object=new T.Group();object.name='drop_bear';
  const part=(name:string,geometry:T.BufferGeometry,material:T.Material,position:[number,number,number],parent:T.Object3D=object)=>{
    const mesh=new T.Mesh(geometry,material);mesh.name=name;mesh.position.set(...position);mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh);return mesh;
  };
  part('body',new T.SphereGeometry(.29,16,12),fur,[0,.25,0]).scale.set(.9,1.15,.7);
  part('chest',new T.SphereGeometry(.23,14,10),pale,[0,.23,.14]).scale.set(.9,1,.35);
  const head=new T.Group();head.name='drop_bear_head';head.position.set(0,.57,.07);object.add(head);
  part('head',new T.SphereGeometry(.23,16,12),fur,[0,0,0],head);
  part('muzzle',new T.SphereGeometry(.12,12,8),pale,[0,-.09,.17],head).scale.set(1,.75,.6);
  part('nose',new T.SphereGeometry(.075,12,8),dark,[0,-.04,.23],head).scale.set(.8,1,.6);
  for(const side of [-1,1]) {
    part(`ear_${side}`,new T.SphereGeometry(.14,12,10),fur,[side*.22,.16,-.01],head).scale.set(.8,1.15,.5);
    part(`ear_inner_${side}`,new T.SphereGeometry(.09,10,8),pale,[side*.22,.16,.062],head).scale.set(.8,1.05,.25);
    part(`eye_${side}`,new T.SphereGeometry(.024,8,6),dark,[side*.085,.015,.196],head);
  }
  const arms:T.Object3D[]=[];
  for(const side of [-1,1]) {
    const arm=new T.Group();arm.name=`drop_bear_arm_${side}`;arm.position.set(side*.25,.35,.01);object.add(arm);
    part('paw',new T.SphereGeometry(.09,10,8),fur,[side*.06,-.19,.08],arm).scale.set(1,1.8,.85);
    arms.push(arm);
    part('foot',new T.SphereGeometry(.095,10,8),dark,[side*.16,.03,.13]).scale.set(1,.55,1.25);
  }
  object.position.set(x,groundY+2.47,z);object.rotation.y=-.55;scene.add(object);
  return {object,start:object.position.clone(),groundY,phase:'perched',elapsed:0,head,arms};
}

/** A short, bark-clad shaft with a warped outline. All parts share one UV and vertex-colour layout. */
function snagShaft(length:number,bottom:number,top:number,sides:number,rings:number,phase:number,bend=.012) {
  const geometry=new T.CylinderGeometry(top,bottom,length,sides,rings);
  const position=geometry.getAttribute('position') as T.BufferAttribute;
  const uv=geometry.getAttribute('uv') as T.BufferAttribute;
  const colours=new Float32Array(position.count*3);
  for(let i=0;i<position.count;i++) {
    const x=position.getX(i),y=position.getY(i),z=position.getZ(i),t=y/length+.5,angle=Math.atan2(z,x);
    const rough=1+.065*Math.sin(angle*3+phase+t*3)+.035*Math.cos(angle*5-phase*1.3-t*5);
    // The trunk bends between fixed endpoints; the perch remains at its original centre.
    const sway=bend*Math.sin(Math.PI*t);
    position.setXYZ(i,x*rough+sway*Math.cos(phase),y,z*rough+sway*Math.sin(phase));
    uv.setY(i,t*length*1.25);
    const scar=Math.max(0,Math.sin(angle*2.2+t*9+phase))*.09;
    const tone=.85+.08*Math.sin(angle*4-phase+t*4)+scar;
    colours[i*3]=Math.min(1,tone);
    colours[i*3+1]=Math.min(1,tone*.97);
    colours[i*3+2]=Math.min(1,tone*.91);
  }
  geometry.setAttribute('color',new T.BufferAttribute(colours,3));
  geometry.computeVertexNormals();
  return geometry;
}

/** Bare river-gum fork with the top of the main shaft held at (0, height, 0). */
function roostGeometry(height:number,variant:number) {
  const phase=variant*1.73+.31,parts:T.BufferGeometry[]=[];
  const trunk=snagShaft(height,.14,.048,8,3,phase,.039);
  trunk.translate(0,height/2,0);parts.push(trunk);
  const fork=(start:T.Vector3,end:T.Vector3,bottom:number,top:number,phaseOffset:number)=>{
    const direction=end.clone().sub(start),limb=snagShaft(direction.length(),bottom,top,6,2,phase+phaseOffset);
    limb.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),direction.normalize()));
    limb.translate((start.x+end.x)/2,(start.y+end.y)/2,(start.z+end.z)/2);
    parts.push(limb);
  };
  const angle=phase*1.4,reach=.37+.055*Math.sin(phase);
  fork(new T.Vector3(0,height*.60,0),new T.Vector3(Math.cos(angle)*reach,height*.88,Math.sin(angle)*reach),.061,.014,.7);
  fork(new T.Vector3(0,height*.72,0),new T.Vector3(-Math.cos(angle+.38)*reach*.75,height*.82,-Math.sin(angle+.38)*reach*.75),.046,.012,2.1);
  const merged=mergeGeometries(parts);
  for(const part of parts)part.dispose();
  if(!merged)throw new Error('Kookaburra roost geometry could not be joined.');
  return merged;
}

/** Original Blender models. Animals move between places, with no orbit around the player. */
export class NativeWildlife {
  private ground:GroundAnimal[]=[];
  private birds:Bird[]=[];
  private fish:Fish[]=[];
  private dropBear:DropBear;
  private fishStimulus:FishStimulus|null=null;
  private roosts:T.Vector3[]=[];
  private rand=random(3509);
  private contactPoint=new T.Vector3();
  private snakeCue:T.Mesh<T.RingGeometry,T.MeshBasicMaterial>;
  private wildlifeVisible=true;

  constructor(scene:T.Scene, private kit:T.Object3D, private baseKit:T.Object3D, treeKit:T.Object3D) {
    const roostParts:T.BufferGeometry[]=[];
    for(const [index,[x,z]] of [[-11,1],[-5,-7],[-19,-17],[13,3],[18,22],[-18,24]].entries()) {
      const y=terrainHeight(x,z),h=1.45+this.rand()*.75;
      const roost=roostGeometry(h,index);roost.translate(x,y,z);roostParts.push(roost);
      this.roosts.push(new T.Vector3(x,y+h,z));
    }
    const roostGeometryJoined=mergeGeometries(roostParts);
    for(const part of roostParts)part.dispose();
    if(!roostGeometryJoined)throw new Error('Kookaburra roosts could not be joined.');
    const bark=fallenTimberBarkMaterial(treeKit);bark.name='Weathered river-gum roost bark';
    const roostMesh=new T.Mesh(roostGeometryJoined,bark);
    roostMesh.name='Kookaburra roosts';roostMesh.castShadow=true;roostMesh.receiveShadow=true;scene.add(roostMesh);
    for(let i=0;i<3;i++) {
      const o=this.clone('kookaburra');o.position.copy(this.roosts[i]);o.rotation.y=this.rand()*Math.PI*2;scene.add(o);
      this.birds.push({object:o,start:o.position.clone(),from:o.position.clone(),to:o.position.clone(),perch:i,progress:0,flying:false,nextMove:18+i*17,wings:['wing_L','wing_R'].map(n=>o.getObjectByName(n)!)});
    }
    for(let i=0;i<5;i++) {
      const o=this.clone('kangaroo'),x=-21+this.rand()*11,z=-21+this.rand()*40;
      o.position.set(x,terrainHeight(x,z),z);o.scale.setScalar(.76+this.rand()*.23);o.rotation.y=this.rand()*6.28;scene.add(o);
      this.ground.push(this.groundAnimal(o,'roo',i*3));
    }
    const snakeX=westBank(SNAKE_Z)-3;
    const snake=this.clone('snake');snake.position.set(snakeX,terrainHeight(snakeX,SNAKE_Z),SNAKE_Z);snake.rotation.y=-Math.PI/2;scene.add(snake);
    const snakeAnimal=this.groundAnimal(snake,'snake',2);
    this.ground.push(snakeAnimal);
    this.conformSnakeToTerrain(snakeAnimal);
    const snakeCueGeometry=new T.RingGeometry(.55,.72,32);
    snakeCueGeometry.rotateX(-Math.PI/2);
    const snakeCue=new T.Mesh(
      snakeCueGeometry,
      new T.MeshBasicMaterial({color:'#e4ce95',transparent:true,opacity:.25,depthWrite:false,depthTest:true,side:T.DoubleSide,toneMapped:false})
    );
    snakeCue.name='Snake awareness ring';snakeCue.visible=false;snakeCue.frustumCulled=false;
    scene.add(snakeCue);this.snakeCue=snakeCue;
    this.dropBear=createDropBear(scene,treeKit);
    const refuge=redGumSnagSite().refuge;
    for(let i=0;i<8;i++) {
      const o=this.clone('murray_cod'),z=i===7?1.5:-35+i*5.1,fraction=i===7?.27:(i%4-1.5)*.19;
      o.scale.setScalar(.65+this.rand()*.3);scene.add(o);
      const motion=initialFishMotion(z,fraction,4+this.rand()*18,i===7?refuge:undefined),point=fishPosition(motion);
      o.position.set(point.x,.456-.27,point.z);
      this.fish.push({object:o,homeZ:z,homeFraction:fraction,motion,phase:this.rand()*6.28,
        tail:o.getObjectByName('cod_tail'),fins:['cod_pectoral_L','cod_pectoral_R'].map(n=>o.getObjectByName(n)).filter((part):part is T.Object3D=>!!part)});
    }
  }

  private clone(name:string) {
    const source=this.kit.getObjectByName(name)??this.baseKit.getObjectByName(name);
    if(!source)throw new Error(`Wildlife asset ${name} is missing.`);
    const object=source.clone(true);
    object.traverse(o=>{if(o instanceof T.Mesh){o.castShadow=true;o.receiveShadow=true;}});
    return object;
  }

  private groundAnimal(object:T.Object3D,kind:'roo'|'snake',phase:number):GroundAnimal {
    const joints:GroundAnimal['joints']=[];
    object.traverse(o=>{if((kind==='snake'&&/^snake_segment_\d{2}$/.test(o.name))||(kind==='roo'&&/^(hip_|ankle_|arm_|tail_)/.test(o.name)))joints.push({object:o,base:kind==='snake'?o.rotation.y:o.rotation.x,restY:o.position.y,name:o.name});});
    const head=kind==='snake'?object.getObjectByName('snake_head')??null:null;
    return {object,start:object.position.clone(),route:[],phase,nextMove:7+phase*3,kind,escaped:false,alertElapsed:0,head,headRestY:head?.position.y??0,joints};
  }

  /** The Blender snake has nested 57 mm body joints. Keeping only its head on
   * the terrain buries the belly and tail in a sloping bank. Seat each joint
   * against the ground after its yaw animation, with a small scale clearance. */
  private conformSnakeToTerrain(animal:GroundAnimal) {
    animal.object.updateMatrixWorld(true);
    for(const joint of animal.joints){
      if(!joint.name.startsWith('snake_segment_'))continue;
      joint.object.getWorldPosition(this.contactPoint);
      const index=Number(joint.name.slice(-2));
      const taper=Math.max(.035,1-Math.max(0,index-8)/13.5);
      const radius=.029*taper*Math.min(1,.78+index*.075);
      const target=terrainHeight(this.contactPoint.x,this.contactPoint.z)+Math.max(.012,radius*.8+.009);
      joint.object.position.y+=target-this.contactPoint.y;
      joint.object.updateMatrixWorld(true);
    }
  }

  update(dt:number,t:number,player:T.Vector3,reduced:boolean,stage:number,access:boolean) {
    if(this.fishStimulus&&t>this.fishStimulus.until)this.fishStimulus=null;
    for(const bird of this.birds) {
      const p=bird.object.position,near=Math.hypot(p.x-player.x,p.z-player.z)<5.2;
      if(!bird.flying&&(near||(!reduced&&t>bird.nextMove))) {
        const candidates=this.roosts.map((point,index)=>({point,index})).filter(r=>r.index!==bird.perch&&r.point.distanceTo(p)>14);
        candidates.sort((a,b)=>b.point.distanceTo(player)-a.point.distanceTo(player));
        const next=candidates[Math.floor(this.rand()*Math.min(3,candidates.length))];
        if(next){bird.from.copy(p);bird.to.copy(next.point);bird.perch=next.index;bird.progress=0;bird.flying=true;}
      }
      if(bird.flying) {
        bird.progress=Math.min(1,bird.progress+dt*7/bird.from.distanceTo(bird.to));
        p.lerpVectors(bird.from,bird.to,bird.progress);p.y+=Math.sin(bird.progress*Math.PI)*4.4;
        const delta=bird.to.clone().sub(bird.from);bird.object.rotation.y=Math.atan2(delta.x,delta.z);
        bird.object.rotation.x=Math.cos(bird.progress*Math.PI)*-.16;
        if(bird.progress===1){bird.flying=false;bird.nextMove=t+30+this.rand()*35;bird.object.rotation.x=0;}
      }
      bird.wings.forEach((wing,index)=>{wing.rotation.z=(bird.flying?(reduced?0:Math.sin(t*22)*.78+.12):1.2)*(index===0?-1:1);});
      const head=bird.object.getObjectByName('kookaburra_head');if(head)head.rotation.y=reduced||bird.flying?0:Math.sin(t*.7+bird.perch)*.15;
    }
    for(const animal of this.ground) {
      const p=animal.object.position,d=Math.hypot(p.x-player.x,p.z-player.z),startled=d<(animal.kind==='snake'?2.8:4.8);
      if(animal.kind==='snake') {
        // The brief raised-head pause makes the encounter readable before one
        // escape towards the trees. Stepping back remains safe.
        if(!animal.escaped&&(startled||animal.alertElapsed>0)){
          animal.alertElapsed=Math.min(.6,animal.alertElapsed+dt);
          if(animal.alertElapsed>=.6){
            // Offset along the bank away from the observer, so waiting does not
            // place the player directly in the escape path.
            const target={x:westBank(p.z)-9.4,z:p.z+(player.z<=p.z?5.5:-5.5)};
            animal.route=walkable(target.x,target.z,access)?findPath(p,target,access):[];
            animal.escaped=animal.route.length>0;
          }
        }
        if(animal.head)animal.head.position.y=animal.headRestY+(reduced||animal.escaped?0:Math.sin(animal.alertElapsed/.6*Math.PI/2)*.05);
      }else if(!animal.route.length&&(startled||(!reduced&&t>animal.nextMove))) {
        const away=startled?Math.atan2(p.x-player.x,p.z-player.z):this.rand()*Math.PI*2;
        const length=startled?8:3.5;
        for(let attempt=0;attempt<5;attempt++) {
          const a=away+(attempt===0?0:(this.rand()-.5)*2.2),x=p.x+Math.sin(a)*length,z=p.z+Math.cos(a)*length;
          if(walkable(x,z,access)){animal.route=findPath(p,{x,z},access);if(animal.route.length)break;}
        }
        animal.nextMove=t+12+this.rand()*16;
      }
      let moving=false;
      const next=animal.route[0];
      if(next){const dx=next.x-p.x,dz=next.z-p.z,dist=Math.hypot(dx,dz),step=dt*(animal.kind==='roo'?3.8:1.35);
        if(dist<step+.04)animal.route.shift();
        else if(walkable(p.x+dx/dist*step,p.z+dz/dist*step,access)){
          p.x+=dx/dist*step;p.z+=dz/dist*step;animal.object.rotation.y=Math.atan2(dx,dz);moving=true;
        }else animal.route=[];
      }
      const cycle=t*10+animal.phase,hop=moving&&!reduced&&animal.kind==='roo'?Math.max(0,Math.sin(cycle))*.46:0;
      p.y=terrainHeight(p.x,p.z)+hop;
      for(const joint of animal.joints){
        if(animal.kind==='snake'){
          const index=Number(joint.name.slice(-2));joint.object.rotation.y=joint.base+(reduced?0:Math.sin(index*.65-t*(moving?5:1.2))*(moving?.12:.025));
        }else{
          const active=moving&&!reduced?Math.sin(cycle):0;
          const weight=joint.name.startsWith('hip')?.38:joint.name.startsWith('ankle')?-.48:joint.name.startsWith('tail')?-.09:.15;
          joint.object.rotation.x=joint.base+active*weight;
        }
      }
      if(animal.kind==='snake')this.conformSnakeToTerrain(animal);
    }
    this.updateSnakeCue(player,t,reduced);
    for(const fish of this.fish) {
      stepFishMotion(fish.motion,dt,t,player,this.fishStimulus,reduced,this.rand);
      const {x,z}=fishPosition(fish.motion),bed=terrainHeight(x,z);
      fish.object.position.set(x,Math.max(bed+.08,stage-.27),z);
      fish.object.rotation.y=fish.motion.heading;
      if(fish.tail)fish.tail.rotation.y=reduced?0:Math.sin(t*(fish.motion.speed>.7?11:4)+fish.phase)*(.12+Math.min(.21,fish.motion.speed*.1));
      fish.fins.forEach((fin,i)=>fin.rotation.z=reduced?0:Math.sin(t*2.8+fish.phase)*.10*(i?-1:1));
    }
    this.updateDropBear(dt,t,player,reduced);
  }

  private updateSnakeCue(player:T.Vector3,t:number,reduced:boolean) {
    const snake=this.ground.find(animal=>animal.kind==='snake');
    if(!snake)return;
    const p=snake.object.position,cue=this.snakeCue;
    const ground=terrainHeight(p.x,p.z);
    cue.position.set(p.x,ground,p.z);
    const distance=Math.hypot(player.x-p.x,player.z-p.z);
    // Keep the normal sight calculation, including forest cover. Six metres is
    // only a local discovery range, not an override of the sight rules.
    const sight=visibilityAt(player,p);
    const near=Math.max(0,Math.min(1,(6-distance)/2));
    cue.visible=this.wildlifeVisible&&snake.object.visible&&near>0&&sight>.02;
    if(!cue.visible)return;
    // The bank slopes sharply here. Follow its surface instead of leaving half
    // the thin ring buried in sand or floating above the riverbank.
    const vertices=cue.geometry.getAttribute('position') as T.BufferAttribute;
    for(let i=0;i<vertices.count;i++){
      const x=vertices.getX(i),z=vertices.getZ(i);
      vertices.setY(i,terrainHeight(p.x+x,p.z+z)-ground+.065);
    }
    vertices.needsUpdate=true;
    const pulse=reduced?.5:.5+.5*Math.sin(t*1.65+1.3);
    cue.scale.setScalar(reduced?1:.94+pulse*.1);
    cue.material.opacity=(reduced?.28:.20+pulse*.13)*near*sight;
  }

  private updateDropBear(dt:number,t:number,player:T.Vector3,reduced:boolean){
    const encounter=this.dropBear,position=encounter.object.position;
    const distance=Math.hypot(player.x-encounter.start.x,player.z-encounter.start.z);
    encounter.elapsed+=dt;
    if(encounter.phase==='perched'&&distance<1.8){encounter.phase='falling';encounter.elapsed=0;}
    if(encounter.phase==='falling'){
      const progress=Math.min(1,encounter.elapsed/.8),fall=progress*progress*(3-2*progress);
      position.y=encounter.start.y-fall*(encounter.start.y-encounter.groundY);
      encounter.object.rotation.z=(reduced?0:Math.sin(progress*Math.PI*2)*.22)*(1-progress);
      if(progress===1){encounter.phase='landed';encounter.elapsed=0;}
    }else if(encounter.phase==='landed'&&encounter.elapsed>1.1){encounter.phase='returning';encounter.elapsed=0;}
    else if(encounter.phase==='returning'){
      const progress=Math.min(1,encounter.elapsed/1.3);
      position.y=encounter.groundY+(encounter.start.y-encounter.groundY)*progress;
      if(progress===1){encounter.phase='cooldown';encounter.elapsed=0;}
    }else if(encounter.phase==='cooldown'&&encounter.elapsed>8){encounter.phase='perched';encounter.elapsed=0;}
    encounter.head.rotation.z=reduced?0:Math.sin(t*1.6)*.08;
    encounter.arms.forEach((arm,i)=>{arm.rotation.z=reduced?0:Math.sin(t*3+i*Math.PI)*.07;});
  }

  disturbFishAt(x:number,z:number,time:number){this.fishStimulus={x,z,from:time+.7,until:time+1.6};}
  /** Read-only encounter check against the animated snake's present position. */
  snakeContact(player:{x:number;z:number},radius=.42):boolean {
    const snake=this.ground.find(animal=>animal.kind==='snake');
    if(!snake||!snake.object.visible)return false;
    snake.object.updateMatrixWorld(true);
    // Include the articulated body. The root alone represents only its head.
    for(let i=-1;i<snake.joints.length;i++){
      const part=i<0?snake.object:snake.joints[i].object;
      part.getWorldPosition(this.contactPoint);
      if(Math.hypot(player.x-this.contactPoint.x,player.z-this.contactPoint.z)<=radius)return true;
    }
    return false;
  }
  /** Only the short impact and landing interval counts; standing aside lets it pass. */
  dropBearContact(player:{x:number;z:number},radius=.72):boolean {
    const bear=this.dropBear;
    const impact=bear.phase==='falling'&&bear.object.position.y<bear.groundY+.65;
    const landing=bear.phase==='landed'&&bear.elapsed<.4;
    return bear.object.visible&&(impact||landing)&&
      Math.hypot(player.x-bear.object.position.x,player.z-bear.object.position.z)<=radius;
  }
  reset(){for(const a of this.ground){a.object.position.copy(a.start);a.route=[];a.escaped=false;a.alertElapsed=0;if(a.head)a.head.position.y=a.headRestY;if(a.kind==='snake'){for(const joint of a.joints){joint.object.position.y=joint.restY;joint.object.rotation.y=joint.base;}this.conformSnakeToTerrain(a);}}for(const b of this.birds){b.object.position.copy(b.start);b.flying=false;b.progress=0;}for(const fish of this.fish){fish.motion=initialFishMotion(fish.homeZ,fish.homeFraction,5,fish.motion.refuge);const p=fishPosition(fish.motion);fish.object.position.set(p.x,.456-.27,p.z);}this.dropBear.object.position.copy(this.dropBear.start);this.dropBear.object.rotation.z=0;this.dropBear.phase='perched';this.dropBear.elapsed=0;this.fishStimulus=null;this.snakeCue.visible=false;}
  setVisible(visible:boolean){this.wildlifeVisible=visible;for(const a of [...this.ground,...this.birds,...this.fish])a.object.visible=visible;this.dropBear.object.visible=visible;if(!visible)this.snakeCue.visible=false;}
}

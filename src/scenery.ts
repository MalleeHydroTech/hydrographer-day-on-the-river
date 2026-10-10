import * as T from 'three';
import { centre, halfWidth, terrainHeight, trackDistance, SITE, WORLD_HALF } from './site';
import { bedrockSurfaceMaterial, addBedrockControl, addBankMicrodetail, naturalControlBranch } from './terrain-detail';
import { metricRockUvs, boulderUvs } from './surface-textures';
import { groundBlendAt, groundSurfaceMaterial } from './ground-surfaces';
import { reachWaterAppearance } from './reach-detail';
import { createWaterSurfaceMaterial } from './water-surface';
import { getRiverFlow } from './river-flow';
export { waterReachNormalChunk } from './water-surface';
import { soilStainedTreeGeometry, addTreeBaseDetail } from './tree-base-detail';
import { canopyCastsShadow, canopyIsNear, authoredDistantCanopyGeometry } from './canopy-lod';
import { canopyBaselineRequested, finishGumFoliage } from './gum-foliage-material';
import { createStaticSphereCulling, selectStaticSphereInstances, type StaticSphereCulling } from './scenery-culling';
import { prepareSceneryInstancePasses, setSceneryInstanceDrawBudget } from './scenery-instance-passes';
import {curvedDryGrassGeometry,registerDryGrassReview} from './dry-grass-geometry';

import {createSceneryLayout} from './scenery-layout';
export {random} from './scenery-layout';
const sceneLayouts=new WeakMap<T.Scene,ReturnType<typeof createSceneryLayout>>();
function sceneryLayout(scene:T.Scene){let layout=sceneLayouts.get(scene);if(!layout){layout=createSceneryLayout();sceneLayouts.set(scene,layout);}return layout;}
export const standard=(colour:string,roughness=.94)=>new T.MeshStandardMaterial({color:colour,roughness});

function surfaceTexture(kind:'water') {
  const size=256,canvas=document.createElement('canvas');canvas.width=canvas.height=size;
  const context=canvas.getContext('2d')!,pixels=context.createImageData(size,size);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const u=x/size*Math.PI*2,v=y/size*Math.PI*2;
    const value=.5+.20*Math.sin(u*4+Math.cos(v*2))+.16*Math.sin(v*8+.6*Math.sin(u))+.09*Math.sin((u+v)*10);
    const n=Math.max(0,Math.min(255,Math.round(value*255))),i=(y*size+x)*4;
    pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=n;pixels.data[i+3]=255;
  }
  context.putImageData(pixels,0,0);
  const texture=new T.CanvasTexture(canvas);texture.wrapS=texture.wrapT=T.RepeatWrapping;
  texture.anisotropy=4;texture.repeat.set(4,14);return texture;
}

function surfaceGlintGeometry(){
  // Pointed, slightly bent ends avoid a field of identical rectangular dashes.
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute([
    -.02,-.5,0,.02,-.5,0,
    -.50,-.02,0,.50,.02,0,
    .10,.5,0,.14,.5,0,
  ],3));
  g.setIndex([0,1,2,2,1,3,2,3,4,4,3,5]);
  g.computeBoundingSphere();return g;
}

export function stoneMaterial(geometry?:T.BufferGeometry){
  if(geometry)metricRockUvs(geometry);
  return bedrockSurfaceMaterial();
}

export function assetPart(kit:T.Object3D,name:string){
  const root=kit.getObjectByName(name);if(!root)throw new Error(`Environment model ${name} is missing.`);
  root.updateMatrixWorld(true);let mesh:T.Mesh|undefined;
  root.traverse(object=>{if(object instanceof T.Mesh&&!mesh)mesh=object;});
  if(!mesh)throw new Error(`Environment model ${name} has no geometry.`);
  const local=root.matrixWorld.clone().invert().multiply(mesh.matrixWorld);
  const geometry=mesh.geometry.clone().applyMatrix4(local);
  const material=(Array.isArray(mesh.material)?mesh.material[0]:mesh.material).clone();
  return {geometry,material};
}
export function ground(scene:T.Scene):T.Mesh {
  const size=WORLD_HALF*2,tileSize=32;
  const clay=new T.Color('#f5f0e2'),stone=new T.Color('#d5d8cd'),bed=new T.Color('#aebcac'),trail=new T.Color('#fff7e8');
  const mat=groundSurfaceMaterial(size);
  let landscape:T.Mesh|undefined;
  // The working area retains a 0.5 m grid. Coarser outer tiles are beyond the
  // encounter perimeter. Each tile can be culled instead of drawing all terrain.
  for(let tz=-WORLD_HALF;tz<WORLD_HALF;tz+=tileSize)for(let tx=-WORLD_HALF;tx<WORLD_HALF;tx+=tileSize){
    const near=Math.abs(tx+16)<64&&Math.abs(tz+16)<64,n=near?64:16;
    const g=new T.PlaneGeometry(tileSize,tileSize,n,n);g.rotateX(-Math.PI/2);g.translate(tx+16,0,tz+16);
    const p=g.attributes.position,uv=g.attributes.uv,col:number[]=[],blends:number[]=[];
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),z=p.getZ(i),y=terrainHeight(x,z);p.setY(i,y);uv.setXY(i,(x+WORLD_HALF)/size,(WORLD_HALF-z)/size);
      const distance=trackDistance(x,z);
      blends.push(...groundBlendAt(x,z,distance));
      const d=Math.abs(x-centre(z))-halfWidth(z),c=clay.clone();
      // Exposed sediment follows the water height, not a constant rock border.
      const bankTone=.5+.28*Math.sin(x*.16+z*.08)+.22*Math.cos(z*.24-x*.09);
      if(d<2.4)c.lerp(new T.Color('#ede3c9'),Math.max(0,Math.min(.48,(2.4-d)*.13))*bankTone);
      if(Math.abs(z-12)<3.4&&d<2)c.lerp(stone,.32);
      if(y<.38)c.lerp(bed,.40);
      if(distance<1.75&&d>.5)c.lerp(trail,.85*Math.min(1,Math.max(0,(1.75-distance)/.7)));
      else c.lerp(new T.Color('#c1ccab'),.14+.16*Math.sin(x*.72+Math.cos(z*.53)));
      c.multiplyScalar(.95+.052*Math.sin(x*.19+z*.07)*Math.cos(z*.13)+.035*Math.sin(x*.54+z*.17)*Math.cos(z*.41)+.009*Math.sin(x*29.3+z*17.1));col.push(c.r,c.g,c.b);
    }
    g.setAttribute('color',new T.Float32BufferAttribute(col,3));
    g.setAttribute('rdGroundBlend',new T.Float32BufferAttribute(blends,4));
    g.computeVertexNormals();g.computeBoundingSphere();
    const tile=new T.Mesh(g,mat);tile.name=`Landscape tile ${tx} ${tz}`;tile.receiveShadow=true;
    if(!landscape){landscape=tile;scene.add(tile);}else landscape.add(tile);
  }
  // A Mesh parent preserves the existing recursive terrain raycast contract.
  landscape!.name='Walkable landscape';return landscape!;
}

export type SceneInstance={matrix:T.Matrix4;colour?:T.Color};
export type StaticInstanceSelection={indices:Int32Array;initialized:boolean};
export function staticInstanceSelection(capacity:number):StaticInstanceSelection{
  return {indices:new Int32Array(capacity).fill(-1),initialized:false};
}
const defaultInstanceColour=new T.Color();
const initialSortMatrix=new T.Matrix4(),initialSortSphere=new T.Sphere(),initialSortFloats=new Float32Array(16);

/** Three.js lazily cached this sphere from the first complete union. Preserve
 * its sort key and lifetime, including source order and GPU Float32 rounding. */
function initialiseInstanceSortSphere(mesh:T.InstancedMesh,entries:readonly SceneInstance[],union:Int32Array,count:number){
  if(mesh.boundingSphere!==null)return;
  mesh.boundingSphere=new T.Sphere().makeEmpty();
  for(let slot=0;slot<count;slot++){
    initialSortFloats.set(entries[union[slot]].matrix.elements);initialSortMatrix.fromArray(initialSortFloats);
    initialSortSphere.copy(mesh.geometry.boundingSphere!).applyMatrix4(initialSortMatrix);
    mesh.boundingSphere.union(initialSortSphere);
  }
}

/** Static placements only. Retained source indices identify the data already
 * stored in each compacted slot. Count-only changes need no buffer upload.
 * Pending ranges are retained until Three.js uploads and clears them. */
export function commitStaticInstanceSelection(mesh:T.InstancedMesh,entries:readonly SceneInstance[],selected:Int32Array,count:number,cache:StaticInstanceSelection){
  let written=0,rangeStart=-1;
  const addRange=(end:number)=>{
    if(rangeStart<0)return;
    mesh.instanceMatrix.addUpdateRange(rangeStart*16,(end-rangeStart)*16);
    mesh.instanceColor?.addUpdateRange(rangeStart*3,(end-rangeStart)*3);
    rangeStart=-1;
  };
  for(let slot=0;slot<count;slot++){
    const sourceIndex=selected[slot];
    if(cache.indices[slot]===sourceIndex){addRange(slot);continue;}
    const entry=entries[sourceIndex];
    mesh.setMatrixAt(slot,entry.matrix);
    if(mesh.instanceColor)mesh.setColorAt(slot,entry.colour??defaultInstanceColour);
    cache.indices[slot]=sourceIndex;written++;
    if(rangeStart<0)rangeStart=slot;
  }
  addRange(count);mesh.count=count;
  const first=!cache.initialized;
  if(first){
    // The first GPU allocation uploads the complete attributes. Keep that
    // explicit even when a family initially has no visible instances.
    mesh.instanceMatrix.clearUpdateRanges();mesh.instanceMatrix.addUpdateRange(0,mesh.instanceMatrix.array.length);
    if(mesh.instanceColor){mesh.instanceColor.clearUpdateRanges();mesh.instanceColor.addUpdateRange(0,mesh.instanceColor.array.length);}
  }
  if(first||written){mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;}
  cache.initialized=true;
  return {slotsWritten:written,queuedBytes:first?mesh.instanceMatrix.array.byteLength+(mesh.instanceColor?.array.byteLength??0):written*(16+(mesh.instanceColor?3:0))*4};
}
type VisibleInstance=SceneInstance&{bounds:T.Sphere;shadowReach:number};
type InstanceBatch={mesh:T.InstancedMesh;entries:VisibleInstance[];canopyLod?:'near'|'far';selected:Int32Array;union:Int32Array;cameraVisible:Uint8Array;cache:StaticInstanceSelection;culling:StaticSphereCulling};
type SceneInstances={batches:InstanceBatch[];position:T.Vector3;rotation:T.Quaternion;projection:T.Matrix4;ready:boolean};
const sceneInstances=new WeakMap<T.Scene,SceneInstances>();
const instanceFrustum=new T.Frustum(),instanceProjection=new T.Matrix4();
const canopyFocus=new T.Vector3(),canopyDirection=new T.Vector3();

/** Keep one draw per model/material; compact visible placements before rendering. */
export function instanceChunks(scene:T.Scene,geometry:T.BufferGeometry,material:T.Material|T.Material[],entries:SceneInstance[],name:string,castShadow=false,canopyLod?:'near'|'far'){
  geometry.computeBoundingBox();geometry.computeBoundingSphere();
  const height=Math.max(0,geometry.boundingBox!.max.y);
  const mesh=new T.InstancedMesh(geometry,material,entries.length);mesh.name=name;
  mesh.castShadow=castShadow;mesh.receiveShadow=true;mesh.userData.inspectionHidden=true;
  mesh.frustumCulled=false;mesh.count=0;mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  prepareSceneryInstancePasses(mesh);
  // Allocate colours before the first compile, including when this family starts offscreen.
  if(entries.some(entry=>entry.colour)){mesh.setColorAt(0,new T.Color());mesh.instanceColor!.setUsage(T.DynamicDrawUsage);}
  const placements=entries.map(entry=>({
    ...entry,bounds:geometry.boundingSphere!.clone().applyMatrix4(entry.matrix),
    // The sun's horizontal/vertical ratio is below .8. Retain offscreen casters
    // whose shadow can reach the view, as well as all directly visible geometry.
    shadowReach:castShadow?height*entry.matrix.getMaxScaleOnAxis()*.8+1:0,
  }));
  let state=sceneInstances.get(scene);
  if(!state){state={batches:[],position:new T.Vector3(),rotation:new T.Quaternion(),projection:new T.Matrix4(),ready:false};sceneInstances.set(scene,state);}
  state.batches.push({mesh,entries:placements,canopyLod,selected:new Int32Array(entries.length),union:new Int32Array(entries.length),cameraVisible:new Uint8Array(entries.length),cache:staticInstanceSelection(entries.length),culling:createStaticSphereCulling(placements)});state.ready=false;scene.add(mesh);
  if(canopyLod)mesh.userData.canopyLod=canopyLod;
  return [mesh];
}

/** Called after the camera matrices update, including forced scene captures. */
export function updateSceneryVisibility(scene:T.Scene,camera:T.Camera){
  const state=sceneInstances.get(scene);if(!state)return;
  if(state.ready&&state.position.distanceToSquared(camera.position)<.35**2&&Math.abs(state.rotation.dot(camera.quaternion))>.999999&&state.projection.equals(camera.projectionMatrix))return;
  state.position.copy(camera.position);state.rotation.copy(camera.quaternion);state.projection.copy(camera.projectionMatrix);state.ready=true;
  instanceProjection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  instanceFrustum.setFromProjectionMatrix(instanceProjection);
  camera.getWorldDirection(canopyDirection);
  const groundDistance=Math.abs(canopyDirection.y)>1e-4?-camera.position.y/canopyDirection.y:0;
  canopyFocus.copy(camera.position).addScaledVector(canopyDirection,Math.max(0,groundDistance));
  for(const {mesh,entries,canopyLod,selected,union,cameraVisible,cache,culling} of state.batches){
    const count=selectStaticSphereInstances(culling,instanceFrustum,union,canopyLod
      ? sourceIndex=>canopyIsNear(canopyFocus,entries[sourceIndex].bounds.center)===(canopyLod==='near') : undefined,canopyLod!=='near');
    // Preserve source order within each subset. The camera prefix uses the same
    // conservative 2 m padding, excluding only the additional shadow reach.
    let main=0;
    if(!mesh.castShadow){selected.set(union.subarray(0,count));main=count;}
    else{
      for(let slot=0;slot<count;slot++){
        const i=union[slot];culling.sphere.copy(entries[i].bounds);culling.sphere.radius+=culling.padding;
        const visible=instanceFrustum.intersectsSphere(culling.sphere);cameraVisible[slot]=visible?1:0;
        if(visible)selected[main++]=i;
      }
      let suffix=main;
      for(let slot=0;slot<count;slot++)if(!cameraVisible[slot])selected[suffix++]=union[slot];
    }
    commitStaticInstanceSelection(mesh,entries,selected,count,cache);
    initialiseInstanceSortSphere(mesh,entries,union,count);
    setSceneryInstanceDrawBudget(mesh,main,count);
    mesh.userData.visibleInstances=count;mesh.userData.totalInstances=entries.length;
    mesh.userData.mainInstances=main;mesh.userData.shadowInstances=count;
  }
}

export type SceneryCullingAuditBatch={name:string;entries:number;visibleInstances:number;previousPlaneCalls:number;currentPlaneCalls:number;membershipMatches:boolean;firstMismatch:{slot:number;previous:number|null;current:number|null}|null};
export type SceneryCullingAudit={batches:SceneryCullingAuditBatch[];totals:{entries:number;visibleInstances:number;previousPlaneCalls:number;currentPlaneCalls:number;membershipMatches:boolean};limits:string};

/** Development review only. Compare actual static placements without touching
 * compacted GPU slots, their upload versions, or live visibility caches. */
export function auditSceneryCulling(scene:T.Scene,camera:T.Camera):SceneryCullingAudit{
  const state=sceneInstances.get(scene),frustum=new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
  const direction=camera.getWorldDirection(new T.Vector3());
  const groundDistance=Math.abs(direction.y)>1e-4?-camera.position.y/direction.y:0;
  const focus=camera.position.clone().addScaledVector(direction,Math.max(0,groundDistance));
  const countPlanes=(action:()=>void)=>{
    let calls=0;
    const originals=frustum.planes.map(plane=>({method:plane.distanceToPoint,own:Object.hasOwn(plane,'distanceToPoint')}));
    try{
      frustum.planes.forEach((plane,i)=>{plane.distanceToPoint=function(point:T.Vector3){calls++;return originals[i].method.call(this,point);};});
      action();return calls;
    }finally{
      frustum.planes.forEach((plane,i)=>{if(originals[i].own)plane.distanceToPoint=originals[i].method;else delete (plane as unknown as {distanceToPoint?:unknown}).distanceToPoint;});
    }
  };
  const batches:SceneryCullingAuditBatch[]=[];
  for(const batch of state?.batches??[]){
    const {mesh,entries,canopyLod}=batch;
    const eligible=canopyLod?(sourceIndex:number)=>canopyIsNear(focus,entries[sourceIndex].bounds.center)===(canopyLod==='near'):undefined;
    const previous:number[]=[],sphere=new T.Sphere();
    const previousPlaneCalls=countPlanes(()=>{
      for(let i=0;i<entries.length;i++){
        if(eligible&&!eligible(i))continue;
        sphere.copy(entries[i].bounds);sphere.radius+=2+entries[i].shadowReach;
        if(frustum.intersectsSphere(sphere))previous.push(i);
      }
    });
    const index=createStaticSphereCulling(entries),slots=new Int32Array(entries.length);let count=0;
    const currentPlaneCalls=countPlanes(()=>{count=selectStaticSphereInstances(index,frustum,slots,eligible,canopyLod!=='near');});
    let firstMismatch:SceneryCullingAuditBatch['firstMismatch']=null;
    for(let i=0;i<Math.max(previous.length,count);i++)if(previous[i]!==slots[i]||i>=count){
      firstMismatch={slot:i,previous:previous[i]??null,current:i<count?slots[i]:null};break;
    }
    batches.push({name:mesh.name,entries:entries.length,visibleInstances:count,previousPlaneCalls,currentPlaneCalls,membershipMatches:firstMismatch===null,firstMismatch});
  }
  return {batches,totals:{entries:batches.reduce((n,b)=>n+b.entries,0),visibleInstances:batches.reduce((n,b)=>n+b.visibleInstances,0),
    previousPlaneCalls:batches.reduce((n,b)=>n+b.previousPlaneCalls,0),currentPlaneCalls:batches.reduce((n,b)=>n+b.currentPlaneCalls,0),membershipMatches:batches.every(b=>b.membershipMatches)},
    limits:'Actual static scene placements and exact source-index order. Counts include cell classification. No GPU slots or live caches changed; plane calls are not FPS or elapsed CPU time.'};
}

export function waterSurfaceLevel(z:number,stage:number){const drop=Math.min(1,Math.max(0,(z-12)/1.8));return stage*(1-drop)+.19*drop;}
const controlJetColour=new T.Color('#93aca0');
const smoothUnit=(n:number)=>{const t=Math.max(0,Math.min(1,n));return t*t*(3-2*t);};
/** A narrow optical cue over the fixed rock-bar notch, widening after the fall. */
export function controlJetWeight(x:number,z:number,depth:number){
  const along=smoothUnit((z-10.7)/.9)*smoothUnit((15.1-z)/1.1);
  const width=.95+Math.max(0,z-12)*.44;
  const across=Math.exp(-(((x-centre(z))/width)**2));
  return along*across*smoothUnit((depth-.012)/.055);
}
function waterLookAt(x:number,z:number,level:number){
  const look=reachWaterAppearance(x,z,level);
  const jet=controlJetWeight(x,z,look.depth);
  look.colour.lerp(controlJetColour,jet*.19);
  look.roughness+=jet*.055;
  look.rippleScale+=jet*.40;
  return look;
}
export interface ControlFoamPoint {fraction:number;z:number;speed:number;w:number;l:number}
/** Decorative flecks follow the existing water surface through the rock-bar fall. */
export function controlFoamPose(point:ControlFoamPoint,time:number,stage:number,reduced:boolean){
  const z=12.1+((point.z-12.1+(reduced?0:time*point.speed))%3.0);
  const x=centre(z)+point.fraction*halfWidth(z),level=waterSurfaceLevel(z,stage);
  return {x,y:level+.018,z,wet:terrainHeight(x,z)<level-.025};
}
export function water(scene:T.Scene){
  const n=512,columns=17,positions:number[]=[],colors:number[]=[],optics:number[]=[],indices:number[]=[],uvs:number[]=[];
  const surfaceLevel=waterSurfaceLevel;
  for(let i=0;i<=n;i++){
    const z=-WORLD_HALF+i*WORLD_HALF*2/n;
    for(let j=0;j<columns;j++){
      const x=centre(z)+(j/(columns-1)*2-1)*(halfWidth(z)+1.3);
      const look=waterLookAt(x,z,surfaceLevel(z,.456)),c=look.colour;
      positions.push(x,.456,z);colors.push(c.r,c.g,c.b);optics.push(look.opacity,look.roughness,look.rippleScale);
      uvs.push(j/(columns-1),i/n);
    }
    if(i<n)for(let j=0;j<columns-1;j++){const a=i*columns+j;indices.push(a,a+columns,a+1,a+1,a+columns,a+columns+1);}
  }
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(positions,3));g.setAttribute('color',new T.Float32BufferAttribute(colors,3));g.setAttribute('uv',new T.Float32BufferAttribute(uvs,2));g.setIndex(indices);g.computeVertexNormals();
  g.setAttribute('reachOptics',new T.Float32BufferAttribute(optics,3));
  const ripples=surfaceTexture('water');
  ripples.repeat.y*=WORLD_HALF*2/76;
  const surface=createWaterSurfaceMaterial(ripples),mat=surface.material;
  const mesh=new T.Mesh(g,mat);mesh.name='River water';mesh.receiveShadow=true;mesh.renderOrder=2;scene.add(mesh);
  const streakMat=new T.MeshBasicMaterial({color:'#c8ddd0',transparent:true,opacity:.21,depthWrite:false});
  const streaks=new T.InstancedMesh(surfaceGlintGeometry(),streakMat,420);streaks.name='River surface glints';scene.add(streaks);
  streaks.userData.inspectionHidden=true;
  const layout=sceneryLayout(scene),particles=layout.water;
  const foamMat=new T.MeshBasicMaterial({color:'#edf4e6',transparent:true,opacity:.21,depthWrite:false});
  const foam=new T.InstancedMesh(new T.CircleGeometry(1,7),foamMat,72);foam.name='Control flow';scene.add(foam);
  const foamPoints:ControlFoamPoint[]=layout.foam;
  const flow=getRiverFlow(scene,surfaceLevel);
  const glintFlow=flow.bind(streaks,particles.map(s=>{
    const fromZ=Math.max(-WORLD_HALF,Math.min(WORLD_HALF-12,s.z-6));
    return {fromZ,spanZ:12,offsetZ:s.z-fromZ,speed:s.speed,fraction:s.fraction,
      width:s.w,length:s.l,angle:s.angle,heightOffset:.010,alignFlow:true,fadeM:.65};
  }));
  const foamFlow=flow.bind(foam,foamPoints.map(f=>({
    fromZ:12.1,spanZ:3,offsetZ:f.z-12.1,speed:f.speed,fraction:f.fraction,
    width:f.w,length:f.l,angle:0,heightOffset:.018,fadeM:.16,
  })));
  let materialStage=Number.NaN;
  return {mesh,update(t:number,stage:number,reduced:boolean){
    surface.update(t,reduced);
    flow.update(t,stage,reduced);
    const attr=g.attributes.position;
    if(stage!==materialStage){
      for(let i=0;i<attr.count;i++){
        const look=waterLookAt(attr.getX(i),attr.getZ(i),surfaceLevel(attr.getZ(i),stage));
        attr.setY(i,surfaceLevel(attr.getZ(i),stage));
        g.attributes.color.setXYZ(i,look.colour.r,look.colour.g,look.colour.b);
        g.attributes.reachOptics.setXYZ(i,look.opacity,look.roughness,look.rippleScale);
      }
      attr.needsUpdate=true;g.computeVertexNormals();
      g.attributes.color.needsUpdate=true;g.attributes.reachOptics.needsUpdate=true;materialStage=stage;
    }
    ripples.offset.set(reduced?0:Math.sin(t*.015)*.018,reduced?0:-t*.005);
  },dispose(){glintFlow.dispose();foamFlow.dispose();}};
}

export function scatter(scene:T.Scene,kit:T.Object3D,understorey:T.Object3D,treeKit:T.Object3D=kit){
  const dummy=new T.Object3D();
  const rockMaterial=stoneMaterial();
  const boulders=['a','b','c'].map(variant=>{
    const part=assetPart(understorey,`river_rock_${variant}`),geometry=boulderUvs(part.geometry);
    if(geometry!==part.geometry)part.geometry.dispose();part.material.dispose();
    return {geometry,entries:[] as SceneInstance[]};
  });
  const layout=sceneryLayout(scene),rnd=layout.rnd;
  for(const rock of layout.rocks){
    dummy.position.set(rock.x,rock.y,rock.z);dummy.scale.set(rock.sx,rock.sy,rock.sz);dummy.rotation.set(rock.rx,rock.ry,rock.rz);dummy.updateMatrix();
    boulders[rock.variant].entries.push({matrix:dummy.matrix.clone(),colour:new T.Color().setHSL(rock.h,rock.saturation,rock.l)});
  }
  boulders.forEach((part,index)=>instanceChunks(scene,part.geometry,rockMaterial,part.entries,`River boulders ${index}`,true));
  addBedrockControl(scene);
  const clear=(x:number,z:number)=>Object.values(SITE).some(p=>Math.hypot(p.x-x,p.z-z)<(p.id==='vehicle'?7.5:p.id==='shelter'?6:p.radius+1.8))||trackDistance(x,z)<2.5;
  const trees:{x:number;z:number;radius:number}[]=[];
  let treeBarkMaterial:T.MeshStandardMaterial|undefined;
  const baselineCanopy=canopyBaselineRequested(typeof location==='undefined'?'':location.search,import.meta.env.DEV);
  for(let variant=0;variant<3;variant++){
    const source=treeKit.getObjectByName(`eucalypt_${variant}`);if(!source)throw new Error(`Environment model eucalypt_${variant} is missing.`);
    const positions=layout.trees.filter(tree=>tree.variant===variant);
    for(const tree of positions)trees.push({x:tree.x,z:tree.z,radius:tree.radius});
    source.updateMatrixWorld(true);
    source.traverse(o=>{if(!(o instanceof T.Mesh))return;
      const materials=(Array.isArray(o.material)?o.material:[o.material]).map(source=>{
        if(source instanceof T.MeshStandardMaterial&&source.name.toLowerCase().includes('bark'))treeBarkMaterial??=source;
        const material=source.clone();
        if(material instanceof T.MeshStandardMaterial){
          material.vertexColors=true;
          if(source.name.toLowerCase().includes('foliage'))finishGumFoliage(material,variant,baselineCanopy);
        }
        material.userData.rdOccluder=true;material.transparent=true;material.depthWrite=true;material.forceSinglePass=true;return material;
      });
      const local=source.matrixWorld.clone().invert().multiply(o.matrixWorld),entries:SceneInstance[]=[];
      const treeGeometry=soilStainedTreeGeometry(o.geometry,local);
      for(let i=0;i<positions.length;i++){
        // A buried continuous collar seats the tree through local terrain relief.
        const p=positions[i];dummy.position.set(p.x,terrainHeight(p.x,p.z)-.08*p.s,p.z);dummy.scale.setScalar(p.s);dummy.rotation.set(0,p.angle,0);dummy.updateMatrix();
        entries.push({matrix:dummy.matrix.clone().multiply(local)});
      }
      const treeMaterial=Array.isArray(o.material)?materials:materials[0];
      const family=(Array.isArray(o.material)?o.material[0]:o.material).name.toLowerCase().includes('foliage')?'foliage':'bark';
      instanceChunks(scene,treeGeometry,treeMaterial,entries,`River gum stand ${variant} ${family} near`,canopyCastsShadow(family,'near'),'near');
      const authoredFar=authoredDistantCanopyGeometry(treeKit,variant,family);
      // Authored far geometry is in tree-root coordinates. Entries carry the
      // near part's local transform, so convert before applying the same soil tint.
      authoredFar.applyMatrix4(local.clone().invert());
      const farGeometry=soilStainedTreeGeometry(authoredFar,local);
      authoredFar.dispose();
      instanceChunks(scene,farGeometry,treeMaterial,entries,`River gum stand ${variant} ${family} far`,canopyCastsShadow(family,'far'),'far');
    });
  }
  if(treeBarkMaterial)addTreeBaseDetail(scene,trees,treeBarkMaterial);
  const blades:number[]=[];
  for(let j=0;j<9;j++){let a=j*2.4,h=.25+rnd()*.38;const x=Math.cos(a),z=Math.sin(a);blades.push(x*.04,0,z*.04,x*.08+.035,0,z*.08,x*.28,h,z*.28);}
  const gg=new T.BufferGeometry();gg.setAttribute('position',new T.Float32BufferAttribute(blades,3));gg.computeVertexNormals();
  const gm=new T.MeshStandardMaterial({color:'#8c8c46',roughness:1,side:T.DoubleSide});
  const grass:SceneInstance[]=[];
  for(let i=0;i<23000;i++){
    const near=i<7000,x=near?-42+rnd()*76:-105+rnd()*210,z=near?-75+rnd()*110:-105+rnd()*210;
    if(!near&&x>-42&&x<34&&z>-75&&z<35)continue;
    const d=Math.abs(x-centre(z))-halfWidth(z);
    const patch=.58+.24*Math.sin(x*.43+z*.15)*Math.cos(z*.31)+.18*Math.sin(x*.16-z*.27);
    if(d<1||clear(x,z)||rnd()>patch)continue;dummy.position.set(x,terrainHeight(x,z),z);dummy.scale.setScalar(.6+rnd()*1.1);dummy.rotation.set(0,rnd()*6.28,0);dummy.updateMatrix();
    grass.push({matrix:dummy.matrix.clone(),colour:new T.Color().setHSL(.12+rnd()*.10,.20+rnd()*.16,.23+rnd()*.15)});
  }
  const curvedGrass=curvedDryGrassGeometry(gg);
  const grassMeshes=instanceChunks(scene,gg,gm,grass,'Dry native grass');
  for(const mesh of grassMeshes)mesh.geometry=curvedGrass;
  registerDryGrassReview(scene,gg,curvedGrass,grassMeshes);
  addBankMicrodetail(scene);
  return trees;
}

export function makeLog(scene:T.Scene){
  const g=naturalControlBranch(),x=centre(12);g.name='Control obstruction';
  g.position.set(x,terrainHeight(x,12)+.10,12);g.rotation.y=.13;
  scene.add(g);return g;
}

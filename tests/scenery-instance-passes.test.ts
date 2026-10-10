import {describe,it,expect} from 'vitest';
import * as T from 'three';
import {instanceChunks,updateSceneryVisibility,random,type SceneInstance} from '../src/scenery';
import {canopyIsNear} from '../src/canopy-lod';
import {prepareSceneryInstancePasses,setSceneryInstanceDrawBudget,sceneryInstanceDrawBudget,withSceneryUnionMainDraw} from '../src/scenery-instance-passes';

function viewAt(x=0,z=0,half=5){
  const camera=new T.OrthographicCamera(-half,half,half,-half,.1,160);
  camera.position.set(x,30,z);camera.up.set(0,0,-1);camera.lookAt(x,0,z);camera.updateMatrixWorld();return camera;
}
const placement=(x:number,z=0,colour='white'):SceneInstance=>({matrix:new T.Matrix4().makeTranslation(x,0,z),colour:new T.Color(colour)});
function indices(mesh:T.InstancedMesh,entries:SceneInstance[],count=mesh.count){
  const matrix=new T.Matrix4();return Array.from({length:count},(_,slot)=>{mesh.getMatrixAt(slot,matrix);return entries.findIndex(entry=>entry.matrix.elements.every((v,i)=>Math.abs(v-matrix.elements[i])<1e-5));});
}
function hooks(mesh:T.InstancedMesh,group:T.Group|null=null){
  const renderer={} as T.WebGLRenderer,camera=viewAt(),material=new T.MeshBasicMaterial();
  // Installed WebGLShadowMap passes the object (not Scene) as argument two,
  // and null for an ungrouped primitive. Its @types signatures lag that API.
  const shadow=[renderer,mesh,camera,camera,mesh.geometry,material,group] as unknown as Parameters<typeof mesh.onBeforeShadow>;
  const main=[renderer,new T.Scene(),camera,mesh.geometry,material,group] as unknown as Parameters<typeof mesh.onBeforeRender>;
  return {
    beforeShadow:()=>mesh.onBeforeShadow(...shadow),
    afterShadow:()=>mesh.onAfterShadow(...shadow),
    beforeMain:()=>mesh.onBeforeRender(...main),
    afterMain:()=>mesh.onAfterRender(...main),
  };
}

describe('separate scenery main and caster counts',()=>{
  it('preserves every old caster and visible source order across actual bounds, LOD and camera changes',()=>{
    const rnd=random(727),entries=Array.from({length:350},()=>placement(-70+rnd()*140,-70+rnd()*140));
    const geometry=new T.BoxGeometry(2,3,2).translate(0,8,0);geometry.computeBoundingSphere();geometry.computeBoundingBox();
    const scene=new T.Scene(),[mesh]=instanceChunks(scene,geometry,new T.MeshStandardMaterial(),entries,'Caster proof',true,'far');
    for(const [x,z,half] of [[0,0,7],[-35,20,16],[45,-50,20],[0,0,100]]){
      const camera=viewAt(x,z,half),frustum=new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
      const main:number[]=[],union:number[]=[];
      entries.forEach((entry,i)=>{
        const sphere=geometry.boundingSphere!.clone().applyMatrix4(entry.matrix);
        if(canopyIsNear(new T.Vector3(x,0,z),sphere.center))return;
        const cameraSphere=sphere.clone();cameraSphere.radius+=2;if(frustum.intersectsSphere(cameraSphere))main.push(i);
        sphere.radius+=2+geometry.boundingBox!.max.y*.8+1;if(frustum.intersectsSphere(sphere))union.push(i);
      });
      updateSceneryVisibility(scene,camera);
      const budget=sceneryInstanceDrawBudget(mesh)!;
      expect(budget).toEqual({mainCount:main.length,shadowCount:union.length});expect(indices(mesh,entries)).toEqual(main);
      const full=indices(mesh,entries,budget.shadowCount);
      expect([...full].sort((a,b)=>a-b)).toEqual(union);expect(full.slice(main.length)).toEqual(union.filter(i=>!main.includes(i)));
      expect(mesh.geometry).toBe(geometry);expect(mesh.frustumCulled).toBe(false);
    }
  });

  it('keeps colours aligned and uploads no buffers for stable partitions or pass count changes',()=>{
    const entries=[placement(-10,0,'red'),placement(0,0,'green'),placement(20,0,'blue')],scene=new T.Scene(),camera=viewAt();
    const [mesh]=instanceChunks(scene,new T.BoxGeometry(1,1,1).translate(0,10,0),new T.MeshBasicMaterial(),entries,'Stable partition',true);
    updateSceneryVisibility(scene,camera);expect(indices(mesh,entries,2)).toEqual([1,0]);
    const colour=new T.Color();mesh.getColorAt(0,colour);expect(colour.g).toBeCloseTo(new T.Color('green').g,7);expect(colour.r).toBe(0);expect(colour.b).toBe(0);
    mesh.getColorAt(1,colour);expect(colour.equals(new T.Color('red'))).toBe(true);
    mesh.instanceMatrix.clearUpdateRanges();mesh.instanceColor!.clearUpdateRanges();
    const versions=[mesh.instanceMatrix.version,mesh.instanceColor!.version],data=[...mesh.instanceMatrix.array];
    camera.position.z+=.5;camera.updateMatrixWorld();updateSceneryVisibility(scene,camera);
    const callback=hooks(mesh);for(let group=0;group<3;group++){callback.beforeShadow();expect(mesh.count).toBe(2);callback.afterShadow();expect(mesh.count).toBe(1);}
    callback.beforeMain();callback.afterMain();
    expect([...mesh.instanceMatrix.array]).toEqual(data);expect([mesh.instanceMatrix.version,mesh.instanceColor!.version]).toEqual(versions);
    expect(mesh.instanceMatrix.updateRanges).toEqual([]);expect(mesh.instanceColor!.updateRanges).toEqual([]);
  });

  it('still submits a shadow-only batch with zero camera instances and preserves inspection visibility',()=>{
    const scene=new T.Scene(),[mesh]=instanceChunks(scene,new T.BoxGeometry(1,1,1).translate(0,10,0),new T.MeshBasicMaterial(),[placement(-10)],'Offscreen',true);
    updateSceneryVisibility(scene,viewAt());mesh.visible=false;
    const callback=hooks(mesh);expect(mesh.count).toBe(0);callback.beforeShadow();expect(mesh.count).toBe(1);callback.afterShadow();expect(mesh.count).toBe(0);expect(mesh.visible).toBe(false);
  });

  it('retains the original union sort sphere and cache lifetime even when every main instance is offscreen',()=>{
    for(const allOffscreen of [false,true]){
      const entries=[placement(-10.123456789),placement(allOffscreen?-9.3:0.123456789),placement(-8.456789123)];
      entries[2].matrix.scale(new T.Vector3(1.3,1.2,.9));
      const geometry=new T.BoxGeometry(1,1,1).translate(0,10,0),material=new T.MeshBasicMaterial({transparent:true});
      const scene=new T.Scene(),camera=viewAt(),[mesh]=instanceChunks(scene,geometry,material,entries,'Sort bound',true);
      const reference=new T.InstancedMesh(geometry,material,entries.length);
      // The old selection submitted all three in their original source order.
      entries.forEach((entry,slot)=>reference.setMatrixAt(slot,entry.matrix));reference.computeBoundingSphere();
      updateSceneryVisibility(scene,camera);
      expect(sceneryInstanceDrawBudget(mesh)!.shadowCount).toBe(3);expect(mesh.count).toBe(allOffscreen?0:1);
      expect(mesh.boundingSphere!.equals(reference.boundingSphere!)).toBe(true);
      const bound=mesh.boundingSphere!,snapshot=bound.clone();
      camera.position.x=25;camera.updateMatrixWorld();updateSceneryVisibility(scene,camera);
      expect(mesh.boundingSphere).toBe(bound);expect(bound.equals(snapshot)).toBe(true);
    }
  });

  it('chains pre-existing callbacks with the correct receiver, counts and groups',()=>{
    const mesh=new T.InstancedMesh(new T.BoxGeometry(),[new T.MeshBasicMaterial(),new T.MeshBasicMaterial()],4),group=new T.Group(),seen:unknown[]=[];
    mesh.onBeforeShadow=function(...args){seen.push(['before-shadow',this===mesh,this.count,args.at(-1)]);};
    mesh.onAfterShadow=function(...args){seen.push(['after-shadow',this===mesh,this.count,args.at(-1)]);};
    mesh.onBeforeRender=function(...args){seen.push(['before-main',this===mesh,this.count,args.at(-1)]);};
    mesh.onAfterRender=function(...args){seen.push(['after-main',this===mesh,this.count,args.at(-1)]);};
    prepareSceneryInstancePasses(mesh);setSceneryInstanceDrawBudget(mesh,1,4);const callback=hooks(mesh,group);
    callback.beforeShadow();callback.afterShadow();callback.beforeMain();callback.afterMain();
    expect(seen).toEqual([['before-shadow',true,4,group],['after-shadow',true,4,group],['before-main',true,1,group],['after-main',true,1,group]]);expect(mesh.count).toBe(1);
  });

  it('restores counts when chained hooks fail, and recovers at the next main pass after an interrupted shadow draw',()=>{
    for(const hook of ['onBeforeShadow','onAfterShadow','onBeforeRender','onAfterRender'] as const){
      const mesh=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshBasicMaterial(),4);mesh[hook]=()=>{throw new Error('Hook failure');};
      prepareSceneryInstancePasses(mesh);setSceneryInstanceDrawBudget(mesh,1,4);const callback=hooks(mesh);
      if(hook==='onAfterShadow')callback.beforeShadow();
      const action=hook==='onBeforeShadow'?callback.beforeShadow:hook==='onAfterShadow'?callback.afterShadow:hook==='onBeforeRender'?callback.beforeMain:callback.afterMain;
      expect(action).toThrow('Hook failure');expect(mesh.count).toBe(1);
    }
    const mesh=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshBasicMaterial(),4);prepareSceneryInstancePasses(mesh);setSceneryInstanceDrawBudget(mesh,1,4);
    const callback=hooks(mesh);callback.beforeShadow();expect(mesh.count).toBe(4);callback.beforeMain();expect(mesh.count).toBe(1);
  });

  it('scopes and nests the development union comparison without leaving a live override after failures',()=>{
    const scene=new T.Scene(),[mesh]=instanceChunks(scene,new T.BoxGeometry(1,1,1).translate(0,10,0),new T.MeshBasicMaterial(),[placement(-10),placement(0)],'Pair',true);
    updateSceneryVisibility(scene,viewAt());const callback=hooks(mesh);
    expect(()=>withSceneryUnionMainDraw(scene,()=>{
      callback.beforeMain();expect(mesh.count).toBe(2);withSceneryUnionMainDraw(scene,()=>expect(mesh.count).toBe(2));expect(mesh.count).toBe(2);
      callback.beforeShadow();callback.afterShadow();expect(mesh.count).toBe(2);throw new Error('Capture failed');
    })).toThrow('Capture failed');expect(mesh.count).toBe(1);expect(sceneryInstanceDrawBudget(mesh)).toEqual({mainCount:1,shadowCount:2});
    const snapshot=sceneryInstanceDrawBudget(mesh)!;snapshot.mainCount=99;expect(mesh.count).toBe(1);expect(sceneryInstanceDrawBudget(mesh)!.mainCount).toBe(1);
  });
});

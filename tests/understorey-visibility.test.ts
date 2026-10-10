import {describe,it,expect} from 'vitest';
import * as T from 'three';
import {Understorey} from '../src/understorey';
import {SITE,terrainHeight} from '../src/site';
import {loadGeometryModel} from './load-model';

type Plant={near:T.InstancedMesh;far:T.InstancedMesh;positions:{x:number;z:number}[]};

describe('deep-pool understorey visibility',()=>{
  it('drops offscreen geometry while retaining the original placements and near/far selection',async()=>{
    const [kit,lodKit]=await Promise.all([
      loadGeometryModel('river-understorey.glb'),loadGeometryModel('river-understorey-lod.glb'),
    ]);
    const treeKit=new T.Group(),bark=new T.Mesh(new T.BoxGeometry(),new T.MeshStandardMaterial({name:'River gum bark'}));
    treeKit.add(bark);
    const scene=new T.Scene(),understorey=new Understorey(scene,kit,lodKit,treeKit);
    const plants=(understorey as unknown as {plants:Plant[]}).plants;
    expect(plants).toHaveLength(2);
    const point=SITE['deep-section'],player=new T.Vector3(point.x,terrainHeight(point.x,point.z),point.z);
    const target=player.clone().add(new T.Vector3(1.4,.7,-.8));
    const camera=new T.OrthographicCamera(-16,16,9,-9,.1,180);
    camera.position.copy(target).add(new T.Vector3(20,26,24));camera.lookAt(target);camera.updateMatrixWorld();
    let priorTriangles=0,afterTriangles=0,priorInstances=0,afterInstances=0;
    understorey.update(player,camera);
    for(const plant of plants){
      const original=new Set(plant.positions.map(p=>`${p.x.toFixed(3)},${p.z.toFixed(3)}`));
      const matrix=new T.Matrix4();
      for(const [mesh,near] of [[plant.near,true],[plant.far,false]] as const){
        for(let i=0;i<mesh.count;i++){
          mesh.getMatrixAt(i,matrix);
          const x=matrix.elements[12],z=matrix.elements[14],distance=Math.hypot(x-player.x,z-player.z);
          expect(original.has(`${x.toFixed(3)},${z.toFixed(3)}`)).toBe(true);
          expect(near?distance<10:distance>=10&&distance<=34).toBe(true);
        }
      }
      const nearTriangles=(plant.near.geometry.index?.count??plant.near.geometry.attributes.position.count)/3;
      const farTriangles=(plant.far.geometry.index?.count??plant.far.geometry.attributes.position.count)/3;
      let oldNear=0,oldFar=0;
      for(const placement of plant.positions){
        const d=Math.hypot(placement.x-player.x,placement.z-player.z);
        if(d<10)oldNear++;else if(d<=34)oldFar++;
      }
      priorInstances+=oldNear+oldFar;afterInstances+=plant.near.count+plant.far.count;
      priorTriangles+=oldNear*nearTriangles+oldFar*farTriangles;
      afterTriangles+=plant.near.count*nearTriangles+plant.far.count*farTriangles;
      expect(plant.near.count).toBeLessThanOrEqual(oldNear);
      expect(plant.far.count).toBeLessThanOrEqual(oldFar);
    }
    expect(afterInstances).toBeGreaterThan(0);
    expect(afterTriangles).toBeLessThan(priorTriangles*.8);
    expect(plants[0].positions).toHaveLength(3700);
    expect(plants[1].positions).toHaveLength(950);

    // Camera movement alone must refresh the instance buffers.
    camera.position.add(new T.Vector3(95,0,95));camera.lookAt(target.clone().add(new T.Vector3(95,0,95)));
    camera.updateMatrixWorld();understorey.update(player,camera);
    expect(plants.reduce((sum,plant)=>sum+plant.near.count+plant.far.count,0)).toBe(0);
  });
});

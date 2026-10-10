import {describe,it,expect} from 'vitest';
import * as T from 'three';
import {loadGeometryModel} from './load-model';
import {prepareHuman,HUMAN_JOINTS,HUMAN_SOLES} from '../src/human-rig';
import {animateHuman,plantHumanFeet} from '../src/human-motion';
import {setHumanBlink} from '../src/human-expression';

const path='../../tests/assets/hydrographer-drape-20261005.glb';
describe('bounded cloth drape candidate',()=>{
  it('retains hand/head/sole surface positions and all neutral joint transforms',async()=>{
    const before=prepareHuman(await loadGeometryModel('hydrographer-face-hat-20261005.glb'));
    const after=prepareHuman(await loadGeometryModel(path));
    for(const name of [...HUMAN_JOINTS,...HUMAN_SOLES,'spine','chest','head']){
      expect(after.getObjectByName(name)!.matrix.toArray()).toEqual(before.getObjectByName(name)!.matrix.toArray());
    }
    function protectedCorners(model:T.Group){
      const values:string[]=[];model.updateMatrixWorld(true);
      model.traverse(object=>{
        if(!(object instanceof T.SkinnedMesh))return;
        object.skeleton.update();const vertex=new T.Vector3(),g=object.geometry;
        for(let corner=0;corner<g.index!.count;corner++){
          const index=g.index!.getX(corner);object.getVertexPosition(index,vertex).applyMatrix4(object.matrixWorld);
          // Palms, fingers, head and boot soles are excluded from drape edits.
          if(vertex.y>1.30||vertex.y<.18||(Math.abs(vertex.x)>.205&&vertex.y>.84&&vertex.y<1.065))
            values.push(vertex.toArray().map(x=>Math.round(x*1e6)).join(','));
        }
      });return values.sort();
    }
    expect(protectedCorners(after)).toEqual(protectedCorners(before));
  });
  it('keeps finite planted walking geometry and the localised neutral-reset blink',async()=>{
    const model=prepareHuman(await loadGeometryModel(path));
    const skins:T.SkinnedMesh[]=[];model.traverse(object=>{if(object instanceof T.SkinnedMesh)skins.push(object);});
    expect(skins).toHaveLength(8);
    const p=new T.Vector3();
    for(const time of [0,.08,.16,.24,.32,.40,.48,.56]){
      model.position.set(0,0,0);animateHuman(model,time,true);plantHumanFeet(model,(x,z)=>(x-z*.7)*.18);model.updateMatrixWorld(true);
      let minimum=Infinity;
      for(const skin of skins){skin.skeleton.update();for(let i=0;i<skin.geometry.attributes.position.count;i++){
        skin.getVertexPosition(i,p).applyMatrix4(skin.matrixWorld);expect(p.toArray().every(Number.isFinite)).toBe(true);
        minimum=Math.min(minimum,p.y-(p.x-p.z*.7)*.18);
      }}expect(minimum).toBeGreaterThan(-.001);
    }
    animateHuman(model,0,false);model.updateMatrixWorld(true);
    let changed=0;
    for(const skin of skins){
      skin.skeleton.update();setHumanBlink(model,0);
      const rest=Array.from({length:skin.geometry.attributes.position.count},(_,i)=>skin.getVertexPosition(i,new T.Vector3()));
      setHumanBlink(model,1);
      rest.forEach((v,i)=>{skin.getVertexPosition(i,p);if(p.distanceTo(v)>1e-7)changed++;});
      setHumanBlink(model,0);rest.forEach((v,i)=>expect(skin.getVertexPosition(i,p).distanceTo(v)).toBeLessThan(1e-7));
    }
    expect(changed).toBe(350);
  });
});

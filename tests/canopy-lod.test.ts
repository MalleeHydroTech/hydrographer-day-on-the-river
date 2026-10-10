import {describe,it,expect} from 'vitest';
import * as T from 'three';
import {authoredDistantCanopyGeometry,canopyCastsShadow,canopyIsNear,CANOPY_NEAR_RADIUS_METRES} from '../src/canopy-lod';
import {instanceChunks,updateSceneryVisibility} from '../src/scenery';
import {loadGeometryModel} from './load-model';

describe('river-gum distance mesh',()=>{
  it('keeps the source untouched and reduces all three crowns without shrinking their culling envelope',async()=>{
    const scene=await loadGeometryModel('eucalypt-canopy.glb');
    for(let variant=0;variant<3;variant++){
      const root=scene.getObjectByName(`eucalypt_${variant}`)!;
      const parts:T.Mesh[]=[];root.traverse(o=>{if(o instanceof T.Mesh)parts.push(o);});
      expect(parts).toHaveLength(2);
      let originalTriangles=0,farTriangles=0;
      for(let partIndex=0;partIndex<2;partIndex++){
        const original=parts[partIndex].geometry as T.BufferGeometry;
        const sourceIndices=original.index!.array.slice();
        const far=authoredDistantCanopyGeometry(scene,variant,partIndex===0?'bark':'foliage');
        const repeated=authoredDistantCanopyGeometry(scene,variant,partIndex===0?'bark':'foliage');
        expect(original.index!.array).toEqual(sourceIndices);
        expect(far.index!.array).toEqual(repeated.index!.array);
        original.computeBoundingBox();
        expect(far.userData.authoredCanopyLod).toBe(true);
        const actual=new T.Box3().setFromBufferAttribute(far.getAttribute('position') as T.BufferAttribute);
        for(const axis of ['x','y','z'] as const){
          expect(Math.abs(actual.min[axis]-original.boundingBox!.min[axis])).toBeLessThan(.4);
          expect(Math.abs(actual.max[axis]-original.boundingBox!.max[axis])).toBeLessThan(.4);
        }
        for(const name of ['position','normal','uv','color'])expect(far.getAttribute(name)).toBeDefined();
        expect(far.getAttribute('position').count).toBeLessThan(original.getAttribute('position').count);
        originalTriangles+=original.index!.count/3;farTriangles+=far.index!.count/3;
        if(partIndex===1)expect(far.index!.count/3%2).toBe(0); // complete two-face leaves
        if(partIndex===1){
          expect(far.index!.count/3).toBeGreaterThan(2500); // meaningful shadow cost omitted per distant tree
          expect(canopyCastsShadow('foliage','far')).toBe(false);
          expect(canopyCastsShadow('foliage','near')).toBe(true);
        }else expect(canopyCastsShadow('bark','far')).toBe(true);
        repeated.dispose();far.dispose();
      }
      expect(farTriangles).toBeGreaterThan(4500);
      expect(farTriangles).toBeLessThan(5000);
    }
  });

  it('selects the full tree at nearby and close inspection distances',()=>{
    const focus=new T.Vector3(0,0,0);
    expect(canopyIsNear(focus,new T.Vector3(CANOPY_NEAR_RADIUS_METRES-0.1,6,0))).toBe(true);
    expect(canopyIsNear(focus,new T.Vector3(CANOPY_NEAR_RADIUS_METRES+0.1,6,0))).toBe(false);
  });

  it('places each tree in one visual and shadow LOD as the camera moves',()=>{
    const scene=new T.Scene(),geometry=new T.BoxGeometry(.5,2,.5),material=new T.MeshStandardMaterial();
    const entries=[0,15].map(x=>({matrix:new T.Matrix4().makeTranslation(x,0,0)}));
    const near=instanceChunks(scene,geometry,material,entries,'near proof',canopyCastsShadow('foliage','near'),'near')[0];
    const far=instanceChunks(scene,geometry,material,entries,'far proof',canopyCastsShadow('foliage','far'),'far')[0];
    const camera=new T.OrthographicCamera(-20,20,14,-14,.1,180);
    camera.position.set(20,26,24);camera.lookAt(0,0,0);camera.updateMatrixWorld();
    updateSceneryVisibility(scene,camera);
    expect([near.count,far.count]).toEqual([1,1]);
    expect(near.castShadow).toBe(true);
    expect(far.castShadow).toBe(false);
    camera.position.set(35,26,24);camera.lookAt(15,0,0);camera.updateMatrixWorld();
    updateSceneryVisibility(scene,camera);
    expect([near.count,far.count]).toEqual([1,1]);
    const originMatrix=new T.Matrix4();near.getMatrixAt(0,originMatrix);
    expect(originMatrix.elements[12]).toBe(15);
  });
});

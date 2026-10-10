import {describe,it,expect} from 'vitest';
import * as T from 'three';
import {baselineBankDetailLayout,alignedBankDetailLayout,bankDetailEligible,BANK_DETAIL_CAPACITIES} from '../src/bank-litter-layout';
import {createGroundLitterField} from '../src/ground-litter-field';
import {groundLitterTreePositions} from '../src/scenery-layout';
import {trackDistance,terrainHeight} from '../src/site';
import {addBankMicrodetail,setBankMicrodetailVariant} from '../src/terrain-detail';

describe('bank litter follows the dry gum footprint',()=>{
  it('is deterministic, retains pebble placements and all instance quantities',()=>{
    const baseline=baselineBankDetailLayout(),aligned=alignedBankDetailLayout(baseline);
    expect(aligned).toEqual(alignedBankDetailLayout());
    expect(aligned[0]).toEqual(baseline[0]);
    expect(aligned.map(p=>p.length)).toEqual(baseline.map(p=>p.length));
    aligned.forEach((entries,kind)=>expect(entries.length).toBeLessThanOrEqual(BANK_DETAIL_CAPACITIES[kind]));
    for(const entries of aligned.slice(1))for(const p of entries){
      expect(bankDetailEligible(p.x,p.z)).toBe(true);
      expect(trackDistance(p.x,p.z)).toBeGreaterThanOrEqual(.65);
    }
  });
  it('concentrates leaves beneath gums while retaining a sparse open-ground share',()=>{
    const field=createGroundLitterField(groundLitterTreePositions());
    const baseline=baselineBankDetailLayout()[1],aligned=alignedBankDetailLayout()[1];
    const mean=(entries:typeof baseline)=>entries.reduce((sum,p)=>sum+field.at(p.x,p.z),0)/entries.length;
    expect(mean(aligned)).toBeGreaterThan(mean(baseline)*1.5);
    const open=aligned.filter(p=>field.at(p.x,p.z)<.05).length;
    expect(open).toBeGreaterThan(0);expect(open).toBeLessThan(aligned.length*.35);
  });
  it('rests geometry on actual terrain and restores identical A/B matrices without new batches',()=>{
    const scene=new T.Scene();addBankMicrodetail(scene,{variant:'original'});
    const meshes=scene.children as T.InstancedMesh[];
    const original=meshes.map(m=>Array.from(m.instanceMatrix.array));
    expect(meshes).toHaveLength(3);
    expect(setBankMicrodetailVariant(scene,'aligned')).toBe(true);
    const matrix=new T.Matrix4(),point=new T.Vector3();
    for(const mesh of meshes.slice(1)){
      const vertices=mesh.geometry.attributes.position;
      for(let i=0;i<mesh.count;i++){
        mesh.getMatrixAt(i,matrix);let minimum=Infinity;
        for(let v=0;v<vertices.count;v++){
          point.fromBufferAttribute(vertices,v).applyMatrix4(matrix);
          minimum=Math.min(minimum,point.y-terrainHeight(point.x,point.z));
        }
        expect(minimum).toBeGreaterThan(.00048);expect(minimum).toBeLessThan(.00052);
      }
    }
    expect(Array.from(meshes[0].instanceMatrix.array)).toEqual(original[0]);
    setBankMicrodetailVariant(scene,'original');
    expect(meshes.map(m=>Array.from(m.instanceMatrix.array))).toEqual(original);
    expect(scene.children).toHaveLength(3);
    for(const mesh of meshes){mesh.geometry.dispose();(mesh.material as T.Material).dispose();}
  });
});

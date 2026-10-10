import {describe,it,expect} from 'vitest';
import * as T from 'three';
import {loadGeometryModel} from './load-model';
import {authoredDistantCanopyGeometry,distantCanopyGeometry} from '../src/canopy-lod';

describe('authored crown cost evidence',()=>{
  it('compares actual old reduction and authored distance meshes without a machine-specific timing threshold',async()=>{
    const old=await loadGeometryModel('../../tests/assets/eucalypt-canopy-original.glb');
    const current=await loadGeometryModel('eucalypt-canopy.glb');
    let oldFar=0,newFar=0;
    const oldStart=performance.now();
    for(let variant=0;variant<3;variant++){
      const parts:T.Mesh[]=[];old.getObjectByName(`eucalypt_${variant}`)!.traverse(o=>{if(o instanceof T.Mesh)parts.push(o);});
      for(let i=0;i<parts.length;i++){
        const g=distantCanopyGeometry(parts[i].geometry,i===0?'bark':'foliage');
        oldFar+=g.index!.count/3;g.dispose();
      }
    }
    const oldMs=performance.now()-oldStart,newStart=performance.now();
    for(let variant=0;variant<3;variant++)for(const part of ['bark','foliage'] as const){
      const g=authoredDistantCanopyGeometry(current,variant,part);newFar+=g.index!.count/3;g.dispose();
    }
    const authoredMs=performance.now()-newStart;
    console.log('CANOPY_COST_REVIEW '+JSON.stringify({oldFarTriangles:oldFar,authoredFarTriangles:newFar,oldReductionMs:oldMs,authoredCloneMs:authoredMs,
      limits:'Node-only one-run preparation cost; not browser frame time or device acceptance.'}));
    expect(newFar).toBeLessThan(oldFar);
  });
});

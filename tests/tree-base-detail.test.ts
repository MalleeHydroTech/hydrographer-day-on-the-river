import { describe, expect, it } from 'vitest';
import * as T from 'three';
import { soilStainedTreeGeometry, treeBarkStripGeometry, addTreeBaseDetail, TREE_BASE_DETAIL_BUDGET } from '../src/tree-base-detail';

const trees=Array.from({length:1800},(_,i)=>({x:(i%45)*3-65,z:Math.floor(i/45)*3-60,radius:1.7}));

describe('tree ground contact detail',()=>{
  it('tints only the lower bark without altering source geometry, UVs or upper foliage',()=>{
    const source=new T.BufferGeometry();
    source.setAttribute('position',new T.Float32BufferAttribute([0,9,0,.2,9.2,.1,0,10,0,0,15,0],3));
    source.setAttribute('uv',new T.Float32BufferAttribute([0,0,1,0,0,1,1,1],2));
    const before=Array.from(source.attributes.position.array);
    const result=soilStainedTreeGeometry(source,new T.Matrix4().makeTranslation(0,-9,0));
    expect(Array.from(result.attributes.position.array)).toEqual(before);
    expect(Array.from(result.attributes.uv.array)).toEqual(Array.from(source.attributes.uv.array));
    expect(source.attributes.color).toBeUndefined();
    expect(result.attributes.color.getX(0)).toBeLessThan(.99);
    expect(result.attributes.color.getX(0)).toBeGreaterThan(.80);
    for(const i of [2,3])for(const component of ['getX','getY','getZ'] as const)expect(result.attributes.color[component](i)).toBe(1);
  });

  it('conforms every bark-strip vertex to uneven sloping ground with a small curled clearance',()=>{
    const ground=(x:number,z:number)=>2+x*.4+z*.2+Math.sin(x*2)*.05;
    const geometry=treeBarkStripGeometry(trees,ground,()=>true),p=geometry.attributes.position;
    expect(geometry.userData.stripCount).toBe(TREE_BASE_DETAIL_BUDGET.strips);
    for(let i=0;i<p.count;i++){
      const clearance=p.getY(i)-ground(p.getX(i),p.getZ(i));
      expect(clearance).toBeGreaterThan(.0028);expect(clearance).toBeLessThan(.025);
    }
    expect(geometry.index!.count/3).toBe(TREE_BASE_DETAIL_BUDGET.triangles);
    expect(geometry.boundingSphere!.radius).toBeGreaterThan(0);
  });

  it('keeps paths clear even when a strip centre would fit but its end would cross the limit',()=>{
    const dense=Array.from({length:200},()=>({x:0,z:0,radius:1.7}));
    const unfiltered=treeBarkStripGeometry(dense,()=>1,()=>true).attributes.position;
    const end=TREE_BASE_DETAIL_BUDGET.segments*2+1;
    const centreX=(unfiltered.getX(0)+unfiltered.getX(end))/2,centreZ=(unfiltered.getZ(0)+unfiltered.getZ(end))/2;
    const permitted=(x:number,z:number)=>Math.abs(x-centreX)<.025&&Math.abs(z-centreZ)<.025;
    expect(permitted(centreX,centreZ)).toBe(true);
    const geometry=treeBarkStripGeometry(dense,()=>1,permitted);
    expect(geometry.userData.stripCount).toBe(0);
    expect(geometry.index!.count).toBe(0);
  });

  it('is deterministic and retains tree locations and collision radii',()=>{
    const before=JSON.stringify(trees),a=treeBarkStripGeometry(trees,()=>1,()=>true),b=treeBarkStripGeometry(trees,()=>1,()=>true);
    expect(Array.from(a.attributes.position.array)).toEqual(Array.from(b.attributes.position.array));
    expect(JSON.stringify(trees)).toBe(before);
  });

  it('shares bark maps and hides in inspection without adding per-tree materials',()=>{
    const map=new T.Texture(),source=new T.MeshStandardMaterial({map}),scene=new T.Scene();
    const mesh=addTreeBaseDetail(scene,trees,source);
    expect(mesh).toBeDefined();expect(scene.children).toHaveLength(1);
    expect(mesh!.material).not.toBe(source);expect(mesh!.material.map).toBe(map);
    expect(mesh!.userData.inspectionHidden).toBe(true);
    expect(mesh!.geometry.index!.count/3).toBeLessThanOrEqual(TREE_BASE_DETAIL_BUDGET.triangles);
    expect(source.vertexColors).toBe(false);
  });
});

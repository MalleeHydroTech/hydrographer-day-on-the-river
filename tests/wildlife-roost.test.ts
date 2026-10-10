import { describe, expect, it } from 'vitest';
import * as T from 'three';
import { NativeWildlife } from '../src/wildlife';
import { terrainHeight } from '../src/site';
import { random } from '../src/scenery';

describe('kookaburra river-gum roosts', () => {
  it('shares standing-gum bark, holds all six perch points and keeps the flight route usable', () => {
    const scene=new T.Scene(),kit=new T.Group(),treeKit=new T.Group();
    const map=new T.Texture(),normalMap=new T.Texture(),roughnessMap=new T.Texture();
    const sourceBark=new T.MeshStandardMaterial({map,normalMap,roughnessMap});
    sourceBark.name='River gum bark';
    treeKit.add(new T.Mesh(new T.BoxGeometry(),sourceBark));
    for(const name of ['kookaburra','kangaroo','snake','murray_cod']) {
      const model=new T.Group();model.name=name;
      if(name==='kookaburra')for(const part of ['wing_L','wing_R','kookaburra_head']){
        const joint=new T.Group();joint.name=part;model.add(joint);
      }
      kit.add(model);
    }
    const wildlife=new NativeWildlife(scene,kit,new T.Group(),treeKit);
    const roosts=scene.children.filter(child=>child.name==='Kookaburra roosts');
    expect(roosts).toHaveLength(1);
    const mesh=roosts[0] as T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>;
    expect(mesh.castShadow).toBe(true);
    expect(mesh.material.map).toBe(map);
    expect(mesh.material.normalMap).toBe(normalMap);
    expect(mesh.material.roughnessMap).toBe(roughnessMap);
    expect(mesh.material.vertexColors).toBe(true);
    const geometry=mesh.geometry,position=geometry.getAttribute('position') as T.BufferAttribute;
    expect(geometry.getAttribute('uv').count).toBe(position.count);
    expect(geometry.getAttribute('color').count).toBe(position.count);
    expect(geometry.index!.count/3).toBeLessThanOrEqual(900);

    const rand=random(3509),sites=[[-11,1],[-5,-7],[-19,-17],[13,3],[18,22],[-18,24]];
    const perches=sites.map(([x,z])=>new T.Vector3(x,terrainHeight(x,z)+1.45+rand()*.75,z));
    for(const perch of perches) {
      let atTop=false,forkReach=false;
      for(let i=0;i<position.count;i++) {
        const dx=position.getX(i)-perch.x,dz=position.getZ(i)-perch.z,dy=perch.y-position.getY(i);
        if(Math.hypot(dx,dz)<1e-5&&Math.abs(dy)<1e-5)atTop=true;
        if(Math.hypot(dx,dz)>.25&&Math.hypot(dx,dz)<.8&&dy>0&&dy<.8)forkReach=true;
      }
      expect(atTop).toBe(true);
      expect(forkReach).toBe(true);
    }
    const birds=scene.children.filter(child=>child.name==='kookaburra');
    expect(birds).toHaveLength(3);
    for(let i=0;i<birds.length;i++)expect(birds[i].position.distanceTo(perches[i])).toBeLessThan(1e-6);

    wildlife.update(0,0,perches[0],true,.456,false);
    wildlife.update(20,1,new T.Vector3(100,0,100),true,.456,false);
    expect(perches.slice(1).some(point=>birds[0].position.distanceTo(point)<1e-6)).toBe(true);
  });
});

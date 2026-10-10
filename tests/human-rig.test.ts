import {describe,it,expect} from 'vitest';
import * as T from 'three';
import {prepareHuman,HUMAN_JOINTS,HUMAN_SOLES} from '../src/human-rig';
import {animateHuman,plantHumanFeet} from '../src/human-motion';
import {loadGeometryModel} from './load-model';

function fixture(){
  const scene=new T.Group(),root=new T.Group();root.name='hydrographer';scene.add(root);
  const bones=HUMAN_JOINTS.map(name=>{const bone=new T.Bone();bone.name=name;root.add(bone);return bone;});
  for(const [index,name] of HUMAN_SOLES.entries()){
    const point=new T.Object3D();point.name=name;
    point.position.set((index<4?-.1:.1)+(name.endsWith('outer')?.035:-.035),.01,name.includes('toe')?.18:-.05);
    bones[index<4?2:3].add(point);
  }
  const geometry=new T.BoxGeometry(.4,1.7,.25),count=geometry.attributes.position.count;
  const indices=new Uint16Array(count*4),weights=new Float32Array(count*4);
  for(let i=0;i<count;i++)weights[i*4]=1;
  geometry.setAttribute('skinIndex',new T.Uint16BufferAttribute(indices,4));
  geometry.setAttribute('skinWeight',new T.Float32BufferAttribute(weights,4));
  const mesh=new T.SkinnedMesh(geometry,new T.MeshStandardMaterial());root.add(mesh);
  root.updateMatrixWorld(true);mesh.bind(new T.Skeleton(bones));return {scene,root,mesh};
}

describe('standalone hydrographer rig',()=>{
  it('caches inert morph wrappers while sharing base buffers and preserving geometry metadata',()=>{
    const {scene,mesh}=fixture(),source=mesh.geometry,count=source.attributes.position.count;
    source.morphAttributes.position=[new T.Float32BufferAttribute(new Float32Array(count*3),3)];
    source.morphAttributes.normal=[new T.Float32BufferAttribute(new Float32Array(count*3).fill(1e-8),3)];
    source.morphTargetsRelative=true;source.name='Garment source';source.userData={purpose:'garment'};
    source.setDrawRange(3,9);source.computeBoundingBox();source.computeBoundingSphere();
    mesh.morphTargetDictionary={blink:0};mesh.morphTargetInfluences=[0];
    const first=prepareHuman(scene),second=prepareHuman(scene),skins:T.SkinnedMesh[]=[];
    for(const root of [first,second])root.traverse(object=>{if(object instanceof T.SkinnedMesh)skins.push(object);});
    const geometry=skins[0].geometry;
    expect(geometry).not.toBe(source);expect(geometry).toBe(skins[1].geometry);
    expect(geometry.index).toBe(source.index);
    for(const name of Object.keys(source.attributes))expect(geometry.getAttribute(name)).toBe(source.getAttribute(name));
    expect(geometry.name).toBe(source.name);expect(geometry.groups).toEqual(source.groups);
    expect(geometry.drawRange).toEqual(source.drawRange);expect(geometry.userData).toEqual(source.userData);
    expect(geometry.boundingBox).toEqual(source.boundingBox);expect(geometry.boundingSphere).toEqual(source.boundingSphere);
    expect(geometry.morphAttributes).toEqual({});expect(skins[0].morphTargetDictionary).toBeUndefined();
    expect(skins[0].morphTargetInfluences).toBeUndefined();
    expect(source.morphAttributes.position).toHaveLength(1);expect(source.morphAttributes.normal).toHaveLength(1);
    expect(mesh.morphTargetDictionary).toEqual({blink:0});expect(mesh.morphTargetInfluences).toEqual([0]);
  });
  it.each(['position','normal','colour','unknown','nonfinite','absolute-zero'])('retains meaningful or unrecognised %s morphs',kind=>{
    const {scene,mesh}=fixture(),source=mesh.geometry,count=source.attributes.position.count;
    const positions=new T.Float32BufferAttribute(new Float32Array(count*3),3);
    const normals=new T.Float32BufferAttribute(new Float32Array(count*3),3);
    source.morphAttributes.position=[positions];source.morphAttributes.normal=[normals];
    source.morphTargetsRelative=kind!=='absolute-zero';
    if(kind==='position')positions.setX(0,1e-8);
    if(kind==='normal')normals.setXY(0,1.5e-7,1.5e-7);
    if(kind==='colour')source.morphAttributes.color=[new T.Float32BufferAttribute(new Float32Array(count*3),3)];
    if(kind==='unknown')Object.assign(source.morphAttributes,{futureChannel:[positions]});
    if(kind==='nonfinite')normals.setX(0,NaN);
    mesh.morphTargetDictionary={blink:0};mesh.morphTargetInfluences=[0];
    const human=prepareHuman(scene);let geometry:T.BufferGeometry|undefined;
    human.traverse(object=>{if(object instanceof T.SkinnedMesh)geometry=object.geometry;});
    expect(geometry).toBe(source);
  });
  it('loads the actual Blender skin and keeps all deformed vertices finite throughout walking',async()=>{
    const model=prepareHuman(await loadGeometryModel('hydrographer-hands-boots-20261005.glb'));
    const rest=new T.Box3().setFromObject(model,true),size=rest.getSize(new T.Vector3());
    expect(size.y).toBeGreaterThan(1.78);expect(size.y).toBeLessThan(1.87);
    expect(size.x).toBeGreaterThan(.5);expect(size.x).toBeLessThan(.8);
    const meshes:T.SkinnedMesh[]=[];model.traverse(o=>{if(o instanceof T.SkinnedMesh)meshes.push(o);});
    const sample=new T.Vector3();
    for(const slope of [0,.18])for(const time of [0,.08,.16,.24,.32,.4,.48,.56]){
      const ground=(x:number,z:number)=>slope*(x-z*.7);
      model.position.set(0,0,0);model.rotation.y=.4;animateHuman(model,time,true);plantHumanFeet(model,ground);model.updateMatrixWorld(true);
      let minimum=Infinity,maximum=0;
      for(const mesh of meshes){
        mesh.skeleton.update();
        for(let i=0;i<mesh.geometry.attributes.position.count;i++){
          mesh.getVertexPosition(i,sample);sample.applyMatrix4(mesh.matrixWorld);
          minimum=Math.min(minimum,sample.y-ground(sample.x,sample.z));maximum=Math.max(maximum,sample.length());
        }
      }
      expect(minimum,`sole penetration at phase ${time}, slope ${slope}`).toBeGreaterThan(-.001);
      expect(maximum).toBeLessThan(2.1);
    }
  });
  it('clones skeleton ownership and poses independently',()=>{
    const {scene,root,mesh}=fixture(),first=prepareHuman(scene),second=prepareHuman(scene);
    const skins:T.SkinnedMesh[]=[];first.traverse(o=>{if(o instanceof T.SkinnedMesh)skins.push(o);});
    expect(skins[0].skeleton).not.toBe(mesh.skeleton);
    expect(skins[0].skeleton.bones[0]).toBe(first.getObjectByName('leg_L'));
    animateHuman(first,.14,true);
    expect(first.getObjectByName('leg_L')!.quaternion.equals(second.getObjectByName('leg_L')!.quaternion)).toBe(false);
    expect(root.getObjectByName('leg_L')!.rotation.x).toBe(0);
  });
  it('requires all eight sole corners and a skinned mesh',()=>{
    const {scene,root,mesh}=fixture();root.getObjectByName(HUMAN_SOLES[7])!.removeFromParent();
    expect(()=>prepareHuman(scene)).toThrow(/sole_R_heel_outer/);
    const complete=fixture();complete.mesh.removeFromParent();expect(()=>prepareHuman(complete.scene)).toThrow(/skinned/);
    expect(mesh.skeleton.bones).toHaveLength(8);
  });
  it('rejects invalid weights instead of showing an exploding mesh',()=>{
    const {scene,mesh}=fixture();mesh.geometry.attributes.skinWeight.setX(0,NaN);
    expect(()=>prepareHuman(scene)).toThrow(/weights are invalid/);
  });
  it('plants the lowest authored sole corner on a cross-slope through the walk cycle',()=>{
    const human=prepareHuman(fixture().scene),height=(x:number,z:number)=>.8+.2*x-.13*z;
    for(const time of [0,.08,.16,.24,.32,.4,.48]){
      human.position.set(3,2,4);human.rotation.y=.7;animateHuman(human,time,true);plantHumanFeet(human,height);human.updateMatrixWorld(true);
      const clearances=HUMAN_SOLES.map(name=>{const p=human.getObjectByName(name)!.getWorldPosition(new T.Vector3());return p.y-height(p.x,p.z);});
      expect(Math.min(...clearances)).toBeCloseTo(0,9);
      expect(clearances.every(value=>value>=-1e-9)).toBe(true);
    }
  });
});

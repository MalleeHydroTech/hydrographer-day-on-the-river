import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import * as T from 'three';
import {prepareHuman,HUMAN_JOINTS,HUMAN_SOLES} from '../src/human-rig';
import {animateHuman,plantHumanFeet} from '../src/human-motion';
import {loadGeometryModel} from './load-model';

const candidate='hydrographer-hands-boots-20261005.glb';

describe('anatomical human candidate asset contract',()=>{
  it('keeps the browser draw, texture and transfer budget with embedded PBR inputs',()=>{
    const bytes=readFileSync(new URL(`../public/models/${candidate}`,import.meta.url));
    const length=bytes.readUInt32LE(12),asset=JSON.parse(bytes.subarray(20,20+length).toString());
    const primitives=asset.meshes.flatMap((mesh:{primitives:unknown[]})=>mesh.primitives);
    const triangles=primitives.reduce((sum:number,primitive:{indices:number})=>sum+asset.accessors[primitive.indices].count/3,0);
    expect(bytes.byteLength).toBeLessThan(6_200_000);
    expect(triangles).toBeLessThanOrEqual(45_000);
    expect(primitives).toHaveLength(9);
    expect(asset.skins).toHaveLength(1);
    expect(asset.skins[0].joints).toHaveLength(12);
    expect(asset.images).toHaveLength(15);
    expect(asset.images.every((image:{uri?:string;bufferView?:number})=>!image.uri&&Number.isInteger(image.bufferView))).toBe(true);
    const root=asset.nodes.find((node:{name:string})=>node.name==='hydrographer');
    expect(root.extras.anatomySourceSha256).toBe('8e761e6624b8f54536409135d1636da63b32486a90d4897f84e121d144f6fb4c');
    expect(root.extras.provenance).toContain('CC0-1.0');
    for(const name of ['skin','cloth','leather']){
      const material=asset.materials.find((item:{name:string})=>item.name===`Hydrographer ${name}`);
      expect(material.pbrMetallicRoughness.baseColorTexture).toBeDefined();
      expect(material.pbrMetallicRoughness.metallicRoughnessTexture).toBeDefined();
      expect(material.normalTexture).toBeDefined();
    }
  });

  it('deforms real torso and head skin with the new joints and returns exactly to the survey pose',async()=>{
    const human=prepareHuman(await loadGeometryModel(candidate));
    const skins:T.SkinnedMesh[]=[];human.traverse(object=>{if(object instanceof T.SkinnedMesh)skins.push(object);});
    animateHuman(human,0,false);human.updateMatrixWorld(true);
    const samples:{skin:T.SkinnedMesh;index:number;region:string;rest:T.Vector3}[]=[];
    for(const skin of skins){
      skin.skeleton.update();
      const weights=skin.geometry.attributes.skinWeight,indices=skin.geometry.attributes.skinIndex;
      for(let index=0;index<weights.count;index++){
        let head=0,torso=0;
        for(let k=0;k<4;k++){
          const name=skin.skeleton.bones[indices.getComponent(index,k)].name;
          if(name==='head')head+=weights.getComponent(index,k);
          if(name==='spine'||name==='chest')torso+=weights.getComponent(index,k);
        }
        if(head>.5||torso>.5)samples.push({skin,index,region:head>.5?'head':'torso',
          rest:skin.getVertexPosition(index,new T.Vector3()).applyMatrix4(skin.matrixWorld)});
      }
    }
    const moved={head:0,torso:0},counts={head:0,torso:0},vertex=new T.Vector3();
    animateHuman(human,.14,true);human.updateMatrixWorld(true);skins.forEach(skin=>skin.skeleton.update());
    for(const sample of samples){
      sample.skin.getVertexPosition(sample.index,vertex).applyMatrix4(sample.skin.matrixWorld);
      expect(vertex.toArray().every(Number.isFinite)).toBe(true);
      const region=sample.region as keyof typeof moved;
      moved[region]=Math.max(moved[region],vertex.distanceTo(sample.rest));counts[region]++;
    }
    expect(counts.head).toBeGreaterThan(100);expect(counts.torso).toBeGreaterThan(100);
    expect(moved.head).toBeGreaterThan(.002);expect(moved.torso).toBeGreaterThan(.002);
    expect(Math.max(moved.head,moved.torso)).toBeLessThan(.06);
    animateHuman(human,0,false);human.updateMatrixWorld(true);skins.forEach(skin=>skin.skeleton.update());
    for(const sample of samples){
      sample.skin.getVertexPosition(sample.index,vertex).applyMatrix4(sample.skin.matrixWorld);
      expect(vertex.distanceTo(sample.rest)).toBeLessThan(1e-7);
    }
  });

  it('exports the actual skin and orange/olive clothing colours, not all-white placeholder attributes',async()=>{
    const model=await loadGeometryModel(candidate),meshes:T.SkinnedMesh[]=[];
    model.traverse(object=>{if(object instanceof T.SkinnedMesh)meshes.push(object);});
    expect(meshes).toHaveLength(9);
    const ranges=['skin','cloth'].map(name=>{
      const mesh=meshes.find(item=>(item.material as T.Material).name===`Hydrographer ${name}`)!;
      expect(mesh).toBeDefined();
      const colour=mesh.geometry.getAttribute('color');expect(colour).toBeDefined();
      let min=1,max=0,orange=0,olive=0;
      for(let i=0;i<colour.count;i++){
        const r=colour.getX(i),g=colour.getY(i),b=colour.getZ(i);
        min=Math.min(min,r);max=Math.max(max,r);
        if(r>.5&&g<.3&&b<.1)orange++;
        if(g>r&&r>.1&&b<r)olive++;
      }
      return {min,max,orange,olive};
    });
    expect(ranges[0].min).toBeLessThan(.4);expect(ranges[0].max).toBeGreaterThan(.45);
    expect(ranges[0].max).toBeLessThan(.8);
    expect(ranges[1].orange).toBeGreaterThan(1000);
    expect(ranges[1].olive).toBeGreaterThan(1000);
    expect(ranges[1].max).toBeLessThan(.8);
  });

  it('preserves unchanged left-hand and upper-chest corners plus all joint and sole transforms',async()=>{
    const original=await loadGeometryModel('hydrographer-collar-20261005.glb');
    const refined=await loadGeometryModel(candidate);
    function corners(model:T.Object3D){
      const result:string[]=[];
      model.traverse(object=>{
        if(!(object instanceof T.SkinnedMesh))return;
        object.skeleton.update();const g=object.geometry,point=new T.Vector3();
        for(let corner=0;corner<g.index!.count;corner++){
          const index=g.index!.getX(corner),values:number[]=[];
          object.getVertexPosition(index,point).applyMatrix4(object.matrixWorld);
          // Anatomical right (negative X) and boot shapes were intentionally
          // corrected. The opposite hand and chest remain the accepted source.
          if(!((point.y>1.32&&point.y<1.58)||
            (point.x>.205&&point.y>.84&&point.y<1.065)))continue;
          for(const name of ['position','normal','skinIndex','skinWeight']){
            const attribute=g.getAttribute(name);
            for(let k=0;k<attribute.itemSize;k++)values.push(attribute.getComponent(index,k));
          }
          for(const name of ['position','normal'] as const){
            const attribute=g.morphAttributes[name]?.[0];
            for(let k=0;k<3;k++)values.push(attribute?.getComponent(index,k)??0);
          }
          result.push(values.map(value=>Math.round(value*1e6)).join(','));
        }
      });
      return result.sort();
    }
    expect(corners(refined)).toEqual(corners(original));
    for(const name of [...HUMAN_JOINTS,'spine','chest','head',...HUMAN_SOLES]){
      const before=original.getObjectByName(name)!,after=refined.getObjectByName(name)!;
      expect(after.matrix.toArray()).toEqual(before.matrix.toArray());
    }
  });

  it('binds the face atlas and isolated felt material to their intended UV channels',()=>{
    const bytes=readFileSync(new URL(`../public/models/${candidate}`,import.meta.url));
    const asset=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)).toString());
    const skin=asset.materials.find((m:{name:string})=>m.name==='Hydrographer skin');
    expect(skin.pbrMetallicRoughness.baseColorTexture.texCoord).toBe(1);
    expect(skin.pbrMetallicRoughness.metallicRoughnessTexture.texCoord).toBe(1);
    const hatIndex=asset.materials.findIndex((m:{name:string})=>m.name==='Hydrographer hat felt and leather');
    const hat=asset.materials[hatIndex];
    expect(hat.normalTexture.texCoord??0).toBe(0);
    expect(hat.pbrMetallicRoughness.metallicRoughnessTexture.texCoord??0).toBe(0);
    expect(hat.pbrMetallicRoughness.metallicFactor).toBe(0);
    const primitive=asset.meshes.flatMap((m:{primitives:any[]})=>m.primitives).find((p:{material:number})=>p.material===hatIndex);
    expect(primitive.attributes.COLOR_0).toBeDefined();
    expect(asset.accessors[primitive.attributes.POSITION].count).toBe(884);
  });

  it('retains original physical joints and plants actual deformed vertices across gait and slope',async()=>{
    const original=prepareHuman(await loadGeometryModel('hydrographer.glb'));
    const human=prepareHuman(await loadGeometryModel(candidate));
    for(const name of HUMAN_JOINTS){
      expect(human.getObjectByName(name)!.getWorldPosition(new T.Vector3()).distanceTo(
        original.getObjectByName(name)!.getWorldPosition(new T.Vector3()))).toBeLessThan(0.000005);
    }
    for(const name of HUMAN_SOLES)expect(human.getObjectByName(name)).toBeDefined();
    const skins:T.SkinnedMesh[]=[];
    human.traverse(object=>{if(object instanceof T.SkinnedMesh)skins.push(object);});
    const vertex=new T.Vector3();
    for(const slope of [0,.18])for(const time of [0,.08,.16,.24,.32,.40,.48,.56]){
      const ground=(x:number,z:number)=>slope*(x-z*.7);
      human.position.set(0,0,0);human.rotation.y=.4;
      animateHuman(human,time,true);plantHumanFeet(human,ground);human.updateMatrixWorld(true);
      let minimum=Infinity,maximum=0;
      for(const skin of skins){
        skin.skeleton.update();
        for(let index=0;index<skin.geometry.attributes.position.count;index++){
          skin.getVertexPosition(index,vertex);vertex.applyMatrix4(skin.matrixWorld);
          minimum=Math.min(minimum,vertex.y-ground(vertex.x,vertex.z));
          maximum=Math.max(maximum,vertex.length());
        }
      }
      expect(minimum,`sole penetration: time ${time}, slope ${slope}`).toBeGreaterThan(-.001);
      expect(maximum).toBeLessThan(2.1);
    }
  });
});

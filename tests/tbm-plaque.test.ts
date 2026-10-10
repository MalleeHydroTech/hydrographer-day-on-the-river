import {describe,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {seatTbmPlaque,TBM_PLAQUE} from '../src/tbm-plaque';
import {TBM_PAINT_METRES} from '../src/field-wayfinding';

describe('TBM identity plaque seating',()=>{
  it('accepts the actual exported Blender tag, including its mesh-local offset',()=>{
    const file=readFileSync(new URL('../public/models/river-duty-kit.glb',import.meta.url));
    const jsonSize=file.readUInt32LE(12),gltf=JSON.parse(file.subarray(20,20+jsonSize).toString()),binaryStart=28+jsonSize;
    const record=gltf.nodes.find((n:{name:string})=>n.name==='reference_bolt'),root=new T.Group();
    for(const child of record.children){
      const node=gltf.nodes[child],holder=new T.Group();holder.position.fromArray(node.translation??[0,0,0]);root.add(holder);
      for(const primitive of gltf.meshes[node.mesh].primitives){
        const accessor=gltf.accessors[primitive.attributes.POSITION],view=gltf.bufferViews[accessor.bufferView],positions:number[]=[];
        expect(accessor.componentType).toBe(5126);
        for(let i=0;i<accessor.count;i++)for(let axis=0;axis<3;axis++)positions.push(file.readFloatLE(binaryStart+(view.byteOffset??0)+(accessor.byteOffset??0)+i*(view.byteStride??12)+axis*4));
        const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));holder.add(new T.Mesh(geometry,new T.MeshStandardMaterial()));
      }
    }
    root.position.y=2.5;root.rotation.y=.4;
    const floor=new T.PlaneGeometry(2,2);floor.rotateX(-Math.PI/2);floor.translate(0,2.492,0);
    const rock=new T.Mesh(floor,new T.MeshStandardMaterial()),scene=new T.Scene();scene.add(root,rock);
    expect(seatTbmPlaque(root,rock,{x:0,z:0}).vertices).toBeGreaterThan(30);
  });
  it('keeps the 2.500 m bolt fixed and provides a 20 mm rock gap beside the solid triangle',()=>{
    const bolt=new T.CylinderGeometry(.0104,.0104,.009,6).translate(0,-.0045,0).toNonIndexed();
    const plate=new T.BoxGeometry(.106,.0015,.039).translate(.091,-.007,-.025).toNonIndexed();
    const source=mergeGeometries([bolt,plate])!,original=Array.from(source.attributes.position.array);
    const mesh=new T.Mesh(source,new T.MeshStandardMaterial()),root=new T.Group();root.add(mesh);root.position.set(-.0147,2.5,5.485);root.rotation.y=.4;
    const point={x:root.position.x,z:root.position.z},g=new T.PlaneGeometry(2,2,16,16);g.rotateX(-Math.PI/2);
    const rp=g.attributes.position;for(let i=0;i<rp.count;i++)rp.setY(i,2.492+rp.getX(i)*.007);g.translate(point.x,0,point.z);g.computeVertexNormals();
    const rock=new T.Mesh(g,new T.MeshStandardMaterial()),scene=new T.Scene();scene.add(rock,root);
    seatTbmPlaque(root,rock,point);root.updateMatrixWorld(true);
    const p=mesh.geometry.attributes.position,tag=new T.Box3();let maxBolt=-Infinity;
    for(let i=0;i<p.count;i++){
      if(original[i*3]>.025)tag.expandByPoint(new T.Vector3().fromBufferAttribute(p,i).applyMatrix4(mesh.matrixWorld));
      else{expect(p.getX(i)).toBe(original[i*3]);expect(p.getY(i)).toBe(original[i*3+1]);expect(p.getZ(i)).toBe(original[i*3+2]);maxBolt=Math.max(maxBolt,new T.Vector3().fromBufferAttribute(p,i).applyMatrix4(mesh.matrixWorld).y);}
    }
    expect(maxBolt).toBeCloseTo(2.500,6);
    expect(tag.min.x-point.x-.075).toBeCloseTo(.020,6);
    expect(tag.max.z-point.z).toBeCloseTo(TBM_PAINT_METRES.height/3,6);
    expect(tag.getSize(new T.Vector3()).x).toBeCloseTo(.106,6);expect(tag.getSize(new T.Vector3()).z).toBeCloseTo(.039,6);
    expect(Array.from(source.attributes.position.array)).toEqual(original);
    const expectedLowRock=2.492+(TBM_PLAQUE.x-.053)*.007;
    expect(tag.min.y-expectedLowRock).toBeCloseTo(.00015,6);
    expect(mesh.material).toBeInstanceOf(T.MeshStandardMaterial);
  });
});

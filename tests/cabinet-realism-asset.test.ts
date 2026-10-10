import {readFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';
import * as T from 'three';
import {loadGeometryModel} from './load-model';

const bytes=readFileSync(new URL('../public/models/station-cabinet.glb',import.meta.url));
const length=bytes.readUInt32LE(12);
const document=JSON.parse(bytes.subarray(20,20+length).toString());

describe('manufactured cabinet asset',()=>{
  it('uses clipped print so transparent label margins cannot cover nearby controls',()=>{
    const print=document.materials.find((material:{name?:string})=>material.name==='Station printed equipment atlas');
    expect(print).toBeDefined();
    expect(print.alphaMode).toBe('MASK');
    expect(print.alphaCutoff??.5).toBe(.5);
    expect(print.pbrMetallicRoughness.baseColorTexture).toBeDefined();
    const texture=document.textures[print.pbrMetallicRoughness.baseColorTexture.index];
    const image=document.images[texture.source];
    const view=document.bufferViews[image.bufferView];
    const imageStart=28+length+(view.byteOffset??0);
    // Read the exported PNG header. Source-map dimensions alone do not prove
    // that a packed Blender file exported the intended atlas.
    expect(bytes.subarray(imageStart+1,imageStart+4).toString()).toBe('PNG');
    expect(bytes.readUInt32BE(imageStart+16)).toBe(2048);
    expect(bytes.readUInt32BE(imageStart+20)).toBe(512);
    const index=document.materials.indexOf(print);
    const primitives=document.meshes.flatMap((mesh:{primitives:{material:number}[]})=>mesh.primitives).filter((primitive:{material:number})=>primitive.material===index);
    expect(primitives.length).toBeGreaterThan(2);
    for(const primitive of primitives){
      expect(primitive.attributes.TEXCOORD_0).toBeDefined();
      expect(primitive.attributes.COLOR_0).toBeDefined();
    }
  });

  it('packs spatially varied roughness into the cabinet metal and moulded surfaces',()=>{
    for(const family of ['galvanized','powder','abs']){
      const material=document.materials.find((item:{name?:string})=>item.name===`Station physical ${family}`);
      expect(material, family).toBeDefined();
      expect(material.pbrMetallicRoughness.metallicRoughnessTexture, family).toBeDefined();
    }
    const triangleCount=document.meshes.flatMap((mesh:{primitives:{indices:number}[]})=>mesh.primitives)
      .reduce((total:number,primitive:{indices:number})=>total+document.accessors[primitive.indices].count/3,0);
    expect(triangleCount).toBeLessThan(145000);
    expect(bytes.byteLength).toBeLessThan(9_500_000);
  });

  it('moves the folded returns and printed service sheet with the original door',async()=>{
    const scene=await loadGeometryModel('station-cabinet.glb');
    const door=scene.getObjectByName('cabinet_door_hinge')!;
    const body=scene.getObjectByName('station_cabinet')!;
    const screen=scene.getObjectByName('logger_screen')!;
    scene.updateMatrixWorld(true);
    const screenBefore=screen.matrixWorld.clone();
    const doorBoundsBefore=new T.Box3().setFromObject(door);
    expect(door.children.some(child=>child.name.includes('printed_equipment'))).toBe(true);
    door.rotation.y=-1.95;
    scene.updateMatrixWorld(true);
    const doorBoundsAfter=new T.Box3().setFromObject(door);
    expect(doorBoundsAfter.equals(doorBoundsBefore)).toBe(false);
    expect(screen.matrixWorld.equals(screenBefore)).toBe(true);
    expect(body.getObjectByName('wl3100_screen')).toBeDefined();
    const outlet=body.getObjectByName('hs40_river_outlet');
    expect(outlet).toBeDefined();
    outlet!.position.toArray().forEach((value,index)=>expect(value).toBeCloseTo([-.145,.056,.025][index],6));
  });
});

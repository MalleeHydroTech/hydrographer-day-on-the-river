import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';

const bytes=readFileSync(new URL('../public/models/hydrographer-hands-boots-20261005.glb',import.meta.url));
const asset=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)).toString());

describe('authored eye material export',()=>{
  it('binds the eye atlas to the eye surfaces and preserves their vertex colours',()=>{
    const index=asset.materials.findIndex((m:{name:string})=>m.name==='Hydrographer anatomical eyes');
    expect(index).toBeGreaterThanOrEqual(0);
    const material=asset.materials[index].pbrMetallicRoughness;
    expect(material.roughnessFactor).toBeCloseTo(.23);
    expect(material.metallicFactor).toBe(0);
    expect(material.baseColorTexture.texCoord??0).toBe(0);
    const primitives=asset.meshes.flatMap((m:{primitives:any[]})=>m.primitives).filter((p:{material:number})=>p.material===index);
    expect(primitives).toHaveLength(1);
    const eye=primitives[0];
    expect(asset.accessors[eye.indices].count/3).toBe(1152);
    expect(eye.attributes.COLOR_0).toBeDefined();
    expect(eye.attributes.TEXCOORD_0).toBeDefined();
    expect(eye.attributes.JOINTS_0).toBeDefined();
    expect(eye.attributes.WEIGHTS_0).toBeDefined();
    const image=asset.images[asset.textures[material.baseColorTexture.index].source];
    expect(image.mimeType).toBe('image/jpeg');
    expect(image.bufferView).toBeTypeOf('number');
    expect(image.uri).toBeUndefined();
  });

  it('retains blink and the bounded browser asset cost',()=>{
    expect(asset.skins[0].joints).toHaveLength(12);
    expect(asset.meshes[0].extras.targetNames).toEqual(['blink']);
    const primitives=asset.meshes.flatMap((m:{primitives:any[]})=>m.primitives);
    expect(primitives).toHaveLength(9);
    expect(asset.images).toHaveLength(15);
    expect(primitives.reduce((total:number,p:{indices:number})=>total+asset.accessors[p.indices].count/3,0)).toBe(44_988);
    expect(bytes.length).toBeLessThan(6_100_000);
  });
});

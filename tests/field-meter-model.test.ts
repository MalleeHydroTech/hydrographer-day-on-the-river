import {describe,it,expect} from 'vitest';
import {Box3,Mesh,Vector3} from 'three';
import {readFileSync} from 'node:fs';
import {loadGeometryModel} from './load-model';

describe('WTW field-meter asset',()=>{
  it('loads as one portable Cond 3310 and TetraCon 325 assembly with an overlay target',async()=>{
    const scene=await loadGeometryModel('wtw-cond3310-field-meter.glb');
    const meter=scene.getObjectByName('field_meter_cond3310');
    const body=scene.getObjectByName('meter_body');
    const probe=scene.getObjectByName('tetracon_325_probe');
    const lead=meter?.children.find(node=>/coiled.*sensor.*lead/i.test(node.name));
    const screen=scene.getObjectByName('field_meter_display');
    expect(meter).toBeDefined();
    expect(meter?.userData.units).toBe('metres');
    expect(body?.parent).toBe(meter);
    expect(probe?.parent).toBe(meter);
    expect(lead?.parent).toBe(meter);
    expect(screen).toBeInstanceOf(Mesh);
    expect(probe?.position.x).toBeCloseTo(.14);
    const bodySize=new Box3().setFromObject(body!).getSize(new Vector3());
    expect(bodySize.x).toBeGreaterThanOrEqual(.079);
    expect(bodySize.x).toBeLessThan(.09);
    expect(bodySize.y).toBeGreaterThanOrEqual(.179);
    expect(bodySize.y).toBeLessThan(.19);
    expect(screen!.getWorldPosition(new Vector3()).z).toBeGreaterThan(0);
    let triangles=0;
    meter!.traverse(node=>{
      if(!(node instanceof Mesh))return;
      const geometry=node.geometry;
      triangles+=(geometry.index?.count??geometry.getAttribute('position').count)/3;
    });
    expect(triangles).toBeLessThan(25_000);
    expect(triangles).toBeGreaterThan(10_000);
  });

  it('embeds its original case grain in the game GLB',()=>{
    const file=readFileSync(new URL('../public/models/wtw-cond3310-field-meter.glb',import.meta.url));
    expect(file.subarray(0,4).toString()).toBe('glTF');
    const jsonLength=file.readUInt32LE(12);
    const gltf=JSON.parse(file.subarray(20,20+jsonLength).toString());
    expect(gltf.images?.length).toBeGreaterThan(0);
    expect(gltf.materials.some((mat:{name:string;pbrMetallicRoughness?:{baseColorTexture?:unknown}})=>
      mat.name.includes('Charcoal fine-grain case') && mat.pbrMetallicRoughness?.baseColorTexture)).toBe(true);
    expect(file.length).toBeLessThan(2_000_000);
  });
});

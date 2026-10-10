import {describe,expect,it} from 'vitest';
import * as T from 'three';
import {addGaugingSignpost,createGaugingSectionMarker,addTbmPaint,TBM_PAINT_METRES} from '../src/field-wayfinding';
import {SITE,terrainHeight,walkable} from '../src/site';

describe('physical field wayfinding',()=>{
  it('points each weathered arm towards its actual section without changing the river',()=>{
    const scene=new T.Scene(),sign=addGaugingSignpost(scene);sign.updateMatrixWorld(true);
    expect(walkable(sign.position.x,sign.position.z,false)).toBe(true);
    expect(sign.position.x).toBe(SITE.signpost.x);
    expect(sign.position.z).toBe(-41.5);
    expect(sign.position.z).toBe(SITE.signpost.z);
    expect(sign.position.z).toBeGreaterThan(SITE['shallow-section'].z);
    expect(sign.position.z).toBeLessThan(SITE['deep-section'].z);
    for(const [name,id] of [['GAUGING SECTION','deep-section'],['WADING SECTION','shallow-section']] as const){
      const arm=sign.getObjectByName(name)!;
      const direction=new T.Vector3(1,0,0).applyQuaternion(arm.quaternion);direction.y=0;direction.normalize();
      const expected=new T.Vector3(SITE[id].x-sign.position.x,0,SITE[id].z-sign.position.z).normalize();
      expect(direction.dot(expected)).toBeGreaterThan(.999);
    }
    const size=new T.Box3().setFromObject(sign).getSize(new T.Vector3());
    expect(size.y).toBeGreaterThan(1.8);expect(size.y).toBeLessThan(2.1);
    let triangles=0;
    sign.traverse(o=>{if(o instanceof T.Mesh){triangles+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3;expect(Array.from(o.geometry.attributes.position.array).every(Number.isFinite)).toBe(true);}});
    expect(triangles).toBeLessThan(4500);
  });
  it('keeps the launch marker on the bank beside the actual gauging approach',()=>{
    const marker=createGaugingSectionMarker(),section=SITE['deep-section'];
    expect(marker.userData.target).toBe('deep-section');
    expect(walkable(marker.position.x,marker.position.z,false)).toBe(true);
    expect(Math.hypot(marker.position.x-section.x,marker.position.z-section.z)).toBeLessThan(2);
    expect(marker.position.y).toBe(terrainHeight(marker.position.x,marker.position.z));
    expect(new T.Box3().setFromObject(marker).max.y-marker.position.y).toBeLessThan(1.3);
  });
  it('paints a solid 200/200/150 mm arrowhead on the existing rock without moving the contact',()=>{
    const scene=new T.Scene(),point=SITE['benchmark-2'];
    const geometry=new T.PlaneGeometry(2,2,6,6);geometry.rotateX(-Math.PI/2);geometry.translate(point.x,terrainHeight(point.x,point.z),point.z);
    const rock=new T.Mesh(geometry,new T.MeshStandardMaterial());scene.add(rock);
    const before=Array.from(geometry.attributes.position.array),paint=addTbmPaint(rock,point);
    expect(Array.from(geometry.attributes.position.array)).toEqual(before);
    expect(paint.geometry.attributes.position.count).toBeGreaterThan(0);
    expect(paint.material.polygonOffset).toBe(true);
    const bounds=new T.Box3().setFromObject(paint),size=bounds.getSize(new T.Vector3());
    expect(size.x).toBeCloseTo(.150,5);expect(size.z).toBeCloseTo(Math.sqrt(.2**2-.075**2),5);
    const p=paint.geometry.attributes.position,tip=new T.Vector3().fromBufferAttribute(p,0),left=new T.Vector3().fromBufferAttribute(p,78),right=new T.Vector3().fromBufferAttribute(p,90);
    expect(tip.distanceTo(left)).toBeCloseTo(.2,5);expect(tip.distanceTo(right)).toBeCloseTo(.2,5);expect(left.distanceTo(right)).toBeCloseTo(.15,5);
    expect(TBM_PAINT_METRES.equalSide).toBe(.2);
    const texture=paint.material.map as T.DataTexture,data=texture.image.data!;
    const alpha=Array.from(data).filter((_,i)=>i%4===3);
    expect(alpha.every(value=>value>0)).toBe(true);expect(alpha.filter(value=>value>=240).length/alpha.length).toBeGreaterThan(.97);
  });
});

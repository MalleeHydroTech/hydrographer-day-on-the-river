import {describe,it,expect} from 'vitest';
import * as T from 'three';
import {loadGeometryModel} from './load-model';

describe('exported river-gum canopy',()=>{
  it('retains three metric roots with buried collars and bounded detailed crowns',async()=>{
    const scene=await loadGeometryModel('eucalypt-canopy.glb');
    for(let variant=0;variant<3;variant++){
      const root=scene.getObjectByName(`eucalypt_${variant}`);expect(root).toBeDefined();
      const bounds=new T.Box3().setFromObject(root!),size=bounds.getSize(new T.Vector3());
      expect(bounds.min.y).toBeLessThan(-.3);expect(bounds.min.y).toBeGreaterThan(-.5);
      expect(size.y).toBeGreaterThan(6);expect(size.y).toBeLessThan(8.5);
      expect(size.x).toBeGreaterThan(5);expect(size.x).toBeLessThan(8);
      let triangles=0;
      root!.traverse(o=>{if(o instanceof T.Mesh){
        triangles+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3;
        expect(o.geometry.attributes.uv).toBeDefined();expect(o.geometry.attributes.color).toBeDefined();
        const p=o.geometry.attributes.position;
        for(let i=0;i<p.count;i++)if(!Number.isFinite(p.getX(i)+p.getY(i)+p.getZ(i)))throw new Error('Non-finite tree vertex');
      }});
      expect(triangles).toBeGreaterThan(15000);expect(triangles).toBeLessThan(22000);
    }
  });
});

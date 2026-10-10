import {describe,it,expect} from 'vitest';
import * as T from 'three';
import {curvedDryGrassGeometry,registerDryGrassReview,setDryGrassVariant} from '../src/dry-grass-geometry';
import {createSceneryLayout} from '../src/scenery-layout';
import {centre,halfWidth,trackDistance,SITE} from '../src/site';

function baseline(){
  const values:number[]=[];
  for(let i=0;i<9;i++){
    const a=i*2.4,x=Math.cos(a),z=Math.sin(a),h=.25+(i/8)*.38;
    values.push(x*.04,0,z*.04,x*.08+.035,0,z*.08,x*.28,h,z*.28);
  }
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(values,3));return g;
}
describe('fine curved dry-bank grasses',()=>{
  it('keeps the added all-world geometry budget bounded for actual deterministic placements',()=>{
    const rnd=createSceneryLayout().rnd;
    for(let i=0;i<9;i++)rnd(); // Retained original blade heights consume these draws.
    let count=0;
    for(let i=0;i<23000;i++){
      const near=i<7000,x=near?-42+rnd()*76:-105+rnd()*210,z=near?-75+rnd()*110:-105+rnd()*210;
      if(!near&&x>-42&&x<34&&z>-75&&z<35)continue;
      const edge=Math.abs(x-centre(z))-halfWidth(z);
      const clear=Object.values(SITE).some(p=>Math.hypot(p.x-x,p.z-z)<(p.id==='vehicle'?7.5:p.id==='shelter'?6:p.radius+1.8))||trackDistance(x,z)<2.5;
      const patch=.58+.24*Math.sin(x*.43+z*.15)*Math.cos(z*.31)+.18*Math.sin(x*.16-z*.27);
      if(edge<1||clear||rnd()>patch)continue;
      for(let draw=0;draw<5;draw++)rnd(); // scale, rotation and HSL
      count++;
    }
    expect(count*11).toBeLessThan(120000);
    console.info('DRY_GRASS_ALL_WORLD_COST', {instances:count,before:count*9,after:count*20,added:count*11});
  });
  it('uses twenty triangles inside conservative bounds, with low narrow blades and drooping tips',()=>{
    const original=baseline(),g=curvedDryGrassGeometry(original),p=g.attributes.position;
    expect(p.count).toBe(60);expect(g.boundingBox).toEqual(original.boundingBox);expect(g.boundingSphere).toEqual(original.boundingSphere);
    for(let i=0;i<p.count;i++)expect(original.boundingBox!.containsPoint(new T.Vector3().fromBufferAttribute(p,i))).toBe(true);
    for(let blade=0;blade<4;blade++){
      const offset=blade*15;
      const a=new T.Vector3().fromBufferAttribute(p,offset+2),b=new T.Vector3().fromBufferAttribute(p,offset+4);
      expect(a.distanceTo(b)).toBeLessThan(.020);
      expect(p.getY(offset+14)).toBeLessThan(p.getY(offset+8));
      expect(p.getY(offset)).toBe(0);
    }
    for(let i=0;i<p.count;i++)expect(p.getY(i)*1.7).toBeLessThan(.60);
    expect(Array.from(g.attributes.normal.array).every(Number.isFinite)).toBe(true);
  });
  it('swaps only geometry and restores original without changing transforms or material',()=>{
    const scene=new T.Scene(),original=baseline(),curved=curvedDryGrassGeometry(original),material=new T.MeshStandardMaterial();
    const mesh=new T.InstancedMesh(curved,material,3),matrix=new T.Matrix4().makeTranslation(2,3,4);mesh.setMatrixAt(0,matrix);scene.add(mesh);
    const transforms=Array.from(mesh.instanceMatrix.array);registerDryGrassReview(scene,original,curved,[mesh]);
    expect(setDryGrassVariant(scene,'original')).toBe(true);expect(mesh.geometry).toBe(original);
    setDryGrassVariant(scene,'curved');expect(mesh.geometry).toBe(curved);expect(mesh.material).toBe(material);
    expect(Array.from(mesh.instanceMatrix.array)).toEqual(transforms);expect(scene.children).toHaveLength(1);
  });
});

import {describe,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';

function asset(name:string,baseline=false){
  const bytes=readFileSync(new URL(baseline?`./assets/${name}`:`../public/models/${name}`,import.meta.url)),size=bytes.readUInt32LE(12);
  return {bytes,json:JSON.parse(bytes.subarray(20,20+size).toString()),binary:28+size};
}
type Node={name?:string;mesh?:number;children?:number[]};
type Primitive={indices:number;material:number;attributes:{POSITION:number;NORMAL:number;TEXCOORD_0:number;COLOR_0:number}};
const candidate=asset('eucalypt-canopy.glb');
function primitives(data:ReturnType<typeof asset>,root:Node):Primitive[]{
  return [...(root.mesh===undefined?[]:data.json.meshes[root.mesh].primitives),...(root.children??[]).flatMap(i=>primitives(data,data.json.nodes[i]))];
}
function collar(data:ReturnType<typeof asset>,name:string){
  const root=data.json.nodes.find((n:Node)=>n.name===name),points=new Set<string>();
  for(const primitive of primitives(data,root)){
    const accessor=data.json.accessors[primitive.attributes.POSITION],view=data.json.bufferViews[accessor.bufferView];
    for(let i=0;i<accessor.count;i++){
      const offset=data.binary+(view.byteOffset??0)+(accessor.byteOffset??0)+i*(view.byteStride??12);
      const xyz=[0,1,2].map(axis=>data.bytes.readFloatLE(offset+axis*4));
      if(xyz[1]<1.2)points.add(xyz.map(v=>v.toFixed(3)).join(','));
    }
  }return [...points].map(p=>p.split(',').map(Number));
}

describe('isolated river gum crown asset',()=>{
  it('retains three instanced roots and two material groups under a fixed topology/download budget',()=>{
    const roots=candidate.json.scenes[candidate.json.scene??0].nodes.map((i:number)=>candidate.json.nodes[i]);
    expect(roots.map((n:Node)=>n.name).sort()).toEqual(['eucalypt_0','eucalypt_0_far','eucalypt_1','eucalypt_1_far','eucalypt_2','eucalypt_2_far']);
    expect(candidate.bytes.length).toBeLessThan(5_000_000);
    expect(candidate.json.materials).toHaveLength(2);
    for(const root of roots){
      const groups=primitives(candidate,root);expect(groups).toHaveLength(2);
      const triangles=groups.reduce((sum,p)=>sum+candidate.json.accessors[p.indices].count/3,0);
      if(root.name?.endsWith('_far')){expect(triangles).toBeGreaterThan(4500);expect(triangles).toBeLessThan(5000);}
      else {expect(triangles).toBeGreaterThan(15000);expect(triangles).toBeLessThanOrEqual(16000);}
      for(const p of groups)for(const key of ['POSITION','NORMAL','TEXCOORD_0','COLOR_0'] as const)expect(p.attributes[key]).toBeDefined();
    }
  });

  it('preserves the buried collar and root origin while changing the crowns',()=>{
    const prior=asset('river-duty-kit-full-20260930.glb',true);
    for(const name of ['eucalypt_0','eucalypt_1','eucalypt_2']){
      const current=collar(candidate,name);expect(current.length).toBeGreaterThan(30);
      const previous=collar(prior,name);
      // Blender's reduction may select different buried heel vertices, while
      // the actual collar envelope and buried contact remain the same.
      for(let axis=0;axis<3;axis++)for(const aggregate of [Math.min,Math.max]){
        const a=aggregate(...current.map(p=>p[axis])),b=aggregate(...previous.map(p=>p[axis]));
        expect(Math.abs(a-b)).toBeLessThan(.015);
      }
      const oldRoot=prior.json.nodes.find((n:Node)=>n.name===name),newRoot=candidate.json.nodes.find((n:Node)=>n.name===name);
      for(const key of ['translation','rotation','scale','matrix'])expect(newRoot[key]).toEqual(oldRoot[key]);
      expect(Math.min(...current.map(p=>p[1]))).toBeLessThan(-.4);
    }
  });

  it('embeds all surface images rather than requiring per-instance texture fetches',()=>{
    expect(candidate.json.images).toHaveLength(6);
    for(const image of candidate.json.images){expect(image.uri).toBeUndefined();expect(image.bufferView).toBeTypeOf('number');}
    for(const material of candidate.json.materials){
      expect(material.normalTexture).toBeDefined();expect(material.pbrMetallicRoughness.baseColorTexture).toBeDefined();
      expect(material.pbrMetallicRoughness.metallicRoughnessTexture).toBeDefined();
    }
  });
});

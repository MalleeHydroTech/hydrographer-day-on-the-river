import {describe,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const {slimGlb} = await import(new URL('../scripts/slim-runtime-kit.mjs',import.meta.url).href) as {slimGlb:(bytes:Buffer,roots?:string[])=>{bytes:Buffer}};
const full=readFileSync(new URL('./assets/river-duty-kit-full-20260930.glb',import.meta.url));
const slim=readFileSync(new URL('../public/models/river-duty-kit.glb',import.meta.url));
const sha=(data:Buffer)=>createHash('sha256').update(data).digest('hex');
function decode(bytes:Buffer){const n=bytes.readUInt32LE(12);return {json:JSON.parse(bytes.subarray(20,20+n).toString()),binary:bytes.subarray(28+n)};}
const before=decode(full),after=decode(slim);
// This verifier does not use the exporter's index map. It follows decoded GLB references.
function rootSignature(data:ReturnType<typeof decode>,name:string){
  const j=data.json;
  const view=(index:number)=>{const {byteOffset=0,buffer,...properties}=j.bufferViews[index];return {...properties,bytes:sha(data.binary.subarray(byteOffset,byteOffset+properties.byteLength))};};
  const accessor=(index:number)=>{const {bufferView,...properties}=j.accessors[index];return {...properties,view:view(bufferView)};};
  const texture=(index:number)=>{const {source,sampler,...properties}=j.textures[index];const {bufferView,...image}=j.images[source];return {...properties,image:{...image,view:view(bufferView)},sampler:j.samplers[sampler]};};
  const material=(index:number)=>{
    const m=structuredClone(j.materials[index]);
    for(const info of [m.pbrMetallicRoughness?.baseColorTexture,m.pbrMetallicRoughness?.metallicRoughnessTexture,m.normalTexture,m.occlusionTexture,m.emissiveTexture])if(info)info.index=texture(info.index);
    return m;
  };
  const mesh=(index:number)=>{const {primitives,...properties}=j.meshes[index];return {...properties,primitives:primitives.map((p:{attributes:Record<string,number>;indices?:number;material?:number})=>({...p,attributes:Object.fromEntries(Object.entries(p.attributes).map(([key,value])=>[key,accessor(value)])),indices:p.indices===undefined?undefined:accessor(p.indices),material:p.material===undefined?undefined:material(p.material)}))};};
  const node=(index:number):unknown=>{const {children,mesh:meshIndex,...properties}=j.nodes[index];return {...properties,mesh:meshIndex===undefined?undefined:mesh(meshIndex),children:children?.map(node)};};
  const root=j.scenes[j.scene??0].nodes.find((index:number)=>j.nodes[index].name===name);
  return node(root);
}
const roots=['adv_tripod','benchmark_marker','field_ute','instrument_case','murray_cod','reference_bolt'];
describe('lossless slim runtime Blender kit',()=>{
  it('keeps only all six runtime roots and their complete unchanged subtrees',()=>{
    expect(after.json.scenes[after.json.scene??0].nodes.map((i:number)=>after.json.nodes[i].name)).toEqual(roots);
    for(const name of roots)expect(rootSignature(after,name)).toEqual(rootSignature(before,name));
  });
  it('preserves the byte-identical full authoring baseline and reproducible output',()=>{
    const receipt=JSON.parse(readFileSync(new URL('./assets/river-duty-kit-slim-receipt-20260930.json',import.meta.url),'utf8'));
    expect(sha(full)).toBe(receipt.sourceSha256);expect(sha(slim)).toBe(receipt.outputSha256);
    expect(slimGlb(full).bytes.equals(slim)).toBe(true);
    expect(full.length-slim.length).toBe(receipt.savedBytes);
    expect(slim.length).toBeLessThan(full.length-4_000_000);
    for(const name of ['eucalypt_0','eucalypt_1','eucalypt_2'])expect(before.json.nodes.some((n:{name:string})=>n.name===name)).toBe(true);
  });
  it('fails closed when a runtime root is missing',()=>{
    expect(()=>slimGlb(full,['missing_asset'])).toThrow(/Required unique root missing/);
  });
});

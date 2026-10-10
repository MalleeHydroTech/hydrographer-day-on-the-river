import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {resolve,dirname} from 'node:path';
export const REQUIRED_ROOTS=['adv_tripod','benchmark_marker','field_ute','instrument_case','murray_cod','reference_bolt'];
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export function parseGlb(bytes){
  if(bytes.readUInt32LE(0)!==0x46546c67||bytes.readUInt32LE(4)!==2||bytes.readUInt32LE(8)!==bytes.length)throw Error('Invalid GLB2 header');
  const jsonLength=bytes.readUInt32LE(12),binHeader=20+jsonLength;
  if(bytes.readUInt32LE(16)!==0x4e4f534a||bytes.readUInt32LE(binHeader+4)!==0x004e4942)throw Error('Expected JSON then BIN chunks');
  return {json:JSON.parse(bytes.subarray(20,binHeader).toString()),binary:bytes.subarray(binHeader+8,binHeader+8+bytes.readUInt32LE(binHeader))};
}
function ordered(set){return [...set].sort((a,b)=>a-b);}
function containsExtensions(value){return value&&typeof value==='object'&&(Object.hasOwn(value,'extensions')||Object.values(value).some(containsExtensions));}
/** Lossless pruning only. Refuse unsupported structures instead of silently changing them. */
export function slimGlb(bytes,rootNames=REQUIRED_ROOTS){
  const {json:source,binary}=parseGlb(bytes),j=structuredClone(source);
  if((j.animations?.length??0)||(j.skins?.length??0)||(j.cameras?.length??0)||containsExtensions(j))throw Error('Animated, skinned, camera or extended GLB requires a dedicated exporter');
  if(j.buffers.length!==1||j.buffers[0].uri)throw Error('Only one embedded buffer is supported');
  const scene=j.scenes[j.scene??0],roots=rootNames.map(name=>{
    const matches=scene.nodes.filter(i=>j.nodes[i].name===name);
    if(matches.length!==1)throw Error(`Required unique root missing: ${name}`);return matches[0];
  });
  const nodes=new Set(),meshes=new Set(),accessors=new Set(),materials=new Set(),textures=new Set(),images=new Set(),samplers=new Set(),views=new Set();
  const visit=i=>{if(nodes.has(i))return;nodes.add(i);const n=j.nodes[i];if(n.mesh!==undefined)meshes.add(n.mesh);for(const child of n.children??[])visit(child);};roots.forEach(visit);
  for(const i of meshes)for(const p of j.meshes[i].primitives){for(const a of Object.values(p.attributes))accessors.add(a);if(p.indices!==undefined)accessors.add(p.indices);if(p.material!==undefined)materials.add(p.material);for(const target of p.targets??[])for(const a of Object.values(target))accessors.add(a);}
  const textureInfos=material=>[material.pbrMetallicRoughness?.baseColorTexture,material.pbrMetallicRoughness?.metallicRoughnessTexture,material.normalTexture,material.occlusionTexture,material.emissiveTexture].filter(Boolean);
  for(const i of materials)for(const info of textureInfos(j.materials[i]))textures.add(info.index);
  for(const i of textures){const t=j.textures[i];if(t.source!==undefined)images.add(t.source);if(t.sampler!==undefined)samplers.add(t.sampler);}
  for(const i of images){if(j.images[i].uri)throw Error('External images are unsupported');views.add(j.images[i].bufferView);}
  for(const i of accessors){const a=j.accessors[i];if(a.bufferView!==undefined)views.add(a.bufferView);if(a.sparse){views.add(a.sparse.indices.bufferView);views.add(a.sparse.values.bufferView);}}
  const sets={nodes,meshes,accessors,materials,textures,images,samplers,bufferViews:views},maps={};
  for(const [key,set]of Object.entries(sets)){const ids=ordered(set);maps[key]=new Map(ids.map((id,index)=>[id,index]));j[key]=ids.map(i=>j[key][i]);}
  for(const n of j.nodes){if(n.mesh!==undefined)n.mesh=maps.meshes.get(n.mesh);if(n.children)n.children=n.children.map(i=>maps.nodes.get(i));}
  for(const mesh of j.meshes)for(const p of mesh.primitives){for(const key of Object.keys(p.attributes))p.attributes[key]=maps.accessors.get(p.attributes[key]);if(p.indices!==undefined)p.indices=maps.accessors.get(p.indices);if(p.material!==undefined)p.material=maps.materials.get(p.material);for(const target of p.targets??[])for(const key of Object.keys(target))target[key]=maps.accessors.get(target[key]);}
  for(const a of j.accessors){if(a.bufferView!==undefined)a.bufferView=maps.bufferViews.get(a.bufferView);if(a.sparse){a.sparse.indices.bufferView=maps.bufferViews.get(a.sparse.indices.bufferView);a.sparse.values.bufferView=maps.bufferViews.get(a.sparse.values.bufferView);}}
  for(const m of j.materials)for(const info of textureInfos(m))info.index=maps.textures.get(info.index);
  for(const t of j.textures){if(t.source!==undefined)t.source=maps.images.get(t.source);if(t.sampler!==undefined)t.sampler=maps.samplers.get(t.sampler);}
  for(const image of j.images)image.bufferView=maps.bufferViews.get(image.bufferView);
  const chunks=[];let offset=0;
  for(const view of j.bufferViews){if(view.buffer!==0)throw Error('Unexpected buffer reference');const original=binary.subarray(view.byteOffset??0,(view.byteOffset??0)+view.byteLength);if(original.length!==view.byteLength)throw Error('Truncated source buffer view');const padding=(4-offset%4)%4;if(padding){chunks.push(Buffer.alloc(padding));offset+=padding;}view.byteOffset=offset;chunks.push(original);offset+=original.length;}
  const bin=Buffer.concat(chunks);j.buffers=[{...j.buffers[0],byteLength:bin.length}];
  j.scenes=[{...scene,nodes:roots.map(i=>maps.nodes.get(i))}];j.scene=0;
  const text=Buffer.from(JSON.stringify(j)),jsonPadding=(4-text.length%4)%4,binPadding=(4-bin.length%4)%4;
  const output=Buffer.alloc(28+text.length+jsonPadding+bin.length+binPadding);
  output.writeUInt32LE(0x46546c67,0);output.writeUInt32LE(2,4);output.writeUInt32LE(output.length,8);output.writeUInt32LE(text.length+jsonPadding,12);output.writeUInt32LE(0x4e4f534a,16);text.copy(output,20);output.fill(0x20,20+text.length,20+text.length+jsonPadding);
  const bh=20+text.length+jsonPadding;output.writeUInt32LE(bin.length+binPadding,bh);output.writeUInt32LE(0x004e4942,bh+4);bin.copy(output,bh+8);
  // Independent decode of the written result verifies exact retained binary ranges.
  const result=parseGlb(output);
  for(const [oldIndex,newIndex]of maps.bufferViews){const a=source.bufferViews[oldIndex],b=result.json.bufferViews[newIndex];if(a.byteLength!==b.byteLength||!binary.subarray(a.byteOffset??0,(a.byteOffset??0)+a.byteLength).equals(result.binary.subarray(b.byteOffset,b.byteOffset+b.byteLength)))throw Error(`Buffer view changed: ${oldIndex}`);}
  const receipt={sourceSha256:sha(bytes),outputSha256:sha(output),sourceBytes:bytes.length,outputBytes:output.length,savedBytes:bytes.length-output.length,roots:rootNames,counts:Object.fromEntries(Object.keys(sets).map(key=>[key,{before:source[key]?.length??0,after:result.json[key].length}])),verified:'Every retained embedded buffer view is byte-identical after independent output decode. No Blender roundtrip, re-quantisation or material substitution.',mapping:Object.fromEntries(Object.entries(maps).map(([key,map])=>[key,Object.fromEntries(map)]))};
  return {bytes:output,receipt};
}
const here=dirname(fileURLToPath(import.meta.url));
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const runtime=resolve(here,'../public/models/river-duty-kit.glb');
  const baseline=resolve(here,'../../art/baselines/river-duty-kit-full-20260930.glb');
  const sourceFlag=process.argv.indexOf('--source');
  if(sourceFlag!==-1&&!process.argv[sourceFlag+1])throw Error('--source requires a full GLB path');
  const explicitSource=sourceFlag===-1?null:resolve(process.cwd(),process.argv[sourceFlag+1]);
  mkdirSync(dirname(baseline),{recursive:true});
  if(!existsSync(baseline)){const bytes=readFileSync(explicitSource??runtime);if(parseGlb(bytes).json.scenes[0].nodes.length<REQUIRED_ROOTS.length+1)throw Error('Cannot establish full-kit baseline from an already slim runtime');writeFileSync(baseline,bytes,{flag:'wx'});}
  const full=readFileSync(explicitSource??baseline),{bytes,receipt}=slimGlb(full);
  const again=slimGlb(full).bytes;if(!bytes.equals(again))throw Error('Exporter is not deterministic');
  writeFileSync(runtime,bytes);if(!readFileSync(runtime).equals(bytes))throw Error('Runtime readback changed');
  const record=resolve(here,'../../art/river-duty-kit-slim-receipt-20260930.json');
  const maintainedAuthoringSource=resolve(here,'../../blender/outputs/RiverDuty_Browser_Kit_v001.blend');
  writeFileSync(record,JSON.stringify({...receipt,source:explicitSource??baseline,baseline,baselineSha256:sha(readFileSync(baseline)),maintainedAuthoringSource,authoringSourceSha256:sha(readFileSync(maintainedAuthoringSource)),sourceScript:resolve(here,'../../blender/build_browser_assets.py'),reproduce:'node scripts/slim-runtime-kit.mjs',limits:'Disk bytes are measured. Network startup time and FPS have not been measured.'},null,2)+'\n');
  console.log(JSON.stringify({baseline,runtime,record,...Object.fromEntries(['sourceSha256','outputSha256','sourceBytes','outputBytes','savedBytes','roots'].map(key=>[key,receipt[key]]))},null,2));
}

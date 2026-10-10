import {readFileSync} from 'node:fs';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';

/** Keep exported geometry, bones and transforms; omit images for the Node decoder. */
export async function loadGeometryModel(path:string){
  const file=readFileSync(new URL(`../public/models/${path}`,import.meta.url));
  const length=file.readUInt32LE(12),gltf=JSON.parse(file.subarray(20,20+length).toString());
  // Retain semantic material identity without loading browser-only images.
  if(gltf.materials)gltf.materials=gltf.materials.map((material:{name?:string})=>({name:material.name}));
  delete gltf.images;delete gltf.textures;
  const json=JSON.stringify(gltf),padded=Buffer.from(json+' '.repeat((4-Buffer.byteLength(json)%4)%4));
  const result=Buffer.alloc(20+padded.length+file.length-(20+length));
  file.copy(result,0,0,20);result.writeUInt32LE(result.length,8);result.writeUInt32LE(padded.length,12);
  padded.copy(result,20);file.copy(result,20+padded.length,20+length);
  return (await new GLTFLoader().parseAsync(result.buffer.slice(result.byteOffset,result.byteOffset+result.byteLength),'')).scene;
}

import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { centre, halfWidth, terrainHeight } from './site';
import { applySurfaceAlbedo, metricRockUvs } from './surface-textures';
import { naturalRelief, gumLitterGeometry, gumLitterMaterial } from './natural-materials';
import {baselineBankDetailLayout, alignedBankDetailLayout} from './bank-litter-layout';

function seeded(seed:number){return()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
const smooth=(t:number)=>t*t*(3-2*t);

/** Periodic value noise keeps the diffuse and height textures seamless. */
function noiseField(seed:number){
  const random=seeded(seed);
  const grids=[4,16,64,256].map(size=>({size,values:Float32Array.from({length:size*size},random)}));
  const weights=[.45,.29,.18,.08];
  return (u:number,v:number)=>{
    let value=0;
    for(let octave=0;octave<grids.length;octave++){
      const {size,values}=grids[octave],x=u*size,y=v*size,ix=Math.floor(x),iy=Math.floor(y),fx=smooth(x-ix),fy=smooth(y-iy);
      const a=values[(iy%size)*size+(ix%size)],b=values[(iy%size)*size+((ix+1)%size)];
      const c=values[((iy+1)%size)*size+(ix%size)],d=values[((iy+1)%size)*size+((ix+1)%size)];
      value+=((a+(b-a)*fx)*(1-fy)+(c+(d-c)*fx)*fy)*weights[octave];
    }return value;
  };
}

function textureCanvas(size:number,draw:(u:number,v:number)=>[number,number,number]){
  const canvas=document.createElement('canvas');canvas.width=canvas.height=size;
  const context=canvas.getContext('2d')!,pixels=context.createImageData(size,size);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const colour=draw(x/size,y/size),i=(y*size+x)*4;
    pixels.data[i]=colour[0];pixels.data[i+1]=colour[1];pixels.data[i+2]=colour[2];pixels.data[i+3]=255;
  }context.putImageData(pixels,0,0);
  const texture=new T.CanvasTexture(canvas);texture.wrapS=texture.wrapT=T.RepeatWrapping;texture.anisotropy=4;
  return texture;
}

export function detailedEarthTexture(){
  const noise=noiseField(717),grain=seeded(718);
  const texture=textureCanvas(512,(u,v)=>{
    const soil=noise(u,v),fine=grain(),aggregate=Math.max(0,(fine-.96)*18);
    const tone=170+soil*76+(fine-.5)*16+aggregate*22;
    return[tone,tone-1,tone-4];
  });
  texture.colorSpace=T.SRGBColorSpace;texture.repeat.set(40,40);return texture;
}

let bedrockFallback: T.CanvasTexture | undefined;
export function bedrockSurfaceMaterial(vertexColors=false){
  if(!bedrockFallback){
  const noise=noiseField(723),grain=seeded(724);
  const texture=textureCanvas(512,(u,v)=>{
    const n=noise(u,v),strata=Math.sin(v*Math.PI*24+Math.sin(u*Math.PI*4)*.6);
    const seam=Math.pow(Math.max(0,Math.cos(u*Math.PI*18+Math.sin(v*Math.PI*2)*1.2)),24);
    const mineral=grain(),tone=166+n*66+strata*8-seam*32+(mineral-.5)*12;
    return[tone+6,tone+3,tone-7];
  });
  texture.colorSpace=T.SRGBColorSpace;bedrockFallback=texture;
  }
  const texture=bedrockFallback.clone();texture.repeat.set(.5,.5);
  const material=new T.MeshStandardMaterial({color:'#aaa18e',map:texture,...naturalRelief('stone'),normalScale:new T.Vector2(.58,.58),roughness:1,vertexColors});
  applySurfaceAlbedo(material,'bedrock');
  return material;
}

/** A single connected surface follows the existing physical bed, including its downstream drop. */
export function addBedrockControl(scene:T.Scene){
  const across=82,along=28,positions:number[]=[],colours:number[]=[],uvs:number[]=[],indices:number[]=[];
  const mid=centre(12),span=halfWidth(12)+2.45;
  const dry=new T.Color('#faf8f2'),wet=new T.Color('#9ba49d'),lichen=new T.Color('#d1d8c3');
  for(let j=0;j<=along;j++){
    const v=j/along;
    for(let i=0;i<=across;i++){
      const u=i/across,x=mid+(u*2-1)*(span+.36*Math.sin(v*5.4)+.15*Math.cos(v*13));
      const edge=10.05+.44*Math.sin(x*.62)+.23*Math.cos(x*1.7);
      const z=edge+v*(4.55+.61*Math.sin(x*.41+.7)+.22*Math.cos(x*2.1));
      const bed=terrainHeight(x,z);
      const fracture=Math.pow(Math.max(0,Math.cos((x+z*.22)*3.7)),20);
      const dryRelief=Math.max(0,Math.min(1,(bed-.44)/.14));
      const ledge=(Math.sin(x*4.4+Math.sin(z*2.1))*.025+Math.sin(z*9.5+x*.65)*.018)*dryRelief;
      // Exposed shoulders carry visible fractures. Keep the wet low-flow notch's
      // calibrated hydraulic crest within a millimetre of the physical terrain.
      const join=Math.min(1,Math.min(u,1-u,v,1-v)*14);
      const y=bed-.008+join*.010+ledge*join-fracture*(.0005+.018*dryRelief)*join;
      positions.push(x,y,z);uvs.push(u,v);
      const c=dry.clone().lerp(wet,Math.max(0,Math.min(1,(.59-bed)*2.3)));
      c.lerp(lichen,Math.max(0,Math.sin(x*1.7+z*.8)*Math.cos(z*2.3))*.13);
      c.multiplyScalar(1-fracture*.15);colours.push(c.r,c.g,c.b);
      if(j<along&&i<across){const a=j*(across+1)+i;indices.push(a,a+across+1,a+1,a+1,a+across+1,a+across+2);}
    }
  }
  const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new T.Float32BufferAttribute(colours,3));geometry.setAttribute('uv',new T.Float32BufferAttribute(uvs,2));geometry.setIndex(indices);geometry.computeVertexNormals();
  metricRockUvs(geometry);
  const mesh=new T.Mesh(geometry,bedrockSurfaceMaterial(true));mesh.name='Continuous weathered bedrock control';mesh.receiveShadow=true;scene.add(mesh);
  return mesh;
}

const bankDetailReview=new WeakMap<T.Scene,(variant:'original'|'aligned')=>void>();
/** Developer review only: reuses the existing batches, materials and geometry. */
export function setBankMicrodetailVariant(scene:T.Scene,variant:'original'|'aligned'){
  if(!import.meta.env.DEV)return false;
  const apply=bankDetailReview.get(scene);if(!apply)return false;apply(variant);return true;
}

export function addBankMicrodetail(scene:T.Scene,options:{variant?:'original'|'aligned'}={}){
  const matrix=new T.Object3D(),up=new T.Vector3(0,1,0),normal=new T.Vector3(),point=new T.Vector3();
  const pebbleMaterial=new T.MeshStandardMaterial({color:'#a79b82',roughness:.94});
  const pebbles=new T.InstancedMesh(new T.IcosahedronGeometry(1,0),pebbleMaterial,1300);pebbles.name='Bank gravel';
  const leaves=new T.InstancedMesh(gumLitterGeometry(),gumLitterMaterial(),1600);leaves.name='Fallen gum leaves';
  const twigs=new T.InstancedMesh(new T.CylinderGeometry(.006,.011,1,5,1,false),new T.MeshStandardMaterial({color:'#77644b',roughness:1}),350);twigs.name='Bank twigs';
  const objects=[pebbles,leaves,twigs];
  for(const object of objects){object.receiveShadow=true;object.castShadow=false;object.userData.inspectionHidden=true;scene.add(object);}
  const baseline=baselineBankDetailLayout(),aligned=alignedBankDetailLayout(baseline);
  const apply=(variant:'original'|'aligned')=>{
    const layout=variant==='original'?baseline:aligned;
    for(let kind=0;kind<objects.length;kind++){
      const object=objects[kind];let count=0;
      for(const entry of layout[kind]){
      const {x,z,y,yaw,sx,sy,sz,h,saturation,lightness}=entry;
      normal.set(terrainHeight(x-.06,z)-terrainHeight(x+.06,z),.12,terrainHeight(x,z-.06)-terrainHeight(x,z+.06)).normalize();
      matrix.quaternion.setFromUnitVectors(up,normal);matrix.rotateY(yaw);
      if(kind===2)matrix.rotateX(Math.PI/2);
      matrix.scale.set(sx,sy,sz);matrix.position.set(x,y,z);
      if(variant==='aligned'&&kind>0){
        // Rest on the actual sloping terrain, rather than float 14-16 mm above it.
        matrix.position.y=0;matrix.updateMatrix();
        let support=-Infinity;const vertices=object.geometry.attributes.position;
        for(let i=0;i<vertices.count;i++){
          point.fromBufferAttribute(vertices,i).applyMatrix4(matrix.matrix);
          support=Math.max(support,terrainHeight(point.x,point.z)-point.y);
        }
        matrix.position.y=support+.0005;
      }
      matrix.updateMatrix();object.setMatrixAt(count,matrix.matrix);
      const colour=new T.Color().setHSL(h,saturation,lightness);
      object.setColorAt(count,colour);count++;
      }
      object.count=count;object.instanceMatrix.needsUpdate=true;
      if(object.instanceColor)object.instanceColor.needsUpdate=true;
      object.computeBoundingSphere();object.userData.litterVariant=variant;
    }
  };
  apply(import.meta.env.DEV?(options.variant??'aligned'):'aligned');
  if(import.meta.env.DEV)bankDetailReview.set(scene,apply);
}

export function naturalControlBranch(){
  const random=seeded(744),barkParts:T.BufferGeometry[]=[],endParts:T.BufferGeometry[]=[];
  const barkNoise=noiseField(745);
  const barkTexture=textureCanvas(512,(u,v)=>{
    const n=barkNoise(u,v),furrow=Math.pow(Math.max(0,Math.cos(u*Math.PI*42+Math.sin(v*Math.PI*4)*.7)),9);
    const tone=78+n*73-furrow*30;return[tone+8,tone+2,tone-11];
  });barkTexture.colorSpace=T.SRGBColorSpace;
  const bark=new T.MeshStandardMaterial({map:barkTexture,...naturalRelief('bark'),normalScale:new T.Vector2(.8,.8),roughness:1});
  const woodTexture=textureCanvas(128,(u,v)=>{
    const radius=Math.hypot(u-.5,v-.5),ring=Math.sin(radius*150+Math.sin(Math.atan2(v-.5,u-.5)*3)*.25);
    const tone=155+ring*12;return[tone+18,tone+1,tone-24];
  });woodTexture.colorSpace=T.SRGBColorSpace;
  const wood=new T.MeshStandardMaterial({map:woodTexture,roughness:1});
  function segment(start:T.Vector3,end:T.Vector3,r0:number,r1:number,radial=8){
    const length=start.distanceTo(end),geometry=new T.CylinderGeometry(r1,r0,length,radial,Math.max(1,Math.ceil(length*5)),true);
    const position=geometry.attributes.position,uv=geometry.attributes.uv;
    for(let i=0;i<position.count;i++){
      const y=position.getY(i),angle=Math.atan2(position.getZ(i),position.getX(i));
      const scale=1+.035*Math.sin(angle*3+y*17)+.025*Math.cos(y*29);
      position.setX(i,position.getX(i)*scale+.006*Math.sin(y*3));position.setZ(i,position.getZ(i)*scale+.003*Math.sin(y*5));
      // Grain scale follows metres of timber; adjoining trunk segments share a phase.
      uv.setY(i,(y+length*.5+start.x)*1.4);
    }geometry.computeVertexNormals();
    const rotation=new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),end.clone().sub(start).normalize());
    const transform=new T.Matrix4().compose(start.clone().add(end).multiplyScalar(.5),rotation,new T.Vector3(1,1,1));
    geometry.applyMatrix4(transform);barkParts.push(geometry);
    for(const [point,radius,flip] of [[start,r0,-1],[end,r1,1]] as const){
      if(radius<.008)continue;
      const cap=new T.CircleGeometry(radius*.98,radial);cap.rotateX(-Math.PI/2*flip);
      cap.applyQuaternion(rotation);cap.translate(point.x,point.y,point.z);endParts.push(cap);
    }
  }
  const trunk=[new T.Vector3(-3.5,.045,.40),new T.Vector3(-2.4,-.008,.20),new T.Vector3(-.9,.008,-.15),
    new T.Vector3(.55,.035,-.02),new T.Vector3(1.9,.02,-.17),new T.Vector3(3.35,.08,-.48)];
  for(let i=0;i<trunk.length-1;i++)segment(trunk[i],trunk[i+1],.115-i*.009,.106-i*.009,16);
  segment(trunk[1],new T.Vector3(-3.12,.19,-.66),.052,.018,10);
  segment(new T.Vector3(-2.75,.13,-.31),new T.Vector3(-2.58,.21,-.83),.022,.007,8);
  segment(trunk[4],new T.Vector3(2.67,.19,.58),.049,.016,10);
  for(let i=0;i<4;i++){
    const x=-2.3+i*1.31,start=new T.Vector3(x,.035,-.02),tip=new T.Vector3(x+.11+random()*.16,.12+random()*.17,(i%2?1:-1)*(.11+random()*.20));
    segment(start,tip,.018-i*.002,.005,7);
    if(i<2)segment(tip.clone().lerp(start,.42),tip.clone().add(new T.Vector3(-.10,.065,.08)),.007,.003,5);
  }
  // Small trapped twigs lie on the upstream side of the transverse log.
  for(let i=0;i<24;i++){const x=-2.9+random()*5.8,z=-.10-random()*.26;segment(new T.Vector3(x,-.025,z),new T.Vector3(x+.18+random()*.35,-.008,z+.08+random()*.13),.008,.003,5);}
  const group=new T.Group();group.name='Transverse fallen gum log and trapped debris';
  const barkMesh=new T.Mesh(mergeGeometries(barkParts),bark),ends=new T.Mesh(mergeGeometries(endParts),wood);
  barkMesh.castShadow=true;barkMesh.receiveShadow=true;ends.castShadow=true;group.add(barkMesh,ends);
  for(const geometry of [...barkParts,...endParts])geometry.dispose();
  return group;
}

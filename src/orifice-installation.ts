import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { SITE, westBank, terrainHeight } from './site';
import { LOGGER_FACE_FIXTURE } from './visit';

// KISTERS GCO1P/SS: 410 mm overall, 210 mm chamber diameter, 110 mm high.
// P5-style cover: 648 x 398 mm. Site route and stake spacing are authored.
export const ORIFICE_INSTALLATION = (()=>{
  const z=-2.7,bank=westBank(z),datum=LOGGER_FACE_FIXTURE.orificeDatumMm/1000;
  const chamber=new T.Vector3(bank+1.05,datum+.055,z);
  const pipeStart=new T.Vector3(bank-2.45,terrainHeight(bank-2.45,z)-.34,z);
  const swivel=chamber.clone().add(new T.Vector3(-.207,0,0));
  const pipeDirection=swivel.clone().sub(pipeStart).normalize();
  return {
    datum,
    cabinetPit:{x:SITE.shelter.x+1.25,z:SITE.shelter.z+.75},
    bankPit:{x:bank-2.7,z},
    chamber,pipeStart,
    // The incoming socket follows the pipe into the swivel. The chamber stays level.
    pipeEnd:swivel.clone().addScaledVector(pipeDirection,-.098),
    swivel,pipeDirection,
  };
})();

const vec=(p:{x:number;y:number;z:number})=>new T.Vector3(p.x,p.y,p.z);
const finish=(colour:string,metalness:number,roughness:number)=>new T.MeshStandardMaterial({color:colour,metalness,roughness});
function part(root:T.Object3D,name:string,geometry:T.BufferGeometry,material:T.Material,position:T.Vector3){
  const mesh=new T.Mesh(geometry,material);mesh.name=name;mesh.position.copy(position);mesh.castShadow=true;mesh.receiveShadow=true;root.add(mesh);return mesh;
}
function rod(root:T.Object3D,name:string,a:T.Vector3,b:T.Vector3,radius:number,material:T.Material,sides=24){
  const mesh=part(root,name,new T.CylinderGeometry(radius,radius,a.distanceTo(b),sides),material,a.clone().add(b).multiplyScalar(.5));
  mesh.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),b.clone().sub(a).normalize());return mesh;
}
function hollowPipe(root:T.Object3D,name:string,a:T.Vector3,b:T.Vector3,outer:number,inner:number,material:T.Material){
  const half=a.distanceTo(b)/2;
  const profile=[new T.Vector2(inner,-half),new T.Vector2(outer,-half),new T.Vector2(outer,half),new T.Vector2(inner,half),new T.Vector2(inner,-half)];
  const mesh=part(root,name,new T.LatheGeometry(profile,32),material,a.clone().add(b).multiplyScalar(.5));
  mesh.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),b.clone().sub(a).normalize());return mesh;
}
function box(root:T.Object3D,name:string,p:T.Vector3,size:[number,number,number],material:T.Material){
  return part(root,name,new T.BoxGeometry(...size),material,p);
}

function batchParts(group:T.Group){
  const batches=new Map<T.Material,T.BufferGeometry[]>();
  for(const child of [...group.children])if(child instanceof T.Mesh){
    child.updateMatrix();const geometry=(child.geometry.index?child.geometry.toNonIndexed():child.geometry.clone()).applyMatrix4(child.matrix),material=child.material as T.Material;
    const list=batches.get(material)??[];list.push(geometry);batches.set(material,list);
    group.remove(child);child.geometry.dispose();
  }
  for(const [material,parts] of batches){
    const geometry=mergeGeometries(parts);if(!geometry)throw new Error('Orifice model batching failed.');
    part(group,`${group.name} surface`,geometry,material,new T.Vector3());for(const source of parts)source.dispose();
  }
}

/** The protected underground run is present geometrically, below the terrain. */
export function buriedOrificeRoute(){
  const {cabinetPit:a,bankPit:b}=ORIFICE_INSTALLATION;
  return Array.from({length:33},(_,i)=>{
    const t=i/32,x=T.MathUtils.lerp(a.x,b.x,t),z=T.MathUtils.lerp(a.z,b.z,t);
    return new T.Vector3(x,terrainHeight(x,z)-.42,z);
  });
}

/** Authored support hardware, with one continuous U-bolt embracing pipe and stake. */
export function orificeSupports(){
  const a=vec(ORIFICE_INSTALLATION.pipeStart),b=vec(ORIFICE_INSTALLATION.pipeEnd);
  const along=b.clone().sub(a).normalize(),across=new T.Vector3(-along.y,along.x,0);
  return [.30,.62,.90].map(t=>{
    const contact=a.clone().lerp(b,t),ground=terrainHeight(contact.x,contact.z);
    const foot=new T.Vector3(contact.x,ground-.65,contact.z+.074),top=new T.Vector3(contact.x,contact.y+.09,contact.z+.074);
    // Stagger the two U-bolts along the backing plate. A pipe U-bolt directly
    // centred on the crossing would drive its threaded legs through the stake.
    const clampCentre=contact.clone().addScaledVector(along,-.065);
    const clamp:T.Vector3[]=[];
    clamp.push(clampCentre.clone().addScaledVector(across,-.035).add(new T.Vector3(0,0,.114)));
    for(let i=0;i<=24;i++){
      const angle=-Math.PI/2+i*Math.PI/24;
      clamp.push(clampCentre.clone().addScaledVector(across,.035*Math.sin(angle)).add(new T.Vector3(0,0,-.035*Math.cos(angle))));
    }
    clamp.push(clampCentre.clone().addScaledVector(across,.035).add(new T.Vector3(0,0,.114)));
    const stakeClamp=[contact.clone().add(new T.Vector3(-.025,0,.114))];
    for(let i=0;i<=24;i++){
      const angle=-Math.PI/2+i*Math.PI/24;
      stakeClamp.push(contact.clone().add(new T.Vector3(.025*Math.sin(angle),0,.074-.025*Math.cos(angle))));
    }
    stakeClamp.push(contact.clone().add(new T.Vector3(.025,0,.114)));
    return {contact,foot,top,clamp,clampCentre,stakeClamp,along,across};
  });
}

function accessPit(root:T.Group,p:{x:number;z:number},name:string,materials:{concrete:T.Material;recess:T.Material;steel:T.Material}){
  const group=new T.Group();group.name=name;group.position.set(p.x,0,p.z);root.add(group);
  const height=Math.max(...[-.38,.38].flatMap(x=>[-.255,.255].map(z=>terrainHeight(p.x+x,p.z+z))))+.016;
  // The short collar seats the level lid against the sloping bank without clipping.
  for(const [x,z,w,d] of [[0,-.222,.735,.036],[0,.222,.735,.036],[-.35,0,.035,.41],[.35,0,.035,.41]]){
    const bottom=terrainHeight(p.x+x,p.z+z)-.06;
    box(group,'P5 concrete collar',new T.Vector3(x,(height+bottom)/2,z),[w,height-bottom,d],materials.concrete);
  }
  box(group,'P5 lid joint',new T.Vector3(0,height-.020,0),[.664,.035,.414],materials.recess);
  const lid=part(group,'P5 access cover 648 x 398 mm',new RoundedBoxGeometry(.648,.036,.398,2,.005),materials.concrete,new T.Vector3(0,height,0));
  lid.userData.physicalDimensionsMetres=[.648,.398];
  // Shallow cast traction ribs and recessed lifting keys, not a bright marker.
  for(let i=-7;i<=7;i++)for(let j=-4;j<=4;j++){
    if(Math.abs(i)>5&&Math.abs(j)<2)continue;
    const rib=box(group,'Cast lid traction rib',new T.Vector3(i*.037,height+.0185,j*.037),[.025,.002,.0035],materials.concrete);rib.rotation.y=(i+j)%2?.7:-.7;
  }
  for(const x of [-.25,.25]){
    box(group,'Recessed lifting key',new T.Vector3(x,height+.0185,0),[.014,.001,.058],materials.recess);
    for(const z of [-.031,.031])box(group,'Lifting key rim',new T.Vector3(x,height+.019,z),[.021,.002,.003],materials.steel);
  }
  group.userData.accessPoint={x:p.x,y:height,z:p.z};return group;
}

export function createOrificeInstallation(){
  const root=new T.Group();root.name='HS40 buried river line and GCO installation';
  const steel=finish('#a1a59d',.78,.46),stainless=finish('#c2c8c4',.88,.26),poly=finish('#252a27',0,.48);
  const copper=finish('#9a613c',.72,.53),concrete=finish('#827f73',0,.91),recess=finish('#252820',0,.94),tube=finish('#202523',0,.43);
  const materials={concrete,recess,steel};
  if(typeof document!=='undefined'){
    const loader=new T.TextureLoader();
    for(const [material,name] of [[concrete,'concrete'],[steel,'metal']] as const){
      loader.load(`${import.meta.env.BASE_URL}textures/model-surfaces/${name}-albedo-1024.jpg`,texture=>{
        texture.colorSpace=T.SRGBColorSpace;texture.wrapS=texture.wrapT=T.RepeatWrapping;texture.anisotropy=4;
        material.map=texture;material.needsUpdate=true;
      });
    }
  }
  const cabinetPit=accessPit(root,ORIFICE_INSTALLATION.cabinetPit,'Cabinet P5 access pit',materials);
  const bankPit=accessPit(root,ORIFICE_INSTALLATION.bankPit,'Bank P5 access pit',materials);
  const buried=buriedOrificeRoute();
  for(let i=1;i<buried.length;i++){
    rod(root,'Buried protective conduit',buried[i-1],buried[i],.020,poly,12);
    rod(root,'Buried polyethylene orifice line',buried[i-1],buried[i],.0047625,tube,8);
  }
  const base=terrainHeight(SITE.shelter.x,SITE.shelter.z);
  const riserTop=new T.Vector3(SITE.shelter.x-.24,base+1.12,SITE.shelter.z-.24);
  const riserBottom=new T.Vector3(riserTop.x,terrainHeight(riserTop.x,riserTop.z)-.42,riserTop.z);
  rod(root,'Cabinet protected river-line riser',riserBottom,riserTop,.020,steel);
  rod(root,'Orifice tube through cabinet riser',riserBottom,riserTop,.0047625,tube,12);
  rod(root,'Cabinet below-ground connection',riserBottom,buried[0],.020,poly,12);
  rod(root,'Orifice tube to cabinet pit',riserBottom,buried[0],.0047625,tube,12);
  const a=vec(ORIFICE_INSTALLATION.pipeStart),b=vec(ORIFICE_INSTALLATION.pipeEnd);
  rod(root,'Bank pit buried exit',buried.at(-1)!,a,.020,poly,12);
  rod(root,'Orifice tube through bank pit exit',buried.at(-1)!,a,.0047625,tube,12);
  const protection=hollowPipe(root,'Two inch galvanised GCO protection pipe',a,b,.03015,.026,steel);
  protection.userData.containsOrificeLine=true;
  rod(root,'Orifice line inside galvanised pipe',a,b,.0047625,tube,12);
  // Pipe stakes are driven vertically; U-bolts connect the sloping carrier pipe.
  for(const {contact,foot,top,clamp,clampCentre,stakeClamp,along,across} of orificeSupports()){
    hollowPipe(root,'Driven galvanised support stake',foot,top,.0212,.0172,steel);
    const saddle=box(root,'Cross clamp backing plate',contact.clone().addScaledVector(along,-.025).add(new T.Vector3(0,0,.098)),[.17,.105,.006],stainless);
    saddle.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(along,across,new T.Vector3(0,0,1)));
    for(const points of [clamp,stakeClamp])for(let i=1;i<points.length;i++)rod(root,'Connected U-bolt',points[i-1],points[i],.003,stainless,10);
    for(const side of [-1,1]){
      const nuts=[clampCentre.clone().addScaledVector(across,side*.035).add(new T.Vector3(0,0,.107)),contact.clone().add(new T.Vector3(side*.025,0,.107))];
      for(const nut of nuts)rod(root,'Clamp hex nut',nut.clone().add(new T.Vector3(0,0,-.003)),nut.clone().add(new T.Vector3(0,0,.003)),.006,stainless,6);
    }
  }
  const chamber=new T.Group();chamber.name='KISTERS GCO1P SS';chamber.position.copy(vec(ORIFICE_INSTALLATION.chamber));root.add(chamber);
  const profile=[new T.Vector2(.091,-.055),new T.Vector2(.101,-.051),new T.Vector2(.105,-.04),new T.Vector2(.105,-.022),new T.Vector2(.102,-.014),new T.Vector2(.066,.046),new T.Vector2(.057,.055),new T.Vector2(0,.055)];
  part(chamber,'Polyethylene gas chamber',new T.LatheGeometry(profile,64),poly,new T.Vector3());
  // Open mesh screen under the chamber, with a swivel coupling to the carrier.
  part(chamber,'Copper screen perimeter',new T.TorusGeometry(.093,.0025,8,64),copper,new T.Vector3(0,-.054,0)).rotation.x=Math.PI/2;
  for(let i=-14;i<=14;i++){
    const q=i*.006,span=Math.sqrt(.092**2-q*q);
    rod(chamber,'Copper screen mesh',new T.Vector3(-span,-.054,q),new T.Vector3(span,-.054,q),.0006,copper,4);
    rod(chamber,'Copper screen mesh',new T.Vector3(q,-.054,-span),new T.Vector3(q,-.054,span),.0006,copper,4);
  }
  const pivot=new T.Vector3(-.207,0,0),direction=ORIFICE_INSTALLATION.pipeDirection;
  rod(chamber,'Angled GCO pipe socket',pivot.clone().addScaledVector(direction,-.098),pivot.clone().addScaledVector(direction,-.034),.037,stainless,6);
  for(const [x,length,radius,sides] of [[-.168,.055,.041,6],[-.124,.037,.024,32]]){
    rod(chamber,'GCO threaded swivel coupling',new T.Vector3(x-length/2,0,0),new T.Vector3(x+length/2,0,0),radius,stainless,sides);
  }
  part(chamber,'GCO swivel ball',new T.SphereGeometry(.036,28,18),stainless,new T.Vector3(-.207,0,0));
  rod(chamber,'GCO tube through swivel',pivot.clone().addScaledVector(direction,-.098),pivot,.0047625,tube,12);
  rod(chamber,'GCO internal tube and ferrule',pivot,new T.Vector3(-.06,0,0),.0047625,tube,12);
  chamber.userData.orificeDatumMetres=ORIFICE_INSTALLATION.datum;
  root.userData.reference='KISTERS HS40 Series II manual June 2026 pp36-37; Vinidex P5 dimensions; authored site route.';
  for(const group of [cabinetPit,bankPit,chamber,root])batchParts(group);
  return {root,cabinetPit,bankPit,chamber};
}

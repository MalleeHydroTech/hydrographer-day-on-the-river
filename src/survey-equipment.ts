import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {paintSurveyStaffFace, SURVEY_SCOPE_PROVENANCE} from './survey-scope';
import {surveyBubble,type LevelSetup} from './survey-levelling';
import {staffContactLiftM,STAFF_SHOE_WIDTH_M,STAFF_SHOE_DEPTH_M,type StaffPlumbState} from './staff-plumb';
import {surveyTripodFeet,SURVEY_TRIPOD_ANGLE_RADIANS} from './survey-tripod';

export type SurveyPosition = {x: number; y: number; z: number};
export interface SurveyEquipment {
  group: T.Group;
  /** HI is the absolute scene Y of the horizontal optical axis, in metres. */
  setSight(originPosition: SurveyPosition, targetPosition: SurveyPosition, heightOfInstrumentM: number, groundHeight?: (x:number,z:number)=>number): void;
  setLevelling(setup:LevelSetup|null):void;
  setStaffPlumb(state:StaffPlumbState|null,support?:(x:number,z:number)=>number):void;
  dispose(): void;
}
export const SURVEY_STAFF_HEIGHT_M = 5;
export const SURVEY_STAFF_FACE_WIDTH_M = .052;
export const SURVEY_STAFF_SHOE_WIDTH_M = STAFF_SHOE_WIDTH_M;
export const SURVEY_STAFF_SHOE_DEPTH_M = STAFF_SHOE_DEPTH_M;
export const SURVEY_STAFF_TEXTURE_SIZE = {width: 128, height: 4096} as const;
function staffTexture(includeFace=true): T.Texture {
  // Node-side geometry tests do not need a canvas. The browser uses the full face.
  if (!includeFace || typeof document === 'undefined') {
    const map = new T.DataTexture(new Uint8Array([247,248,245,255]), 1, 1);
    map.needsUpdate = true; return map;
  }
  const canvas = document.createElement('canvas');
  canvas.width = SURVEY_STAFF_TEXTURE_SIZE.width; canvas.height = SURVEY_STAFF_TEXTURE_SIZE.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('The survey staff needs a 2D canvas.');
  paintSurveyStaffFace(context, canvas.width, canvas.height);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace; map.anisotropy = 4;
  return map;
}
function validPosition(position: SurveyPosition): void {
  if (![position.x,position.y,position.z].every(Number.isFinite)) throw new RangeError('Survey position must be finite.');
}

/** Metric, inexpensive display model. The calibrated reading is in the SVG eyepiece. */
export function createSurveyEquipment(options:{staffFace?:boolean}={}): SurveyEquipment {
  const group = new T.Group(); group.name = 'survey-equipment';
  group.userData.provenance = SURVEY_SCOPE_PROVENANCE;
  const level = new T.Group(); level.name = 'survey-level'; group.add(level);
  const staff = new T.Group(); staff.name = 'survey-staff'; group.add(staff);
  const tripod = new T.Group(); tripod.name = 'survey-tripod'; group.add(tripod);
  const axis = new T.Object3D(); axis.name = 'survey-optical-axis'; level.add(axis);
  const zero = new T.Object3D(); zero.name = 'survey-staff-zero'; staff.add(zero);
  const box = new T.BoxGeometry(1,1,1), cylinder = new T.CylinderGeometry(1,1,1,12);
  const aluminium = new T.MeshStandardMaterial({color:0xbfc4c0, metalness:.72, roughness:.34});
  const dark = new T.MeshStandardMaterial({color:0x253330, roughness:.70});
  const yellow = new T.MeshStandardMaterial({color:0xc7a858, metalness:.34, roughness:.48});
  // Fine powder-coat grain uses no additional texture or animation. The same
  // finish covers the instrument and tripod rails, independent of scene scale.
  yellow.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec3 rdSurveyCoating;\n'+shader.vertexShader;
    shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nrdSurveyCoating=position*vec3(310.0,310.0,310.0);');
    shader.fragmentShader='varying vec3 rdSurveyCoating;\n'+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      vec3 rdCoatCell=fract(rdSurveyCoating*.1031);
      rdCoatCell+=dot(rdCoatCell,rdCoatCell.yzx+33.33);
      float rdCoatGrain=fract((rdCoatCell.x+rdCoatCell.y)*rdCoatCell.z);
      diffuseColor.rgb*=.965+.07*rdCoatGrain;`);
  };
  yellow.customProgramCacheKey=()=> 'survey-powder-coat-1';
  const glass = new T.MeshStandardMaterial({color:0x385e6b, metalness:.25, roughness:.12});
  const board = new T.MeshStandardMaterial({color:0xe6e8db, roughness:.7});
  aluminium.name='brushed-aluminium';dark.name='rubber';yellow.name='powder-coat';glass.name='optical-glass';board.name='staff-board';
  const map = staffTexture(options.staffFace!==false);
  const face = new T.MeshStandardMaterial({map, roughness:.76});
  const mesh = (parent: T.Object3D, name: string, geometry: T.BufferGeometry, material: T.Material, size: [number,number,number], position: [number,number,number]) => {
    const item = new T.Mesh(geometry, material); item.name = name; item.scale.set(...size); item.position.set(...position); item.castShadow = true; item.receiveShadow = true; parent.add(item); return item;
  };
  const tube = (parent: T.Object3D, name: string, material: T.Material, radius: number, length: number, position: [number,number,number], axisName: 'y'|'z'|'x' = 'y',geometry:T.BufferGeometry=cylinder) => {
    const item = mesh(parent,name,geometry,material,[radius,length,radius],position);
    if (axisName === 'z') item.rotation.x = Math.PI / 2;
    if (axisName === 'x') item.rotation.z = Math.PI / 2;
    return item;
  };
  const chamferBox=(width:number,height:number,depth:number,bevel=.003)=>{
    const shape=new T.Shape();
    shape.moveTo(-width/2+bevel,-height/2+bevel);shape.lineTo(width/2-bevel,-height/2+bevel);
    shape.lineTo(width/2-bevel,height/2-bevel);shape.lineTo(-width/2+bevel,height/2-bevel);shape.closePath();
    const geometry=new T.ExtrudeGeometry(shape,{depth:depth-2*bevel,bevelEnabled:true,bevelThickness:bevel,bevelSize:bevel,bevelSegments:1,steps:1,curveSegments:1});
    geometry.translate(0,0,-depth/2+bevel);return geometry;
  };
  const ring=(name:string,radius:number,thickness:number,material:T.Material,position:[number,number,number],axisName:'x'|'y'|'z'='z',segments=24)=>{
    const item=mesh(level,name,new T.TorusGeometry(radius,thickness,5,segments),material,[1,1,1],position);
    if(axisName==='x')item.rotation.y=Math.PI/2;
    if(axisName==='y')item.rotation.x=-Math.PI/2;
  };
  // The visual reference is the original CC8 golden-dumpy-v2 image. This is a
  // generic level, with no claim to reproduce a manufacturer's instrument.
  // The optical barrel remains horizontal along +Z at the exact axis datum.
  const precisionCylinder=new T.CylinderGeometry(1,1,1,24);
  const barrel=mesh(level,'level-barrel',precisionCylinder,yellow,[.045,.24,.045],[0,0,0]);barrel.rotation.x=Math.PI/2;
  mesh(level,'compensator-housing',chamferBox(.116,.072,.156),yellow,[1,1,1],[0,-.060,-.012]);
  mesh(level,'upper-casing',chamferBox(.096,.037,.126),yellow,[1,1,1],[0,.023,-.013]);
  tube(level,'objective-rim',dark,.048,.027,[0,0,.130],'z');
  tube(level,'objective-glass',glass,.040,.003,[0,0,.145],'z');
  ring('objective-machined-edge',.043,.0022,aluminium,[0,0,.146]);
  tube(level,'eyepiece',dark,.022,.055,[0,0,-.149],'z');
  tube(level,'eyepiece-rubber',dark,.028,.022,[0,0,-.182],'z');
  for(let i=0;i<4;i++)ring(`eyepiece-grip-${i}`,.0275,.0012,dark,[0,0,-.190+i*.004]);
  tube(level,'focus-knob',dark,.024,.029,[.074,-.025,-.014],'x');
  ring('focus-machined-edge',.022,.0015,aluminium,[.090,-.025,-.014],'x');
  for(let i=0;i<20;i++){
    const angle=i*Math.PI*2/20;
    mesh(level,`focus-ridge-${i}`,box,dark,[.022,.0025,.0025],[.075,-.025+Math.sin(angle)*.024,-.014+Math.cos(angle)*.024]);
  }
  tube(level,'horizontal-fine-knob',dark,.014,.027,[-.071,-.062,-.03],'x');
  tube(level,'horizontal-fine-shaft',aluminium,.004,.019,[-.053,-.062,-.03],'x');
  mesh(level,'carry-handle',chamferBox(.075,.010,.012,.002),dark,[1,1,1],[0,.071,-.009]);
  for(const side of [-1,1])mesh(level,`handle-support-${side}`,chamferBox(.009,.025,.012,.002),dark,[1,1,1],[side*.032,.057,-.009]);
  for(const side of [-1,1])for(const z of [-.060,.042])tube(level,`housing-screw-${side}-${z}`,aluminium,.0025,.002,[side*.055,-.041,z],'x');
  // Seat the vial on the upper housing. The former lower position lay inside
  // the compensator casing and could not be inspected from above.
  const vialCylinder=new T.CylinderGeometry(1,1,1,32);
  tube(level,'bubble-vial-rim',dark,.011,.007,[-.028,.046,.030],'y',vialCylinder);
  tube(level,'bubble-vial-glass',glass,.0085,.001,[-.028,.050,.030],'y',vialCylinder);
  ring('bubble-centring-ring',.0035,.0006,board,[-.028,.051,.030],'y',32);
  const bubble=tube(level,'centred-bubble',board,.002,.0006,[-.028,.0515,.030],'y',vialCylinder);
  const mechanics=new T.Group();mechanics.name='survey-levelling-mechanism';level.add(mechanics);
  level.remove(bubble);mechanics.add(bubble);
  tube(level,'tribrach-base',aluminium,.07,.025,[0,-.120,0]);
  ring('tribrach-index-ring',.067,.002,dark,[0,-.105,0],'y');
  tube(level,'tripod-head',dark,.094,.023,[0,-.147,0]);
  for (let i=0;i<3;i++) {
    const angle = i * Math.PI * 2 / 3;
    // Match the pure three-screw plane: screw 0 is +X, then 120 and 240 degrees.
    const x=Math.cos(angle)*.049,z=Math.sin(angle)*.049;
    const screw=tube(mechanics,`levelling-screw-${i}`,dark,.014,.012,[x,-.103,z]);
    screw.userData.surveyScrew=i;
    const indexMark=mesh(screw,`screw-index-${i}`,box,board,[.12,.06,.44],[0,.51,.32]);
    indexMark.userData.surveyScrew=i;
    tube(level,`levelling-thread-${i}`,aluminium,.004,.023,[x,-.096,z]);
    ring(`levelling-grip-${i}`,.013,.0014,dark,[x,-.098,z],'y');
  }
  // Static details become one draw per material. Axis/zero markers stay intact.
  const batches=new Map<T.Material,T.BufferGeometry[]>(),originalGeometry=new Set<T.BufferGeometry>();
  level.userData.authoredParts=level.children.filter(child=>child instanceof T.Mesh).map(child=>child.name);
  level.userData.authoredParts.push('centred-bubble',...Array.from({length:3},(_,i)=>`levelling-screw-${i}`));
  for(const child of [...level.children])if(child instanceof T.Mesh){
    child.updateMatrix();
    const copy=child.geometry.index?child.geometry.toNonIndexed():child.geometry.clone();copy.applyMatrix4(child.matrix);
    const material=child.material as T.Material;
    const list=batches.get(material)??[];list.push(copy);batches.set(material,list);
    originalGeometry.add(child.geometry);level.remove(child);
  }
  for(const [material,parts] of batches){
    const combined=mergeGeometries(parts,false);
    if(!combined)throw new Error('Survey level detail cannot be batched.');
    combined.computeBoundingBox();combined.computeBoundingSphere();
    mesh(level,`level-finish-${material.name}`,combined,material,[1,1,1],[0,0,0]);
    for(const part of parts)part.dispose();
  }
  // Keep shared staff/tripod geometry and the live screw and bubble geometry.
  for(const geometry of originalGeometry)if(geometry!==box&&geometry!==cylinder&&geometry!==vialCylinder)geometry.dispose();
  // The front face runs from 0 to exactly 5m. The staff faces the instrument.
  mesh(staff,'staff-body',box,board,[.062,5,.013],[0,2.5,0]);
  const faceGeometry = new T.PlaneGeometry(SURVEY_STAFF_FACE_WIDTH_M,5);
  mesh(staff,'staff-e-face',faceGeometry,face,[1,1,1],[0,2.5,.007]);
  mesh(staff,'staff-foot',box,aluminium,[SURVEY_STAFF_SHOE_WIDTH_M,.006,SURVEY_STAFF_SHOE_DEPTH_M],[0,.003,0]);
  for (let i=1;i<5;i++) mesh(staff,`telescopic-joint-${i}`,box,aluminium,[.064,.009,.014],[0,i,-.001]);
  const rails=new T.BoxGeometry(.013,1,.023).toNonIndexed();rails.translate(-.018,0,0);
  const secondRail=rails.clone();secondRail.translate(.036,0,0);
  const railPair=mergeGeometries([rails,secondRail],false)!;rails.dispose();secondRail.dispose();
  const footSpike=new T.CylinderGeometry(.014,.006,.08,10).toNonIndexed();
  const footStep=new T.BoxGeometry(.060,.008,.026).toNonIndexed();footStep.translate(0,.025,0);
  const footGeometry=mergeGeometries([footSpike,footStep],false)!;footSpike.dispose();footStep.dispose();
  const clampGeometry=chamferBox(.060,.035,.034);
  const legParts: Array<{outer:T.Mesh;inner:T.Mesh;foot:T.Mesh;clamp:T.Mesh;lever:T.Mesh;angle:number}> = [];
  for (let i=0;i<3;i++) {
    const angle = i * Math.PI * 2 / 3 + SURVEY_TRIPOD_ANGLE_RADIANS;
    legParts.push({angle,
      outer: mesh(tripod,`tripod-leg-${i}`,railPair,yellow,[1,1,1],[0,0,0]),
      inner: mesh(tripod,`tripod-extension-${i}`,box,aluminium,[.018,1,.021],[0,0,0]),
      foot: mesh(tripod,`tripod-foot-${i}`,footGeometry,aluminium,[1,1,1],[0,0,0]),
      clamp: mesh(tripod,`tripod-clamp-${i}`,clampGeometry,dark,[1,1,1],[0,0,0]),
      lever: mesh(tripod,`tripod-clamp-lever-${i}`,box,aluminium,[.023,.008,.007],[0,0,0]),
    });
  }
  let disposed = false;
  let staffContact:SurveyPosition={x:0,y:0,z:5},staffYaw=0;
  const setStaffPlumb=(state:StaffPlumbState|null,support?:(x:number,z:number)=>number)=>{
    if(disposed)return;
    const pose=state??{fore:0,side:0,revision:0,checkedRevision:null};
    const lift=staffContactLiftM(pose,staffContact,staffYaw,support);
    const yaw=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),staffYaw);
    const lean=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,0,1),pose.side*Math.PI/1800)
      .multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0),pose.fore*Math.PI/1800));
    staff.quaternion.copy(yaw.multiply(lean));
    staff.position.set(staffContact.x,staffContact.y+lift,staffContact.z);
    staff.userData.contactLiftM=lift;staff.userData.contact={...staffContact};
    group.updateMatrixWorld(true);
  };
  const setLevelling=(setup:LevelSetup|null)=>{
    if(disposed)return;
    const offset=setup?surveyBubble(setup):{x:0,y:0,centred:true};
    const length=Math.hypot(offset.x,offset.y),scale=length>1?1/length:1;
    bubble.position.x=-.028+offset.x*scale*.006;
    bubble.position.z=.030+offset.y*scale*.006;
    for(let i=0;i<3;i++)mechanics.getObjectByName(`levelling-screw-${i}`)!.rotation.y=(setup?.screws[i]??0)*Math.PI/6;
    level.userData.bubbleCentred=offset.centred;
    group.updateMatrixWorld(true);
  };
  const connect = (item:T.Mesh, from:T.Vector3, to:T.Vector3) => {
    const delta = to.clone().sub(from);
    item.position.copy(from).add(to).multiplyScalar(.5);
    item.scale.y = delta.length();
    item.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),delta.normalize());
  };
  const setSight = (origin:SurveyPosition,target:SurveyPosition,hi:number,groundHeight?: (x:number,z:number)=>number) => {
    if (disposed) return;
    validPosition(origin); validPosition(target);
    if (!Number.isFinite(hi) || hi - origin.y < .4) throw new RangeError('Optical axis must be at least 0.4m above the tripod ground.');
    const dx = target.x-origin.x, dz = target.z-origin.z;
    if (Math.hypot(dx,dz) < .01) throw new RangeError('The staff must be separate from the instrument.');
    // Validate all feet before moving any part. The telescope stays horizontal;
    // independent telescopic legs conform to their actual ground contacts.
    const bases=surveyTripodFeet(origin.x,origin.z).map(({x,z})=>{
      const y=groundHeight?groundHeight(x,z):origin.y;
      if(!Number.isFinite(y)||y+.04>=hi-.154)throw new RangeError('Tripod feet need finite ground below the instrument head.');
      return new T.Vector3(x,y+.04,z);
    });
    level.position.set(origin.x,hi,origin.z); level.rotation.y = Math.atan2(dx,dz);
    staffContact={...target};staffYaw=Math.atan2(-dx,-dz);
    staff.position.set(target.x,target.y,target.z); staff.rotation.set(0,staffYaw,0);
    staff.userData.contactLiftM=0;staff.userData.contact={...target};
    const head = new T.Vector3(origin.x,hi-.154,origin.z);
    for (const [index,{outer,inner,foot,clamp,lever,angle}] of legParts.entries()) {
      const top = head.clone().add(new T.Vector3(Math.sin(angle)*.055,0,Math.cos(angle)*.055));
      const base = bases[index];
      const middle = top.clone().lerp(base,.60);
      connect(outer,top,middle); connect(inner,middle,base);
      foot.position.copy(base);
      foot.rotation.y=angle;outer.rotateY(angle);inner.rotateY(angle);
      clamp.position.copy(middle);clamp.quaternion.copy(outer.quaternion);
      lever.position.copy(middle).add(new T.Vector3(.023,0,.021).applyQuaternion(clamp.quaternion));lever.quaternion.copy(clamp.quaternion);
    }
    group.updateMatrixWorld(true);
  };
  setSight({x:0,y:0,z:0},{x:0,y:0,z:5},1.5);
  return {group,setSight,setLevelling,setStaffPlumb,dispose:()=>{
    if (disposed) return; disposed=true;
    const geometries = new Set<T.BufferGeometry>(), materials = new Set<T.Material>();
    group.traverse(node=>{ if(node instanceof T.Mesh) { geometries.add(node.geometry); for(const material of Array.isArray(node.material)?node.material:[node.material]) materials.add(material); } });
    for (const geometry of geometries) geometry.dispose(); for (const material of materials) material.dispose(); map.dispose(); group.removeFromParent();
  }};
}

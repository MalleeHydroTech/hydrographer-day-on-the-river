import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {rowForReading,worldHeightForRow} from './gauge';
import type {SurveyPosition} from './survey-equipment';

/** Authored reference seat, not a manufacturer's product or survey standard. */
export const SURVEY_PLATE_CONTACT = {
  graduationMm:1000,
  x:.107,z:.045,
  seatWidthM:.072,seatDepthM:.072,seatThicknessM:.003,
  backingWidthM:.180,plateWidthM:.130,
} as const;
export interface SurveyPlateContact {
  group:T.Group;
  /** Actual contact follows the plate's transform and adjustment. */
  target():SurveyPosition;
  dispose():void;
}

/** A firm horizontal shoe seat beside the plate, flush with its 1.000 m mark.
 * Keep this in the plate group so an authorised plate adjustment moves both.
 * The centre reference screw is flush: no hidden correction to staff readings.
 */
export function createSurveyPlateContact(plate:T.Object3D):SurveyPlateContact {
  const group=new T.Group();group.name='survey-plate-contact';
  const config=SURVEY_PLATE_CONTACT;
  group.position.set(config.x,worldHeightForRow(rowForReading(config.graduationMm),0),config.z);
  group.userData.reference='Flush screw beside SG1, 1.000 m graduation';
  group.userData.design='Authored stainless support ledge on existing rigid backing';
  const contact=new T.Object3D();contact.name='survey-plate-reference-contact';group.add(contact);
  const steel=new T.MeshStandardMaterial({color:0xbac4c6,metalness:.78,roughness:.36});
  const recess=new T.MeshStandardMaterial({color:0x31383a,roughness:.82});
  const pieces:T.BufferGeometry[]=[],recessPieces:T.BufferGeometry[]=[];
  const box=(size:[number,number,number],position:[number,number,number])=>{
    const geometry=new T.BoxGeometry(...size).toNonIndexed();geometry.translate(...position);pieces.push(geometry);return geometry;
  };
  // Narrow strap sits on the exposed backing alongside the enamel face.
  box([.019,.050,.003],[-.027,-.028,-.037]);
  const braceFrom=new T.Vector3(-.027,-.049,-.034),braceTo=new T.Vector3(-.027,-.005,.027);
  const delta=braceTo.clone().sub(braceFrom);
  const brace=new T.BoxGeometry(.008,delta.length(),.003).toNonIndexed();
  brace.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),delta.normalize()));
  brace.translate(...braceFrom.clone().add(braceTo).multiplyScalar(.5).toArray());pieces.push(brace);
  const screwHead=(position:T.Vector3,rotation:T.Quaternion)=>{
    const shape=new T.Shape();shape.absarc(0,0,.0064,0,Math.PI*2,false);
    const hole=new T.Path(),length=.004,width=.00055;
    hole.moveTo(-length,-width);hole.lineTo(-width,-width);hole.lineTo(-width,-length);
    hole.lineTo(width,-length);hole.lineTo(width,-width);hole.lineTo(length,-width);
    hole.lineTo(length,width);hole.lineTo(width,width);hole.lineTo(width,length);
    hole.lineTo(-width,length);hole.lineTo(-width,width);hole.lineTo(-length,width);hole.closePath();
    shape.holes.push(hole);
    const head=new T.ExtrudeGeometry(shape,{depth:.0015,bevelEnabled:false,steps:1,curveSegments:12});
    // Flat screw head and seat top coincide; the cross is a recessed opening.
    head.rotateX(-Math.PI/2);head.translate(0,-.0015,0);head.applyQuaternion(rotation);head.translate(position.x,position.y,position.z);pieces.push(head);
    const dark=new T.PlaneGeometry(.010,.010).toNonIndexed();dark.rotateX(-Math.PI/2);dark.translate(0,-.0013,0);
    dark.applyQuaternion(rotation);dark.translate(position.x,position.y,position.z);recessPieces.push(dark);
  };
  // The centre head is countersunk into the seat, not raised under the shoe.
  // Cut its surrounding seat face too, preventing coplanar faces or filled slots.
  // The seat clears the enamel edge by 6mm. Its top is the contact datum.
  const seatShape=new T.Shape();
  const w=config.seatWidthM/2,d=config.seatDepthM/2;
  seatShape.moveTo(-w,-d);seatShape.lineTo(w,-d);seatShape.lineTo(w,d);seatShape.lineTo(-w,d);seatShape.closePath();
  const seatHole=new T.Path();seatHole.absarc(0,0,.00645,0,Math.PI*2,true);seatShape.holes.push(seatHole);
  const seating=new T.ExtrudeGeometry(seatShape,{depth:config.seatThicknessM,bevelEnabled:false,steps:1,curveSegments:12});
  seating.rotateX(-Math.PI/2);seating.translate(0,-config.seatThicknessM,0);pieces.push(seating);
  screwHead(new T.Vector3(),new T.Quaternion());
  // Two fastening screws face away from the backing, below the staff seat.
  const forward=new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0),Math.PI/2);
  for(const y of [-.017,-.041])screwHead(new T.Vector3(-.027,y,-.0348),forward);
  const add=(name:string,parts:T.BufferGeometry[],material:T.Material)=>{
    const normalised=parts.map(part=>part.index?part.toNonIndexed():part);
    const geometry=mergeGeometries(normalised,false);
    if(!geometry)throw new Error('Survey reference detail cannot be batched.');
    for(const part of new Set([...parts,...normalised]))part.dispose();
    geometry.computeBoundingBox();geometry.computeBoundingSphere();
    const mesh=new T.Mesh(geometry,material);mesh.name=name;mesh.castShadow=true;mesh.receiveShadow=true;group.add(mesh);
  };
  add('survey-reference-stainless',pieces,steel);add('survey-reference-screw-recesses',recessPieces,recess);
  plate.add(group);
  let disposed=false;
  return {group,target:()=>{
    contact.updateWorldMatrix(true,false);
    const point=contact.getWorldPosition(new T.Vector3());return {x:point.x,y:point.y,z:point.z};
  },dispose:()=>{
    if(disposed)return;disposed=true;
    group.traverse(node=>{if(node instanceof T.Mesh){node.geometry.dispose();(node.material as T.Material).dispose();}});
    group.removeFromParent();
  }};
}

import {describe,expect,it,vi} from 'vitest';
import * as T from 'three';
import {createSurveyPlateContact,SURVEY_PLATE_CONTACT} from '../src/survey-plate-contact';
import {createSurveyEquipment} from '../src/survey-equipment';
import {SITE,westBank} from '../src/site';
import {rowForReading,worldHeightForRow} from '../src/gauge';

function gauge() {
  const plate=new T.Group();plate.position.set(westBank(SITE.gauge.z)+.22,0,SITE.gauge.z);plate.rotation.y=-.3;
  const face=new T.Mesh(new T.PlaneGeometry(.13,1),new T.MeshStandardMaterial());face.position.set(0,.492,.018);plate.add(face);
  const backing=new T.Mesh(new T.BoxGeometry(.18,1.06,.038),new T.MeshStandardMaterial());backing.position.set(0,.492,-.013);plate.add(backing);
  const scene=new T.Scene();scene.add(plate);return {plate,face,backing};
}

describe('stable staff-gauge survey reference',()=>{
  it('follows the actual calibrated graduation and plate adjustment, without editing its face or backing',()=>{
    const {plate,face,backing}=gauge(),originalFace=face.geometry.attributes.position.array.slice(),originalBacking=backing.geometry.attributes.position.array.slice();
    const reference=createSurveyPlateContact(plate);
    const point=reference.target();
    expect(point.y).toBe(worldHeightForRow(rowForReading(1000),0));
    expect(point.y).toBe(.992);
    expect(point.x).toBeCloseTo(plate.position.x+Math.cos(-.3)*.107+Math.sin(-.3)*.045,12);
    expect(point.z).toBeCloseTo(plate.position.z-Math.sin(-.3)*.107+Math.cos(-.3)*.045,12);
    plate.position.y=.008;expect(reference.target().y).toBe(1);
    expect(face.geometry.attributes.position.array).toEqual(originalFace);
    expect(backing.geometry.attributes.position.array).toEqual(originalBacking);
    reference.dispose();expect(plate.children).toEqual([face,backing]);
  });

  it.each([SITE.benchmark,SITE['benchmark-2']])('supports the complete rotated staff shoe clear of the enamel at $id',origin=>{
    const {plate}=gauge(),reference=createSurveyPlateContact(plate),target=reference.target(),kit=createSurveyEquipment();
    const hi=origin.id==='benchmark'?4.5:4;
    kit.setSight({x:origin.x+.8,y:hi-1.5,z:origin.z+.8},target,hi);
    const foot=kit.group.getObjectByName('staff-foot') as T.Mesh;
    const seatInverse=reference.group.matrixWorld.clone().invert();
    const position=foot.geometry.attributes.position;
    let lowest=Infinity;
    for(let i=0;i<position.count;i++){
      const point=new T.Vector3().fromBufferAttribute(position,i).applyMatrix4(foot.matrixWorld);
      lowest=Math.min(lowest,point.y);
      const local=point.applyMatrix4(seatInverse);
      expect(Math.abs(local.x)).toBeLessThan(SURVEY_PLATE_CONTACT.seatWidthM/2);
      expect(Math.abs(local.z)).toBeLessThan(SURVEY_PLATE_CONTACT.seatDepthM/2);
      const onPlate=point.clone().applyMatrix4(reference.group.matrixWorld).applyMatrix4(plate.matrixWorld.clone().invert());
      expect(onPlate.x).toBeGreaterThan(.065);
    }
    expect(lowest).toBeCloseTo(target.y,10);
    const mesh=reference.group.getObjectByName('survey-reference-stainless') as T.Mesh;
    const bounds=new T.Box3().setFromObject(mesh);
    expect(bounds.max.y).toBeCloseTo(target.y,8);
    kit.dispose();reference.dispose();
  });

  it('adds two bounded untextured draws and disposes only its own resources once',()=>{
    const {plate,face}=gauge(),reference=createSurveyPlateContact(plate),meshes:T.Mesh[]=[];
    reference.group.traverse(node=>{if(node instanceof T.Mesh)meshes.push(node);});
    expect(meshes).toHaveLength(2);
    const triangles=meshes.reduce((sum,mesh)=>sum+(mesh.geometry.index?.count??mesh.geometry.attributes.position.count)/3,0);
    expect(triangles).toBeLessThan(1500);
    const disposed=vi.fn(),untouched=vi.fn();face.geometry.addEventListener('dispose',untouched);
    for(const mesh of meshes){expect((mesh.material as T.MeshStandardMaterial).map).toBeNull();mesh.geometry.addEventListener('dispose',disposed);(mesh.material as T.Material).addEventListener('dispose',disposed);}
    reference.dispose();reference.dispose();expect(disposed).toHaveBeenCalledTimes(4);expect(untouched).not.toHaveBeenCalled();
  });
});

import {describe,expect,it,vi} from 'vitest';
import * as T from 'three';
import {createSurveyEquipment,SURVEY_STAFF_HEIGHT_M} from '../src/survey-equipment';
import {paintSurveyStaffFace} from '../src/survey-scope';
import {SITE,terrainHeight} from '../src/site';
import {initialSurveyLevelling,turnSurveyScrew,surveyBubble} from '../src/survey-levelling';

describe('metric survey equipment',()=>{
  it('uses independent operable screws and a visible vial without changing the optical datum',()=>{
    const equipment=createSurveyEquipment({staffFace:false}),level=equipment.group.getObjectByName('survey-level')!;
    const axis=equipment.group.getObjectByName('survey-optical-axis')!;
    const bubble=equipment.group.getObjectByName('centred-bubble') as T.Mesh;
    const initial=initialSurveyLevelling(1);
    equipment.setLevelling(initial);
    expect(level.userData.bubbleCentred).toBe(false);
    expect(bubble.position.x).toBeCloseTo(-.022,12);
    expect(bubble.position.y).toBeGreaterThan(.05);
    let centred=initial;
    for(const [i,value] of [-4,2,2].entries())centred=turnSurveyScrew(centred,i as 0|1|2,value);
    equipment.setLevelling(centred);
    expect(surveyBubble(centred).centred).toBe(true);
    expect(bubble.position.toArray()).toEqual([-.028,.0515,.030]);
    expect(axis.getWorldPosition(new T.Vector3()).y).toBe(1.5);
    const meshes:T.Mesh[]=[];
    for(let i=0;i<3;i++){
      const screw=level.getObjectByName(`levelling-screw-${i}`) as T.Mesh;
      expect(screw.userData.surveyScrew).toBe(i);
      expect(screw.rotation.y).toBeCloseTo(centred.screws[i]*Math.PI/6,12);
      expect(screw.geometry.attributes.position.count).toBeGreaterThan(0);
      meshes.push(screw);
    }
    expect(new Set(meshes.map(mesh=>mesh.geometry)).size).toBe(1);
    // The cylindrical geometry remains live while the static details are batched.
    const released=vi.fn();meshes[0].geometry.addEventListener('dispose',released);
    equipment.dispose();expect(released).toHaveBeenCalledOnce();
  });
  it('fixes staff zero at the surveyed surface and the horizontal optical axis at absolute scene HI',()=>{
    const equipment=createSurveyEquipment();
    const origin={x:-8,y:.8,z:13},target={x:7,y:1.2,z:-9};
    equipment.setSight(origin,target,2.374);
    const point=new T.Vector3();
    equipment.group.getObjectByName('survey-staff-zero')!.getWorldPosition(point);
    expect(point.toArray()).toEqual([target.x,target.y,target.z]);
    const optical=equipment.group.getObjectByName('survey-optical-axis')!;
    optical.getWorldPosition(point);
    expect(point.toArray()).toEqual([origin.x,2.374,origin.z]);
    const direction=new T.Vector3(0,0,1).applyQuaternion(optical.getWorldQuaternion(new T.Quaternion()));
    expect(direction.y).toBeCloseTo(0,10);
    expect(direction.x).toBeCloseTo((target.x-origin.x)/Math.hypot(target.x-origin.x,target.z-origin.z),10);
    const staff=equipment.group.getObjectByName('survey-staff')!;
    const bounds=new T.Box3().setFromObject(staff);
    expect(bounds.min.y).toBeCloseTo(target.y,8);
    expect(bounds.max.y).toBeCloseTo(target.y+SURVEY_STAFF_HEIGHT_M,8);
    const staffFace=new T.Vector3(0,0,1).applyQuaternion(staff.getWorldQuaternion(new T.Quaternion()));
    expect(staffFace.dot(direction)).toBeCloseTo(-1,8);
    equipment.dispose();
  });
  it('rejects impossible setups without shifting the existing equipment',()=>{
    const equipment=createSurveyEquipment();
    const axis=equipment.group.getObjectByName('survey-optical-axis')!;
    expect(()=>equipment.setSight({x:0,y:0,z:0},{x:0,y:0,z:0},1.5)).toThrow(RangeError);
    expect(()=>equipment.setSight({x:0,y:2,z:0},{x:5,y:0,z:0},2.1)).toThrow(RangeError);
    expect(()=>equipment.setSight({x:NaN,y:0,z:0},{x:5,y:0,z:0},1.5)).toThrow(RangeError);
    expect(axis.getWorldPosition(new T.Vector3()).y).toBe(1.5);
    equipment.dispose();
  });
  it('uses a bounded number of meshes and releases shared resources once',()=>{
    const equipment=createSurveyEquipment();
    const geometries=new Set<T.BufferGeometry>(),materials=new Set<T.Material>();
    let meshes=0;
    equipment.group.traverse(node=>{if(node instanceof T.Mesh){meshes++;geometries.add(node.geometry);materials.add(node.material as T.Material);}});
    expect(meshes).toBeLessThanOrEqual(40);expect(geometries.size).toBeLessThanOrEqual(12);
    let triangles=0;
    equipment.group.traverse(node=>{if(node instanceof T.Mesh)triangles+=(node.geometry.index?.count??node.geometry.attributes.position.count)/3;});
    expect(triangles).toBeLessThan(5000);
    const released=vi.fn();for(const geometry of geometries)geometry.addEventListener('dispose',released);
    const textures=Array.from(materials).flatMap(material=>(material as T.MeshStandardMaterial).map?[(material as T.MeshStandardMaterial).map!]:[]);
    expect(textures).toHaveLength(1);
    const textureReleased=vi.fn();textures[0].addEventListener('dispose',textureReleased);
    equipment.dispose();equipment.dispose();
    expect(released).toHaveBeenCalledTimes(geometries.size);expect(textureReleased).toHaveBeenCalledOnce();
  });
  it('keeps the detailed level batched by finish and all tripod contact feet on the original ground plane',()=>{
    const equipment=createSurveyEquipment(),origin={x:-8,y:2.1,z:5};
    equipment.setSight(origin,{x:4,y:.992,z:-9},3.6);
    const level=equipment.group.getObjectByName('survey-level')!;
    const levelMeshes=level.children.filter(child=>child instanceof T.Mesh) as T.Mesh[];
    expect(levelMeshes).toHaveLength(5);
    expect(new Set(levelMeshes.map(mesh=>mesh.material)).size).toBe(levelMeshes.length);
    expect(level.userData.authoredParts).toContain('centred-bubble');
    expect(level.userData.authoredParts).toContain('focus-ridge-19');
    expect(level.userData.authoredParts).toContain('carry-handle');
    for(let i=0;i<3;i++){
      const foot=equipment.group.getObjectByName(`tripod-foot-${i}`)!;
      const bounds=new T.Box3().setFromObject(foot);
      expect(bounds.min.y).toBeCloseTo(origin.y,8);
      const position=foot.getWorldPosition(new T.Vector3());
      expect(Math.hypot(position.x-origin.x,position.z-origin.z)).toBeCloseTo(.47,10);
      const clamp=equipment.group.getObjectByName(`tripod-clamp-${i}`)!;
      expect(clamp.getWorldPosition(new T.Vector3()).y).toBeGreaterThan(origin.y+.04);
    }
    // Repeated sight changes reset the rail transforms, without cumulative yaw.
    const rail=equipment.group.getObjectByName('tripod-leg-1')!;
    const before=rail.matrixWorld.clone();
    equipment.setSight(origin,{x:-3,y:.456,z:8},3.6);
    expect(rail.matrixWorld.elements).toEqual(before.elements);
    equipment.dispose();
  });
  it.each([['benchmark',4.5],['benchmark-2',4]] as const)('plants each tripod foot on its own terrain at %s without tilting the optical axis',(id,hi)=>{
    const site=SITE[id],x=site.x+.8,z=site.z+.8,equipment=createSurveyEquipment();
    const origin={x,y:terrainHeight(x,z),z};
    equipment.setSight(origin,{x:.244,y:.992,z:-1.025},hi,terrainHeight);
    const heights:number[]=[];
    for(let i=0;i<3;i++){
      const foot=equipment.group.getObjectByName(`tripod-foot-${i}`)!;
      const position=foot.getWorldPosition(new T.Vector3()),bed=terrainHeight(position.x,position.z);
      heights.push(bed);
      expect(new T.Box3().setFromObject(foot).min.y).toBeCloseTo(bed,8);
      const rail=equipment.group.getObjectByName(`tripod-extension-${i}`) as T.Mesh;
      const end=new T.Vector3(0,.5,0).applyMatrix4(rail.matrixWorld);
      expect(end.distanceTo(position)).toBeLessThan(1e-10);
    }
    expect(Math.max(...heights)-Math.min(...heights)).toBeGreaterThan(.005);
    const axis=equipment.group.getObjectByName('survey-optical-axis')!;
    expect(axis.getWorldPosition(new T.Vector3()).y).toBe(hi);
    expect(new T.Vector3(0,0,1).applyQuaternion(axis.getWorldQuaternion(new T.Quaternion())).y).toBeCloseTo(0,12);
    const before=equipment.group.getObjectByName('survey-level')!.matrixWorld.clone();
    expect(()=>equipment.setSight(origin,{x:4,y:1,z:8},hi,()=>NaN)).toThrow(RangeError);
    expect(equipment.group.getObjectByName('survey-level')!.matrixWorld.elements).toEqual(before.elements);
    equipment.dispose();
  });
  it('paints all 50 decimetres in ascending physical order from the staff foot',()=>{
    const translations:Array<[number,number]>=[];
    const fake={save(){},restore(){},setTransform:vi.fn(),fillRect(){},translate(x:number,y:number){translations.push([x,y]);},beginPath(){},moveTo(){},lineTo(){},stroke(){}};
    paintSurveyStaffFace(fake as unknown as CanvasRenderingContext2D,128,4096);
    expect(fake.setTransform).toHaveBeenCalledWith(128/93.60000000000001,0,0,4096/9000,0,0);
    expect(translations).toHaveLength(50);
    expect(translations[0]).toEqual([0,8820]);
    expect(translations[49]).toEqual([0,0]);
  });
});

import {describe,it,expect} from 'vitest';
import * as T from 'three';
import {BASE_CAMERA_YAW,BASE_CAMERA_ELEVATION,MIN_CAMERA_ELEVATION,MAX_CAMERA_ELEVATION,WorldCameraOrbit,cameraOrbitOffset,screenWalkDirection} from '../src/world-camera-orbit';

describe('world camera orbit',()=>{
  it('tilts with vertical drag, clamps safely and reverses immediately at a limit',()=>{
    const orbit=new WorldCameraOrbit();orbit.begin(1,1,200,true,200);
    orbit.move(1,200,150);expect(orbit.elevation).toBeCloseTo(BASE_CAMERA_ELEVATION+.2);
    expect(orbit.yaw).toBeCloseTo(BASE_CAMERA_YAW);
    orbit.move(1,250,-10000);expect(orbit.elevation).toBe(MAX_CAMERA_ELEVATION);
    orbit.move(1,250,-9990);expect(orbit.elevation).toBeCloseTo(MAX_CAMERA_ELEVATION-.04);
    orbit.move(1,250,10000);expect(orbit.elevation).toBe(MIN_CAMERA_ELEVATION);
    orbit.end(1);const saved=orbit.elevation;orbit.cycle();expect(orbit.elevation).toBe(saved);
  });
  it('preserves focus, distance and ground picking throughout the elevation range',()=>{
    const target=new T.Vector3(13,2.6,-7);
    for(const pitch of [MIN_CAMERA_ELEVATION,BASE_CAMERA_ELEVATION,MAX_CAMERA_ELEVATION])for(const yaw of [0,1.5,3,4.5]){
      const offset=cameraOrbitOffset(yaw,pitch),camera=new T.OrthographicCamera(-1,1,2,-2,.1,180);
      camera.position.copy(target).add(new T.Vector3(offset.x,offset.y,offset.z));camera.lookAt(target);camera.updateMatrixWorld();
      expect(camera.position.distanceTo(target)).toBeCloseTo(Math.hypot(20,26,24));
      const centre=target.clone().project(camera);expect(centre.x).toBeCloseTo(0);expect(centre.y).toBeCloseTo(0);
      const ground=new T.Vector3(13.2,0,-6.9),ndc=ground.clone().project(camera),ray=new T.Raycaster();
      ray.setFromCamera(new T.Vector2(ndc.x,ndc.y),camera);
      expect(ray.ray.intersectPlane(new T.Plane(new T.Vector3(0,1,0),0),new T.Vector3())!.distanceTo(ground)).toBeLessThan(1e-10);
    }
  });
  it('cycles four distinct quadrants and reverses without drift',()=>{
    const orbit=new WorldCameraOrbit(),seen=new Set<string>();
    for(let i=0;i<4;i++){seen.add(orbit.yaw.toFixed(8));orbit.cycle();}
    expect(seen.size).toBe(4);expect(orbit.yaw).toBeCloseTo(BASE_CAMERA_YAW,12);
    orbit.cycle(-1);const previous=orbit.yaw;orbit.cycle();orbit.cycle(-1);
    expect(orbit.yaw).toBeCloseTo(previous,12);
  });
  it('keeps the operator centred at close zoom and preserves pitch in every quadrant',()=>{
    const target=new T.Vector3(13,2.6,-7),orbit=new WorldCameraOrbit();
    for(let i=0;i<4;i++){
      const offset=cameraOrbitOffset(orbit.yaw),camera=new T.OrthographicCamera(-1,1,2,-2,.1,180);
      camera.position.copy(target).add(new T.Vector3(offset.x,offset.y,offset.z));
      camera.lookAt(target);camera.updateMatrixWorld();
      const centre=target.clone().project(camera);
      expect(centre.x).toBeCloseTo(0,10);expect(centre.y).toBeCloseTo(0,10);
      expect(Math.hypot(offset.x,offset.z)).toBeCloseTo(Math.hypot(20,24),10);
      expect(offset.y).toBeCloseTo(26,12);
      const right=screenWalkDirection(1,0,orbit.yaw);
      const projected=target.clone().add(new T.Vector3(right.x,0,right.z)).project(camera);
      expect(projected.x).toBeGreaterThan(.9);expect(projected.y).toBeCloseTo(0,10);
      const up=screenWalkDirection(0,-1,orbit.yaw);
      expect(target.clone().add(new T.Vector3(up.x,0,up.z)).project(camera).y).toBeGreaterThan(0);
      // Walking ray still returns the same selected ground point after rotation.
      const chosen=new T.Vector3(13.2,0,-6.9),ndc=chosen.clone().project(camera),ray=new T.Raycaster();
      ray.setFromCamera(new T.Vector2(ndc.x,ndc.y),camera);
      const hit=ray.ray.intersectPlane(new T.Plane(new T.Vector3(0,1,0),0),new T.Vector3());
      expect(hit!.distanceTo(chosen)).toBeLessThan(1e-10);
      orbit.cycle();
    }
  });
  it('claims only allowed middle drags, retains pointer ownership and clears on cancellation',()=>{
    const orbit=new WorldCameraOrbit();
    expect(orbit.begin(1,0,100,true)).toBe(false);
    expect(orbit.begin(1,1,100,false)).toBe(false);
    expect(orbit.begin(1,1,100,true)).toBe(true);expect(orbit.dragging).toBe(true);
    expect(orbit.begin(2,1,100,true)).toBe(false);
    expect(orbit.move(2,200)).toBe(false);expect(orbit.end(2)).toBe(false);
    expect(orbit.move(1,140)).toBe(true);expect(orbit.yaw).toBeCloseTo(BASE_CAMERA_YAW-.32,12);
    expect(orbit.end(1)).toBe(true);expect(orbit.dragging).toBe(false);
    expect(orbit.move(1,200)).toBe(false);
    orbit.begin(3,1,0,true);orbit.cancel();expect(orbit.dragging).toBe(false);
  });
  it('snaps arbitrary dragged angles to the next quadrant in the chosen direction',()=>{
    const orbit=new WorldCameraOrbit();orbit.yaw=BASE_CAMERA_YAW+.3;orbit.cycle();
    expect(orbit.yaw).toBeCloseTo(BASE_CAMERA_YAW+Math.PI/2,12);
    orbit.yaw=BASE_CAMERA_YAW+.3;orbit.cycle(-1);expect(orbit.yaw).toBeCloseTo(BASE_CAMERA_YAW,12);
    for(const yaw of [0,1,2,3,4,5])expect(Math.hypot(...Object.values(screenWalkDirection(1,1,yaw)))).toBeCloseTo(1,12);
  });
});

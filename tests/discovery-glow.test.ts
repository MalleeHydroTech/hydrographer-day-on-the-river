import {describe,it,expect} from 'vitest';
import * as T from 'three';
import {DiscoveryGlow} from '../src/discovery-glow';
import {SITE} from '../src/site';

describe('discovery glints',()=>{
  it('does not reveal discoveries beyond sight or during instrument inspection',()=>{
    const p=SITE['lost-meter'],glow=new DiscoveryGlow(new T.Vector3(p.x,2,p.z)),camera=new T.PerspectiveCamera();
    glow.update({x:p.x-30,z:p.z},camera,0,false,false);expect(glow.mesh.visible).toBe(false);
    glow.update(p,camera,0,false,false);expect(glow.mesh.visible).toBe(true);
    glow.update(p,camera,0,false,true);expect(glow.mesh.visible).toBe(false);
    expect(glow.mesh.material.depthTest).toBe(true);
    glow.dispose();
  });
  it('keeps a steady glint when reduced motion is enabled',()=>{
    const p=SITE['lost-meter'],glow=new DiscoveryGlow(new T.Vector3(p.x,2,p.z)),camera=new T.PerspectiveCamera();
    glow.update(p,camera,1,true,false);
    const initial={y:glow.mesh.position.y,opacity:glow.mesh.material.opacity,scale:glow.mesh.scale.x};
    glow.update(p,camera,4,true,false);
    expect({y:glow.mesh.position.y,opacity:glow.mesh.material.opacity,scale:glow.mesh.scale.x}).toEqual(initial);
    glow.dispose();
  });
  it('shows a restrained ground ring only when the object is in sight',()=>{
    const p=SITE['lost-meter'],glow=new DiscoveryGlow(new T.Vector3(p.x,2,p.z),0,1.5),camera=new T.PerspectiveCamera();
    expect(glow.ring).not.toBeNull();
    expect(glow.ring!.position.y).toBeCloseTo(1.56);
    glow.update({x:p.x-30,z:p.z},camera,0,false,false);expect(glow.ring!.visible).toBe(false);
    glow.update(p,camera,0,false,false);expect(glow.ring!.visible).toBe(true);
    expect(glow.ring!.material.opacity).toBeLessThan(.5);
    glow.dispose();
  });
  it('keeps the larger instrument cue on the ground and steady in reduced motion',()=>{
    const p=SITE['lost-meter'],glow=new DiscoveryGlow(new T.Vector3(p.x,2,p.z),0,1.5,.72),camera=new T.PerspectiveCamera();
    glow.ring!.geometry.computeBoundingSphere();
    expect(glow.ring!.geometry.boundingSphere!.radius).toBeCloseTo(.72);
    glow.update(p,camera,1,true,false);
    const opacity=glow.ring!.material.opacity,scale=glow.ring!.scale.x;
    glow.update(p,camera,6,true,false);
    expect(glow.ring!.visible).toBe(true);
    expect(glow.ring!.material.opacity).toBe(opacity);
    expect(glow.ring!.scale.x).toBe(scale);
    glow.dispose();
  });
});

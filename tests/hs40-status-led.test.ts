import {describe,expect,it} from 'vitest';
import * as T from 'three';
import {initialHs40State,operateHs40} from '../src/hs40-operations';
import {hs40LedMode,updateHs40StatusLed} from '../src/hs40-status-led';

describe('HS40 Series II controller LED',()=>{
  it('flashes green when idle and stays white during automatic pump-up',()=>{
    const idle=initialHs40State();
    expect(hs40LedMode(idle,0)).toBe('green');
    expect(hs40LedMode(idle,500)).toBe('dark');
    expect(hs40LedMode(idle,1000)).toBe('green');
    const purge=operateHs40(idle,{type:'river-valve',position:'purge'},0).state;
    expect(hs40LedMode(purge,9000)).toBe('white');
    const closed=operateHs40(purge,{type:'river-valve',position:'close'},9000).state;
    expect(hs40LedMode(closed,10000)).toBe('white');
    expect(hs40LedMode(closed,26000)).toBe('green');
  });

  it('changes one lens without tinting shared cabinet materials',()=>{
    const shared=new T.MeshStandardMaterial({color:0xffffff});
    const lamp=new T.Group();
    const lens=new T.Mesh(new T.SphereGeometry(.004,8,4),shared);
    lamp.add(lens);
    updateHs40StatusLed(lamp,'green');
    expect(lamp.visible).toBe(true);
    expect(lens.material).not.toBe(shared);
    expect((lens.material as T.MeshStandardMaterial).emissive.getHex()).toBe(0x68c67e);
    expect(shared.emissive.getHex()).toBe(0);
    updateHs40StatusLed(lamp,'dark');
    expect(lamp.visible).toBe(false);
    updateHs40StatusLed(lamp,'white');
    expect(lamp.visible).toBe(true);
    expect((lens.material as T.MeshStandardMaterial).emissive.getHex()).toBe(0xf1f4eb);
  });

  it('prepares a dark-start lens before runtime uniforms can be serialised by a later clone',()=>{
    const shared=new T.MeshStandardMaterial({color:0xffffff});
    const lamp=new T.Group(),lens=new T.Mesh(new T.SphereGeometry(.004,8,4),shared);
    lamp.add(lens);
    updateHs40StatusLed(lamp,'dark');
    const owned=lens.material as T.MeshStandardMaterial;
    expect(owned).not.toBe(shared);expect(lamp.visible).toBe(false);
    // The compiled world's uniforms must stay live and outside a JSON clone.
    const uniform={value:{toJSON(){throw new Error('Runtime texture was serialised');}}};
    shared.userData.rdUniforms={texture:uniform};
    owned.userData.rdUniforms={texture:uniform};
    expect(()=>updateHs40StatusLed(lamp,'green')).not.toThrow();
    expect(lens.material).toBe(owned);expect(owned.userData.rdUniforms.texture).toBe(uniform);
    expect(lamp.visible).toBe(true);expect(shared.emissive.getHex()).toBe(0);
    expect(()=>updateHs40StatusLed(lamp,'white')).not.toThrow();
    expect(lens.material).toBe(owned);expect(owned.emissive.getHex()).toBe(0xf1f4eb);
    lens.geometry.dispose();owned.dispose();shared.dispose();
  });
});

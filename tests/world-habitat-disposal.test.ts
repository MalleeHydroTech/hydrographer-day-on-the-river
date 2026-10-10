import {describe,it,expect,vi} from 'vitest';
import * as T from 'three';
import {RiverWorld} from '../src/world3d';
import {createRiverHabitat} from '../src/river-habitat';
import {waterSurfaceLevel} from '../src/scenery';

function fixture(){
  const scene=new T.Scene(),habitat=createRiverHabitat(scene,waterSurfaceLevel);
  const world=Object.create(RiverWorld.prototype) as Record<string,any>;
  const renderer={setAnimationLoop:vi.fn(),dispose:vi.fn()};
  Object.assign(world,{disposed:false,abort:new AbortController(),riverHabitat:habitat,
    sound:{dispose:vi.fn()},discoveryGlows:[],renderer});
  return {world,habitat,scene,renderer};
}

describe('world habitat disposal',()=>{
  it('stops animation before releasing the actual habitat and releases it only once',()=>{
    const {world,habitat,scene,renderer}=fixture();
    const material=habitat.poolSilt.material as T.Material;
    const geometry=vi.spyOn(habitat.poolSilt.geometry,'dispose'),materialDispose=vi.spyOn(material,'dispose');
    const dispose=vi.spyOn(habitat,'dispose');
    world.dispose();world.dispose();
    expect(scene.children).toHaveLength(0);expect(world.abort.signal.aborted).toBe(true);
    expect(dispose).toHaveBeenCalledTimes(1);expect(geometry).toHaveBeenCalledTimes(1);expect(materialDispose).toHaveBeenCalledTimes(1);
    expect(renderer.setAnimationLoop).toHaveBeenCalledWith(null);
    expect(renderer.setAnimationLoop.mock.invocationCallOrder[0]).toBeLessThan(dispose.mock.invocationCallOrder[0]);
    expect(renderer.dispose).toHaveBeenCalledTimes(1);
  });

  it('can dispose a partially initialised world without habitat assets',()=>{
    const {world,habitat,renderer}=fixture();habitat.dispose();delete world.riverHabitat;
    expect(()=>world.dispose()).not.toThrow();expect(renderer.dispose).toHaveBeenCalledTimes(1);
  });
});

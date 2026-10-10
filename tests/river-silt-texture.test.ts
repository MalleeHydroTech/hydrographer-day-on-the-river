import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as T from 'three';

type TextureRequest = {url:string;resolve(texture:T.Texture):void;reject(error:unknown):void};

async function habitatFixture() {
  // Exercise the actual surface cache, replacing only image delivery. No DOM,
  // network request or mocked loadAlbedo result is needed for these checks.
  const requests:TextureRequest[]=[];
  vi.spyOn(T.TextureLoader.prototype,'load').mockImplementation((url,onLoad,_onProgress,onError)=>{
    requests.push({url,resolve(texture){onLoad?.(texture as T.Texture<HTMLImageElement>);},reject(error){onError?.(error);}});
    return new T.Texture();
  });
  const surfaces=await import('../src/surface-textures');
  const {createRiverHabitat}=await import('../src/river-habitat');
  const {waterSurfaceLevel}=await import('../src/scenery');
  const create=()=>createRiverHabitat(new T.Scene(),waterSurfaceLevel);
  return {requests,surfaces,create};
}

const siltMaterial=(layer:ReturnType<typeof import('../src/river-habitat').createRiverHabitat>)=>
  layer.poolSilt.material as T.MeshStandardMaterial;

describe('deep-run silt texture',()=>{
  beforeEach(()=>vi.resetModules());
  afterEach(()=>vi.restoreAllMocks());

  it('uses continuous world XZ coordinates at the existing physical tile size',async()=>{
    const {create,surfaces}=await habitatFixture();
    const layer=create(),geometry=layer.poolSilt.geometry;
    const position=geometry.getAttribute('position'),uv=geometry.getAttribute('uv');
    const before=Array.from(position.array),normal=Array.from(geometry.getAttribute('normal').array);
    const colours=Array.from(geometry.getAttribute('color').array);
    const coordinates=new Map<string,[number,number]>();
    let repeated=0;
    expect(uv.count).toBe(position.count);
    expect(surfaces.SURFACE_TILES['damp-silt']).toBe(2.5);
    for(let i=0;i<position.count;i++){
      expect(uv.getX(i)).toBeCloseTo(position.getX(i)/2.5,6);
      expect(uv.getY(i)).toBeCloseTo(position.getZ(i)/2.5,6);
      const key=`${position.getX(i)},${position.getZ(i)}`;
      const prior=coordinates.get(key);
      if(prior){expect([uv.getX(i),uv.getY(i)]).toEqual(prior);repeated++;}
      else coordinates.set(key,[uv.getX(i),uv.getY(i)]);
    }
    expect(repeated).toBeGreaterThan(position.count/2);
    // Existing geometry, feathered alpha and stage behaviour stay independent
    // of the new texture coordinates.
    layer.update(0,.456,false);layer.update(.1,.406,false);
    expect(Array.from(position.array)).toEqual(before);
    expect(Array.from(geometry.getAttribute('normal').array)).toEqual(normal);
    expect(Array.from(geometry.getAttribute('color').array)).toEqual(colours);
    layer.dispose();
  });

  it('assigns the actual cached map without another load or changing its transform',async()=>{
    const {create,surfaces,requests}=await habitatFixture();
    const pending=surfaces.loadAlbedo('damp-silt');
    const first=create(),second=create();
    const firstMaterial=siltMaterial(first),secondMaterial=siltMaterial(second);
    expect(requests).toHaveLength(1);
    expect(requests[0].url).toContain('textures/damp-silt-albedo.jpg');
    expect(firstMaterial.map).toBeNull();
    const source=new T.Texture(),dispose=vi.spyOn(source,'dispose');
    const repeat=source.repeat.clone(),offset=source.offset.clone();
    const positions=Array.from(first.poolSilt.geometry.getAttribute('position').array);
    const colours=Array.from(first.poolSilt.geometry.getAttribute('color').array);
    requests[0].resolve(source);
    expect(await pending).toBe(source);await Promise.resolve();
    expect(firstMaterial.map).toBe(source);expect(secondMaterial.map).toBe(source);
    expect(source.repeat).toEqual(repeat);expect(source.offset).toEqual(offset);
    expect(source.colorSpace).toBe(T.SRGBColorSpace);
    expect(source.wrapS).toBe(T.RepeatWrapping);expect(source.wrapT).toBe(T.RepeatWrapping);
    expect(firstMaterial).toMatchObject({alphaTest:.02,forceSinglePass:false,depthWrite:false,
      transparent:true,side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2});
    expect(firstMaterial.userData.albedoStatus).toBe('ready');
    expect(Array.from(first.poolSilt.geometry.getAttribute('position').array)).toEqual(positions);
    expect(Array.from(first.poolSilt.geometry.getAttribute('color').array)).toEqual(colours);
    first.dispose();second.dispose();expect(dispose).not.toHaveBeenCalled();
  });

  it('keeps the vertex-colour fallback when the image cannot load',async()=>{
    const {create,requests}=await habitatFixture();
    const layer=create(),material=siltMaterial(layer);
    const before=Array.from(layer.poolSilt.geometry.getAttribute('color').array);
    requests[0].reject(new Error('Image unavailable'));await Promise.resolve();
    expect(material.map).toBeNull();expect(material.vertexColors).toBe(true);
    expect(material.userData.albedoStatus).toBe('procedural-fallback');
    expect(Array.from(layer.poolSilt.geometry.getAttribute('color').array)).toEqual(before);
    layer.dispose();
  });

  it('cancels late assignment to a disposed layer while another user gets the shared map',async()=>{
    const {create,requests,surfaces}=await habitatFixture();
    const removed=create(),survivor=create(),material=siltMaterial(removed);
    const materialDispose=vi.spyOn(material,'dispose');
    removed.dispose();
    const version=material.version,source=new T.Texture(),sourceDispose=vi.spyOn(source,'dispose');
    requests[0].resolve(source);await surfaces.loadAlbedo('damp-silt');await Promise.resolve();
    expect(materialDispose).toHaveBeenCalledTimes(1);
    expect(material.map).toBeNull();expect(material.version).toBe(version);
    expect(siltMaterial(survivor).map).toBe(source);expect(requests).toHaveLength(1);
    survivor.dispose();expect(sourceDispose).not.toHaveBeenCalled();
  });

  it('does not mutate disposed material metadata on a late failure',async()=>{
    const {create,requests}=await habitatFixture();
    const layer=create(),material=siltMaterial(layer);
    layer.dispose();const metadata={...material.userData};
    requests[0].reject(new Error('Late image failure'));await Promise.resolve();
    expect(material.userData).toEqual(metadata);expect(material.map).toBeNull();
  });
});

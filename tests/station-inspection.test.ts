import {describe,it,expect,vi} from 'vitest';
import {stationInspectionFrame,prepareStation} from '../src/station-inspection';
import * as T from 'three';

describe('station inspection framing',()=>{
  it('fits the instrument bay beside the real desktop panel',()=>{
    for(const [w,h,pw,ph] of [[1280,720,360,510],[1048,934,360,560],[1024,768,360,500],[1920,1080,380,600]]){
      const frame=stationInspectionFrame(w,h,pw,ph),pixelsPerMetre=h/(frame.half*2),centreX=w/2-frame.offsetX;
      expect(centreX+1.85*pixelsPerMetre/2).toBeLessThanOrEqual(w-pw-36+.001);
      expect(centreX-1.85*pixelsPerMetre/2).toBeGreaterThanOrEqual(18-.001);
    }
  });
  it('puts the cabinet below the panel on a portrait tablet',()=>{
    const frame=stationInspectionFrame(768,1024,360,510),ppm=1024/(2*frame.half),cy=512-frame.offsetY;
    expect(frame.below).toBe(true);expect(cy-1.30*ppm/2).toBeGreaterThanOrEqual(78+510+18-.001);
    expect(cy+1.30*ppm/2).toBeLessThanOrEqual(1000+.001);
  });
  it('requires the separate door and textured physical screen',()=>{
    const scene=new T.Group(),root=new T.Group();root.name='station_cabinet';scene.add(root);
    expect(()=>prepareStation(scene)).toThrow(/door/);
    const hinge=new T.Group();hinge.name='cabinet_door_hinge';root.add(hinge);
    const screen=new T.Mesh(new T.PlaneGeometry(.2,.1),new T.MeshBasicMaterial());screen.name='logger_screen';root.add(screen);
    expect(()=>prepareStation(scene)).toThrow(/WL3100/);
    const pressure=new T.Mesh(new T.PlaneGeometry(.082,.022),new T.MeshBasicMaterial());pressure.name='wl3100_screen';root.add(pressure);
    const prepared=prepareStation(scene);expect(prepared.door).not.toBe(hinge);expect(prepared.screen.castShadow).toBe(false);
    expect(prepared.pressureScreen).not.toBe(pressure);expect(prepared.pressureScreen.castShadow).toBe(false);
  });

  it('retains soft print coverage in one pass without changing shared assets or housing depth',()=>{
    const scene=new T.Group(),root=new T.Group(),hinge=new T.Group();
    root.name='station_cabinet';hinge.name='cabinet_door_hinge';scene.add(root);root.add(hinge);
    const housing=new T.MeshStandardMaterial({roughness:.63});
    const texture=new T.Texture();
    const print=new T.MeshStandardMaterial({name:'Station printed equipment atlas',map:texture,
      alphaTest:.5,depthTest:true,depthWrite:true,transparent:false,side:T.DoubleSide});
    const geometry=new T.PlaneGeometry(.2,.1);
    for(const name of ['logger_screen','wl3100_screen']){
      const mesh=new T.Mesh(geometry,housing);mesh.name=name;root.add(mesh);
    }
    const first=new T.Mesh(geometry,print);first.name='first print';root.add(first);
    const second=new T.Mesh(geometry,[print,housing]);second.name='second print';root.add(second);
    const prepared=prepareStation(scene);
    const local=(prepared.model.getObjectByName(first.name) as T.Mesh).material as T.MeshStandardMaterial;
    const mixed=(prepared.model.getObjectByName(second.name) as T.Mesh).material as T.Material[];
    expect(local).not.toBe(print);expect(local.alphaTest).toBe(.001);expect(print.alphaTest).toBe(.5);
    expect(mixed[0]).toBe(local);expect(mixed[1]).toBe(housing);
    expect(local.map).toBe(texture);
    expect(local.depthTest).toBe(true);expect(local.depthWrite).toBe(false);
    expect(local.transparent).toBe(true);expect(local.side).toBe(T.DoubleSide);expect(local.forceSinglePass).toBe(true);
    expect(print.transparent).toBe(false);expect(print.depthWrite).toBe(true);
    expect(prepared.model.getObjectByName(first.name)!.castShadow).toBe(false);
    expect(prepared.model.getObjectByName(second.name)!.castShadow).toBe(true);
    const clonedDispose=vi.spyOn(local,'dispose'),sourceDispose=vi.spyOn(print,'dispose');
    const textureDispose=vi.spyOn(texture,'dispose'),housingDispose=vi.spyOn(housing,'dispose');
    prepared.dispose();prepared.dispose();
    expect(clonedDispose).toHaveBeenCalledTimes(1);
    expect(sourceDispose).not.toHaveBeenCalled();expect(textureDispose).not.toHaveBeenCalled();
    expect(housingDispose).not.toHaveBeenCalled();
    geometry.dispose();texture.dispose();print.dispose();housing.dispose();
  });
});

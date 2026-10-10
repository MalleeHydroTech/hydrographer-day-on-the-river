import {describe,expect,it,vi} from 'vitest';
import * as T from 'three';
import {meterCameraDistance,disposeInspectionModel} from '../src/current-meter-viewer';

describe('current-meter inspection',()=>{
  it('fits the whole model at narrow and wide viewports while retaining metric scale',()=>{
    const radius=.095,fov=36;
    const wide=meterCameraDistance(radius,fov,1.7),portrait=meterCameraDistance(radius,fov,.6);
    expect(portrait).toBeGreaterThan(wide);
    for(const aspect of [.6,1,1.7]){
      const distance=meterCameraDistance(radius,fov,aspect);
      const angle=Math.min(T.MathUtils.degToRad(fov)/2,Math.atan(Math.tan(T.MathUtils.degToRad(fov)/2)*aspect));
      expect(Math.asin(radius/distance)).toBeLessThan(angle);
    }
  });
  it('releases shared model resources once and leaves the world environment alive',()=>{
    const geometry=new T.BoxGeometry(),texture=new T.Texture(),environment=new T.Texture();
    const material=new T.MeshStandardMaterial({map:texture,roughnessMap:texture,envMap:environment});
    const geometryDisposed=vi.fn(),textureDisposed=vi.fn(),materialDisposed=vi.fn(),environmentDisposed=vi.fn();
    geometry.addEventListener('dispose',geometryDisposed);texture.addEventListener('dispose',textureDisposed);
    material.addEventListener('dispose',materialDisposed);environment.addEventListener('dispose',environmentDisposed);
    const model=new T.Group();model.add(new T.Mesh(geometry,material),new T.Mesh(geometry,material));
    disposeInspectionModel(model,environment);
    expect(geometryDisposed).toHaveBeenCalledOnce();expect(materialDisposed).toHaveBeenCalledOnce();expect(textureDisposed).toHaveBeenCalledOnce();
    expect(environmentDisposed).not.toHaveBeenCalled();
  });
});

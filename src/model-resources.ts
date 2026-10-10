import * as T from 'three';

/** Dispose only resources belonging to this separately loaded inspection model. */
export function disposeInspectionModel(model:T.Object3D, sharedEnvironment:T.Texture|null=null) {
  const geometries=new Set<T.BufferGeometry>(),materials=new Set<T.Material>(),textures=new Set<T.Texture>();
  model.traverse(object=>{
    if(!(object instanceof T.Mesh))return;
    geometries.add(object.geometry);
    for(const material of Array.isArray(object.material)?object.material:[object.material])materials.add(material);
  });
  for(const material of materials)for(const value of Object.values(material))if(value instanceof T.Texture&&value!==sharedEnvironment)textures.add(value);
  const images=new Set<unknown>();
  for(const texture of textures){images.add(texture.source.data);texture.dispose();}
  for(const image of images)if(image&&typeof image==='object'&&'close' in image&&typeof image.close==='function')image.close();
  for(const material of materials)material.dispose();
  for(const geometry of geometries)geometry.dispose();
}

import * as T from 'three';
import {TBM_PAINT_METRES} from './field-wayfinding';

/** World-aligned tag beside the triangle's right base corner. Values are metres. */
export const TBM_PLAQUE={
  width:.106,depth:.039,clearance:.020,
  x:.075+.020+.106/2,
  z:TBM_PAINT_METRES.height/3-.039/2,
  rockClearance:.00015,
} as const;

/** The exported bolt and tag share a mesh. Change only tag vertices (root X >25 mm),
 * clone geometry first, and retain every vertex of the surveyed bolt unchanged.
 * The thin tag follows the actual rock with its thickness/lettering relief intact.
 */
export function seatTbmPlaque(reference:T.Object3D,rock:T.Mesh,point:{x:number;z:number}){
  reference.updateWorldMatrix(true,true);rock.updateWorldMatrix(true,true);
  const rootInverse=reference.matrixWorld.clone().invert(),bounds=new T.Box3();
  const parts:{mesh:T.Mesh;toRoot:T.Matrix4;indices:number[]}[]=[];
  reference.traverse(object=>{
    if(!(object instanceof T.Mesh))return;
    const toRoot=rootInverse.clone().multiply(object.matrixWorld),p=object.geometry.attributes.position,indices:number[]=[];
    for(let i=0;i<p.count;i++){
      const v=new T.Vector3().fromBufferAttribute(p,i).applyMatrix4(toRoot);
      if(v.x>.025){indices.push(i);bounds.expandByPoint(v);}
    }
    if(indices.length)parts.push({mesh:object,toRoot,indices});
  });
  if(bounds.isEmpty())throw new Error('TBM identity plaque geometry was not found.');
  const centre=bounds.getCenter(new T.Vector3()),size=bounds.getSize(new T.Vector3());
  if(Math.abs(size.x-TBM_PLAQUE.width)>.006||Math.abs(size.z-TBM_PLAQUE.depth)>.006)throw new Error('TBM plaque dimensions changed; review seating before use.');
  const ray=new T.Raycaster(),down=new T.Vector3(0,-1,0),datum=reference.getWorldPosition(new T.Vector3()).y;
  let vertices=0;
  for(const {mesh,toRoot,indices} of parts){
    mesh.geometry=mesh.geometry.clone();const p=mesh.geometry.attributes.position,worldToMesh=mesh.matrixWorld.clone().invert();
    for(const i of indices){
      const v=new T.Vector3().fromBufferAttribute(p,i).applyMatrix4(toRoot);
      const x=point.x+TBM_PLAQUE.x+(v.x-centre.x),z=point.z+TBM_PLAQUE.z+(v.z-centre.z);
      ray.set(new T.Vector3(x,datum+1,z),down);const hit=ray.intersectObject(rock,false)[0];
      if(!hit)throw new Error('TBM identity plaque must remain on exposed bedrock.');
      const fitted=new T.Vector3(x,hit.point.y+TBM_PLAQUE.rockClearance+v.y-bounds.min.y,z).applyMatrix4(worldToMesh);
      p.setXYZ(i,fitted.x,fitted.y,fitted.z);vertices++;
    }
    p.needsUpdate=true;mesh.geometry.computeVertexNormals();mesh.geometry.computeBoundingBox();mesh.geometry.computeBoundingSphere();
  }
  reference.userData.plaqueSeating={...TBM_PLAQUE,vertices};return reference.userData.plaqueSeating;
}

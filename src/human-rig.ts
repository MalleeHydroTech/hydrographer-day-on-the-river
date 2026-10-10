import * as T from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { applyHumanShadow } from './human-shadow';

export const HUMAN_JOINTS=['leg_L','leg_R','knee_L','knee_R','arm_L','arm_R','elbow_L','elbow_R'] as const;
export const HUMAN_SOLES=['L','R'].flatMap(side=>['toe','heel'].flatMap(end=>['inner','outer'].map(edge=>`sole_${side}_${end}_${edge}`)));

const inertMorphWrappers=new WeakMap<T.BufferGeometry,T.BufferGeometry|null>();
/** Share base buffers while omitting exporter-generated, inert garment morphs. */
function withoutInertMorphs(source:T.BufferGeometry):T.BufferGeometry{
  const cached=inertMorphWrappers.get(source);
  if(cached!==undefined)return cached??source;
  const positions=source.morphAttributes.position,normals=source.morphAttributes.normal;
  let inert=source.morphTargetsRelative&&!!positions?.length
    &&Object.keys(source.morphAttributes).every(key=>key==='position'||key==='normal');
  if(inert)for(const attribute of positions!)for(let i=0;i<attribute.count;i++){
    if(attribute.getX(i)!==0||attribute.getY(i)!==0||attribute.getZ(i)!==0){inert=false;break;}
  }
  if(inert&&normals)for(const attribute of normals)for(let i=0;i<attribute.count;i++){
    const x=attribute.getX(i),y=attribute.getY(i),z=attribute.getZ(i);
    if(!Number.isFinite(x+y+z)||Math.hypot(x,y,z)>=2e-7){inert=false;break;}
  }
  if(!inert){inertMorphWrappers.set(source,null);return source;}
  const geometry=new T.BufferGeometry();
  geometry.name=source.name;geometry.index=source.index;geometry.attributes={...source.attributes};
  geometry.groups=source.groups.map(group=>({...group}));geometry.drawRange={...source.drawRange};
  geometry.boundingBox=source.boundingBox?.clone()??null;geometry.boundingSphere=source.boundingSphere?.clone()??null;
  geometry.morphTargetsRelative=source.morphTargetsRelative;geometry.userData={...source.userData};
  inertMorphWrappers.set(source,geometry);
  return geometry;
}

/** Keep bones, skin and sole references together when cloning the authored model. */
export function prepareHuman(scene:T.Object3D){
  const source=scene.getObjectByName('hydrographer');
  if(!source)throw new Error('The hydrographer root is missing.');
  const root=clone(source),members=new Set<T.Object3D>();root.traverse(object=>members.add(object));
  for(const name of [...HUMAN_JOINTS,...HUMAN_SOLES])if(!root.getObjectByName(name))throw new Error(`Hydrographer rig is missing ${name}.`);
  let skins=0;
  root.traverse(object=>{
    if(object instanceof T.Mesh){
      object.castShadow=true;object.receiveShadow=true;
      const geometry=withoutInertMorphs(object.geometry);
      if(geometry!==object.geometry){
        object.geometry=geometry;object.morphTargetInfluences=undefined;object.morphTargetDictionary=undefined;
      }
      for(const material of Array.isArray(object.material)?object.material:[object.material])applyHumanShadow(material);
    }
    if(object instanceof T.SkinnedMesh){
      skins++;
      if(object.skeleton.bones.some(bone=>!members.has(bone)))throw new Error('Hydrographer bones must belong to its cloned root.');
      const weights=object.geometry.attributes.skinWeight,indices=object.geometry.attributes.skinIndex;
      if(!weights||!indices)throw new Error('Hydrographer skin weights are missing.');
      for(let i=0;i<weights.count;i++){
        let sum=0;
        for(let j=0;j<4;j++){
          const weight=weights.getComponent(i,j),index=indices.getComponent(i,j);
          if(!Number.isFinite(weight)||weight<0||!Number.isInteger(index)||index<0||index>=object.skeleton.bones.length)throw new Error('Hydrographer skin weights are invalid.');
          sum+=weight;
        }
        if(Math.abs(sum-1)>.001)throw new Error('Hydrographer skin weights must sum to one.');
      }
    }
  });
  if(!skins)throw new Error('The hydrographer needs a skinned garment mesh.');
  const model=new T.Group();model.name='Hydrographer';model.add(root);model.updateMatrixWorld(true);
  return model;
}

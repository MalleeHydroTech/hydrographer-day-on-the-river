import * as T from 'three';

/** Four low, irregular arched leaves replace the broad triangular spikes.
 * This sparse dry-bank layer complements the separate full Lomandra clumps.
 * It is a botanical silhouette cue, not a species identification asset.
 */
export function curvedDryGrassGeometry(original:T.BufferGeometry){
  const source=original.attributes.position;
  if(source.count!==27)throw new Error('Unexpected retained dry-grass topology');
  original.computeBoundingBox();original.computeBoundingSphere();
  const bounds=original.boundingBox!,positions:number[]=[],normals:number[]=[];
  for(let blade=0;blade<4;blade++){
    const angle=blade*2.399963+.17+.13*Math.sin(blade*3.1);
    const forward=new T.Vector3(Math.cos(angle),0,Math.sin(angle));
    const across=new T.Vector3(-forward.z,0,forward.x);
    const seed=Math.max(0,Math.min(1,(source.getY(blade*6+2)-.25)/.38));
    // Retained placement scales reach 1.7: the tallest blade stays below 0.60 m.
    const height=.245+seed*.090,width=.012+blade*.0015,reach=.175+seed*.048;
    const centres=[[.015,0],[reach*.24,height*.77],[reach*.64,height],[reach,height*(.32+blade*.075)]]
      .map(([distance,y],row)=>forward.clone().multiplyScalar(distance).addScaledVector(across,.013*Math.sin(row*1.3+blade)*row/3).setY(y));
    const rows: {p:T.Vector3;n:T.Vector3}[][]=[];
    for(let row=0;row<4;row++){
      const tangent=centres[Math.min(3,row+1)].clone().sub(centres[Math.max(0,row-1)]).normalize();
      const sideways=across.clone().applyAxisAngle(forward,row===0?0:(row-1)*.08*(blade%2?1:-1));
      const normal=sideways.clone().cross(tangent).normalize();
      const half=width*[.32,.50,.29,0][row];
      rows.push([-1,1].map(side=>({p:centres[row].clone().addScaledVector(sideways,side*half).clamp(bounds.min,bounds.max),n:normal})));
    }
    const append=(v:{p:T.Vector3;n:T.Vector3})=>{positions.push(v.p.x,v.p.y,v.p.z);normals.push(v.n.x,v.n.y,v.n.z);};
    for(let span=0;span<3;span++){
      [rows[span][0],rows[span][1],rows[span+1][0]].forEach(append);
      if(span<2)[rows[span][1],rows[span+1][1],rows[span+1][0]].forEach(append);
    }
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute('normal',new T.Float32BufferAttribute(normals,3));
  // Keep the retained conservative culling bounds through review swaps.
  geometry.boundingBox=original.boundingBox!.clone();geometry.boundingSphere=original.boundingSphere!.clone();
  return geometry;
}

type GrassPair={original:T.BufferGeometry;curved:T.BufferGeometry;meshes:T.Mesh[]};
const review=new WeakMap<T.Scene,GrassPair>();
export function registerDryGrassReview(scene:T.Scene,original:T.BufferGeometry,curved:T.BufferGeometry,meshes:T.Mesh[]){
  if(import.meta.env.DEV)review.set(scene,{original,curved,meshes});
  else original.dispose();
}
export function setDryGrassVariant(scene:T.Scene,variant:'original'|'curved'){
  if(!import.meta.env.DEV)return false;
  const pair=review.get(scene);if(!pair)return false;
  for(const mesh of pair.meshes){mesh.geometry=pair[variant];mesh.userData.dryGrassVariant=variant;}
  return true;
}

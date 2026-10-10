import * as T from 'three';

/** The detailed tree remains within the player's working and inspection view. */
export const CANOPY_NEAR_RADIUS_METRES = 13;

/** Keep full nearby crown shadows, but do not submit distant leaves to the
 * shadow map. Distant branches still cast, and all leaves remain visible in
 * the main view. This saves the largest distant tree shadow batch. */
export function canopyCastsShadow(part:'bark'|'foliage',lod:'near'|'far'){
  return lod==='near'||part==='bark';
}

/** Blender stores complete distant shoots and blades. Loading only clones the
 * authored mesh; it does not weld vertices or discover connected components.
 * Near and far parts share the same metric root and embedded surface maps. */
export function authoredDistantCanopyGeometry(kit:T.Object3D,variant:number,part:'bark'|'foliage'){
  const root=kit.getObjectByName(`eucalypt_${variant}_far`);
  const mesh=root?.getObjectByName(`eucalypt_${variant}_far_${part}`);
  if(!(mesh instanceof T.Mesh))throw new Error(`Authored distant gum ${variant} ${part} is missing.`);
  root!.updateMatrixWorld(true);
  const local=root!.matrixWorld.clone().invert().multiply(mesh.matrixWorld);
  const geometry=(mesh.geometry as T.BufferGeometry).clone().applyMatrix4(local);
  geometry.computeBoundingBox();geometry.computeBoundingSphere();
  geometry.userData.authoredCanopyLod=true;
  return geometry;
}

type Component={triangles:number[];min:T.Vector3;max:T.Vector3};

/**
 * Thin whole, disconnected shoots and leaves. Dropping individual triangles
 * leaves torn bark and half leaves, so vertices are welded by position first.
 * The original geometry is untouched and retains every close-up detail.
 */
export function distantCanopyGeometry(source:T.BufferGeometry,part:'bark'|'foliage'){
  const position=source.getAttribute('position'),index=source.getIndex();
  if(!position||!index)throw new Error('Canopy LOD needs indexed position geometry.');
  const parent=new Uint32Array(position.count);
  for(let i=0;i<parent.length;i++)parent[i]=i;
  const find=(value:number):number=>{
    let root=value;
    while(parent[root]!==root)root=parent[root];
    while(parent[value]!==value){const next=parent[value];parent[value]=root;value=next;}
    return root;
  };
  const join=(a:number,b:number)=>{const ra=find(a),rb=find(b);if(ra!==rb)parent[rb]=ra;};
  const coincident=new Map<string,number>();
  for(let vertex=0;vertex<position.count;vertex++){
    const key=`${position.getX(vertex).toFixed(4)},${position.getY(vertex).toFixed(4)},${position.getZ(vertex).toFixed(4)}`;
    const previous=coincident.get(key);
    if(previous===undefined)coincident.set(key,vertex);else join(vertex,previous);
  }
  const triangleCount=index.count/3;
  for(let triangle=0;triangle<triangleCount;triangle++){
    const base=triangle*3,a=index.getX(base),b=index.getX(base+1),c=index.getX(base+2);
    join(a,b);join(a,c);
  }
  const components=new Map<number,Component>();
  for(let triangle=0;triangle<triangleCount;triangle++){
    const base=triangle*3,a=index.getX(base),b=index.getX(base+1),c=index.getX(base+2),root=find(a);
    let component=components.get(root);
    if(!component){component={triangles:[],min:new T.Vector3(Infinity,Infinity,Infinity),max:new T.Vector3(-Infinity,-Infinity,-Infinity)};components.set(root,component);}
    component.triangles.push(triangle);
    for(const vertex of [a,b,c]){
      const x=position.getX(vertex),y=position.getY(vertex),z=position.getZ(vertex);
      component.min.x=Math.min(component.min.x,x);component.min.y=Math.min(component.min.y,y);component.min.z=Math.min(component.min.z,z);
      component.max.x=Math.max(component.max.x,x);component.max.y=Math.max(component.max.y,y);component.max.z=Math.max(component.max.z,z);
    }
  }
  const parts=[...components.values()],extremes=new Set<Component>();
  // Guarantee the full outline survives even if a terminal blade would fall
  // outside the regular distributed selection.
  for(const axis of ['x','y','z'] as const){
    extremes.add(parts.reduce((best,item)=>item.min[axis]<best.min[axis]?item:best));
    extremes.add(parts.reduce((best,item)=>item.max[axis]>best.max[axis]?item:best));
  }
  const selected:number[]=[];
  let order=0,retainedComponents=0;
  for(const component of parts){
    const keep=extremes.has(component)||(part==='bark'
      // All of the bole, collar and joined primary scaffold are preserved.
      ? component.triangles.length>200||component.min.y<2.8||order%3===0
      // Two distributed blades in five retain the open river-gum outline.
      : order%5===0||order%5===3);
    if(keep){
      retainedComponents++;
      for(const triangle of component.triangles){const base=triangle*3;selected.push(index.getX(base),index.getX(base+1),index.getX(base+2));}
    }
    order++;
  }
  const used=new Map<number,number>(),remapped:number[]=[];
  for(const old of selected){let next=used.get(old);if(next===undefined){next=used.size;used.set(old,next);}remapped.push(next);}
  const result=new T.BufferGeometry();
  for(const [name,attribute] of Object.entries(source.attributes)){
    const typed=attribute.array.constructor as {new(length:number):typeof attribute.array};
    const array=new typed(used.size*attribute.itemSize);
    for(const [old,next] of used)for(let item=0;item<attribute.itemSize;item++)
      array[next*attribute.itemSize+item]=attribute.array[old*attribute.itemSize+item];
    result.setAttribute(name,new T.BufferAttribute(array,attribute.itemSize,attribute.normalized));
  }
  result.setIndex(remapped);
  // Keep the full source envelope for conservative camera and shadow culling.
  source.computeBoundingBox();source.computeBoundingSphere();
  result.boundingBox=source.boundingBox!.clone();result.boundingSphere=source.boundingSphere!.clone();
  result.userData={sourceTriangles:triangleCount,components:components.size,retainedComponents};
  return result;
}

export function canopyIsNear(focus:T.Vector3,centre:T.Vector3){
  const dx=focus.x-centre.x,dz=focus.z-centre.z;
  return dx*dx+dz*dz<CANOPY_NEAR_RADIUS_METRES**2;
}

import * as T from 'three';
import { assetPart, random, instanceChunks, commitStaticInstanceSelection, staticInstanceSelection, type StaticInstanceSelection, type SceneInstance } from './scenery';
import { centre, halfWidth, terrainHeight, trackDistance, SITE } from './site';
import { gumLitterGeometry, gumLitterMaterial } from './natural-materials';
import { fallenTimberBarkMaterial, fallenTimberBarkUvs } from './fallen-timber';

type Placement = {x:number;z:number;matrix:T.Matrix4;colour:T.Color;bounds:T.Sphere;shadowReach:number};
type Plant = {near:T.InstancedMesh;far:T.InstancedMesh;positions:Placement[];castShadow:boolean;nearSelected:Int32Array;farSelected:Int32Array;nearCache:StaticInstanceSelection;farCache:StaticInstanceSelection};

/** Instanced full and simplified Blender plants, culled around the active camera. */
export class Understorey {
  private plants:Plant[]=[];
  private last=new T.Vector2(Infinity,Infinity);
  private lastCameraPosition=new T.Vector3(Infinity,Infinity,Infinity);
  private lastCameraRotation=new T.Quaternion();
  private lastProjection=new T.Matrix4();
  private projection=new T.Matrix4();
  private frustum=new T.Frustum();
  private sphere=new T.Sphere();
  private dummy=new T.Object3D();

  constructor(scene:T.Scene,kit:T.Object3D,lodKit:T.Object3D,treeKit:T.Object3D){
    const rand=random(7829);
    for(const [name,count] of [['lomandra',3700],['wattle',950]] as const){
      const full=assetPart(kit,name),low=assetPart(lodKit,name);
      full.geometry.computeBoundingSphere();full.geometry.computeBoundingBox();
      full.material.side=low.material.side=T.DoubleSide;
      const near=new T.InstancedMesh(full.geometry,full.material,count),far=new T.InstancedMesh(low.geometry,low.material,count);
      for(const mesh of [near,far]){mesh.count=0;mesh.frustumCulled=false;mesh.receiveShadow=true;mesh.castShadow=name==='wattle';mesh.userData.inspectionHidden=true;mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);mesh.setColorAt(0,new T.Color());mesh.instanceColor!.setUsage(T.DynamicDrawUsage);scene.add(mesh);}
      const positions:Placement[]=[];
      for(let i=0;i<count*5&&positions.length<count;i++){
        const near=positions.length<(name==='wattle'?160:620);
        const x=near?-42+rand()*76:-104+rand()*208,z=near?-75+rand()*110:-104+rand()*208,edge=Math.abs(x-centre(z))-halfWidth(z);
        if(!near&&x>-42&&x<34&&z>-75&&z<35)continue;
        if(rand()>.65+.25*Math.sin(x*.21+z*.38)*Math.cos(z*.17))continue;
        if(edge<1.2||terrainHeight(x,z)<.47||trackDistance(x,z)<(name==='wattle'?2.8:1.65))continue;
        if(Object.values(SITE).some(point=>Math.hypot(point.x-x,point.z-z)<point.radius+.25))continue;
        this.dummy.position.set(x,terrainHeight(x,z),z);
        const size=.72+rand()*(name==='wattle'?.5:.65);
        this.dummy.scale.set(size*(.86+rand()*.24),size*(.86+rand()*.28),size*(.86+rand()*.24));
        this.dummy.rotation.set(0,rand()*Math.PI*2,0);this.dummy.updateMatrix();
        const dryness=Math.max(0,Math.min(1,(edge-2)/10));
        const colour=new T.Color().setHSL(.13+rand()*.045,.035+dryness*.06,.82+rand()*.15);
        const matrix=this.dummy.matrix.clone();
        positions.push({x,z,matrix,colour,bounds:full.geometry.boundingSphere!.clone().applyMatrix4(matrix),
          shadowReach:name==='wattle'?full.geometry.boundingBox!.max.y*matrix.getMaxScaleOnAxis()*.8+1:0});
      }
      this.plants.push({near,far,positions,castShadow:name==='wattle',nearSelected:new Int32Array(count),farSelected:new Int32Array(count),nearCache:staticInstanceSelection(count),farCache:staticInstanceSelection(count)});
    }
    const timber=assetPart(kit,'eucalypt_log'),logs:SceneInstance[]=[];
    const barkGeometry=fallenTimberBarkUvs(timber.geometry),barkMaterial=fallenTimberBarkMaterial(treeKit);
    timber.geometry.dispose();timber.material.dispose();
    for(let i=0;i<90;i++){
      const side=i%2?-1:1,z=-104+rand()*208,x=centre(z)+side*(halfWidth(z)+5+rand()*9);
      this.dummy.position.set(x,terrainHeight(x,z)-.015,z);
      const size=.69+rand()*.56;this.dummy.scale.set(size*(.83+rand()*.32),size*(.89+rand()*.18),size*(.88+rand()*.25));
      this.dummy.rotation.set(0,rand()*Math.PI*2,0);this.dummy.updateMatrix();logs.push({matrix:this.dummy.matrix.clone()});
    }instanceChunks(scene,barkGeometry,barkMaterial,logs,'Fallen gum timber',true);
    // Litter falls in local drifts, with sparse gaps and clear paths. All leaves
    // share one tiny vein texture and seven-triangle mesh, culled by the existing batches.
    const leaves:SceneInstance[]=[];
    const drifts=Array.from({length:300},()=>({x:-104+rand()*208,z:-104+rand()*208,radius:1.8+rand()*5}));
    const up=new T.Vector3(0,1,0),normal=new T.Vector3();
    for(let i=0;i<12000;i++){
      const drift=drifts[i%drifts.length],angle=rand()*Math.PI*2,radius=Math.sqrt(rand())*drift.radius;
      const x=drift.x+Math.cos(angle)*radius,z=drift.z+Math.sin(angle)*radius,y=terrainHeight(x,z);
      if(y<.5||trackDistance(x,z)<.65||Object.values(SITE).some(p=>Math.hypot(p.x-x,p.z-z)<.65))continue;
      normal.set(terrainHeight(x-.06,z)-terrainHeight(x+.06,z),.12,terrainHeight(x,z-.06)-terrainHeight(x,z+.06)).normalize();
      this.dummy.quaternion.setFromUnitVectors(up,normal);this.dummy.rotateY(rand()*Math.PI*2);
      this.dummy.position.set(x,y+.009,z);this.dummy.scale.setScalar(.12+rand()*.15);this.dummy.updateMatrix();
      const colour=new T.Color().setHSL(.075+rand()*.065,.12+rand()*.2,.56+rand()*.3);
      leaves.push({matrix:this.dummy.matrix.clone(),colour});
    }instanceChunks(scene,gumLitterGeometry(),gumLitterMaterial(),leaves,'Dry gum leaf litter');
  }

  update(position:T.Vector3,camera:T.Camera){
    camera.updateMatrixWorld();
    const playerMoved=(this.last.x-position.x)**2+(this.last.y-position.z)**2>=1.6**2;
    const cameraMoved=this.lastCameraPosition.distanceToSquared(camera.position)>=.35**2
      ||Math.abs(this.lastCameraRotation.dot(camera.quaternion))<.999999
      ||!this.lastProjection.equals(camera.projectionMatrix);
    if(!playerMoved&&!cameraMoved)return;
    this.last.set(position.x,position.z);
    this.lastCameraPosition.copy(camera.position);this.lastCameraRotation.copy(camera.quaternion);this.lastProjection.copy(camera.projectionMatrix);
    this.projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projection);
    for(const plant of this.plants){
      let near=0,far=0;
      for(let sourceIndex=0;sourceIndex<plant.positions.length;sourceIndex++){
        const p=plant.positions[sourceIndex];
        const distance=Math.hypot(p.x-position.x,p.z-position.z);if(distance>34)continue;
        this.sphere.copy(p.bounds);
        this.sphere.radius+=plant.castShadow?2+p.shadowReach:.75;
        if(!this.frustum.intersectsSphere(this.sphere))continue;
        if(distance<10)plant.nearSelected[near++]=sourceIndex;
        else plant.farSelected[far++]=sourceIndex;
      }
      commitStaticInstanceSelection(plant.near,plant.positions,plant.nearSelected,near,plant.nearCache);
      commitStaticInstanceSelection(plant.far,plant.positions,plant.farSelected,far,plant.farCache);
    }
  }
}

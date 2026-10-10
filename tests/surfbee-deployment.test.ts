import {describe,expect,it} from 'vitest';
import * as T from 'three';
import {readFileSync} from 'node:fs';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {prepareSurfbee,surfbeeCorridor,surfbeePose,SURFBEE_DURATION,SURFBEE_BANK_PAUSE_SECONDS,SURFBEE_LEG_TRAVEL_SECONDS,SURFBEE_FERRY_YAW_DEGREES} from '../src/surfbee-deployment';
import {SITE,westBank,eastBank,terrainHeight} from '../src/site';
import {RiverWorld} from '../src/world3d';

function vessel(){
  const scene=new T.Group(),root=new T.Group();root.name='surfbee_adcp';scene.add(root);
  root.userData={hullLengthM:1.65,hullBeamM:.75,hullHeightM:.1,waterlineY:0};
  const hull=new T.Mesh(new T.BoxGeometry(.75,.1,1.65),new T.MeshStandardMaterial());hull.position.y=-.005;root.add(hull);
  const drive=new T.Mesh(new T.BoxGeometry(.1,.1,.1),new T.MeshStandardMaterial());drive.position.set(.45,-.16,0);root.add(drive);
  return {scene,root,hull};
}

describe('Surfbee deployment',()=>{
  it('accepts the real exported assembly at metric scale, including all three propeller pivots',async()=>{
    const file=readFileSync(new URL('../public/models/surfbee-adcp.glb',import.meta.url));
    const jsonSize=file.readUInt32LE(12),gltf=JSON.parse(file.subarray(20,20+jsonSize).toString()),binaryStart=28+jsonSize;
    // Test actual exported geometry and transforms without needing a browser image decoder.
    for(const mesh of gltf.meshes)for(const primitive of mesh.primitives)delete primitive.material;
    delete gltf.materials;delete gltf.images;delete gltf.textures;
    const json=JSON.stringify(gltf),padded=Buffer.from(json+' '.repeat((4-Buffer.byteLength(json)%4)%4));
    const geometryGlb=Buffer.alloc(20+padded.length+file.length-(binaryStart-8));
    file.copy(geometryGlb,0,0,20);geometryGlb.writeUInt32LE(geometryGlb.length,8);geometryGlb.writeUInt32LE(padded.length,12);
    padded.copy(geometryGlb,20);file.copy(geometryGlb,20+padded.length,binaryStart-8);
    const scene=(await new GLTFLoader().parseAsync(geometryGlb.buffer.slice(geometryGlb.byteOffset,geometryGlb.byteOffset+geometryGlb.byteLength),'')).scene;
    const prepared=prepareSurfbee(scene),size=new T.Box3().setFromObject(scene).getSize(new T.Vector3());
    expect(prepared.envelope.waterlineY).toBe(0);
    expect(size.z).toBeGreaterThanOrEqual(1.65-1e-5);expect(size.z).toBeLessThan(2.1);
    expect(size.x).toBeGreaterThanOrEqual(.75-1e-5);expect(size.x).toBeLessThan(1.4);
    expect(prepared.propellers).toHaveLength(3);
    scene.updateMatrixWorld(true);
    for(const pivot of prepared.propellers){
      const hub=pivot.getWorldPosition(new T.Vector3()),axis=new T.Vector3(0,0,1).transformDirection(pivot.matrixWorld);
      expect(Math.abs(axis.z)).toBeCloseTo(1,5);
      const moving=new Set<T.Object3D>();pivot.traverse(object=>moving.add(object));
      const fixed:{object:T.Object3D;matrix:T.Matrix4}[]=[];
      scene.traverse(object=>{if(object instanceof T.Mesh&&!moving.has(object))fixed.push({object,matrix:object.matrixWorld.clone()});});
      const samples:{mesh:T.Mesh;local:T.Vector3;before:T.Vector3}[]=[];
      pivot.traverse(object=>{if(object instanceof T.Mesh){const p=object.geometry.attributes.position;for(let i=0;i<p.count;i+=Math.max(1,Math.floor(p.count/12))){const local=new T.Vector3().fromBufferAttribute(p,i);samples.push({mesh:object,local,before:local.clone().applyMatrix4(object.matrixWorld)});}}});
      let movement=0;
      pivot.rotateZ(.8);scene.updateMatrixWorld(true);
      expect(pivot.getWorldPosition(new T.Vector3()).distanceTo(hub)).toBeLessThan(1e-9);
      for(const part of fixed)expect(part.object.matrixWorld.equals(part.matrix)).toBe(true);
      for(const sample of samples){
        const after=sample.local.clone().applyMatrix4(sample.mesh.matrixWorld),beforeOffset=sample.before.clone().sub(hub),afterOffset=after.clone().sub(hub);
        expect(afterOffset.dot(axis)).toBeCloseTo(beforeOffset.dot(axis),6);
        expect(afterOffset.length()).toBeCloseTo(beforeOffset.length(),6);
        movement=Math.max(movement,after.distanceTo(sample.before));
      }
      expect(movement).toBeGreaterThan(.005);
      pivot.rotateZ(-.8);
      scene.updateMatrixWorld(true);
    }
    const corridor=surfbeeCorridor(SITE['deep-section'].z,prepared.envelope,westBank,eastBank);
    expect(corridor.right-corridor.left).toBeGreaterThan(5);
  });
  it('retains metric geometry and includes protruding drives in swept clearance',()=>{
    const {scene,hull}=vessel(),prepared=prepareSurfbee(scene);
    expect(prepared.envelope.radius).toBeCloseTo(Math.hypot(.5,.825),6);
    expect(scene.scale.toArray()).toEqual([1,1,1]);
    expect(hull.castShadow&&hull.receiveShadow).toBe(true);
    expect(new T.Box3().setFromObject(hull).getSize(new T.Vector3()).toArray()).toEqual(expect.arrayContaining([expect.closeTo(.75,6),expect.closeTo(.1,6),expect.closeTo(1.65,6)]));
  });
  it('rejects missing waterline metadata rather than guessing flotation',()=>{
    const {scene,root}=vessel();delete root.userData.waterlineY;
    expect(()=>prepareSurfbee(scene)).toThrow(/waterline/);
  });
  it('restores the live deployment after development inspection without changing the visit',()=>{
    const world=Object.create(RiverWorld.prototype) as RiverWorld;
    const model=new T.Group();model.position.set(1,.456,-9.1);model.rotation.y=.4;model.visible=false;
    const state={gauging:{attempts:[]}},position=model.position.clone(),rotation=model.quaternion.clone();
    Object.assign(world,{deployment:model,deploymentEnvelope:{radius:1,waterlineY:0},stage:.456,state,
      surfbeeReview:null,keys:new Set(),route:[],deploymentTime:9.5,updateInspection:()=>{}});
    world.reviewSurfbee();expect(model.visible).toBe(true);expect(model.position.z).toBe(SITE['deep-section'].z);
    world.reviewSurfbee();expect(model.visible).toBe(false);expect(model.position.equals(position)).toBe(true);expect(model.quaternion.equals(rotation)).toBe(true);
    const internals=world as unknown as {state:unknown;deploymentTime:number;surfbeeReview:unknown};
    expect(internals.state).toBe(state);expect(internals.deploymentTime).toBe(9.5);expect(internals.surfbeeReview).toBeNull();
  });
  it('lights first-use vessel materials when their first shader compile happens in inspection',()=>{
    const world=Object.create(RiverWorld.prototype) as RiverWorld;
    Object.assign(world,{fogMaterials:new Set(),player:new T.Group(),stage:.456,revealTexture:new T.Texture(),surfbeeReview:{}});
    const material=new T.MeshStandardMaterial();
    (world as unknown as {applyDiscovery(material:T.Material):void}).applyDiscovery(material);
    const shader={uniforms:{},vertexShader:'#include <worldpos_vertex>',fragmentShader:'#include <opaque_fragment>'};
    material.onBeforeCompile(shader as T.WebGLProgramParametersWithUniforms,{} as T.WebGLRenderer);
    expect((shader.uniforms as Record<string,{value:unknown}>).rdInspect.value).toBe(1);
    material.dispose();
  });
  it('keeps the entire rotating footprint inside sloping banks and above the bed',()=>{
    const envelope=prepareSurfbee(vessel().scene).envelope,z=SITE['deep-section'].z;
    const corridor=surfbeeCorridor(z,envelope,westBank,eastBank);
    let bankClearance=Infinity,bedClearance=Infinity;
    for(let time=0;time<=SURFBEE_DURATION;time+=.025){
      const pose=surfbeePose(time,.448,z,envelope,corridor);
      for(let angle=0;angle<Math.PI*2;angle+=Math.PI/24){
        const x=pose.x+Math.cos(angle)*envelope.radius,pz=z+Math.sin(angle)*envelope.radius;
        bankClearance=Math.min(bankClearance,x-westBank(pz),eastBank(pz)-x);
        bedClearance=Math.min(bedClearance,pose.y-terrainHeight(x,pz));
      }
    }
    expect(bankClearance).toBeGreaterThan(.19);expect(bedClearance).toBeGreaterThan(.25);
  });
  it('makes four quarter-speed lateral passes with an upstream bow and a three-degree ferry angle',()=>{
    const envelope={radius:1,waterlineY:.03},corridor={left:-3,right:3};
    const legSeconds=SURFBEE_LEG_TRAVEL_SECONDS+SURFBEE_BANK_PAUSE_SECONDS;
    expect(SURFBEE_LEG_TRAVEL_SECONDS).toBe(4*(4-.75));
    expect(SURFBEE_DURATION).toBe(4*legSeconds);
    expect(SURFBEE_FERRY_YAW_DEGREES).toBeLessThanOrEqual(5);
    for(let leg=0;leg<4;leg++){
      const start=surfbeePose(leg*legSeconds,.456,-9.1,envelope,corridor);
      const middle=surfbeePose(leg*legSeconds+SURFBEE_LEG_TRAVEL_SECONDS/2,.456,-9.1,envelope,corridor);
      const finish=surfbeePose(leg*legSeconds+SURFBEE_LEG_TRAVEL_SECONDS,.456,-9.1,envelope,corridor);
      const paused=surfbeePose(leg*legSeconds+SURFBEE_LEG_TRAVEL_SECONDS+.4,.448,-9.1,envelope,corridor);
      expect(start.x).toBe(leg%2===0?-3:3);
      expect(middle.x).toBeCloseTo(0,10);
      expect(finish.x).toBe(leg%2===0?3:-3);expect(paused.x).toBe(finish.x);
      expect(paused.y+envelope.waterlineY).toBeCloseTo(.448,10);
      for(const pose of [start,middle,finish,paused])expect(Math.abs(T.MathUtils.radToDeg(pose.heading-Math.PI))).toBeLessThanOrEqual(5);
      expect(T.MathUtils.radToDeg(start.heading-Math.PI)).toBeCloseTo(leg%2===0?-3:3,6);
      if(leg<3){
        const before=surfbeePose((leg+1)*legSeconds-1e-5,.456,-9.1,envelope,corridor);
        const after=surfbeePose((leg+1)*legSeconds+1e-5,.456,-9.1,envelope,corridor);
        expect(Math.abs(before.heading-after.heading)).toBeLessThan(1e-7);
        expect(Math.abs(before.x-after.x)).toBeLessThan(1e-7);
      }
    }
    expect(surfbeePose(SURFBEE_DURATION,.456,-9.1,envelope,corridor).x).toBe(-3);
    expect(()=>surfbeeCorridor(0,envelope,()=>0,()=>1)).toThrow(/too narrow/);
  });
});

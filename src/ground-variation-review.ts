/** DEV-only A/B of the actual ground shader. No gameplay controls or state. */
import * as T from 'three';
import type { RiverWorld } from './world3d';

const stats=(values:number[])=>{
  const sorted=[...values].sort((a,b)=>a-b);
  return {samples:values.length,median:sorted[Math.floor(sorted.length/2)]??null,
    p95:sorted[Math.max(0,Math.ceil(sorted.length*.95)-1)]??null,min:sorted[0]??null,max:sorted.at(-1)??null};
};

export function createGroundVariationReview(world:RiverWorld){
  const found=world.scene.getObjectByName('Walkable landscape');
  if(!(found instanceof T.Mesh)||!(found.material instanceof T.MeshStandardMaterial))throw new Error('Ground material is missing.');
  const material=found.material,originalKey=material.customProgramCacheKey,originalHook=material.onBeforeCompile;
  const originalFlag=material.userData.rdGroundVariationReview,hadFlag=Object.hasOwn(material.userData,'rdGroundVariationReview');
  const measured=world as unknown as {renderingSuspended:boolean;elapsed:number;stage:number;lastShadowRefresh:number;renderScene(force:boolean):void};
  const uniforms=new Map<boolean,unknown>([[originalFlag!==false,material.userData.rdUniforms]]);
  let active=false,enabled=originalFlag!==false;
  const requireDesktop=()=>{
    if(world.renderer.domElement.dataset.graphicsProfile!=='standard')throw new Error('Ground variation review is standard-profile only.');
    if(navigator.maxTouchPoints>0&&Math.min(screen.width,screen.height)<=600)throw new Error('Use a desktop browser for this diagnostic.');
  };
  const set=(candidate:boolean)=>{
    requireDesktop();
    if(typeof candidate!=='boolean')throw new Error('Expected a boolean variation state.');
    material.userData.rdGroundVariationReview=candidate;
    material.customProgramCacheKey=candidate?originalKey:()=>`${originalKey.call(material)}-dev-original-ground-tiles`;
    const pointer=uniforms.get(candidate);if(pointer)material.userData.rdUniforms=pointer;
    material.needsUpdate=true;
    measured.renderScene(true);
    uniforms.set(candidate,material.userData.rdUniforms);enabled=candidate;
    return {candidate:enabled,layersReady:material.userData.groundLayers==='ready',cacheKey:material.customProgramCacheKey()};
  };
  const restore=()=>{
    set(originalFlag!==false);
    if(hadFlag)material.userData.rdGroundVariationReview=originalFlag;else delete material.userData.rdGroundVariationReview;
    material.customProgramCacheKey=originalKey;
    return {restored:material.onBeforeCompile===originalHook&&material.customProgramCacheKey===originalKey&&material.userData.rdGroundVariationReview===originalFlag};
  };
  const groundVariationProbe=async(sampleCount=30,includeImages=false)=>{
    requireDesktop();
    if(active)throw new Error('Ground variation comparison is already running.');
    if(![0,30,60].includes(sampleCount))throw new Error('Use zero, 30 or 60 renders per leg.');
    if(material.userData.groundLayers!=='ready')throw new Error('Wait for the authored ground textures.');
    const renderer=world.renderer,gl=renderer.getContext(),shadow=renderer.shadowMap,camera=world.camera.clone();
    const saved={suspended:measured.renderingSuspended,elapsed:measured.elapsed,stage:measured.stage,
      auto:shadow.autoUpdate,dirty:shadow.needsUpdate,last:measured.lastShadowRefresh,enabled,
      flag:material.userData.rdGroundVariationReview,hasFlag:Object.hasOwn(material.userData,'rdGroundVariationReview'),key:material.customProgramCacheKey};
    const next=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
    const cameraState=()=>({position:world.camera.position.toArray(),quaternion:world.camera.quaternion.toArray(),projection:world.camera.projectionMatrix.toArray()});
    const result:Record<string,unknown>={format:'ground-variation-review-v1',sampleCount,
      limits:'DEV-only same-camera ABBA comparison of whole-scene render completion latency. gl.finish includes CPU dispatch and GPU completion; this is not isolated GPU time or gameplay FPS. Simulation and shadow refresh are held. Shader compilation and warm-up are excluded.'};
    const render=()=>{renderer.render(world.scene,world.camera);return {calls:renderer.info.render.calls,triangles:renderer.info.render.triangles};};
    const freezeShadows=()=>{shadow.autoUpdate=false;shadow.needsUpdate=false;};
    const legs:{label:string;candidate:boolean;completionMs:ReturnType<typeof stats>;dispatchMs:ReturnType<typeof stats>;calls:ReturnType<typeof stats>;triangles:ReturnType<typeof stats>;raw:number[]}[]=[];
    active=true;
    try{
      world.setRenderingSuspended(true);result.camera=cameraState();
      result.drawingBuffer={width:gl.drawingBufferWidth,height:gl.drawingBufferHeight,pixelRatio:renderer.getPixelRatio()};
      // Compile both programs before comparing either one. Hold the current
      // camera and scene pose instead of choosing a different review framing.
      for(const candidate of [false,true]){set(candidate);freezeShadows();for(let i=0;i<8;i++){await next();render();}gl.finish();}
      const frames:{candidate:boolean;image?:string;calls:number;triangles:number}[]=[];
      for(const candidate of [false,true]){set(candidate);freezeShadows();render();const work=render();gl.finish();frames.push({candidate,...work,...(includeImages?{image:renderer.domElement.toDataURL('image/png')}:{})});}
      result.frames=frames;
      if(sampleCount)for(const [index,candidate] of [false,true,true,false].entries()){
        set(candidate);freezeShadows();for(let i=0;i<8;i++){await next();render();}gl.finish();
        const completion:number[]=[],dispatch:number[]=[],calls:number[]=[],triangles:number[]=[];
        for(let i=0;i<sampleCount;i++){
          await next();const start=performance.now(),work=render();dispatch.push(performance.now()-start);gl.finish();completion.push(performance.now()-start);calls.push(work.calls);triangles.push(work.triangles);
        }
        legs.push({label:['A1','B1','B2','A2'][index],candidate,completionMs:stats(completion),dispatchMs:stats(dispatch),calls:stats(calls),triangles:stats(triangles),raw:completion});
      }
      result.legs=legs;
      if(legs.length){
        const medians=legs.map(leg=>leg.completionMs.median!),a=(medians[0]+medians[3])/2,b=(medians[1]+medians[2])/2;
        result.timing={baselineMedianMs:a,candidateMedianMs:b,deltaMs:b-a,deltaPercent:100*(b-a)/a,
          baselineDriftMs:Math.abs(medians[3]-medians[0]),workloadStable:legs.every(leg=>leg.calls.min===frames[0].calls&&leg.calls.max===frames[0].calls&&leg.triangles.min===frames[0].triangles&&leg.triangles.max===frames[0].triangles)};
      }
      result.invariants={cameraFixed:world.camera.position.equals(camera.position)&&world.camera.quaternion.equals(camera.quaternion)&&world.camera.projectionMatrix.equals(camera.projectionMatrix),
        elapsedFrozen:measured.elapsed===saved.elapsed,stageUnchanged:measured.stage===saved.stage,materialHookUnchanged:material.onBeforeCompile===originalHook};
    }finally{
      set(saved.enabled);if(saved.hasFlag)material.userData.rdGroundVariationReview=saved.flag;else delete material.userData.rdGroundVariationReview;
      material.customProgramCacheKey=saved.key;world.camera.copy(camera);freezeShadows();render();
      // Resuming deliberately invalidates shadows. Restore the saved flags
      // after that setter so the diagnostic leaves their exact prior state.
      world.setRenderingSuspended(saved.suspended);
      shadow.autoUpdate=saved.auto;shadow.needsUpdate=saved.dirty;measured.lastShadowRefresh=saved.last;active=false;
      result.restoration={camera:world.camera.position.equals(camera.position)&&world.camera.quaternion.equals(camera.quaternion)&&world.camera.projectionMatrix.equals(camera.projectionMatrix),
        suspension:measured.renderingSuspended===saved.suspended,variation:enabled===saved.enabled,cacheKey:material.customProgramCacheKey===saved.key,
        flag:material.userData.rdGroundVariationReview===saved.flag&&Object.hasOwn(material.userData,'rdGroundVariationReview')===saved.hasFlag,
        shadowFlags:shadow.autoUpdate===saved.auto&&shadow.needsUpdate===saved.dirty&&measured.lastShadowRefresh===saved.last};
    }
    return result;
  };
  return {groundVariationProbe,groundVariationSet:(candidate:boolean)=>{if(active)throw new Error('Comparison running.');return set(candidate);},groundVariationRestore:restore};
}

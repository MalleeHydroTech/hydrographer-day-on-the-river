/** Local development controls only. main.ts excludes this module from builds. */
import * as T from 'three';
import { SITE, eastBank, terrainHeight, westBank } from './site';
import type { RiverWorld } from './world3d';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createOrificeInstallation, ORIFICE_INSTALLATION } from './orifice-installation';
import { GcoBubbles } from './gco-bubbles';
import { waterSurfaceLevel, auditSceneryCulling, updateSceneryVisibility } from './scenery';
import { INITIAL_SECTION_STAGE } from './section-geometry';
import { soilStainedTreeGeometry } from './tree-base-detail';
import { authoredDistantCanopyGeometry } from './canopy-lod';
import { gumFoliageFinish, gumLeafLightingEnabled, setGumLeafLightingReview } from './gum-foliage-material';
import { sceneryInstanceDrawBudget, withSceneryUnionMainDraw } from './scenery-instance-passes';
import { createSurveyOccupation, horizontalSightDistance } from './survey-occupation';
import { fieldSurveyTargets } from './survey-contacts';
import { redGumSnagSite } from './river-snag-site';
import type { createStaticShadowCache } from './static-shadow-cache';
import { createGroundReview } from './ground-review';
import { createGroundVariationReview } from './ground-variation-review';
import { setBankMicrodetailVariant } from './terrain-detail';
import { setDryGrassVariant } from './dry-grass-geometry';
import {setRiverLightingReview} from './river-lighting';

let grassComparisonActive=false;
async function grassComparisonProbe(world:RiverWorld){
  if(grassComparisonActive)throw new Error('Grass comparison already running');
  if(world.renderer.domElement.dataset.graphicsProfile!=='standard')throw new Error('Use the standard desktop profile');
  const grass=world.scene.getObjectByName('Dry native grass');
  if(!(grass instanceof T.InstancedMesh))throw new Error('Dry grass batch missing');
  const state=world as unknown as {renderingSuspended:boolean;elapsed:number;stage:number;lastShadowRefresh:number;renderScene(force:boolean):void};
  const renderer=world.renderer,gl=renderer.getContext(),shadow=renderer.shadowMap,camera=world.camera.clone();
  const saved={suspended:state.renderingSuspended,elapsed:state.elapsed,stage:state.stage,last:state.lastShadowRefresh,
    auto:shadow.autoUpdate,dirty:shadow.needsUpdate,geometry:grass.geometry,variant:grass.userData.dryGrassVariant,
    hasVariant:Object.hasOwn(grass.userData,'dryGrassVariant')};
  const statistics=(values:number[])=>{const sorted=[...values].sort((a,b)=>a-b);return {median:sorted[Math.floor(sorted.length/2)],min:sorted[0],max:sorted.at(-1)};};
  const next=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
  const frozenMeshes=()=>{const rows:string[]=[];world.scene.traverse(o=>{if(o instanceof T.Mesh)rows.push(`${o.uuid}:${o.visible}:${o===grass?'grass':o.geometry.uuid}:${o instanceof T.InstancedMesh?o.count:0}:${o instanceof T.InstancedMesh?o.instanceMatrix.version:0}`);});return rows.join('|');};
  const render=()=>{renderer.render(world.scene,world.camera);return {calls:renderer.info.render.calls,triangles:renderer.info.render.triangles};};
  const result:Record<string,unknown>={format:'grass-fixed-state-comparison-v1',sampleCount:30,
    limits:'Same frozen scene and culling selection, geometry-only ABBA swap. Whole-scene completion includes CPU dispatch and gl.finish, not gameplay FPS or isolated GPU time.'};
  grassComparisonActive=true;
  try{
    world.setRenderingSuspended(true);
    // Resolve the current culling/shadow state once, before freezing both legs.
    state.renderScene(true);shadow.autoUpdate=false;shadow.needsUpdate=false;render();gl.finish();
    const meshState=frozenMeshes(),instances=grass.count;
    result.camera={position:camera.position.toArray(),quaternion:camera.quaternion.toArray(),projection:camera.projectionMatrix.toArray()};
    result.drawingBuffer={width:gl.drawingBufferWidth,height:gl.drawingBufferHeight,pixelRatio:renderer.getPixelRatio()};
    const legs:{label:string;variant:'original'|'curved';completionMs:ReturnType<typeof statistics>;calls:ReturnType<typeof statistics>;triangles:ReturnType<typeof statistics>;rawMs:number[];sceneSelectionUnchanged:boolean;grassInstances:number}[]=[];
    for(const [index,variant] of (['original','curved','curved','original'] as const).entries()){
      if(!setDryGrassVariant(world.scene,variant))throw new Error('Grass review unavailable');
      for(let i=0;i<8;i++){await next();render();}gl.finish();
      const completion:number[]=[],calls:number[]=[],triangles:number[]=[];
      for(let i=0;i<30;i++){
        await next();const start=performance.now(),work=render();gl.finish();completion.push(performance.now()-start);calls.push(work.calls);triangles.push(work.triangles);
      }
      legs.push({label:['A1','B1','B2','A2'][index],variant,completionMs:statistics(completion),calls:statistics(calls),triangles:statistics(triangles),rawMs:completion,
        sceneSelectionUnchanged:frozenMeshes()===meshState,grassInstances:grass.count});
    }
    result.legs=legs;
    const a=(legs[0].completionMs.median+legs[3].completionMs.median)/2,b=(legs[1].completionMs.median+legs[2].completionMs.median)/2;
    result.timing={originalMedianMs:a,curvedMedianMs:b,deltaMs:b-a,baselineDriftMs:Math.abs(legs[3].completionMs.median-legs[0].completionMs.median)};
    result.workload={grassInstances:instances,expectedTriangleDelta:instances*11,
      actualTriangleDelta:legs[1].triangles.median-legs[0].triangles.median,
      callsUnchanged:legs.every(l=>l.calls.min===legs[0].calls.median&&l.calls.max===legs[0].calls.median),
      perLegStable:legs.every(l=>l.triangles.min===l.triangles.max&&l.sceneSelectionUnchanged)};
    result.invariants={cameraFixed:world.camera.position.equals(camera.position)&&world.camera.quaternion.equals(camera.quaternion)&&world.camera.projectionMatrix.equals(camera.projectionMatrix),
      elapsedFrozen:state.elapsed===saved.elapsed,stageUnchanged:state.stage===saved.stage,sceneSelectionUnchanged:frozenMeshes()===meshState};
  }finally{
    grass.geometry=saved.geometry;
    if(saved.hasVariant)grass.userData.dryGrassVariant=saved.variant;else delete grass.userData.dryGrassVariant;
    world.camera.copy(camera);shadow.autoUpdate=false;shadow.needsUpdate=false;render();
    world.setRenderingSuspended(saved.suspended);
    shadow.autoUpdate=saved.auto;shadow.needsUpdate=saved.dirty;state.lastShadowRefresh=saved.last;
    grassComparisonActive=false;
    result.restoration={geometry:grass.geometry===saved.geometry,
      variant:grass.userData.dryGrassVariant===saved.variant&&Object.hasOwn(grass.userData,'dryGrassVariant')===saved.hasVariant,
      suspension:state.renderingSuspended===saved.suspended,
      camera:world.camera.position.equals(camera.position)&&world.camera.quaternion.equals(camera.quaternion)&&world.camera.projectionMatrix.equals(camera.projectionMatrix),
      shadowFlags:shadow.autoUpdate===saved.auto&&shadow.needsUpdate===saved.dirty&&state.lastShadowRefresh===saved.last};
  }
  return result;
}

let closeOrificeReview:(()=>void)|undefined;
/** Inspect the actual runtime geometry, including buried parts, without gameplay state. */
function reviewOrifice(){
  if(closeOrificeReview){closeOrificeReview();return;}
  const host=document.createElement('div');host.setAttribute('aria-label','GCO hardware inspection');
  Object.assign(host.style,{position:'fixed',inset:'70px 24px 100px',background:'#252e32',zIndex:'95'});
  const renderer=new T.WebGLRenderer({antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,2));
  renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.25;
  host.append(renderer.domElement);document.body.append(host);
  const scene=new T.Scene();scene.background=new T.Color('#303b40');
  scene.add(new T.HemisphereLight('#eff8ff','#615347',2));
  const key=new T.DirectionalLight('#fff7df',4);key.position.set(-2,4,3);scene.add(key);
  const rim=new T.DirectionalLight('#c9e3ff',2);rim.position.set(2,1,-4);scene.add(rim);
  const model=createOrificeInstallation();scene.add(model.root);
  const bubbles=new GcoBubbles(scene);
  const camera=new T.PerspectiveCamera(36,1,.002,100),controls=new OrbitControls(camera,renderer.domElement);
  const {chamber}=ORIFICE_INSTALLATION;controls.target.set(chamber.x-.25,chamber.y,chamber.z);
  camera.position.copy(controls.target).add(new T.Vector3(.48,.47,1.25));controls.minDistance=.08;controls.maxDistance=20;controls.update();
  const close=document.createElement('button');close.textContent='Close GCO review';Object.assign(close.style,{position:'absolute',right:'12px',top:'12px'});host.append(close);
  const resize=()=>{const w=host.clientWidth,h=host.clientHeight;renderer.setSize(w,h);camera.aspect=w/h;camera.updateProjectionMatrix();};resize();window.addEventListener('resize',resize);
  let frame=0,last=performance.now();const draw=()=>{
    const now=performance.now();bubbles.update(Math.min((now-last)/1000,.045),waterSurfaceLevel(chamber.z,INITIAL_SECTION_STAGE));last=now;
    controls.update();renderer.render(scene,camera);frame=requestAnimationFrame(draw);
  };draw();
  closeOrificeReview=()=>{
    cancelAnimationFrame(frame);window.removeEventListener('resize',resize);controls.dispose();
    bubbles.dispose();
    const materials=new Set<T.Material>();model.root.traverse(o=>{if(o instanceof T.Mesh){o.geometry.dispose();for(const m of Array.isArray(o.material)?o.material:[o.material])materials.add(m);}});
    for(const material of materials){if(material instanceof T.MeshStandardMaterial)material.map?.dispose();material.dispose();}
    renderer.dispose();host.remove();closeOrificeReview=undefined;
  };close.onclick=closeOrificeReview;
}

export function installGraphicsReview(world:RiverWorld){
  // Bounded, local-only comparison of identical closed-cabinet frames. The
  // production entry point excludes this entire module. No game state changes.
  const probeWorld=world as unknown as {station?:{door:T.Object3D;transmissionParts:{mesh:T.Mesh;originallyVisible:boolean}[]};surveyEquipment?:{group:T.Group};surveyAssistant?:{group:T.Group;diagnostics():unknown};treeKit:T.Group};
  const ground=world.scene.getObjectByName('Walkable landscape');
  if(!(ground instanceof T.Mesh)||!(ground.material instanceof T.MeshStandardMaterial))throw new Error('Ground sampling review needs the actual terrain material.');
  const groundMaterial=ground.material,groundCompile=groundMaterial.onBeforeCompile,groundCacheKey=groundMaterial.customProgramCacheKey;
  let explicitGroundUniforms=groundMaterial.userData.rdUniforms,implicitGroundUniforms:unknown,implicitLayerCount=0;
  const groundSamplingCoordinates:Record<string,string>={
    rdLitter:'rdGroundXZ/2.8+rdGroundWarp*.55',rdGravel:'rdGroundXZ/2.6-rdGroundWarp*.45',
    rdSilt:'rdGroundXZ/2.5+rdGroundWarp*.32',rdTrack:'rdGroundXZ/2.4-rdGroundWarp*.3',
    rdFloodplain:'rdGroundXZ/2.6+rdGroundWarp*.42',rdRock:'rdGroundXZ/2.0+rdGroundWarp*.35',
  };
  const implicitGroundCompile:typeof groundCompile=function(this:T.MeshStandardMaterial,shader,renderer){
    groundCompile.call(this,shader,renderer);
    const replaced=new Set<string>();
    shader.fragmentShader=shader.fragmentShader.replace(
      /textureGrad\(\s*(rdLitter|rdGravel|rdSilt|rdTrack|rdFloodplain|rdRock)\s*,\s*([^(),]+)\s*,\s*([^(),]+)\s*,\s*([^(),]+)\s*\)/g,
      (_call,sampler:string,uv:string,dx:string,dy:string)=>{
        const compact=(expression:string)=>expression.replace(/\s+/g,'');
        const expected=groundSamplingCoordinates[sampler];
        if(replaced.has(sampler)||compact(uv)!==expected||compact(dx)!==expected.replace('rdGroundXZ','rdGroundDx').replace('rdGroundWarp','rdWarpDx')
          ||compact(dy)!==expected.replace('rdGroundXZ','rdGroundDy').replace('rdGroundWarp','rdWarpDy'))throw new Error(`Ground sampling reference cannot safely replace ${sampler}.`);
        replaced.add(sampler);return `texture2D(${sampler}, ${uv.trim()})`;
      });
    if(replaced.size!==6)throw new Error(`Ground sampling reference replaced ${replaced.size} layers instead of six.`);
    implicitLayerCount=replaced.size;
  };
  const reviewGroundSampling=(mode:'explicit'|'implicit')=>{
    if(mode!=='explicit'&&mode!=='implicit')throw new Error('Unknown ground sampling review mode.');
    if(mode==='explicit'){
      groundMaterial.onBeforeCompile=groundCompile;groundMaterial.customProgramCacheKey=groundCacheKey;
      // Cached programs do not rerun the compile hook. Restore the matching
      // live discovery-uniform pointer as well as the exact original hooks.
      if(explicitGroundUniforms)groundMaterial.userData.rdUniforms=explicitGroundUniforms;
    }else{
      groundMaterial.onBeforeCompile=implicitGroundCompile;
      groundMaterial.customProgramCacheKey=()=>`${groundCacheKey.call(groundMaterial)}-review-implicit-ground-sampling`;
      if(implicitGroundUniforms)groundMaterial.userData.rdUniforms=implicitGroundUniforms;
    }
    groundMaterial.needsUpdate=true;
    (world as unknown as {renderScene(force:boolean):void}).renderScene(true);
    if(mode==='explicit')explicitGroundUniforms=groundMaterial.userData.rdUniforms;
    else implicitGroundUniforms=groundMaterial.userData.rdUniforms;
    return {mode,ready:mode==='explicit'||implicitLayerCount===6,replacedLayers:mode==='implicit'?implicitLayerCount:0,
      layersReady:groundMaterial.userData.groundLayers==='ready',cacheKey:groundMaterial.customProgramCacheKey(),
      exactHooksRestored:mode==='explicit'?groundMaterial.onBeforeCompile===groundCompile&&groundMaterial.customProgramCacheKey===groundCacheKey:undefined};
  };
  const riverCueMeshes=()=>{
    const glints=world.scene.getObjectByName('River surface glints')??world.scene.children.filter((object):object is T.InstancedMesh=>
      object instanceof T.InstancedMesh&&object.count===420&&object.name===''&&object.userData.inspectionHidden===true
      &&object.material instanceof T.MeshBasicMaterial&&object.material.color.getHexString()==='c8ddd0')[0];
    const cues=[{mesh:glints,owner:'river' as const,count:420,name:'River surface glints'},
      {mesh:world.scene.getObjectByName('Control flow'),owner:'river' as const,count:72,name:'Control flow'},
      {mesh:world.scene.getObjectByName('Sparse drifting gum leaves'),owner:'habitat' as const,count:64,name:'Sparse drifting gum leaves'}];
    if(cues.some(cue=>!(cue.mesh instanceof T.InstancedMesh)||cue.mesh.count!==cue.count))throw new Error('The three actual river cue meshes are not ready.');
    return cues as {mesh:T.InstancedMesh;owner:'river'|'habitat';count:number;name:string}[];
  };
  const riverFlowUniforms=()=>riverCueMeshes().map(cue=>{
    const material=cue.mesh.material as T.Material;
    const properties=world.renderer.properties.get(material) as {uniforms?:{rdFlowTime?:{value:number};rdFlowField?:{value:T.DataTexture}}};
    return {...cue,clock:properties.uniforms?.rdFlowTime,texture:properties.uniforms?.rdFlowField?.value};
  });
  const riverFlowDiagnostics=()=>{
    const measured=world as unknown as {stage:number;elapsed:number;reduced:boolean;paused:boolean;renderingSuspended:boolean;disposed:boolean};
    const uniforms=riverFlowUniforms(),textures=[...new Set(uniforms.map(cue=>cue.texture).filter((texture):texture is T.DataTexture=>!!texture))];
    const gl=world.renderer.getContext();
    const programs=(world.renderer.info.programs??[]) as unknown as {program:WebGLProgram;diagnostics?:{runnable:boolean;programLog:string}}[];
    return {state:{stage:measured.stage,elapsed:measured.elapsed,reduced:measured.reduced,paused:measured.paused,renderingSuspended:measured.renderingSuspended,disposed:measured.disposed},
      rendererMemory:{...world.renderer.info.memory},maxTextureSize:world.renderer.capabilities.maxTextureSize,
      cues:uniforms.map(cue=>({name:cue.name,actualName:cue.mesh.name,count:cue.mesh.count,gpu:cue.mesh.userData.riverFlow??null,
        clock:cue.clock?.value??null,matrixVersion:cue.mesh.instanceMatrix.version,matrixBytes:cue.mesh.instanceMatrix.array.byteLength,
        attributes:['rdFlowPath','rdFlowShape','rdFlowStyle','rdFlowOrbit'].map(name=>{const attribute=cue.mesh.geometry.getAttribute(name);return {name,count:attribute?.count??0,version:(attribute as T.BufferAttribute|undefined)?.version??null};})})),
      sharedClock:uniforms.every(cue=>!!cue.clock&&cue.clock===uniforms[0].clock),sharedTexture:uniforms.every(cue=>!!cue.texture&&cue.texture===uniforms[0].texture),
      textures:textures.map(texture=>({name:texture.name,width:texture.image.width,height:texture.image.height,bytes:(texture.image.data as ArrayBufferView).byteLength,version:texture.version,
        preparation:typeof texture.userData.riverFlowPreparation==='object'?texture.userData.riverFlowPreparation:null})),
      shaders:{programs:programs.length,allLinked:programs.every(program=>gl.getProgramParameter(program.program,gl.LINK_STATUS)),failed:programs.filter(program=>program.diagnostics?.runnable===false).map(program=>program.diagnostics?.programLog)},
      gauge:{z:SITE.gauge.z,initialStage:INITIAL_SECTION_STAGE,calibratedSurface:waterSurfaceLevel(SITE.gauge.z,INITIAL_SECTION_STAGE)}};
  };
  const riverMotionLifecycleProbe=async()=>{
    const measured=world as unknown as {reduced:boolean;paused:boolean;renderingSuspended:boolean};
    const saved={reduced:measured.reduced,paused:measured.paused,renderingSuspended:measured.renderingSuspended};
    const frames=(count:number)=>new Promise<void>(resolve=>{let seen=0;const next=()=>++seen>=count?resolve():requestAnimationFrame(next);requestAnimationFrame(next);});
    const before=riverFlowDiagnostics();
    try{
      world.setReducedMotion(true);const reducedBefore=riverFlowDiagnostics();await frames(45);const reducedAfter=riverFlowDiagnostics();
      world.setReducedMotion(false);await frames(45);const resumed=riverFlowDiagnostics();
      world.setPaused(true);const pausedBefore=riverFlowDiagnostics();await frames(30);const pausedAfter=riverFlowDiagnostics();
      world.setRenderingSuspended(true);const suspendedBefore=riverFlowDiagnostics();await frames(30);const suspendedAfter=riverFlowDiagnostics();
      world.setRenderingSuspended(false);await frames(30);const resumedAfterSuspension=riverFlowDiagnostics();
      return {before,reducedBefore,reducedAfter,resumed,pausedBefore,pausedAfter,suspendedBefore,suspendedAfter,resumedAfterSuspension,
        limits:'Actual render settings only. Gameplay pause stops navigation but intentionally keeps ambience running. Rendering suspension stops simulation time; no visit fields or scores are changed.'};
    }finally{world.setReducedMotion(saved.reduced);world.setPaused(saved.paused);world.setRenderingSuspended(saved.renderingSuspended);}
  };
  let stageReviewSaved:{stage:number;reduced:boolean;paused:boolean;renderingSuspended:boolean}|undefined;
  const riverFlowStageProbe=(stage?:number)=>{
    const measured=world as unknown as {stage:number;elapsed:number;reduced:boolean;paused:boolean;renderingSuspended:boolean;river:{update(time:number,stage:number,reduced:boolean):void};riverHabitat:{update(time:number,stage:number,reduced:boolean):void};renderScene(force:boolean):void};
    if(stage!==undefined&&(!Number.isFinite(stage)||stage<.25||stage>.75))throw new Error('Review stage must be between 0.25 and 0.75 m.');
    if(stage!==undefined&&!stageReviewSaved)stageReviewSaved={stage:measured.stage,reduced:measured.reduced,paused:measured.paused,renderingSuspended:measured.renderingSuspended};
    const saved=stageReviewSaved;if(!saved)throw new Error('No render-stage review is active.');
    const target=stage??saved.stage;world.setRenderingSuspended(true);
    measured.river.update(measured.elapsed,target,true);measured.riverHabitat.update(measured.elapsed,target,true);measured.renderScene(true);
    const mesh=world.scene.getObjectByName('River water') as T.Mesh,position=mesh.geometry.getAttribute('position');
    let maxSurfaceError=0,nearestGauge={z:Infinity,y:Infinity};
    for(let i=0;i<position.count;i++){
      maxSurfaceError=Math.max(maxSurfaceError,Math.abs(position.getY(i)-waterSurfaceLevel(position.getZ(i),target)));
      if(Math.abs(position.getZ(i)-SITE.gauge.z)<Math.abs(nearestGauge.z-SITE.gauge.z))nearestGauge={z:position.getZ(i),y:position.getY(i)};
    }
    const diagnostics=riverFlowDiagnostics();
    if(stage===undefined){world.setReducedMotion(saved.reduced);world.setPaused(saved.paused);world.setRenderingSuspended(saved.renderingSuspended);stageReviewSaved=undefined;}
    return {renderStage:target,authoritativeStage:measured.stage,vertices:position.count,maxSurfaceError,nearestGauge,diagnostics,restored:stage===undefined,
      limits:'Temporarily updates only the two decorative render layers while the world loop is suspended. Authoritative visit and world stage are unchanged; the saved render stage and settings are restored.'};
  };
  const riverFlowDisposeProbe=()=>{
    const uniforms=riverFlowUniforms(),texture=uniforms[0].texture;if(!texture||!uniforms.every(cue=>cue.texture===texture))throw new Error('The actual shared GPU lookup is not ready.');
    const gl=world.renderer.getContext(),properties=world.renderer.properties.get(texture) as {__webglTexture?:WebGLTexture};
    const handle=properties.__webglTexture,before=riverFlowDiagnostics();let disposeEvents=0;
    const listener=()=>disposeEvents++;texture.addEventListener('dispose',listener);
    try{world.dispose();world.dispose();return {before,disposeEvents,webglTextureExisted:!!handle,webglTextureAliveAfter:handle?gl.isTexture(handle):null,disposed:(world as unknown as {disposed:boolean}).disposed};}
    finally{texture.removeEventListener('dispose',listener);}
  };
  const riverReviewCamera=()=>{
    const player=(world as unknown as {player:T.Object3D}).player,camera=world.camera.clone();
    const target=new T.Vector3(player.position.x+1.4,.7,player.position.z-.8);
    camera.position.copy(target).add(new T.Vector3(20,26,24));camera.lookAt(target);camera.updateMatrixWorld();return camera;
  };
  const riverSceneryBudgets=()=>{
    const rows:{name:string;vertices:number;indices:number;mainCount:number;shadowCount:number}[]=[];
    world.scene.traverse(object=>{if(!(object instanceof T.InstancedMesh))return;const budget=sceneryInstanceDrawBudget(object);if(!budget)return;
      rows.push({name:object.name,vertices:object.geometry.getAttribute('position').count,indices:object.geometry.index?.count??0,...budget});});
    return rows.sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
  };
  const refreshRiverReviewSelection=(camera:T.Camera)=>{
    // The production visibility cache tolerates a 0.35 m camera change. A
    // diagnostic exact-pose comparison must select from the exact pose, not
    // whichever approaching pose first entered that tolerance. Never render
    // the temporary camera or change the runtime cache implementation.
    const displaced=camera.clone();displaced.position.x+=4;displaced.updateMatrixWorld();
    updateSceneryVisibility(world.scene,displaced);camera.updateMatrixWorld();updateSceneryVisibility(world.scene,camera);
  };
  const riverFlowBudgetProbe=()=>{
    const measured=world as unknown as {renderScene(force:boolean):void;lastShadowRefresh:number};
    const saved=world.camera.clone(),fixed=riverReviewCamera(),shadow=world.renderer.shadowMap;
    const state={auto:shadow.autoUpdate,dirty:shadow.needsUpdate,last:measured.lastShadowRefresh};
    let budgets:ReturnType<typeof riverSceneryBudgets>=[],calls=0,triangles=0;
    try{world.camera.copy(fixed);refreshRiverReviewSelection(world.camera);measured.renderScene(true);budgets=riverSceneryBudgets();calls=world.renderer.info.render.calls;triangles=world.renderer.info.render.triangles;}
    finally{world.camera.copy(saved);refreshRiverReviewSelection(world.camera);shadow.autoUpdate=state.auto;shadow.needsUpdate=state.dirty;measured.lastShadowRefresh=state.last;}
    return {budgets,camera:{position:fixed.position.toArray(),quaternion:fixed.quaternion.toArray(),projection:fixed.projectionMatrix.toArray(),matrixWorld:fixed.matrixWorld.toArray()},calls,triangles,
      exactStateRestored:world.camera.position.equals(saved.position)&&world.camera.quaternion.equals(saved.quaternion)&&world.camera.projectionMatrix.equals(saved.projectionMatrix)&&shadow.autoUpdate===state.auto&&shadow.needsUpdate===state.dirty&&measured.lastShadowRefresh===state.last,
      hooksChanged:false,limits:'DEV-only exact camera selection audit. A temporary camera 4 m away invalidates the existing visibility cache without rendering. All detail remains enabled. No frame timing or visit state change.'};
  };
  let motionProbeActive=false;
  const riverMotionProbe=async(sampleCount=180,includeMatrices=false,holdShadows=false)=>{
    if(motionProbeActive)throw new Error('A river motion probe is already active.');
    if(!Number.isInteger(sampleCount)||sampleCount<30||sampleCount>600)throw new Error('Motion samples must be between 30 and 600.');
    type Layer={update(time:number,stage:number,reduced:boolean):void};
    const measured=world as unknown as {frame():void;renderScene(force?:boolean):void;river:Layer;riverHabitat:Layer;player:T.Object3D;lastShadowRefresh:number;stage:number;elapsed:number;reduced:boolean;paused:boolean;renderingSuspended:boolean;disposed:boolean};
    type Owner='river'|'habitat';
    type Row={frameCpuMs:number;renderCpuMs:number;intervalMs:number|null;riverCpuMs:number;habitatCpuMs:number;riverCalls:number;habitatCalls:number;riverMatrixWrites:number;habitatMatrixWrites:number;riverMatrixUploads:number;habitatMatrixUploads:number;riverMatrixBytes:number;habitatMatrixBytes:number;calls:number;triangles:number;mainDrawCalls:number;shadowDrawCalls:number};
    const rows:Row[]=[],matrixOwners=new Map<ArrayBufferLike,Owner>();
    const seenMatrices=new Map<ArrayBufferLike,{owner:Owner;name:string;count:number;bytes:number}>();
    const gl=world.renderer.getContext(),debug=gl.getExtension('WEBGL_debug_renderer_info');
    type Upload=(...args:unknown[])=>void;
    const buffers=gl as unknown as {bufferData:Upload;bufferSubData:Upload};
    const originalFrame=measured.frame,originalRender=measured.renderScene,originalRiver=measured.river.update,originalHabitat=measured.riverHabitat.update;
    const originalMatrix=T.InstancedMesh.prototype.setMatrixAt,originalData=buffers.bufferData,originalSubData=buffers.bufferSubData;
    const originalRendererRender=world.renderer.render,originalDirect=world.renderer.renderBufferDirect;
    const shadow=world.renderer.shadowMap,savedShadow={autoUpdate:shadow.autoUpdate,needsUpdate:shadow.needsUpdate,lastRefresh:measured.lastShadowRefresh};
    const savedCamera=world.camera.clone(),fixedCamera=riverReviewCamera();
    // Exact settled pose of the normal world camera, shared by these two DEV
    // presets. Avoid a time-dependent remainder from its exponential approach.
    const cameraState=(camera:T.Camera)=>({position:camera.position.toArray(),quaternion:camera.quaternion.toArray(),projection:camera.projectionMatrix.toArray(),matrixWorld:camera.matrixWorld.toArray()});
    const savedCameraState=JSON.stringify(cameraState(savedCamera));
    const budgets=riverSceneryBudgets;
    let heldFrames=0,cameraStayedFixed=true,shadowFlagsHeld=true,budgetsBefore:ReturnType<typeof budgets>|undefined,budgetsAfter:ReturnType<typeof budgets>|undefined;
    const restore:Array<{target:object;key:string;descriptor:PropertyDescriptor|undefined}>=[];
    const patch=(target:object,key:string,value:unknown)=>{restore.push({target,key,descriptor:Object.getOwnPropertyDescriptor(target,key)});Object.defineProperty(target,key,{value,writable:true,configurable:true});};
    let active:Owner|null=null,row:Row|null=null,last=0,complete!:()=>void,timer:ReturnType<typeof setTimeout>|undefined;
    const finished=new Promise<void>(resolve=>complete=resolve);
    const state=()=>({stage:measured.stage,elapsed:measured.elapsed,reduced:measured.reduced,paused:measured.paused,renderingSuspended:measured.renderingSuspended,disposed:measured.disposed});
    const before=state();motionProbeActive=true;
    const recordUpload=(args:unknown[],dataIndex:number)=>{
      const data=args[dataIndex];if(!row||!ArrayBuffer.isView(data))return;
      const owner=matrixOwners.get(data.buffer);if(!owner)return;
      const array=data as ArrayBufferView&{BYTES_PER_ELEMENT?:number;length?:number};
      const offset=typeof args[3]==='number'?args[3]:0,length=typeof args[4]==='number'&&args[4]!==0?args[4]:(array.length??array.byteLength)-offset;
      row[`${owner}MatrixUploads`]++;row[`${owner}MatrixBytes`]+=length*(array.BYTES_PER_ELEMENT??1);
    };
    const summary=(values:number[])=>{const sorted=[...values].sort((a,b)=>a-b);return {samples:values.length,min:sorted[0]??null,median:sorted[Math.floor(sorted.length/2)]??null,p95:sorted[Math.min(sorted.length-1,Math.ceil(sorted.length*.95)-1)]??null,max:sorted.at(-1)??null,mean:values.length?values.reduce((a,b)=>a+b,0)/values.length:null};};
    try{
      if(holdShadows){
        world.camera.copy(fixedCamera);refreshRiverReviewSelection(world.camera);originalRender.call(measured,true);
        budgetsBefore=budgets();
        patch(measured,'lastShadowRefresh',Infinity);
        shadow.autoUpdate=false;shadow.needsUpdate=false;
        patch(world.renderer,'render',function(this:T.WebGLRenderer,...args:Parameters<T.WebGLRenderer['render']>){
          shadow.autoUpdate=false;shadow.needsUpdate=false;
          try{return originalRendererRender.apply(this,args);}finally{
            if(row){heldFrames++;cameraStayedFixed&&=world.camera.matrixWorld.equals(fixedCamera.matrixWorld)&&world.camera.projectionMatrix.equals(fixedCamera.projectionMatrix);shadowFlagsHeld&&=!shadow.autoUpdate&&!shadow.needsUpdate;}
          }
        });
        if(includeMatrices)patch(world.renderer,'renderBufferDirect',function(this:T.WebGLRenderer,...args:Parameters<T.WebGLRenderer['renderBufferDirect']>){
          if(row){if(args[1]===null)row.shadowDrawCalls++;else if(args[1]===world.scene)row.mainDrawCalls++;}
          return originalDirect.apply(this,args);
        });
      }
      if(includeMatrices){
        // Track buffers before animation. A valid GPU zero must not depend on a
        // setMatrixAt call occurring. The old reference has one unnamed glint mesh.
        for(const cue of riverCueMeshes()){
          const array=cue.mesh.instanceMatrix.array;matrixOwners.set(array.buffer,cue.owner);
          seenMatrices.set(array.buffer,{owner:cue.owner,name:cue.name,count:cue.mesh.count,bytes:array.byteLength});
        }
        patch(T.InstancedMesh.prototype,'setMatrixAt',function(this:T.InstancedMesh,index:number,matrix:T.Matrix4){
          if(active&&row){row[`${active}MatrixWrites`]++;const array=this.instanceMatrix.array;if(!matrixOwners.has(array.buffer)){matrixOwners.set(array.buffer,active);seenMatrices.set(array.buffer,{owner:active,name:this.name||'Unnamed instanced mesh',count:this.count,bytes:array.byteLength});}}
          return originalMatrix.call(this,index,matrix);
        });
        patch(buffers,'bufferData',function(this:unknown,...args:unknown[]){recordUpload(args,1);return originalData.apply(this,args);});
        patch(buffers,'bufferSubData',function(this:unknown,...args:unknown[]){recordUpload(args,2);return originalSubData.apply(this,args);});
      }
      for(const [owner,layer,original] of [['river',measured.river,originalRiver],['habitat',measured.riverHabitat,originalHabitat]] as const){
        patch(layer,'update',function(this:Layer,time:number,stage:number,reduced:boolean){const started=performance.now(),previous=active;active=owner;try{return original.call(this,time,stage,reduced);}finally{if(row){row[`${owner}CpuMs`]+=performance.now()-started;row[`${owner}Calls`]++;}active=previous;}});
      }
      patch(measured,'renderScene',function(this:typeof measured,force?:boolean){const started=performance.now();if(holdShadows)world.camera.copy(fixedCamera);try{return originalRender.call(this,force);}finally{if(row)row.renderCpuMs+=performance.now()-started;}});
      patch(measured,'frame',function(this:typeof measured){
        const started=performance.now();row={frameCpuMs:0,renderCpuMs:0,intervalMs:last?started-last:null,riverCpuMs:0,habitatCpuMs:0,riverCalls:0,habitatCalls:0,riverMatrixWrites:0,habitatMatrixWrites:0,riverMatrixUploads:0,habitatMatrixUploads:0,riverMatrixBytes:0,habitatMatrixBytes:0,calls:0,triangles:0,mainDrawCalls:0,shadowDrawCalls:0};last=started;
        try{return originalFrame.call(this);}finally{row.frameCpuMs=performance.now()-started;row.calls=world.renderer.info.render.calls;row.triangles=world.renderer.info.render.triangles;rows.push(row);row=null;if(rows.length>=sampleCount)complete();}
      });
      await Promise.race([finished,new Promise<never>((_,reject)=>timer=setTimeout(()=>reject(new Error('River motion probe timed out.')),60000))]);
    }finally{
      if(timer)clearTimeout(timer);
      if(holdShadows)budgetsAfter=budgets();
      for(const item of restore.reverse()){if(item.descriptor)Object.defineProperty(item.target,item.key,item.descriptor);else Reflect.deleteProperty(item.target,item.key);}
      if(holdShadows){world.camera.copy(savedCamera);refreshRiverReviewSelection(world.camera);shadow.autoUpdate=savedShadow.autoUpdate;shadow.needsUpdate=savedShadow.needsUpdate;measured.lastShadowRefresh=savedShadow.lastRefresh;}
      motionProbeActive=false;
    }
    const metrics=Object.fromEntries((Object.keys(rows[0]) as (keyof Row)[]).map(key=>[key,summary(rows.map(value=>value[key]).filter((value):value is number=>value!==null))]));
    return {sampleCount:rows.length,matrixCountersMeasured:includeMatrices,matrixOwnershipReady:includeMatrices?seenMatrices.size===3:null,before,after:state(),metrics,observedFps:1000/(metrics.intervalMs.mean??Infinity),rows,matrices:[...seenMatrices.values()],
      controlled:holdShadows?{heldFrames,cameraStayedFixed,shadowFlagsHeld,fixedCamera:cameraState(fixedCamera),budgetsBefore,budgetsAfter,sceneryBudgetStable:JSON.stringify(budgetsBefore)===JSON.stringify(budgetsAfter),
        exactStateRestored:JSON.stringify(cameraState(world.camera))===savedCameraState&&shadow.autoUpdate===savedShadow.autoUpdate&&shadow.needsUpdate===savedShadow.needsUpdate&&measured.lastShadowRefresh===savedShadow.lastRefresh,
        drawPassesMeasured:includeMatrices,limit:'One fresh shadow map, then no shadow refresh during actual world frames. Fixed normal-view camera. Scenery instance budgets and actual main calls/triangles are reported; unchanged cross-run draw workload must be checked before attributing FPS to flow. Wildlife remains animated.'}:null,
      exactHooksRestored:measured.frame===originalFrame&&measured.renderScene===originalRender&&measured.river.update===originalRiver&&measured.riverHabitat.update===originalHabitat&&T.InstancedMesh.prototype.setMatrixAt===originalMatrix&&buffers.bufferData===originalData&&buffers.bufferSubData===originalSubData&&world.renderer.render===originalRendererRender&&world.renderer.renderBufferDirect===originalDirect,
      terrainCalls:{measured:false,reason:'Direct imported terrainHeight bindings cannot be intercepted safely from this DEV-only probe.'},
      hardware:{renderer:debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),vendor:debug?gl.getParameter(debug.UNMASKED_VENDOR_WEBGL):gl.getParameter(gl.VENDOR),hardwareConcurrency:navigator.hardwareConcurrency,userAgent:navigator.userAgent},
      drawingBuffer:{width:gl.drawingBufferWidth,height:gl.drawingBufferHeight,pixelRatio:world.renderer.getPixelRatio()},
      limits:includeMatrices?'Workload pass observes actual matrix writes and matching WebGL buffer calls. Its timings include counting overhead and must not be used for CPU/FPS comparisons. No visit or score state is changed.':'Timing pass wraps only frame, render and the two update calls. Matrix/WebGL interception is disabled; matrix counters are unmeasured zeroes. Small timer-wrapper overhead remains. No GPU timer or representative-device FPS claim. No visit or score state is changed.'};
  };
  const drawContributionAudit=(forceShadows=true)=>{
      const original=world.renderer.renderBufferDirect;
      const draws=new Map<string,{name:string;pass:string;calls:number;triangles:number}>();
      world.renderer.renderBufferDirect=function(...parameters){
        const [,scene,,,object]=parameters;
        const before={...this.info.render};
        original.apply(this,parameters);
        const pass=scene===null?'shadow':scene===world.scene?'main':'auxiliary';
        const key=`${pass}:${object.uuid}`;
        let row=draws.get(key);
        if(!row){let ancestor:T.Object3D|null=object;
          while(ancestor&&!ancestor.name)ancestor=ancestor.parent;
          row={name:ancestor?.name??object.type,pass,calls:0,triangles:0};draws.set(key,row);}
        row.calls+=this.info.render.calls-before.calls;
        row.triangles+=this.info.render.triangles-before.triangles;
      };
      try{
        if(forceShadows)(world as unknown as {renderScene(force:boolean):void}).renderScene(true);
        else world.renderer.render(world.scene,world.camera);
        const rows=[...draws.values()].sort((a,b)=>b.triangles-a.triangles);
        const recorded={calls:rows.reduce((sum,row)=>sum+row.calls,0),triangles:rows.reduce((sum,row)=>sum+row.triangles,0)};
        const renderer={calls:world.renderer.info.render.calls,triangles:world.renderer.info.render.triangles};
        return {rows,recorded,renderer,
          limits:'Actual renderBufferDirect counter deltas for one forced-shadow frame. Shadow classification follows the installed Three.js null-scene path. Geometry/draw accounting, not elapsed GPU timing.'};
      }finally{world.renderer.renderBufferDirect=original;}
    };
  const staticShadowWorld=()=>{
    const measured=world as unknown as {shadowCache?:ReturnType<typeof createStaticShadowCache>;elapsed:number;stage:number;renderingSuspended:boolean;reduced:boolean;lastShadowRefresh:number;inspectCabinet:boolean;renderScene(force:boolean):void};
    if(!measured.shadowCache)throw new Error('The static-shadow prototype is not installed in this world.');
    return {cache:measured.shadowCache,measured};
  };
  const staticShadowEligible=(object:T.Object3D):object is T.InstancedMesh=>object instanceof T.InstancedMesh&&object.castShadow&&!!sceneryInstanceDrawBudget(object)&&!object.customDepthMaterial&&!object.morphTexture;
  const staticShadowState=()=>{
    const {cache,measured}=staticShadowWorld(),sun=world.scene.children.find((object):object is T.DirectionalLight=>object instanceof T.DirectionalLight&&object.castShadow);
    let visibleStaticBatches=0;world.scene.traverse(object=>{if(staticShadowEligible(object)&&object.visible)visibleStaticBatches++;});
    return {cache:cache.peek(),stage:measured.stage,elapsed:measured.elapsed,reduced:measured.reduced,suspended:measured.renderingSuspended,inspectCabinet:measured.inspectCabinet,player:world.getPosition(),visibleStaticBatches,
      camera:{position:world.camera.position.toArray(),quaternion:world.camera.quaternion.toArray(),projection:world.camera.projectionMatrix.toArray(),matrixWorld:world.camera.matrixWorld.toArray()},
      exposure:world.renderer.toneMappingExposure,shadow:{type:world.renderer.shadowMap.type,autoUpdate:world.renderer.shadowMap.autoUpdate,needsUpdate:world.renderer.shadowMap.needsUpdate,
        resolution:sun?.shadow.mapSize.toArray(),sunPosition:sun?.position.toArray(),target:sun?.target.position.toArray(),depthType:sun?.shadow.map?.depthTexture?.type},
      resources:{...world.renderer.info.memory,programs:world.renderer.info.programs?.length??0},budgets:riverSceneryBudgets(),
      gauge:{authoritativeStage:measured.stage,surfaceAtGauge:waterSurfaceLevel(SITE.gauge.z,measured.stage)}};
  };
  const staticShadowSetEnabled=(enabled:boolean)=>{const {cache}=staticShadowWorld();cache.setEnabled(enabled);return staticShadowState();};
  let staticShadowProbeActive=false;
  const staticShadowRenderProbe=(includeImages=false)=>{
    if(staticShadowProbeActive)throw new Error('A static-shadow comparison is already active.');
    const {cache,measured}=staticShadowWorld(),shadow=world.renderer.shadowMap,gl=world.renderer.getContext();
    const sun=world.scene.children.find((object):object is T.DirectionalLight=>object instanceof T.DirectionalLight&&object.castShadow);
    if(!sun)throw new Error('The actual shadow-casting sun is missing.');
    const saved={enabled:cache.peek().enabled,suspended:measured.renderingSuspended,camera:world.camera.clone(),elapsed:measured.elapsed,stage:measured.stage,
      auto:shadow.autoUpdate,dirty:shadow.needsUpdate,sunAuto:sun.shadow.autoUpdate,sunDirty:sun.shadow.needsUpdate,last:measured.lastShadowRefresh,exposure:world.renderer.toneMappingExposure,
      render:world.renderer.render,shadowRender:shadow.render,direct:world.renderer.renderBufferDirect,clear:world.renderer.clear,target:world.renderer.getRenderTarget()};
    const width=gl.drawingBufferWidth,height=gl.drawingBufferHeight;
    const bufferState=()=>{const records:{name:string;matrixVersion:number;matrixBytes:number;indexVersion:number|null;attributes:Record<string,number>}[]=[];
      world.scene.traverse(object=>{if(!staticShadowEligible(object))return;
        records.push({name:object.name,matrixVersion:object.instanceMatrix.version,matrixBytes:object.instanceMatrix.array.byteLength,indexVersion:object.geometry.index?.version??null,
          attributes:Object.fromEntries(Object.entries(object.geometry.attributes).map(([key,attribute])=>[key,attribute instanceof T.InterleavedBufferAttribute?attribute.data.version:attribute.version]))});});return records;};
    const read=()=>{const pixels=new Uint8Array(width*height*4);gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);return pixels;};
    const diff=(a:Uint8Array,b:Uint8Array)=>{let changedPixels=0,maxChannelDifference=0;const examples:{x:number;y:number;before:number[];after:number[]}[]=[];
      for(let offset=0;offset<a.length;offset+=4){let changed=false;for(let c=0;c<4;c++){const delta=Math.abs(a[offset+c]-b[offset+c]);changed ||= delta>0;maxChannelDifference=Math.max(maxChannelDifference,delta);}
        if(changed){changedPixels++;if(examples.length<8){const pixel=offset/4;examples.push({x:pixel%width,y:height-1-Math.floor(pixel/width),before:[...a.subarray(offset,offset+4)],after:[...b.subarray(offset,offset+4)]});}}}
      return {changedPixels,maxChannelDifference,pixelCount:width*height,examples};};
    const capture=()=>{
      const before=cache.peek(),original=world.renderer.renderBufferDirect;
      const draws={main:{calls:0,triangles:0},staticSun:{calls:0,triangles:0},dynamicSun:{calls:0,triangles:0},otherShadow:{calls:0,triangles:0}};
      const rows=new Map<string,{name:string;pass:string;calls:number;triangles:number}>();
      let audit:ReturnType<typeof drawContributionAudit>;
      // This outer counter observes only submitted draws. The cache's inner
      // wrapper omits cached static casters before reaching this callback.
      world.renderer.renderBufferDirect=function(...args){
        const prior={...this.info.render},object=args[4],isShadow=args[1]===null,isSun=isShadow&&this.getRenderTarget()===sun?.shadow.map;
        const pass=!isShadow?'main':isSun?(staticShadowEligible(object)?'staticSun':'dynamicSun'):'otherShadow';
        original.apply(this,args);
        const calls=this.info.render.calls-prior.calls,triangles=this.info.render.triangles-prior.triangles;
        draws[pass].calls+=calls;draws[pass].triangles+=triangles;
        const key=`${pass}:${object.uuid}`,row=rows.get(key)??{name:object.name||object.type,pass,calls:0,triangles:0};row.calls+=calls;row.triangles+=triangles;rows.set(key,row);
      };
      try{
        // Force a fresh dynamic shadow composition, without invalidating the
        // static cache through world.capture's separate forced-capture path.
        shadow.needsUpdate=true;audit=drawContributionAudit(false);
      }finally{world.renderer.renderBufferDirect=original;}
      const pixels=read(),after=cache.peek();
      return {pixels,record:{cacheBefore:before,cacheAfter:after,cacheDelta:Object.fromEntries(Object.entries(after).filter(([,value])=>typeof value==='number').map(([key,value])=>[key,(value as number)-(before[key as keyof typeof before] as number)])),
        draws,rows:[...rows.values()],renderer:audit!.renderer,resources:{...world.renderer.info.memory,programs:world.renderer.info.programs?.length??0},budgets:riverSceneryBudgets(),
        image:includeImages?world.renderer.domElement.toDataURL('image/png'):undefined}};
    };
    const result:{[key:string]:unknown}={};staticShadowProbeActive=true;
    try{
      world.setRenderingSuspended(true);refreshRiverReviewSelection(world.camera);cache.setEnabled(false);measured.renderScene(true);
      const state=staticShadowState(),buffersBefore=bufferState();
      // Warm the ordinary complete shadow renderer before its repeated controls.
      capture();const full=capture(),fullRepeat=capture();
      cache.setEnabled(true);cache.invalidate();const warm=capture();const cached=capture(),cachedRepeat=capture();
      const glError=gl.getError(),programs=(world.renderer.info.programs??[]) as unknown as {program:WebGLProgram;diagnostics?:{runnable:boolean;programLog:string}}[];
      result.state=state;result.full=full.record;result.fullRepeat=fullRepeat.record;result.cacheWarm=warm.record;result.cached=cached.record;result.cachedRepeat=cachedRepeat.record;
      result.comparison={fullVsCached:diff(full.pixels,cached.pixels),fullRepeat:diff(full.pixels,fullRepeat.pixels),cachedRepeat:diff(cached.pixels,cachedRepeat.pixels)};
      result.invariants={camera:world.camera.matrixWorld.equals(saved.camera.matrixWorld)&&world.camera.projectionMatrix.equals(saved.camera.projectionMatrix),elapsed:measured.elapsed===saved.elapsed,stage:measured.stage===saved.stage,
        exposure:world.renderer.toneMappingExposure===saved.exposure,budgets:JSON.stringify(full.record.budgets)===JSON.stringify(cached.record.budgets),
        mainDraws:JSON.stringify(full.record.draws.main)===JSON.stringify(cached.record.draws.main),dynamicShadowDraws:JSON.stringify(full.record.draws.dynamicSun)===JSON.stringify(cached.record.draws.dynamicSun),otherShadowDraws:JSON.stringify(full.record.draws.otherShadow)===JSON.stringify(cached.record.draws.otherShadow),
        cachedStaticDrawsSkipped:full.record.draws.staticSun.calls>0&&cached.record.draws.staticSun.calls===0,cachedHit:(cached.record.cacheDelta.hits??0)>0,
        cachedResourcesStable:JSON.stringify(cached.record.resources)===JSON.stringify(cachedRepeat.record.resources),supported:cache.peek().supported,fallbacks:cache.peek().fallbacks===state.cache.fallbacks,
        allocation:cache.peek().allocatedBytes===sun.shadow.mapSize.x*sun.shadow.mapSize.y*8,
        shaderLinked:programs.every(program=>gl.getProgramParameter(program.program,gl.LINK_STATUS)&&program.diagnostics?.runnable!==false),noGlError:glError===gl.NO_ERROR};
      result.buffers={before:buffersBefore,after:bufferState(),unchanged:JSON.stringify(buffersBefore)===JSON.stringify(bufferState())};
      result.glError=glError;result.limits='Synchronous actual-scene shadow equality check. Full and cached samples each force fresh shadow composition. Static cache is warmed once; dynamic casters still render. Frozen camera, simulation, stage and exposure. Draw accounting is separate from performance evidence.';
    }finally{
      cache.setEnabled(saved.enabled);world.camera.copy(saved.camera);refreshRiverReviewSelection(world.camera);world.renderer.toneMappingExposure=saved.exposure;
      world.setRenderingSuspended(saved.suspended);shadow.autoUpdate=saved.auto;shadow.needsUpdate=saved.dirty;sun.shadow.autoUpdate=saved.sunAuto;sun.shadow.needsUpdate=saved.sunDirty;measured.lastShadowRefresh=saved.last;staticShadowProbeActive=false;
      result.restoration={enabled:cache.peek().enabled===saved.enabled,renderingSuspended:measured.renderingSuspended===saved.suspended,camera:world.camera.matrixWorld.equals(saved.camera.matrixWorld)&&world.camera.projectionMatrix.equals(saved.camera.projectionMatrix),
        elapsed:measured.elapsed===saved.elapsed,stage:measured.stage===saved.stage,exposure:world.renderer.toneMappingExposure===saved.exposure,shadowFlags:shadow.autoUpdate===saved.auto&&shadow.needsUpdate===saved.dirty&&measured.lastShadowRefresh===saved.last,
        sunShadowFlags:sun.shadow.autoUpdate===saved.sunAuto&&sun.shadow.needsUpdate===saved.sunDirty,
        renderHooks:world.renderer.render===saved.render&&shadow.render===saved.shadowRender&&world.renderer.renderBufferDirect===saved.direct&&world.renderer.clear===saved.clear,renderTarget:world.renderer.getRenderTarget()===saved.target};
    }
    return result;
  };
  const staticShadowCostProbe=async(sampleCount=60)=>{
    if(sampleCount!==60)throw new Error('The bounded static-shadow comparison uses 60 renders per leg.');
    const equality=staticShadowRenderProbe(false) as {comparison:Record<string,{changedPixels:number}>;invariants:Record<string,boolean>;restoration:Record<string,boolean>;full:{renderer:{calls:number;triangles:number}};cached:{renderer:{calls:number;triangles:number}}};
    if(Object.values(equality.comparison).some(value=>value.changedPixels!==0)||Object.values(equality.invariants).some(value=>!value)||Object.values(equality.restoration).some(value=>!value))throw new Error('Shadow equality failed before timing.');
    const {cache,measured}=staticShadowWorld(),shadow=world.renderer.shadowMap,gl=world.renderer.getContext() as WebGL2RenderingContext;
    const sun=world.scene.children.find((object):object is T.DirectionalLight=>object instanceof T.DirectionalLight&&object.castShadow)!;
    type Timer={TIME_ELAPSED_EXT:number;GPU_DISJOINT_EXT:number};
    const extension=gl.getExtension('EXT_disjoint_timer_query_webgl2') as Timer|null;
    const saved={enabled:cache.peek().enabled,suspended:measured.renderingSuspended,elapsed:measured.elapsed,stage:measured.stage,camera:world.camera.clone(),
      auto:shadow.autoUpdate,dirty:shadow.needsUpdate,sunAuto:sun.shadow.autoUpdate,sunDirty:sun.shadow.needsUpdate,last:measured.lastShadowRefresh};
    const resources=()=>({...world.renderer.info.memory,programs:world.renderer.info.programs?.length??0});
    const summary=(values:number[])=>{const sorted=[...values].sort((a,b)=>a-b);return {samples:values.length,median:sorted[Math.floor(sorted.length/2)]??null,p95:sorted[Math.min(sorted.length-1,Math.ceil(sorted.length*.95)-1)]??null,mean:values.length?values.reduce((a,b)=>a+b,0)/values.length:null,min:sorted[0]??null,max:sorted.at(-1)??null};};
    const nextFrame=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
    const fresh=(rebuild=false)=>{if(rebuild)cache.invalidate();shadow.needsUpdate=true;sun.shadow.needsUpdate=true;world.renderer.render(world.scene,world.camera);};
    const result:{[key:string]:unknown}={sampleCount,equality,defaultGpuTimerAvailable:!!extension,legs:[]};
    try{
      world.setRenderingSuspended(true);refreshRiverReviewSelection(world.camera);measured.renderScene(true);
      const budgets=riverSceneryBudgets(),fixedState=staticShadowState();
      // The earlier pixel gate warmed both paths and allocated the cache.
      const legs=[];
      for(const [index,enabled] of [false,true,true,false,true].entries()){
        const rebuild=index===4,count=rebuild?30:sampleCount;
        cache.setEnabled(enabled);for(let warm=0;warm<15;warm++){await nextFrame();fresh();}
        const before=cache.peek(),memory=resources(),gpu:number[]=[],dispatch:number[]=[],completion:number[]=[],calls:number[]=[],triangles:number[]=[],invalid:string[]=[];
        const pending:WebGLQuery[]=[];
        const poll=()=>{
          if(extension&&gl.getParameter(extension.GPU_DISJOINT_EXT)){invalid.push('GPU disjoint');for(const query of pending)gl.deleteQuery(query);pending.length=0;return;}
          for(let i=pending.length-1;i>=0;i--){const query=pending[i];if(!gl.getQueryParameter(query,gl.QUERY_RESULT_AVAILABLE))continue;
            const nanos=Number(gl.getQueryParameter(query,gl.QUERY_RESULT));if(nanos>0&&Number.isFinite(nanos))gpu.push(nanos/1e6);else invalid.push('Invalid GPU duration');gl.deleteQuery(query);pending.splice(i,1);}
        };
        try{
          if(!extension)gl.finish();
          for(let frame=0;frame<count;frame++){
            await nextFrame();poll();const query=extension&&pending.length<16?gl.createQuery():null;if(extension&&!query)invalid.push('GPU query unavailable/backlog');
            if(query)gl.beginQuery(extension!.TIME_ELAPSED_EXT,query);const started=performance.now();
            try{fresh(rebuild);}finally{dispatch.push(performance.now()-started);if(query){gl.endQuery(extension!.TIME_ELAPSED_EXT);pending.push(query);}}
            if(!extension){gl.finish();completion.push(performance.now()-started);}
            calls.push(world.renderer.info.render.calls);triangles.push(world.renderer.info.render.triangles);
          }
          const deadline=performance.now()+5000;while(pending.length&&performance.now()<deadline){await nextFrame();poll();}if(pending.length)invalid.push('GPU query deadline');
        }finally{for(const query of pending)gl.deleteQuery(query);}
        const after=cache.peek(),expected=enabled&&!rebuild?equality.cached.renderer:equality.full.renderer;
        legs.push({label:['A1','B1','B2','A2','rebuild'][index],enabled,rebuild,sampleCount:count,gpuFreshShadowAndMainMs:summary(gpu),renderDispatchCpuMs:summary(dispatch),renderCompletionMs:summary(completion),
          raw:{gpu,dispatch,completion},calls:summary(calls),triangles:summary(triangles),invalidQueries:invalid,cacheBefore:before,cacheAfter:after,
          cacheDelta:{builds:after.builds-before.builds,hits:after.hits-before.hits,staticDraws:after.staticDraws-before.staticDraws,dynamicDraws:after.dynamicDraws-before.dynamicDraws,copies:after.copies-before.copies},
          expectedWork:expected,workMatches:calls.every(value=>value===expected.calls)&&triangles.every(value=>value===expected.triangles),
          resources:resources(),resourcesStable:JSON.stringify(memory)===JSON.stringify(resources()),budgetsStable:JSON.stringify(budgets)===JSON.stringify(riverSceneryBudgets())});
      }
      const validGpu=!!extension&&legs.every(leg=>leg.gpuFreshShadowAndMainMs.samples===leg.sampleCount&&!leg.invalidQueries.length);
      const metric=validGpu?'gpuFreshShadowAndMainMs':extension?null:'renderCompletionMs';
      const medians=metric?legs.map(leg=>leg[metric].median!):[],full=metric?(medians[0]+medians[3])/2:null,cached=metric?(medians[1]+medians[2])/2:null;
      result.legs=legs;result.state=fixedState;result.summary={metric,fullMedianMs:full,cachedMedianMs:cached,deltaMs:metric?cached!-full!:null,deltaPercent:metric?(cached!-full!)/full!*100:null,
        fullDriftMs:metric?Math.abs(medians[3]-medians[0]):null,cachedDriftMs:metric?Math.abs(medians[2]-medians[1]):null,pairedDeltasMs:metric?[medians[1]-medians[0],medians[2]-medians[3]]:[],
        rebuildMedianMs:metric?medians[4]:null,rebuildDeltaFromFullMs:metric?medians[4]-full!:null,
        validGpu,validWork:legs.every(leg=>leg.workMatches&&leg.resourcesStable&&leg.budgetsStable&&(!leg.enabled||leg.rebuild?(!leg.enabled||leg.cacheDelta.builds===leg.sampleCount&&leg.cacheDelta.hits===0):leg.cacheDelta.builds===0&&leg.cacheDelta.hits===leg.sampleCount&&leg.cacheDelta.staticDraws===0)),
        frozen:measured.elapsed===saved.elapsed&&measured.stage===saved.stage&&world.camera.matrixWorld.equals(saved.camera.matrixWorld)};
      result.limits='ABBA cost per forced fresh sun-shadow composition plus the whole main scene. Actual dynamic shadow draws remain included on every render. Frozen scene, camera, elapsed time and stage. 60 measured renders per ABBA leg, then 30 forced rebuilds with invalidate before each measured render. Default GPU query extension only; absent-extension fallback is gl.finish CPU + GPU completion latency. Neither result is gameplay FPS or the normal 15 Hz shadow cadence.';
    }finally{
      cache.setEnabled(saved.enabled);world.camera.copy(saved.camera);refreshRiverReviewSelection(world.camera);world.setRenderingSuspended(saved.suspended);
      shadow.autoUpdate=saved.auto;shadow.needsUpdate=saved.dirty;sun.shadow.autoUpdate=saved.sunAuto;sun.shadow.needsUpdate=saved.sunDirty;measured.lastShadowRefresh=saved.last;
      result.restoration={enabled:cache.peek().enabled===saved.enabled,suspended:measured.renderingSuspended===saved.suspended,elapsed:measured.elapsed===saved.elapsed,stage:measured.stage===saved.stage,
        camera:world.camera.matrixWorld.equals(saved.camera.matrixWorld),shadowFlags:shadow.autoUpdate===saved.auto&&shadow.needsUpdate===saved.dirty&&sun.shadow.autoUpdate===saved.sunAuto&&sun.shadow.needsUpdate===saved.sunDirty&&measured.lastShadowRefresh===saved.last};
    }
    return result;
  };
  const staticShadowLifecycleProbe=async()=>{
    const {cache,measured}=staticShadowWorld(),saved={enabled:cache.peek().enabled,reduced:measured.reduced,suspended:measured.renderingSuspended};
    const frames=(count:number)=>new Promise<void>(resolve=>{let seen=0;const next=()=>++seen>=count?resolve():requestAnimationFrame(next);requestAnimationFrame(next);});
    const poses=()=>{const values=new Map<string,{name:string;matrix:string}>();world.scene.traverse(object=>{if(object instanceof T.Mesh&&object.castShadow&&!staticShadowEligible(object))values.set(object.uuid,{name:object.name||object.type,matrix:object.matrixWorld.elements.join(',')});});return values;};
    const result:{[key:string]:unknown}={};
    try{
      cache.setEnabled(true);world.setRenderingSuspended(false);world.setReducedMotion(false);await frames(15);
      const before=staticShadowState(),poseBefore=poses(),original=world.renderer.shadowMap.render,times:number[]=[];
      world.renderer.shadowMap.render=function(...args){const requests=cache.peek().requests;try{return original.apply(this,args);}finally{if(cache.peek().requests>requests)times.push(performance.now());}};
      try{await frames(90);}finally{world.renderer.shadowMap.render=original;}
      const after=staticShadowState(),poseAfter=poses(),changed=[...poseBefore.entries()].filter(([id,value])=>poseAfter.get(id)?.matrix!==value.matrix).map(([,value])=>value.name);
      result.live={before,after,refreshTimesMs:times,intervalsMs:times.slice(1).map((time,index)=>time-times[index]),changedDynamicCasterCount:changed.length,changedDynamicCasterNames:changed.slice(0,24),hooksRestored:world.renderer.shadowMap.render===original,
        limit:'Normal live world frames and configured shadow refresh cadence. No forced refresh in this sample. Names are fictional scene meshes.'};
      world.setReducedMotion(true);await frames(30);const reduced=staticShadowState();world.setReducedMotion(false);await frames(30);const resumed=staticShadowState();
      world.setRenderingSuspended(true);const suspendedBefore=staticShadowState();await frames(20);const suspendedAfter=staticShadowState();
      const captureBefore=staticShadowState(),image=world.capture(),captureAfter=staticShadowState();
      world.setRenderingSuspended(false);await frames(30);const renderResumed=staticShadowState();
      result.settings={reduced,resumed,suspendedBefore,suspendedAfter,captureBefore,captureAfter,forcedCapture:{jpeg:image.startsWith('data:image/jpeg;'),characters:image.length},renderResumed,
        checks:{reducedApplied:reduced.reduced===true,reducedCleared:resumed.reduced===false,suspensionStopsRequests:suspendedAfter.cache.requests===suspendedBefore.cache.requests,
          suspensionStopsClock:suspendedAfter.elapsed===suspendedBefore.elapsed,forcedCaptureRequestsFreshShadow:captureAfter.cache.requests>captureBefore.cache.requests,
          resumeAdvancesClock:renderResumed.elapsed>suspendedAfter.elapsed,resumeRequestsShadows:renderResumed.cache.requests>captureAfter.cache.requests}};
    }finally{world.setReducedMotion(saved.reduced);world.setRenderingSuspended(saved.suspended);cache.setEnabled(saved.enabled);result.restoration={reduced:measured.reduced===saved.reduced,suspended:measured.renderingSuspended===saved.suspended,enabled:cache.peek().enabled===saved.enabled};}
    return result;
  };
  const staticShadowLiveCostProbe=async()=>{
    const {cache,measured:state}=staticShadowWorld(),measured=world as unknown as {frame():void},shadow=world.renderer.shadowMap;
    if(state.renderingSuspended)throw new Error('Live shadow profiling needs the normal world loop.');
    const savedEnabled=cache.peek().enabled,originalFrame=measured.frame,descriptor=Object.getOwnPropertyDescriptor(measured,'frame'),originalShadow=shadow.render;
    const summary=(values:number[])=>{const sorted=[...values].sort((a,b)=>a-b);return {samples:values.length,median:sorted[Math.floor(sorted.length/2)]??null,p95:sorted[Math.min(sorted.length-1,Math.ceil(sorted.length*.95)-1)]??null,mean:values.length?values.reduce((a,b)=>a+b,0)/values.length:null,min:sorted[0]??null,max:sorted.at(-1)??null};};
    const legs=[];
    let active:{frameCpuMs:number[];intervalMs:number[];shadowCpuMs:number[];calls:number[];triangles:number[];refreshTimesMs:number[];last:number}|null=null;
    shadow.render=function(...args){const fresh=shadow.enabled&&(shadow.autoUpdate||shadow.needsUpdate),started=performance.now();try{return originalShadow.apply(this,args);}finally{if(active&&fresh){active.shadowCpuMs.push(performance.now()-started);active.refreshTimesMs.push(started);}}};
    measured.frame=function(){const started=performance.now();try{return originalFrame.call(this);}finally{if(active){if(active.last)active.intervalMs.push(started-active.last);active.last=started;active.frameCpuMs.push(performance.now()-started);active.calls.push(world.renderer.info.render.calls);active.triangles.push(world.renderer.info.render.triangles);}}};
    try{
      for(const [index,enabled] of [false,true,true,false].entries()){
        cache.setEnabled(enabled);await new Promise(resolve=>setTimeout(resolve,700));
        const before=staticShadowState();active={frameCpuMs:[],intervalMs:[],shadowCpuMs:[],calls:[],triangles:[],refreshTimesMs:[],last:0};
        const started=performance.now();await new Promise(resolve=>setTimeout(resolve,5000));const elapsedMs=performance.now()-started,rows=active;active=null;
        const after=staticShadowState(),interval=summary(rows.intervalMs);
        legs.push({label:['A1','B1','B2','A2'][index],enabled,elapsedMs,observedFps:interval.mean?1000/interval.mean:null,frameIntervalMs:interval,frameCpuMs:summary(rows.frameCpuMs),shadowSubmissionCpuMs:summary(rows.shadowCpuMs),
          calls:summary(rows.calls),triangles:summary(rows.triangles),shadowRefreshes:rows.refreshTimesMs.length,shadowRefreshIntervalsMs:summary(rows.refreshTimesMs.slice(1).map((time,i)=>time-rows.refreshTimesMs[i])),
          before,after,budgetsStable:JSON.stringify(before.budgets)===JSON.stringify(after.budgets),stageStable:before.stage===after.stage,playerStable:JSON.stringify(before.player)===JSON.stringify(after.player),
          raw:{frameCpuMs:rows.frameCpuMs,intervalMs:rows.intervalMs,shadowSubmissionCpuMs:rows.shadowCpuMs,calls:rows.calls,triangles:rows.triangles}});
      }
    }finally{active=null;if(descriptor)Object.defineProperty(measured,'frame',descriptor);else Reflect.deleteProperty(measured,'frame');shadow.render=originalShadow;cache.setEnabled(savedEnabled);}
    const full=legs.filter(leg=>!leg.enabled),cached=legs.filter(leg=>leg.enabled),mean=(values:number[])=>values.reduce((a,b)=>a+b,0)/values.length;
    return {legs,summary:{fullFps:mean(full.map(leg=>leg.observedFps!)),cachedFps:mean(cached.map(leg=>leg.observedFps!)),fullFrameCpuMs:mean(full.map(leg=>leg.frameCpuMs.mean!)),cachedFrameCpuMs:mean(cached.map(leg=>leg.frameCpuMs.mean!)),
      allStaticBudgetsStable:legs.every(leg=>leg.budgetsStable),stageAndPlayerStable:legs.every(leg=>leg.stageStable&&leg.playerStable)},
      restoration:{enabled:cache.peek().enabled===savedEnabled,frameHook:measured.frame===originalFrame,shadowHook:shadow.render===originalShadow},
      limits:'Four five-second actual-world legs with automatic 15 Hz shadow scheduling. Wildlife, water and normal scene updates continue. Main/dynamic draw mix can vary; raw counts and static budgets are retained. Local headless frame intervals and CPU submission are not physical-device or isolated GPU shader measurements.'};
  };
  const staticShadowDisposeProbe=()=>{
    const {cache,measured}=staticShadowWorld(),shadow=world.renderer.shadowMap,gl=world.renderer.getContext();world.setRenderingSuspended(true);
    const read=()=>{const pixels=new Uint8Array(gl.drawingBufferWidth*gl.drawingBufferHeight*4);gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,pixels);return pixels;};
    cache.setEnabled(false);measured.renderScene(true);const full=read();cache.setEnabled(true);measured.renderScene(true);
    const before=staticShadowState(),wrapper=shadow.render,texturesBefore=world.renderer.info.memory.textures;
    cache.dispose();const after=staticShadowState(),texturesAfter=world.renderer.info.memory.textures,unwrapped=shadow.render!==wrapper;
    cache.dispose();const afterTwice=staticShadowState();measured.renderScene(true);const complete=read();let changedPixels=0;for(let i=0;i<full.length;i+=4)if(full[i]!==complete[i]||full[i+1]!==complete[i+1]||full[i+2]!==complete[i+2]||full[i+3]!==complete[i+3])changedPixels++;
    world.dispose();world.dispose();
    return {before,after,afterTwice,texturesBefore,texturesAfter,unwrapped,changedPixels,worldDisposed:(world as unknown as {disposed:boolean}).disposed,
      checks:{allocationReleased:after.cache.allocatedBytes===0,twoTexturesReleased:texturesBefore-texturesAfter===2,duplicateDisposeStable:afterTwice.resources.textures===after.resources.textures,
        originalShadowRendererRestored:unwrapped,fullRenderStillExact:changedPixels===0},limits:'Destructive lifecycle check only in the disposable QA page. Cache disposal is called twice, then the world is disposed twice. Texture release is renderer-accounting evidence, not a physical VRAM measurement.'};
  };
  const sceneryPassProbe=(includeImages=false,holdShadows=true,repeatEverySample=false)=>{
      const gl=world.renderer.getContext(),pixelCount=gl.drawingBufferWidth*gl.drawingBufferHeight;
      const read=()=>{const pixels=new Uint8Array(pixelCount*4);gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,pixels);return pixels;};
      const byPass=(audit:ReturnType<typeof drawContributionAudit>)=>{
        const totals={main:{calls:0,triangles:0},shadow:{calls:0,triangles:0},auxiliary:{calls:0,triangles:0}};
        for(const row of audit.rows){const pass=totals[row.pass as keyof typeof totals];pass.calls+=row.calls;pass.triangles+=row.triangles;}
        return totals;
      };
      // No simulation step runs between samples. Independently account for
      // forced shadows in both modes, then share that fresh map for the pixel
      // comparison. This isolates main draws from repeat-render precision.
      const shadowRefresh=drawContributionAudit();
      const refreshedBefore=holdShadows?withSceneryUnionMainDraw(world.scene,()=>drawContributionAudit()):undefined;
      const refreshedAfter=holdShadows?drawContributionAudit():undefined;
      const sample=()=>drawContributionAudit(!holdShadows);
      let beforePixels!:Uint8Array,beforeImage:string|undefined;
      const before=withSceneryUnionMainDraw(world.scene,()=>{
        const audit=sample();beforePixels=read();
        if(includeImages)beforeImage=world.renderer.domElement.toDataURL('image/png');
        return audit;
      });
      const after=sample(),afterPixels=read();
      let changedPixels=0,maxChannelDifference=0;
      const differences:{x:number;y:number;before:number[];after:number[]}[]=[];
      for(let pixel=0;pixel<pixelCount;pixel++){
        let changed=false;
        for(let channel=0;channel<4;channel++){
          const difference=Math.abs(beforePixels[pixel*4+channel]-afterPixels[pixel*4+channel]);
          if(difference)changed=true;maxChannelDifference=Math.max(maxChannelDifference,difference);
        }
        if(changed){changedPixels++;if(differences.length<6)differences.push({x:pixel%gl.drawingBufferWidth,y:gl.drawingBufferHeight-1-Math.floor(pixel/gl.drawingBufferWidth),before:[...beforePixels.subarray(pixel*4,pixel*4+4)],after:[...afterPixels.subarray(pixel*4,pixel*4+4)]});}
      }
      let repeatControl:{referenceChangedPixels:number;optimizedChangedPixels:number}|undefined;
      if(changedPixels||repeatEverySample){
        const compare=(a:Uint8Array,b:Uint8Array)=>{let changed=0;for(let i=0;i<a.length;i+=4)if(a[i]!==b[i]||a[i+1]!==b[i+1]||a[i+2]!==b[i+2]||a[i+3]!==b[i+3])changed++;return changed;};
        sample();const optimizedRepeat=read();
        const referenceRepeat=withSceneryUnionMainDraw(world.scene,()=>{sample();return read();});
        repeatControl={referenceChangedPixels:compare(beforePixels,referenceRepeat),optimizedChangedPixels:compare(afterPixels,optimizedRepeat)};
        sample();
      }
      const ray=new T.Raycaster();
      const hitEvidence=changedPixels?differences.slice(0,2).map(pixel=>{
        ray.setFromCamera(new T.Vector2((pixel.x+.5)/gl.drawingBufferWidth*2-1,1-(pixel.y+.5)/gl.drawingBufferHeight*2),world.camera);
        const hits=ray.intersectObjects(world.scene.children.filter(object=>object.visible&&!/^River gum stand/.test(object.name)),true);
        return {pixel:[pixel.x,pixel.y],hits:hits.slice(0,4).map(hit=>{
          let ancestor:T.Object3D|null=hit.object;while(ancestor&&!ancestor.name)ancestor=ancestor.parent;
          return {name:ancestor?.name??hit.object.type,instanceId:hit.instanceId,point:hit.point.toArray(),distance:hit.distance};
        })};
      }):undefined;
      const batches:{name:string;mainCount:number;shadowCount:number;restored:boolean}[]=[];
      world.scene.traverse(object=>{
        if(!(object instanceof T.InstancedMesh))return;
        const budget=sceneryInstanceDrawBudget(object);if(!budget)return;
        batches.push({name:object.name,...budget,restored:object.count===budget.mainCount});
      });
      return {before:{...before.recorded,passes:byPass(before),reconciled:before.recorded.calls===before.renderer.calls&&before.recorded.triangles===before.renderer.triangles},
        after:{...after.recorded,passes:byPass(after),reconciled:after.recorded.calls===after.renderer.calls&&after.recorded.triangles===after.renderer.triangles},
        pixelCount,changedPixels,maxChannelDifference,differences,repeatControl,hitEvidence,batches,beforeImage,
        shadows:holdShadows?'shared fresh map':'fresh in both frames',shadowRefresh:holdShadows?byPass(shadowRefresh).shadow:undefined,
        refreshed:refreshedBefore&&refreshedAfter?{before:{...refreshedBefore.recorded,passes:byPass(refreshedBefore)},after:{...refreshedAfter.recorded,passes:byPass(refreshedAfter)}}:undefined,
        afterImage:includeImages?world.renderer.domElement.toDataURL('image/png'):undefined,
        limits:'Synchronous paired full-union and camera-prefix main draws. Same geometry, transforms, materials, camera and simulation state. Forced-shadow work is compared separately; pixels share a fresh shadow map to isolate main draws. Pixel and draw-work comparison, not FPS proof.'};
    };
  const sceneryCameraSweepProbe=(repeatEverySample=false)=>{
    const position=world.camera.position.clone(),quaternion=world.camera.quaternion.clone();
    const views=[];
    try{
      // Include sub-cache movements and repeated cache refreshes. The 2 m
      // visibility padding must still protect geometry at screen edges.
      for(let step=0;step<48;step++){
        world.camera.position.copy(position).add(new T.Vector3(Math.min(step,24)*.32,0,Math.max(0,step-24)*.32));
        const result=sceneryPassProbe(false,true,repeatEverySample);
        views.push({step,offset:world.camera.position.clone().sub(position).toArray(),
          before:result.before,after:result.after,pixelCount:result.pixelCount,shadows:result.shadows,shadowRefresh:result.shadowRefresh,refreshed:result.refreshed,
          changedPixels:result.changedPixels,maxChannelDifference:result.maxChannelDifference,differences:result.differences,repeatControl:result.repeatControl,hitEvidence:result.hitEvidence,
          allRestored:result.batches.every(batch=>batch.restored)});
      }
      return {views,limits:'Synchronous camera translation sweep at 0.32 m steps, including the 0.35 m culling-cache threshold and actual near/far transitions. No walking or FPS acceptance.'};
    }finally{
      world.camera.position.copy(position);world.camera.quaternion.copy(quaternion);
      (world as unknown as {renderScene(force:boolean):void}).renderScene(true);
    }
  };
  const scenerySiltSweepProbe=(mode:'original'|'single-pass'|'no-alpha-test'|'single-pass-no-alpha-test'='original')=>{
    if(!['original','single-pass','no-alpha-test','single-pass-no-alpha-test'].includes(mode))throw new Error('Unknown silt diagnostic mode.');
    const mesh=world.scene.getObjectByName('Submerged deep-run silt pockets');
    if(!(mesh instanceof T.Mesh)||!(mesh.material instanceof T.MeshStandardMaterial))throw new Error('Silt diagnostic needs the actual deep-run material.');
    const material=mesh.material;
    const original={forceSinglePass:material.forceSinglePass,alphaTest:material.alphaTest};
    const selected={forceSinglePass:mode.includes('single-pass')?true:original.forceSinglePass,
      alphaTest:mode.includes('no-alpha-test')?0:original.alphaTest};
    let sweep:ReturnType<typeof sceneryCameraSweepProbe>;
    try{
      material.forceSinglePass=selected.forceSinglePass;material.alphaTest=selected.alphaTest;material.needsUpdate=true;
      // Compile/warm this diagnostic variant before comparing stationary pairs.
      (world as unknown as {renderScene(force:boolean):void}).renderScene(true);
      sweep=sceneryCameraSweepProbe(true);
    }finally{
      material.forceSinglePass=original.forceSinglePass;material.alphaTest=original.alphaTest;material.needsUpdate=true;
      (world as unknown as {renderScene(force:boolean):void}).renderScene(true);
    }
    return {mode,original,selected,restored:material.forceSinglePass===original.forceSinglePass&&material.alphaTest===original.alphaTest,
      ...sweep,limits:'Development-only silt material discriminator. All 48 strict pairs and same-mode repeats use the selected variant. Original material settings and camera are restored. Geometry, calibration and production materials are unchanged; no FPS proof.'};
  };
  const gumFoliageRenderProbe=(includeImages=false)=>{
    const parts:T.InstancedMesh[]=[];
    const materials=new Set<T.MeshStandardMaterial>();
    world.scene.traverse(object=>{
      if(!(object instanceof T.InstancedMesh)||!/^River gum stand [012] foliage (near|far)$/.test(object.name))return;
      parts.push(object);
      for(const material of Array.isArray(object.material)?object.material:[object.material]){
        if(!(material instanceof T.MeshStandardMaterial)||!gumFoliageFinish(material))throw new Error('Gum finish record is missing.');
        materials.add(material);
      }
    });
    if(parts.length!==6||materials.size!==3)throw new Error(`Expected six foliage meshes and three material finishes; found ${parts.length} and ${materials.size}.`);
    const records=[...materials].map(material=>({
      material,finish:gumFoliageFinish(material)!,saved:material.color.clone(),
      map:material.map,normalMap:material.normalMap,roughnessMap:material.roughnessMap,
    }));
    const shadow=world.renderer.shadowMap,auto=shadow.autoUpdate,dirty=shadow.needsUpdate;
    const gl=world.renderer.getContext(),width=gl.drawingBufferWidth,height=gl.drawingBufferHeight,pixelCount=width*height;
    const read=()=>{const pixels=new Uint8Array(pixelCount*4);gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);return pixels;};
    const sample=(kind:'original'|'finished')=>{
      for(const item of records)item.material.color.copy(item.finish[kind]);
      // The first draw updates colour uniforms. The second is the measured frame.
      world.renderer.render(world.scene,world.camera);
      world.renderer.render(world.scene,world.camera);
      return {work:{calls:world.renderer.info.render.calls,triangles:world.renderer.info.render.triangles},
        pixels:read(),image:includeImages?world.renderer.domElement.toDataURL('image/png'):undefined};
    };
    try{
      // The single refreshed shadow map is reused by both synchronous samples.
      (world as unknown as {renderScene(force:boolean):void}).renderScene(true);
      shadow.autoUpdate=false;shadow.needsUpdate=false;
      const before=sample('original'),after=sample('finished');
      let changedPixels=0,maxChannelDifference=0;
      for(let i=0;i<before.pixels.length;i+=4){
        let changed=false;
        for(let channel=0;channel<4;channel++){
          const difference=Math.abs(before.pixels[i+channel]-after.pixels[i+channel]);
          maxChannelDifference=Math.max(maxChannelDifference,difference);changed ||= difference>0;
        }
        if(changed)changedPixels++;
      }
      const mapsUnchanged=records.every(item=>item.material.map===item.map&&item.material.normalMap===item.normalMap&&item.material.roughnessMap===item.roughnessMap);
      return {before:before.work,after:after.work,pixelCount,changedPixels,maxChannelDifference,mapsUnchanged,
        materials:records.map(item=>({variant:item.finish.variant,original:item.finish.original.toArray(),finished:item.finish.finished.toArray(),
          maps:{albedo:!!item.map,normal:!!item.normalMap,roughness:!!item.roughnessMap}})),
        parts:parts.map(part=>({name:part.name,instances:part.count,triangles:part.geometry.index!.count/3})),
        ...(includeImages?{beforeImage:before.image,afterImage:after.image}:{}),
        limits:'Local synchronous paired frames in the actual scene. Only the saved foliage colour multiplier changes. Camera, scene, simulation, geometry, embedded maps and one freshly rendered shadow map are shared. Pixel and draw-work evidence, not FPS or physical-device acceptance.'};
    }finally{
      for(const item of records)item.material.color.copy(item.saved);
      shadow.autoUpdate=auto;shadow.needsUpdate=dirty;
      world.renderer.render(world.scene,world.camera);
    }
  };
  let leafProbeActive=false;
  const gumLeafLightingProbe=async(includeImages=false,sampleCount=120,includeConditions=false)=>{
    if(leafProbeActive)throw new Error('A leaf lighting probe is already active.');
    if(!Number.isInteger(sampleCount)||sampleCount<60||sampleCount>240)throw new Error('Leaf lighting samples must be between 60 and 240.');
    const measured=world as unknown as {elapsed:number;stage:number;renderingSuspended:boolean;lastShadowRefresh:number;player:T.Object3D;renderScene(force:boolean):void};
    const parts:T.InstancedMesh[]=[],materialSet=new Set<T.MeshStandardMaterial>();
    world.scene.traverse(object=>{
      if(!(object instanceof T.InstancedMesh)||!/^River gum stand [012] foliage (near|far)$/.test(object.name))return;
      parts.push(object);
      for(const material of Array.isArray(object.material)?object.material:[object.material]){
        if(!(material instanceof T.MeshStandardMaterial)||!gumFoliageFinish(material)||gumLeafLightingEnabled(material)===undefined)throw new Error('The leaf lighting candidate and its finish record must be loaded.');
        materialSet.add(material);
      }
    });
    if(parts.length!==6||materialSet.size!==3)throw new Error('Expected six foliage meshes and three shared materials.');
    type Uniforms=Record<string,{value:unknown}>;
    type MaterialProperties={uniforms?:Uniforms;currentProgram?:{program:WebGLProgram}};
    const properties=(material:T.Material)=>world.renderer.properties.get(material) as MaterialProperties;
    const records=[...materialSet].map(material=>({material,enabled:gumLeafLightingEnabled(material)!,compile:material.onBeforeCompile,key:material.customProgramCacheKey,
      colour:material.color.clone(),map:material.map,normalMap:material.normalMap,roughnessMap:material.roughnessMap,
      uniforms:properties(material).uniforms,discovery:material.userData.rdUniforms,
      variants:new Map<boolean,Uniforms>(),overrides:new Map<Uniforms,{inspect:unknown;player:unknown}>()}));
    const shadow=world.renderer.shadowMap,cameraSaved=world.camera.clone(),fixedCamera=riverReviewCamera();
    const saved={suspended:measured.renderingSuspended,elapsed:measured.elapsed,stage:measured.stage,auto:shadow.autoUpdate,dirty:shadow.needsUpdate,last:measured.lastShadowRefresh,
      exposure:world.renderer.toneMappingExposure,fog:world.scene.fog};
    const fogDensity=saved.fog instanceof T.FogExp2?saved.fog.density:null;
    const gl=world.renderer.getContext() as WebGL2RenderingContext;
    type TimerExtension={TIME_ELAPSED_EXT:number;GPU_DISJOINT_EXT:number};
    const extension=gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExtension|null;
    const debug=gl.getExtension('WEBGL_debug_renderer_info');
    const width=gl.drawingBufferWidth,height=gl.drawingBufferHeight;
    const cameraState=()=>({position:world.camera.position.toArray(),quaternion:world.camera.quaternion.toArray(),projection:world.camera.projectionMatrix.toArray(),matrixWorld:world.camera.matrixWorld.toArray()});
    const resources=()=>({geometry:world.renderer.info.memory.geometries,textures:world.renderer.info.memory.textures,programs:world.renderer.info.programs?.length??0});
    const summary=(values:number[])=>{const sorted=[...values].sort((a,b)=>a-b);return {samples:values.length,min:sorted[0]??null,median:sorted[Math.floor(sorted.length/2)]??null,p95:sorted[Math.min(sorted.length-1,Math.ceil(sorted.length*.95)-1)]??null,max:sorted.at(-1)??null,mean:values.length?values.reduce((a,b)=>a+b,0)/values.length:null};};
    const readPixels=()=>{const pixels=new Uint8Array(width*height*4);gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);return pixels;};
    const difference=(a:Uint8Array,b:Uint8Array)=>{let changedPixels=0,maxChannelDifference=0,totalDifference=0;for(let i=0;i<a.length;i+=4){let changed=false;for(let c=0;c<4;c++){const delta=Math.abs(a[i+c]-b[i+c]);changed ||= delta>0;maxChannelDifference=Math.max(maxChannelDifference,delta);totalDifference+=delta;}if(changed)changedPixels++;}return {changedPixels,maxChannelDifference,meanChannelDifference:totalDifference/a.length,pixelCount:width*height};};
    const nextFrame=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
    const setVariant=(enabled:boolean)=>{
      for(const record of records){
        if(!setGumLeafLightingReview(record.material,enabled))throw new Error('DEV leaf shader selection failed.');
        const cached=record.variants.get(enabled);
        if(cached){properties(record.material).uniforms=cached;record.material.userData.rdUniforms=cached;}
      }
      world.renderer.render(world.scene,world.camera);
      for(const record of records){
        const uniforms=properties(record.material).uniforms;
        if(!uniforms?.rdPlayer||!uniforms.rdInspect||!uniforms.rdReveal)throw new Error('The actual discovery-wrapped foliage uniforms are missing.');
        record.variants.set(enabled,uniforms);record.material.userData.rdUniforms=uniforms;
        if(!record.overrides.has(uniforms))record.overrides.set(uniforms,{inspect:uniforms.rdInspect.value,player:uniforms.rdPlayer.value});
      }
    };
    type Condition='normal'|'no-atmospheric-fog'|'discovery-bypass'|'cutaway-on'|'cutaway-off';
    let cutawayAnchor:T.Vector3|undefined;
    const setCondition=(condition:Condition)=>{
      if(saved.fog instanceof T.FogExp2)saved.fog.density=condition==='no-atmospheric-fog'?0:fogDensity!;
      for(const record of records){const uniforms=properties(record.material).uniforms!,prior=record.overrides.get(uniforms)!;
        uniforms.rdInspect.value=condition==='discovery-bypass'?1:prior.inspect;
        uniforms.rdPlayer.value=condition==='cutaway-on'?cutawayAnchor!:condition==='cutaway-off'?new T.Vector3(10000,10000,10000):prior.player;
      }
    };
    const drawWork=()=>({calls:world.renderer.info.render.calls,triangles:world.renderer.info.render.triangles});
    const capture=(enabled:boolean,condition:Condition='normal')=>{
      setVariant(enabled);setCondition(condition);world.renderer.render(world.scene,world.camera);world.renderer.render(world.scene,world.camera);
      return {work:drawWork(),pixels:readPixels(),image:includeImages?world.renderer.domElement.toDataURL('image/png'):undefined};
    };
    const partState=()=>parts.map(part=>({name:part.name,lod:part.userData.canopyLod,visible:part.visible,vertices:part.geometry.getAttribute('position').count,
      trianglesPerInstance:(part.geometry.index?.count??0)/3,castShadow:part.castShadow,...sceneryInstanceDrawBudget(part)}));
    const drawAudit=()=>{
      const audit=drawContributionAudit(false),foliage=audit.rows.filter(row=>/^River gum stand [012] foliage (near|far)$/.test(row.name));
      return {work:audit.renderer,mainCalls:audit.rows.filter(row=>row.pass==='main').reduce((sum,row)=>sum+row.calls,0),shadowCalls:audit.rows.filter(row=>row.pass==='shadow').reduce((sum,row)=>sum+row.calls,0),foliage};
    };
    const shaderState=()=>{
      const programs=(world.renderer.info.programs??[]) as unknown as {program:WebGLProgram;diagnostics?:{runnable:boolean;programLog:string}}[];
      return {allLinked:programs.every(program=>gl.getProgramParameter(program.program,gl.LINK_STATUS)),failed:programs.filter(program=>program.diagnostics?.runnable===false).map(program=>program.diagnostics?.programLog),
        materials:records.map(record=>({variant:gumFoliageFinish(record.material)!.variant,enabled:gumLeafLightingEnabled(record.material),key:record.material.customProgramCacheKey()}))};
    };
    const result:{[key:string]:unknown}={sampleCount,defaultTimerExtension:{name:'EXT_disjoint_timer_query_webgl2',available:!!extension,specialBrowserFlags:false},
      hardware:{renderer:debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),vendor:debug?gl.getParameter(debug.UNMASKED_VENDOR_WEBGL):gl.getParameter(gl.VENDOR),userAgent:navigator.userAgent},
      drawingBuffer:{width,height,pixelRatio:world.renderer.getPixelRatio()}};
    leafProbeActive=true;
    try{
      world.setRenderingSuspended(true);world.camera.copy(fixedCamera);refreshRiverReviewSelection(world.camera);measured.renderScene(true);
      shadow.autoUpdate=false;shadow.needsUpdate=false;
      const initialBudgets=riverSceneryBudgets();
      const warmup=[];
      // Compile and render both exact programs before collecting any cost data.
      for(const enabled of [false,true]){
        setVariant(enabled);setCondition('normal');const started=performance.now();let frames=0;
        do{await nextFrame();world.renderer.render(world.scene,world.camera);frames++;}while(frames<60||performance.now()-started<1000);
        warmup.push({enabled,frames,elapsedMs:performance.now()-started,resources:resources(),shader:shaderState()});
      }
      const warmedResources=resources(),baseline=capture(false),baselineRepeat=capture(false),candidate=capture(true),candidateRepeat=capture(true);
      const baselineAudit=(setVariant(false),drawAudit()),candidateAudit=(setVariant(true),drawAudit());
      result.visual={difference:difference(baseline.pixels,candidate.pixels),baselineRepeat:difference(baseline.pixels,baselineRepeat.pixels),candidateRepeat:difference(candidate.pixels,candidateRepeat.pixels),
        baseline:{...baseline.work,image:baseline.image},candidate:{...candidate.work,image:candidate.image},baselineAudit,candidateAudit,parts:partState()};
      result.state={camera:cameraState(),elapsed:measured.elapsed,stage:measured.stage,exposure:world.renderer.toneMappingExposure,toneMapping:world.renderer.toneMapping,
        fog:saved.fog?{type:saved.fog.constructor.name,colour:saved.fog.color.toArray(),density:fogDensity}:null,
        materials:records.map(record=>({variant:gumFoliageFinish(record.material)!.variant,colour:record.material.color.toArray(),maps:{albedo:record.map?.uuid,normal:record.normalMap?.uuid,roughness:record.roughnessMap?.uuid},
          alphaTest:record.material.alphaTest,transparent:record.material.transparent,side:record.material.side,cutaway:record.material.userData.rdOccluder===true,
          discoveryInspect:properties(record.material).uniforms!.rdInspect.value})),budgets:initialBudgets,parts:partState()};
      result.warmup=warmup;result.warmedResources=warmedResources;
      const legs=[];
      for(const [index,enabled] of [false,true,true,false].entries()){
        setVariant(enabled);setCondition('normal');
        for(let frame=0;frame<30;frame++){await nextFrame();world.renderer.render(world.scene,world.camera);}
        const intervals:number[]=[],dispatch:number[]=[],completion:number[]=[],gpu:number[]=[],calls:number[]=[],triangles:number[]=[];
        const pending:{query:WebGLQuery;index:number}[]=[],invalid:{index:number;reason:string}[]=[];
        let last=0;
        const poll=()=>{
          if(extension&&gl.getParameter(extension.GPU_DISJOINT_EXT)){for(const item of pending){invalid.push({index:item.index,reason:'GPU disjoint'});gl.deleteQuery(item.query);}pending.length=0;return;}
          for(let cursor=pending.length-1;cursor>=0;cursor--){const item=pending[cursor];if(!gl.getQueryParameter(item.query,gl.QUERY_RESULT_AVAILABLE))continue;
            const nanos=Number(gl.getQueryParameter(item.query,gl.QUERY_RESULT));if(nanos>0&&Number.isFinite(nanos))gpu.push(nanos/1e6);else invalid.push({index:item.index,reason:'Non-positive or invalid GPU duration'});
            gl.deleteQuery(item.query);pending.splice(cursor,1);
          }
        };
        try{
          // Default Edge may withhold GPU timer queries. In that case only,
          // drain prior work and measure synchronous main-render completion.
          // This bounds CPU + GPU latency; it is not absolute GPU shader time.
          if(!extension)gl.finish();
          for(let frame=0;frame<sampleCount;frame++){
            await nextFrame();poll();const started=performance.now();if(last)intervals.push(started-last);last=started;
            const query=extension&&pending.length<16?gl.createQuery():null;
            if(extension&&!query)invalid.push({index:frame,reason:'Query backlog or allocation failure'});
            if(query)gl.beginQuery(extension!.TIME_ELAPSED_EXT,query);
            const cpu=performance.now();
            try{world.renderer.render(world.scene,world.camera);}finally{dispatch.push(performance.now()-cpu);if(query){gl.endQuery(extension!.TIME_ELAPSED_EXT);pending.push({query,index:frame});}}
            if(!extension){gl.finish();completion.push(performance.now()-cpu);}
            const work=drawWork();calls.push(work.calls);triangles.push(work.triangles);
          }
          const deadline=performance.now()+5000;
          while(pending.length&&performance.now()<deadline){await nextFrame();poll();}
          for(const item of pending)invalid.push({index:item.index,reason:'GPU query deadline'});
        }finally{for(const item of pending)gl.deleteQuery(item.query);}
        legs.push({label:['A1','B1','B2','A2'][index],enabled,intervalMs:summary(intervals),renderDispatchCpuMs:summary(dispatch),renderCompletionMs:summary(completion),gpuMainRenderMs:summary(gpu),calls:summary(calls),triangles:summary(triangles),
          raw:{intervals,renderDispatchCpuMs:dispatch,renderCompletionMs:completion,gpuMainRenderMs:gpu},invalidQueries:invalid,resources:resources(),budgets:riverSceneryBudgets(),parts:partState(),camera:cameraState(),elapsed:measured.elapsed,
          shadowsHeld:!shadow.autoUpdate&&!shadow.needsUpdate,shader:shaderState()});
      }
      const gpuUsable=!!extension&&legs.every(leg=>leg.gpuMainRenderMs.samples>=sampleCount*.9&&leg.invalidQueries.length===0);
      const metric=gpuUsable?'gpuMainRenderMs':extension?'intervalMs':'renderCompletionMs',values=legs.map(leg=>leg[metric].median!),a=(values[0]+values[3])/2,b=(values[1]+values[2])/2;
      const thresholdMs=Math.min(.3,a*.05),driftMs=Math.abs(values[3]-values[0]),deltas=[values[1]-values[0],values[2]-values[3]];
      const repeatable=deltas.every(delta=>delta>thresholdMs),quantisation=metric==='intervalMs'&&legs.every(leg=>leg.intervalMs.p95!==null&&leg.intervalMs.median!==null&&Math.abs(leg.intervalMs.p95-leg.intervalMs.median)<.15);
      const gate=driftMs>thresholdMs||!!extension&&!gpuUsable?'inconclusive':repeatable?'fail':b-a>thresholdMs||quantisation?'inconclusive':'pass';
      result.timing={legs,metric,defaultGpuTimerUsable:gpuUsable,baselineMedianMs:a,candidateMedianMs:b,deltaMs:b-a,deltaPercent:a?(b-a)/a*100:null,
        thresholdMs,baselineDriftMs:driftMs,legDeltaMs:deltas,repeatable,possiblyFramePaced:quantisation,gate,
        definition:'Fail only when both B1-A1 and B2-A2 exceed min(0.3 ms, 5% of pooled baseline), and A1/A2 drift is within that threshold. Drift, invalid available GPU queries or an unrepeatable above-threshold result is inconclusive.',
        limits:gpuUsable?'Valid asynchronous GPU queries surround only actual main renderer draws. This measures the complete fixed scene, not isolated leaf instructions or gameplay FPS.':extension?'GPU queries were not fully valid. The cost result is inconclusive; RAF intervals do not establish absolute GPU shader time.':'Default Edge did not expose the timer extension. gl.finish drains work before each leg and completes each measured render. This is synchronous CPU + GPU main-render completion latency, not absolute GPU shader time or gameplay FPS. CPU dispatch is reported separately.'};
      if(includeConditions){
        const conditions=[],conditionPixels=new Map<Condition,{baseline:Uint8Array;candidate:Uint8Array}>();
        // The actual fog/discovery/cutaway shader branches are rendered, not
        // inferred from uniform presence. Only these temporary render values change.
        let anchorCentre:T.Vector3|undefined,anchorScore=Infinity;
        for(const part of parts){
          const count=sceneryInstanceDrawBudget(part)?.mainCount??0,matrix=new T.Matrix4();part.geometry.computeBoundingSphere();
          for(let index=0;index<count;index++){
            part.getMatrixAt(index,matrix);
            const centre=part.geometry.boundingSphere!.center.clone().applyMatrix4(matrix).applyMatrix4(part.matrixWorld),screen=centre.clone().project(world.camera);
            if(Math.abs(screen.x)>1||Math.abs(screen.y)>1||Math.abs(screen.z)>1)continue;
            const score=screen.x*screen.x+screen.y*screen.y;
            if(score<anchorScore){anchorScore=score;anchorCentre=centre;}
          }
        }
        if(anchorCentre)cutawayAnchor=anchorCentre.addScaledVector(world.camera.getWorldDirection(new T.Vector3()),2).add(new T.Vector3(0,-1,0));
        for(const condition of ['no-atmospheric-fog','discovery-bypass',...(cutawayAnchor?['cutaway-on','cutaway-off']:[])] as Condition[]){
          const off=capture(false,condition),on=capture(true,condition);
          conditionPixels.set(condition,{baseline:off.pixels,candidate:on.pixels});
          conditions.push({condition,baseline:{...off.work,image:off.image},candidate:{...on.work,image:on.image},shaderDifference:difference(off.pixels,on.pixels),
            baselineVsNormal:difference(baseline.pixels,off.pixels),candidateVsNormal:difference(candidate.pixels,on.pixels),budgets:riverSceneryBudgets(),parts:partState(),
            cutawayAnchor:condition.startsWith('cutaway')?cutawayAnchor?.toArray():undefined});
        }
        setCondition('normal');
        const cutOn=conditionPixels.get('cutaway-on'),cutOff=conditionPixels.get('cutaway-off');
        result.conditions={captures:conditions,cutawayEffect:cutOn&&cutOff?{baseline:difference(cutOn.baseline,cutOff.baseline),candidate:difference(cutOn.candidate,cutOff.candidate)}:null,cutawayAnchorIsSyntheticRenderOnly:!!cutawayAnchor,
          limits:'Atmospheric fog density, foliage discovery bypass and the actual foliage cutaway uniform are compared in rendered frames. The cutaway-on player anchor is a labelled render-only cone fixture behind an existing crown. World player, visit, reveal texture and measurement geometry are untouched. Near/far LOD proof is the actual main draws and counts, not a forced change to the authored LOD rule.'};
      }
      result.invariants={budgetsStable:JSON.stringify(initialBudgets)===JSON.stringify(riverSceneryBudgets()),elapsedFrozen:measured.elapsed===saved.elapsed,stageUnchanged:measured.stage===saved.stage,
        cameraFixed:world.camera.matrixWorld.equals(fixedCamera.matrixWorld)&&world.camera.projectionMatrix.equals(fixedCamera.projectionMatrix),
        sameVisualDraws:baseline.work.calls===candidate.work.calls&&baseline.work.triangles===candidate.work.triangles,
        sameTimedDraws:legs.every(leg=>leg.calls.min===baseline.work.calls&&leg.calls.max===baseline.work.calls&&leg.triangles.min===baseline.work.triangles&&leg.triangles.max===baseline.work.triangles),
        resourcesStableAcrossTiming:legs.every(leg=>JSON.stringify(leg.resources)===JSON.stringify(warmedResources)),
        mapsAndColoursUnchanged:records.every(record=>record.material.color.equals(record.colour)&&record.material.map===record.map&&record.material.normalMap===record.normalMap&&record.material.roughnessMap===record.roughnessMap),
        noShadowDraws:baselineAudit.shadowCalls===0&&candidateAudit.shadowCalls===0,shaderLinked:shaderState().allLinked};
    }finally{
      for(const record of records){
        for(const [uniforms,prior] of record.overrides){uniforms.rdInspect.value=prior.inspect;uniforms.rdPlayer.value=prior.player;}
        setGumLeafLightingReview(record.material,record.enabled);record.material.onBeforeCompile=record.compile;record.material.customProgramCacheKey=record.key;
        properties(record.material).uniforms=record.uniforms;record.material.userData.rdUniforms=record.discovery;record.material.needsUpdate=true;
      }
      world.scene.fog=saved.fog;if(saved.fog instanceof T.FogExp2)saved.fog.density=fogDensity!;
      world.camera.copy(cameraSaved);refreshRiverReviewSelection(world.camera);world.renderer.toneMappingExposure=saved.exposure;
      shadow.autoUpdate=false;shadow.needsUpdate=false;world.renderer.render(world.scene,world.camera);
      world.setRenderingSuspended(saved.suspended);shadow.autoUpdate=saved.auto;shadow.needsUpdate=saved.dirty;measured.lastShadowRefresh=saved.last;
      leafProbeActive=false;
      result.restoration={renderingSuspended:measured.renderingSuspended===saved.suspended,camera:world.camera.position.equals(cameraSaved.position)&&world.camera.quaternion.equals(cameraSaved.quaternion)&&world.camera.projectionMatrix.equals(cameraSaved.projectionMatrix),
        stage:measured.stage===saved.stage,elapsed:measured.elapsed===saved.elapsed,exposure:world.renderer.toneMappingExposure===saved.exposure,fog:world.scene.fog===saved.fog&&(!(saved.fog instanceof T.FogExp2)||saved.fog.density===fogDensity),
        shadowFlags:shadow.autoUpdate===saved.auto&&shadow.needsUpdate===saved.dirty&&measured.lastShadowRefresh===saved.last,
        exactMaterialHooks:records.every(record=>record.material.onBeforeCompile===record.compile&&record.material.customProgramCacheKey===record.key&&gumLeafLightingEnabled(record.material)===record.enabled),
        discoveryPointers:records.every(record=>record.material.userData.rdUniforms===record.discovery&&properties(record.material).uniforms===record.uniforms),
        mapsAndColours:records.every(record=>record.material.color.equals(record.colour)&&record.material.map===record.map&&record.material.normalMap===record.normalMap&&record.material.roughnessMap===record.roughnessMap)};
    }
    return result;
  };
  const groundReview=createGroundReview(world,{fixedCamera:riverReviewCamera,refreshSelection:refreshRiverReviewSelection,budgets:riverSceneryBudgets,drawAudit:()=>drawContributionAudit(false)});
  const groundVariationReview=createGroundVariationReview(world);
  Object.assign(window,{hydrographerGraphicsReview:{
    ...groundReview,
    ...groundVariationReview,
    phoneGraphicsSnapshot:()=>{
      const gl=world.renderer.getContext();
      const sun=world.scene.children.find(child=>child instanceof T.DirectionalLight) as T.DirectionalLight|undefined;
      const player=(world as unknown as {player:T.Object3D}).player;
      const project=(height:number)=>{const point=player.position.clone().add(new T.Vector3(0,height,0)).project(world.camera);return {x:(point.x+1)/2,y:(1-point.y)/2};};
      return {playerScreen:{centre:project(.8),feet:project(0),head:project(1.7)},image:world.capture(),profile:world.renderer.domElement.dataset.graphicsProfile,
        context:gl.getContextAttributes(),contextLost:gl.isContextLost(),pixelRatio:world.renderer.getPixelRatio(),
        width:gl.drawingBufferWidth,height:gl.drawingBufferHeight,environment:world.scene.environment!==null,
        shadowMapSize:sun?.shadow.mapSize.x,shadows:world.renderer.shadowMap.enabled,
        viewHeight:(world.camera.top-world.camera.bottom)/world.camera.zoom,cameraZoom:world.camera.zoom,position:world.getPosition(),
        routeLength:(world as unknown as {route:unknown[]}).route.length,
        hs40:(world as unknown as {hs40State:unknown}).hs40State};
    },
    drawContributionAudit,sceneryPassProbe,reviewGroundSampling,gumFoliageRenderProbe,gumLeafLightingProbe,staticShadowState,staticShadowSetEnabled,staticShadowRenderProbe,staticShadowCostProbe,staticShadowLifecycleProbe,staticShadowLiveCostProbe,staticShadowDisposeProbe,riverMotionProbe,riverFlowDiagnostics,riverMotionLifecycleProbe,riverFlowStageProbe,riverFlowDisposeProbe,riverFlowBudgetProbe,
    surveyOccupationProbe:(x:number,z:number,instrumentHeightMm:number,stageMm=456,plateMm=992)=>{
      const targets=fieldSurveyTargets(stageMm,plateMm,80,{x,z});
      const trees=(world as unknown as {trees:{x:number;z:number;radius:number}[]}).trees;
      try{
        const occupation=createSurveyOccupation(x,z,instrumentHeightMm,0,targets,false,trees);
        return {valid:true,occupation,targets:targets.map(target=>({...target,distanceM:horizontalSightDistance(occupation,target)})),treeCount:trees.length,
          limits:'Uses actual runtime tree clearance envelopes. No placement action, walking access or replay acceptance is claimed.'};
      }catch(error){return {valid:false,reason:error instanceof Error?error.message:String(error),treeCount:trees.length};}
    },
    riverSiltRenderProbe:(includeImages=false,detail=false)=>{
      const mesh=world.scene.getObjectByName('Submerged deep-run silt pockets');
      if(!(mesh instanceof T.Mesh)||!(mesh.material instanceof T.MeshStandardMaterial)||!mesh.material.map)throw new Error('Wait for the river silt texture.');
      const material=mesh.material,map=material.map!,savedCamera=world.camera.clone();
      const shadow=world.renderer.shadowMap,auto=shadow.autoUpdate,dirty=shadow.needsUpdate;
      const gl=world.renderer.getContext(),positions=mesh.geometry.getAttribute('position'),uv=mesh.geometry.getAttribute('uv');
      const read=()=>{const pixels=new Uint8Array(gl.drawingBufferWidth*gl.drawingBufferHeight*4);gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,pixels);return pixels;};
      try{
        if(detail){
          let index=0,distance=Infinity;
          for(let i=0;i<positions.count;i++){const d=Math.hypot(positions.getX(i)-8,positions.getZ(i)+5);if(d<distance){index=i;distance=d;}}
          const target=new T.Vector3().fromBufferAttribute(positions,index),aspect=gl.drawingBufferWidth/gl.drawingBufferHeight,half=3;
          world.camera.clearViewOffset();world.camera.left=-half*aspect;world.camera.right=half*aspect;world.camera.top=half;world.camera.bottom=-half;
          world.camera.position.copy(target).add(new T.Vector3(7,10,7));world.camera.lookAt(target);world.camera.updateProjectionMatrix();world.camera.updateMatrixWorld();
        }
        (world as unknown as {renderScene(force:boolean):void}).renderScene(true);
        shadow.autoUpdate=false;shadow.needsUpdate=false;
        material.map=null;material.needsUpdate=true;
        world.renderer.render(world.scene,world.camera);world.renderer.render(world.scene,world.camera);
        const before={calls:world.renderer.info.render.calls,triangles:world.renderer.info.render.triangles},pixels=read();
        const beforeImage=includeImages?world.renderer.domElement.toDataURL('image/png'):undefined;
        material.map=map;material.needsUpdate=true;
        world.renderer.render(world.scene,world.camera);world.renderer.render(world.scene,world.camera);
        const after={calls:world.renderer.info.render.calls,triangles:world.renderer.info.render.triangles},resultPixels=read();
        let changedPixels=0,maxChannelDifference=0;
        for(let i=0;i<pixels.length;i+=4){let changed=false;for(let c=0;c<4;c++){const d=Math.abs(pixels[i+c]-resultPixels[i+c]);maxChannelDifference=Math.max(maxChannelDifference,d);changed ||= d>0;}if(changed)changedPixels++;}
        const image=map.image as {width:number;height:number};
        return {before,after,changedPixels,maxChannelDifference,texture:{width:image.width,height:image.height},vertices:positions.count,uvCount:uv?.count,
          status:material.userData.albedoStatus,beforeImage,afterImage:includeImages?world.renderer.domElement.toDataURL('image/png'):undefined,
          limits:'Intentional albedo change in the actual scene. Same geometry, camera, simulation and held shadow map. Detail view is a development inspection, not the ordinary walking camera.'};
      }finally{material.map=map;material.needsUpdate=true;world.camera.copy(savedCamera);shadow.autoUpdate=auto;shadow.needsUpdate=dirty;world.renderer.render(world.scene,world.camera);}
    },
    reviewShorelineBias:(units:number)=>{
      if(!Number.isInteger(units)||units>0||units<-2)throw new Error('Review depth bias must be 0, -1 or -2.');
      const water=world.scene.getObjectByName('River water') as T.Mesh;
      const material=water.material as T.Material;
      material.polygonOffset=units!==0;material.polygonOffsetFactor=0;material.polygonOffsetUnits=units;
      return {units,limits:'Development-only shoreline depth-test experiment. Vertex positions and stage remain unchanged.'};
    },
    sceneryCameraSweepProbe,scenerySiltSweepProbe,
    surveyInspectionState:()=>{
      const inspection=world as unknown as {inspectSurveySight:string|null;player:T.Group};
      return {sight:inspection.inspectSurveySight,playerVisible:inspection.player.visible,
        walkingPosition:inspection.player.position.toArray(),walkingHeading:inspection.player.rotation.y,
        staffVisible:probeWorld.surveyEquipment?.group.getObjectByName('survey-staff')?.visible??false,staffPosition:probeWorld.surveyEquipment?.group.getObjectByName('survey-staff')?.getWorldPosition(new T.Vector3()).toArray()??null,
        equipmentVisible:probeWorld.surveyEquipment?.group.visible??false,assistantVisible:probeWorld.surveyAssistant?.group.visible??false,
        cameraPosition:world.camera.position.toArray(),cameraDirection:world.camera.getWorldDirection(new T.Vector3()).toArray()};
    },
    fishCloseupProof:async()=>{
      world.reviewHuman(false,false);
      await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
      world.setRenderingSuspended(true);
      (world as unknown as {wildlife:{setVisible(visible:boolean):void}}).wildlife.setVisible(true);
      world.scene.updateMatrixWorld(true);
      const fish:T.Object3D[]=[];
      world.scene.traverse(object=>{if(object.name==='murray_cod')fish.push(object);});
      const player=(world as unknown as {player:T.Object3D}).player.position;
      fish.sort((a,b)=>a.position.distanceToSquared(player)-b.position.distanceToSquared(player));
      if(!fish.length)throw new Error('No live fish found.');
      const selected=fish[0],box=new T.Box3().setFromObject(selected),target=box.getCenter(new T.Vector3());
      const aspect=world.renderer.domElement.clientWidth/world.renderer.domElement.clientHeight,half=.55;
      world.camera.left=-half*aspect;world.camera.right=half*aspect;world.camera.top=half;world.camera.bottom=-half;
      world.camera.position.copy(target).add(new T.Vector3(.9,1.7,1.4));world.camera.lookAt(target);world.camera.updateProjectionMatrix();
      world.renderer.render(world.scene,world.camera);
      const primitives:T.Mesh[]=[];selected.traverse(object=>{if(object instanceof T.Mesh)primitives.push(object);});
      return {fishCount:fish.length,primitives:primitives.length,triangles:primitives.reduce((sum,mesh)=>sum+(mesh.geometry.index?.count??mesh.geometry.attributes.position.count)/3,0),bounds:box.min.toArray().concat(box.max.toArray()),waterSurfaceM:waterSurfaceLevel(target.z,INITIAL_SECTION_STAGE),png:world.renderer.domElement.toDataURL('image/png'),limit:'Actual live fish, water and materials with a development close-up camera and inspection visibility. Not an ordinary player view.'};
    },
    frameCostProbe:async(sampleCount=180)=>{
      if(!Number.isInteger(sampleCount)||sampleCount<30||sampleCount>600)throw new Error('Frame samples must be between 30 and 600.');
      const measured=world as unknown as {frame():void;renderScene(force?:boolean):void;lastShadowRefresh:number};
      const originalFrame=measured.frame,originalRender=measured.renderScene;
      const frameCpu:number[]=[],renderCpu:number[]=[],intervals:number[]=[],calls:number[]=[],triangles:number[]=[];
      let last=0,shadowRefreshes=0,hiddenFrames=0,unfocusedFrames=0,complete!:()=>void;
      const finished=new Promise<void>(resolve=>complete=resolve);
      measured.renderScene=function(force){
        const started=performance.now(),previousShadow=measured.lastShadowRefresh;
        try{return originalRender.call(this,force);}finally{renderCpu.push(performance.now()-started);if(measured.lastShadowRefresh!==previousShadow)shadowRefreshes++;}
      };
      measured.frame=function(){
        const started=performance.now();
        try{return originalFrame.call(this);}finally{
          if(document.hidden)hiddenFrames++;if(!document.hasFocus())unfocusedFrames++;
          if(last)intervals.push(started-last);last=started;frameCpu.push(performance.now()-started);
          calls.push(world.renderer.info.render.calls);triangles.push(world.renderer.info.render.triangles);
          if(frameCpu.length>=sampleCount)complete();
        }
      };
      let timer:ReturnType<typeof setTimeout>|undefined;
      try{
        await Promise.race([finished,new Promise<never>((_,reject)=>timer=setTimeout(()=>reject(new Error('The live frame sampler timed out.')),60000))]);
        const summary=(values:number[])=>{
          const sorted=[...values].sort((a,b)=>a-b),sum=values.reduce((a,b)=>a+b,0);
          return {samples:values.length,min:sorted[0],median:sorted[Math.floor(sorted.length/2)],p95:sorted[Math.min(sorted.length-1,Math.ceil(sorted.length*.95)-1)],max:sorted.at(-1),mean:sum/values.length};
        };
        const gl=world.renderer.getContext(),debug=gl.getExtension('WEBGL_debug_renderer_info');
        return {frameCpuMs:summary(frameCpu),renderDispatchCpuMs:summary(renderCpu),frameIntervalMs:summary(intervals),
          observedFps:1000/summary(intervals).mean,calls:summary(calls),triangles:summary(triangles),
          hardware:{renderer:debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),vendor:debug?gl.getParameter(debug.UNMASKED_VENDOR_WEBGL):gl.getParameter(gl.VENDOR),hardwareConcurrency:navigator.hardwareConcurrency,userAgent:navigator.userAgent},
          drawingBuffer:{width:gl.drawingBufferWidth,height:gl.drawingBufferHeight,pixelRatio:world.renderer.getPixelRatio()},
          objects:{...world.renderer.info.memory},
          programs:world.renderer.info.programs?.length??0,
          delivery:{visibility:document.visibilityState,focused:document.hasFocus(),hiddenFrames,unfocusedFrames,shadowRefreshes},
          limits:'Live local frame intervals and main-thread CPU dispatch timing. No GPU timer query, physical office-laptop acceptance or before/after FPS gain is established.'};
      }finally{
        if(timer)clearTimeout(timer);measured.frame=originalFrame;measured.renderScene=originalRender;
      }
    },
    canopyColourPackingProbe:(includeImages=false)=>{
      const replacements=new Map<T.BufferGeometry,{packed:T.BufferAttribute;reference:T.BufferGeometry}>();
      const changedMeshes:{mesh:T.InstancedMesh;original:T.BufferGeometry}[]=[];
      world.scene.traverse(object=>{
        if(!(object instanceof T.InstancedMesh))return;
        const match=/^River gum stand (\d) (bark|foliage) (near|far)/.exec(object.name);
        if(!match)return;
        changedMeshes.push({mesh:object,original:object.geometry});
        if(replacements.has(object.geometry))return;
        const [,variant,family,distance]=match,source=probeWorld.treeKit.getObjectByName(`eucalypt_${variant}`)!;
        source.updateMatrixWorld(true);
        const mesh=source.getObjectByName(`eucalypt_${variant}_${family}`) as T.Mesh;
        const local=source.matrixWorld.clone().invert().multiply(mesh.matrixWorld);
        const referenceSource=distance==='near'?mesh.geometry:authoredDistantCanopyGeometry(probeWorld.treeKit,Number(variant),family as 'bark'|'foliage').applyMatrix4(local.clone().invert());
        const colours=soilStainedTreeGeometry(referenceSource,local,false);
        const reference=object.geometry.clone();reference.setAttribute('color',colours.getAttribute('color'));
        colours.dispose();
        if(distance==='far')referenceSource.dispose();
        replacements.set(object.geometry,{packed:object.geometry.getAttribute('color') as T.BufferAttribute,reference});
      });
      if(replacements.size!==12)throw new Error(`Expected 12 canopy colour buffers, found ${replacements.size}.`);
      let maxAttributeDifference=0;
      for(const {packed,reference} of replacements.values()){const old=reference.getAttribute('color');for(let i=0;i<packed.count;i++)for(let c=0;c<3;c++)maxAttributeDifference=Math.max(maxAttributeDifference,Math.abs(packed.getComponent(i,c)-old.getComponent(i,c)));}
      const gl=world.renderer.getContext(),pixelCount=gl.drawingBufferWidth*gl.drawingBufferHeight;
      const read=()=>{const p=new Uint8Array(pixelCount*4);gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,p);return p;};
      const sample=()=>{world.renderer.render(world.scene,world.camera);return{calls:world.renderer.info.render.calls,triangles:world.renderer.info.render.triangles};};
      const shadow=world.renderer.shadowMap,auto=shadow.autoUpdate,dirty=shadow.needsUpdate;
      try{
        shadow.autoUpdate=false;shadow.needsUpdate=false;
        for(const {mesh,original} of changedMeshes)mesh.geometry=replacements.get(original)!.reference;
        sample();const before=sample(),beforePixels=read(),beforeImage=includeImages?world.renderer.domElement.toDataURL('image/png'):undefined;
        for(const {mesh,original} of changedMeshes)mesh.geometry=original;
        sample();const after=sample(),afterPixels=read(),afterImage=includeImages?world.renderer.domElement.toDataURL('image/png'):undefined;
        let changedPixels=0,maxChannelDifference=0;
        for(let i=0;i<beforePixels.length;i+=4){let changed=false;for(let c=0;c<4;c++){const difference=Math.abs(beforePixels[i+c]-afterPixels[i+c]);maxChannelDifference=Math.max(maxChannelDifference,difference);changed ||= difference>0;}if(changed)changedPixels++;}
        return{before,after,parts:replacements.size,pixelCount,changedPixels,maxChannelDifference,maxAttributeDifference,...(includeImages?{beforeImage,afterImage}:{}),
          beforeBytes:[...replacements.values()].reduce((n,p)=>n+p.reference.getAttribute('color').array.byteLength,0),
          afterBytes:[...replacements.values()].reduce((n,p)=>n+p.packed.array.byteLength,0),
          limits:'Paired current-world frames with the exact Float32 soil colours and normalised Uint16 colours, shadows held unchanged. Buffer and pixel evidence, not FPS.'};
      }finally{
        for(const {mesh,original} of changedMeshes)mesh.geometry=original;
        for(const {reference} of replacements.values())reference.dispose();
        shadow.autoUpdate=auto;shadow.needsUpdate=dirty;world.renderer.render(world.scene,world.camera);
      }
    },
    navigationState:(target:{x:number;z:number})=>{
      if(!Number.isFinite(target.x+target.z))throw new Error('A finite ground target is required.');
      const rect=world.renderer.domElement.getBoundingClientRect();
      const projected=new T.Vector3(target.x,terrainHeight(target.x,target.z),target.z).project(world.camera);
      const navigation=world as unknown as {route:unknown[];paused:boolean};
      return {position:world.getPosition(),target:{x:rect.left+(projected.x+1)*rect.width/2,y:rect.top+(1-projected.y)*rect.height/2},
        onScreen:Math.abs(projected.x)<.95&&Math.abs(projected.y)<.95,paused:navigation.paused,remainingWaypoints:navigation.route.length};
    },
    sceneryCullingAudit:()=>auditSceneryCulling(world.scene,world.camera),
    surveyEquipmentState:()=>{
      const group=probeWorld.surveyEquipment?.group;
      if(!group?.visible)throw new Error('Observe a survey sight first.');
      const point=(name:string)=>{
        const object=group.getObjectByName(name);
        if(!object)throw new Error(`Missing survey part ${name}`);
        return object.getWorldPosition(new T.Vector3()).toArray();
      };
      const axis=point('survey-optical-axis'),shoe=group.getObjectByName('staff-foot')!;
      let minSoleGap=Infinity;
      for(let ix=0;ix<=16;ix++)for(let iz=0;iz<=8;iz++){
        const p=new T.Vector3(ix/16-.5,-.5,iz/8-.5).applyMatrix4(shoe.matrixWorld);
        minSoleGap=Math.min(minSoleGap,p.y-terrainHeight(p.x,p.z));
      }
      return {axis,axisAboveGround:axis[1]-terrainHeight(axis[0],axis[2]),staffZero:point('survey-staff-zero'),
        feet:[0,1,2].map(i=>point(`tripod-foot-${i}`)),minSoleGap,assistant:probeWorld.surveyAssistant?.diagnostics()};
    },
    surveyEquipmentRender:(part:'level'|'staff'|'crew')=>{
      const group=probeWorld.surveyEquipment?.group;
      const object=part==='crew'?probeWorld.surveyAssistant?.group:group?.getObjectByName(part==='level'?'survey-level':'survey-staff');
      if(!group?.visible||!object)throw new Error('Observe a survey sight first.');
      const saved=world.camera.clone(),target=object.getWorldPosition(new T.Vector3());
      target.y+=part==='level'?-.55:part==='crew'?.85:.15;
      const half=part==='level'?1.1:part==='crew'?1.45:.22,aspect=world.renderer.domElement.width/world.renderer.domElement.height;
      try{
        world.camera.clearViewOffset();world.camera.left=-half*aspect;world.camera.right=half*aspect;
        world.camera.top=half;world.camera.bottom=-half;
        const offset=part==='staff'?new T.Vector3(0,.6,2).applyAxisAngle(new T.Vector3(0,1,0),object.rotation.y):part==='crew'?new T.Vector3(1.8,1.6,3.6).applyAxisAngle(new T.Vector3(0,1,0),group.getObjectByName('survey-staff')!.rotation.y):new T.Vector3(20,26,24);
        world.camera.position.copy(target).add(offset);world.camera.lookAt(target);
        world.camera.updateProjectionMatrix();world.camera.updateMatrixWorld();
        world.renderer.render(world.scene,world.camera);
        return {image:world.renderer.domElement.toDataURL('image/png'),target:target.toArray(),part};
      }finally{world.camera.copy(saved);world.renderer.render(world.scene,world.camera);}
    },
    cabinetState:()=>({angle:probeWorld.station?.door.rotation.y,parts:probeWorld.station?.transmissionParts.map(p=>({name:p.mesh.name,visible:p.mesh.visible}))}),
    cabinetRenderProbe:()=>{
      const station=probeWorld.station;
      if(!station||Math.abs(station.door.rotation.y)>.01)throw new Error('Close the cabinet before comparing frames.');
      const saved=station.transmissionParts.map(p=>p.mesh.visible);
      const {shadowMap}=world.renderer,autoUpdate=shadowMap.autoUpdate,needsUpdate=shadowMap.needsUpdate;
      const gl=world.renderer.getContext(),pixelCount=gl.drawingBufferWidth*gl.drawingBufferHeight;
      const pixels=()=>{
        const buffer=new Uint8Array(pixelCount*4);
        gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,buffer);
        return buffer;
      };
      const sample=()=>{
        world.renderer.render(world.scene,world.camera);
        return {calls:world.renderer.info.render.calls,triangles:world.renderer.info.render.triangles};
      };
      try{
        shadowMap.autoUpdate=false;shadowMap.needsUpdate=false;
        for(const p of station.transmissionParts)p.mesh.visible=p.originallyVisible;
        sample();const before=sample(),beforePixels=pixels();
        for(const p of station.transmissionParts)p.mesh.visible=false;
        sample();const after=sample(),afterPixels=pixels();
        let changedPixels=0,maxChannelDifference=0;
        for(let i=0;i<beforePixels.length;i+=4){
          let changed=false;
          for(let channel=0;channel<4;channel++){
            const difference=Math.abs(beforePixels[i+channel]-afterPixels[i+channel]);
            maxChannelDifference=Math.max(maxChannelDifference,difference);changed ||= difference>0;
          }
          if(changed)changedPixels++;
        }
        return {before,after,interiorParts:station.transmissionParts.length,pixelCount,changedPixels,maxChannelDifference,
          limit:'Same camera and scene, shadows held unchanged. Draw workload only, not an FPS benchmark.'};
      }finally{
        station.transmissionParts.forEach((p,i)=>p.mesh.visible=saved[i]);
        shadowMap.autoUpdate=autoUpdate;shadowMap.needsUpdate=needsUpdate;
      }
    },
  }});
  const panel=document.createElement('div');panel.id='graphics-review-tools';
  panel.setAttribute('aria-label','Local graphics review');
  Object.assign(panel.style,{position:'fixed',bottom:'10px',left:'10px',display:'flex',gap:'5px',padding:'7px',background:'#fff8e9',zIndex:'90',border:'1px solid #62685b',flexWrap:'wrap',maxWidth:'calc(100% - 20px)'});
  // This source-owned harness is separate from visit actions and public controls.
  const dev=world as unknown as {player:T.Group;focus:T.Vector3;orthoHeight:number;route:unknown[];keys:Set<string>;resize():void;updateReveal():void};
  for(const [label,id] of [['Vehicle','vehicle'],['Station','shelter'],['Gauge','gauge'],['GCO reference','gco'],['Permanent mark','benchmark'],['Bedrock bolt','benchmark-2'],['Wading section','shallow-section'],['Gauging section','deep-section'],['Control','control'],['The Smoko Spot','fishing'],['Lost meter','lost-meter'],['Gum boot','flood-boot'],['Field diary','field-diary'],['Chart recorder','chart-recorder'],['Signpost','signpost'],['Old cableway','old-cableway']] as const){
    const button=document.createElement('button');button.textContent=label;
    button.onclick=()=>{
      const site=SITE[id];world.inspectGauge(false);dev.route=[];dev.keys.clear();
      dev.player.position.set(site.x,terrainHeight(site.x,site.z),site.z);
      dev.focus.copy(dev.player.position);dev.orthoHeight=18;dev.resize();dev.updateReveal();
    };
    panel.append(button);
  }
  const bend=document.createElement('button');bend.textContent='River bend';
  bend.onclick=()=>{world.inspectGauge(false);dev.route=[];dev.keys.clear();const x=westBank(-41)-2;dev.player.position.set(x,terrainHeight(x,-41),-41);dev.focus.copy(dev.player.position);dev.orthoHeight=28;dev.resize();dev.updateReveal();};
  panel.append(bend);
  const snag=document.createElement('button');snag.textContent='River snag';
  snag.onclick=()=>{world.inspectGauge(false);dev.route=[];dev.keys.clear();const site=redGumSnagSite(),x=site.bankX+2;dev.player.position.set(x,terrainHeight(x,site.z),site.z);dev.focus.copy(dev.player.position);dev.orthoHeight=11;dev.resize();dev.updateReveal();};
  panel.append(snag);
  const wrack=document.createElement('button');wrack.textContent='Flood debris';
  wrack.onclick=()=>{world.inspectGauge(false);dev.route=[];dev.keys.clear();const z=26,x=eastBank(z)+3;dev.player.position.set(x,terrainHeight(x,z),z);dev.focus.copy(dev.player.position);dev.orthoHeight=8;dev.resize();dev.updateReveal();};
  panel.append(wrack);
  for(const [label,x,z] of [['Snake bank',westBank(-15)-7,-15],['Drop bear tree',eastBank(42)+9.4,42]] as const){
    const button=document.createElement('button');button.textContent=label;
    button.onclick=()=>{world.inspectGauge(false);dev.route=[];dev.keys.clear();dev.player.position.set(x,terrainHeight(x,z),z);dev.focus.copy(dev.player.position);dev.orthoHeight=13;dev.resize();dev.updateReveal();};
    panel.append(button);
  }
  const snakeDetail=document.createElement('button');snakeDetail.textContent='Snake detail';
  snakeDetail.onclick=()=>{
    world.inspectGauge(false);dev.route=[];dev.keys.clear();
    const z=-15,x=westBank(z)-3;
    dev.player.position.set(x-4,terrainHeight(x-4,z),z);
    dev.focus.set(x,terrainHeight(x,z),z);dev.orthoHeight=5.5;dev.resize();dev.updateReveal();
  };panel.append(snakeDetail);
  const surfbee=document.createElement('button');surfbee.textContent='Surfbee';surfbee.title='Show or close the Surfbee detail view';surfbee.onclick=()=>world.reviewSurfbee();panel.append(surfbee);
  const flowTracker=document.createElement('button');flowTracker.textContent='FlowTracker';flowTracker.title='Preview or close the visual tagline and stationary measurement sequence';flowTracker.onclick=()=>world.reviewFlowTracker();panel.append(flowTracker);
  const gco=document.createElement('button');gco.textContent='GCO hardware';gco.onclick=reviewOrifice;panel.append(gco);
  const riverLine=document.createElement('button');riverLine.textContent='River line';riverLine.onclick=()=>{
    world.inspectGauge(false);dev.route=[];dev.keys.clear();const {bankPit}=ORIFICE_INSTALLATION;
    dev.player.position.set(bankPit.x,terrainHeight(bankPit.x,bankPit.z),bankPit.z);dev.focus.copy(dev.player.position);dev.orthoHeight=7;dev.resize();dev.updateReveal();
  };panel.append(riverLine);
  for(const [label,walking,side] of [['Human front',false,false],['Human side',false,true],['Human walk',true,false],['Human walk side',true,true]] as const){
    const button=document.createElement('button');button.textContent=label;button.onclick=()=>walking?world.reviewHumanLocomotion(side):world.reviewHuman(false,side);panel.append(button);
  }
  for(const [label,time,mode] of [['Gait contact',1.2,'straight'],['Gait swing',1.38,'straight'],['Gait turn',1.6,'turn-stop'],['Gait stopped',4.2,'turn-stop']] as const){
    const button=document.createElement('button');button.textContent=label;
    button.onclick=()=>world.reviewHumanLocomotion(true,time,mode);panel.append(button);
  }
  for(const [label,side] of [['Human face',false],['Hat profile',true]] as const){
    const button=document.createElement('button');button.textContent=label;button.onclick=()=>world.reviewHuman(false,side,true);panel.append(button);
  }
  for(const [label,weight] of [['Eyes open',0],['Eyes half closed',.5],['Eyes closed',1]] as const){
    const button=document.createElement('button');button.textContent=label;
    button.onclick=()=>world.reviewHuman(false,false,true,weight);panel.append(button);
  }
  const groundResult=document.createElement('section');groundResult.id='ground-variation-result';
  groundResult.setAttribute('aria-label','Ground comparison result');groundResult.hidden=true;
  Object.assign(groundResult.style,{position:'fixed',right:'12px',top:'72px',width:'min(440px, calc(100vw - 24px))',maxHeight:'52vh',overflow:'auto',padding:'10px',background:'#fff8e9',color:'#182f28',zIndex:'96'});
  const closeGroundResult=document.createElement('button');closeGroundResult.textContent='Close ground result';closeGroundResult.onclick=()=>{groundResult.hidden=true;};
  const groundOutput=document.createElement('pre');groundOutput.id='ground-variation-output';Object.assign(groundOutput.style,{whiteSpace:'pre-wrap',fontSize:'11px',lineHeight:'1.35'});
  groundResult.append(closeGroundResult,groundOutput);document.body.append(groundResult);
  const groundButtons:HTMLButtonElement[]=[];
  for(const [label,candidate] of [['Ground original',false],['Ground varied',true]] as const){
    const button=document.createElement('button');button.textContent=label;button.onclick=()=>{
      try{groundVariationReview.groundVariationSet(candidate);for(const item of groundButtons)item.setAttribute('aria-pressed',String(item===button));groundResult.hidden=true;}
      catch(error){groundOutput.textContent=String(error);groundResult.hidden=false;}
    };groundButtons.push(button);panel.append(button);
  }
  for(const [label,variant] of [['Litter original','original'],['Litter aligned','aligned']] as const){
    const button=document.createElement('button');button.textContent=label;
    button.onclick=()=>setBankMicrodetailVariant(world.scene,variant);panel.append(button);
  }
  const groundTiming=document.createElement('button');groundTiming.textContent='Ground timing';
  for(const [label,variant] of [['Grass original','original'],['Grass curved','curved']] as const){
    const button=document.createElement('button');button.textContent=label;
    button.onclick=()=>setDryGrassVariant(world.scene,variant);panel.append(button);
  }
  groundTiming.onclick=async()=>{
    for(const button of [...groundButtons,groundTiming])button.disabled=true;
    groundResult.hidden=false;groundOutput.textContent='Comparing four 30-render legs at the current camera. Please leave the view unchanged.';
    try{groundOutput.textContent=JSON.stringify(await groundVariationReview.groundVariationProbe(30,false),null,2);}
    catch(error){groundOutput.textContent=String(error);}
    finally{for(const button of [...groundButtons,groundTiming])button.disabled=false;}
  };panel.append(groundTiming);
  const grassComparison=document.createElement('button');grassComparison.textContent='Grass comparison';
  grassComparison.onclick=async()=>{
    const buttons=[...panel.querySelectorAll('button')],disabled=buttons.map(button=>button.disabled);
    buttons.forEach(button=>{button.disabled=true;});groundResult.hidden=false;
    groundOutput.textContent='Comparing grass in one frozen scene. Please leave the view unchanged.';
    try{groundOutput.textContent=JSON.stringify(await grassComparisonProbe(world),null,2);}
    catch(error){groundOutput.textContent=String(error);}
    finally{buttons.forEach((button,index)=>{button.disabled=disabled[index];});}
  };panel.append(grassComparison);
  for(const [label,enabled] of [['Sky original',false],['Sky directional',true]] as const){
    const button=document.createElement('button');button.textContent=label;
    button.onclick=()=>{
      groundResult.hidden=false;
      try{groundOutput.textContent=JSON.stringify(setRiverLightingReview(world.scene,enabled),null,2);}
      catch(error){groundOutput.textContent=String(error);}
    };panel.append(button);
  }
  const toggle=document.createElement('button');toggle.textContent='Hide review tools';
  Object.assign(toggle.style,{position:'fixed',bottom:'6px',right:'8px',zIndex:'91',fontSize:'11px',padding:'4px 8px'});
  toggle.onclick=()=>{const hidden=panel.style.display==='none';panel.style.display=hidden?'flex':'none';toggle.textContent=hidden?'Hide review tools':'Review tools';};
  document.body.append(panel,toggle);
}


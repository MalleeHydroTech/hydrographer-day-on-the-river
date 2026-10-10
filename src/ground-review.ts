/** DEV-only weight comparison. Loaded solely through graphics-review.ts. */
import * as T from 'three';
import type { RiverWorld } from './world3d';
import { groundBlendAt, groundBlendAtBaseline } from './ground-surfaces';
import { centre, halfWidth, terrainHeight, trackDistance } from './site';
import { fieldSurveyTargets } from './survey-contacts';

type Budget={name:string;vertices:number;indices:number;mainCount:number;shadowCount:number};
type DrawAudit={rows:{name:string;pass:string;calls:number;triangles:number}[];renderer:{calls:number;triangles:number}};
type ReviewHelpers={fixedCamera:()=>T.OrthographicCamera;refreshSelection:(camera:T.Camera)=>void;budgets:()=>Budget[];drawAudit:()=>DrawAudit};
const treeFingerprint='322b5fee6fd14f53c4c40f41b69988d366b1d6df3610064b886eed3f7d56a5aa';
const layerNames=['rdLitter','rdGravel','rdSilt','rdRock','rdTrack','rdFloodplain'];
const summary=(values:number[])=>{const sorted=[...values].sort((a,b)=>a-b);return {samples:values.length,min:sorted[0]??null,median:sorted[Math.floor(sorted.length/2)]??null,p95:sorted[Math.min(sorted.length-1,Math.ceil(sorted.length*.95)-1)]??null,max:sorted.at(-1)??null,mean:values.length?values.reduce((a,b)=>a+b,0)/values.length:null};};
const hash=async(bytes:ArrayBufferView|Uint8Array)=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength).slice()))].map(value=>value.toString(16).padStart(2,'0')).join('');
const jsonHash=(value:unknown)=>hash(new TextEncoder().encode(JSON.stringify(value)));
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);

export function createGroundReview(world:RiverWorld,helpers:ReviewHelpers){
  const measured=world as unknown as {elapsed:number;stage:number;renderingSuspended:boolean;lastShadowRefresh:number;trees:{x:number;z:number;radius:number}[];renderScene(force:boolean):void;shadowCache?:{peek():{enabled:boolean}}};
  let active=false;
  const tiles=()=>{
    const root=world.scene.getObjectByName('Walkable landscape'),found:T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>[]=[];
    if(!root)throw new Error('The actual walkable landscape is missing.');
    root.traverse(object=>{if(object instanceof T.Mesh){if(!(object.material instanceof T.MeshStandardMaterial))throw new Error('Ground tiles must retain their shared standard material.');found.push(object as T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>);}});
    return found.sort((a,b)=>a.name.localeCompare(b.name));
  };
  const groundLitterState=()=>{const found=tiles();return {tiles:found.length,layersReady:found.every(tile=>tile.material.userData.groundLayers==='ready'),cacheEnabled:measured.shadowCache?.peek().enabled??false};};
  const groundLitterProbe=async(includeImages=false,sampleCount=0,includeBuildCost=false)=>{
    if(active)throw new Error('A ground weight comparison is already active.');
    if(sampleCount!==0&&sampleCount!==60)throw new Error('Use a visual comparison or four 60-render ABBA legs.');
    const found=tiles(),materials=[...new Set(found.map(tile=>tile.material))];
    if(materials.length!==1||!groundLitterState().layersReady)throw new Error('The six authored ground layers must be ready on one shared material.');
    if(measured.shadowCache?.peek().enabled)throw new Error('The rejected static-shadow prototype must stay disabled.');
    const material=materials[0],shadow=world.renderer.shadowMap,gl=world.renderer.getContext() as WebGL2RenderingContext;
    const cameraSaved=world.camera.clone(),fixed=helpers.fixedCamera(),width=gl.drawingBufferWidth,height=gl.drawingBufferHeight;
    const saved={suspended:measured.renderingSuspended,elapsed:measured.elapsed,stage:measured.stage,auto:shadow.autoUpdate,dirty:shadow.needsUpdate,last:measured.lastShadowRefresh,
      exposure:world.renderer.toneMappingExposure,compile:material.onBeforeCompile,key:material.customProgramCacheKey,discovery:material.userData.rdUniforms};
    const records=found.map(mesh=>{const attribute=mesh.geometry.getAttribute('rdGroundBlend'),position=mesh.geometry.getAttribute('position');
      if(!(attribute instanceof T.BufferAttribute)||!(attribute.array instanceof Float32Array)||attribute.itemSize!==4||attribute.count!==position.count)throw new Error('Ground weights must be existing Float32 vec4 attributes.');
      return {mesh,attribute,position,trailDistances:new Float64Array(position.count),candidate:attribute.array.slice(),baseline:new Float32Array(attribute.array.length),material:mesh.material};});
    const properties=world.renderer.properties.get(material) as {uniforms?:Record<string,{value:unknown}>};
    const mapState=()=>({map:material.map?.uuid,bump:material.bumpMap?.uuid,normal:material.normalMap?.uuid,roughness:material.roughnessMap?.uuid,
      layers:layerNames.map(name=>{const texture=properties.uniforms?.[name]?.value as T.Texture|undefined,image=texture?.image as {width?:number;height?:number}|undefined;return {name,uuid:texture?.uuid,version:texture?.version,width:image?.width,height:image?.height};})});
    const maps=mapState(),resources=()=>({...world.renderer.info.memory,programs:world.renderer.info.programs?.length??0});
    const camera=()=>({position:world.camera.position.toArray(),quaternion:world.camera.quaternion.toArray(),projection:world.camera.projectionMatrix.toArray(),matrixWorld:world.camera.matrixWorld.toArray()});
    const geometry=async()=>Promise.all(records.map(async({mesh})=>({name:mesh.name,geometry:mesh.geometry.uuid,drawRange:mesh.geometry.drawRange,groups:mesh.geometry.groups,
      index:mesh.geometry.index?await hash(mesh.geometry.index.array):null,attributes:await Promise.all(Object.entries(mesh.geometry.attributes).filter(([name])=>name!=='rdGroundBlend').map(async([name,attribute])=>({name,count:attribute.count,itemSize:attribute.itemSize,hash:await hash(attribute.array)})))})));
    const weightHash=(variant:'baseline'|'candidate')=>Promise.all(records.map(async record=>({name:record.mesh.name,sha256:await hash(record[variant])})));
    const apply=(candidate:boolean)=>{for(const record of records){record.attribute.array.set(candidate?record.candidate:record.baseline);record.attribute.needsUpdate=true;}};
    const render=()=>{world.renderer.render(world.scene,world.camera);return {calls:world.renderer.info.render.calls,triangles:world.renderer.info.render.triangles};};
    const pixels=()=>{const out=new Uint8Array(width*height*4);gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,out);return out;};
    const difference=(a:Uint8Array,b:Uint8Array)=>{let changedPixels=0,maxChannelDifference=0;for(let i=0;i<a.length;i+=4){let changed=false;for(let c=0;c<4;c++){const delta=Math.abs(a[i+c]-b[i+c]);changed ||=delta>0;maxChannelDifference=Math.max(maxChannelDifference,delta);}if(changed)changedPixels++;}return {changedPixels,maxChannelDifference,pixelCount:width*height};};
    const capture=(candidate:boolean)=>{apply(candidate);render();const work=render();return {...work,pixels:pixels(),image:includeImages?world.renderer.domElement.toDataURL('image/png'):undefined};};
    const shader=()=>{const programs=(world.renderer.info.programs??[]) as unknown as {program:WebGLProgram}[];return {allLinked:programs.every(program=>gl.getProgramParameter(program.program,gl.LINK_STATUS)),glError:gl.getError()};};
    const nextFrame=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
    const result:Record<string,any>={format:'ground-weight-review-v1',sampleCount,drawingBuffer:{width,height,pixelRatio:world.renderer.getPixelRatio()}};
    let beforeGeometry:unknown,mask:T.ShaderMaterial|undefined;
    active=true;
    try{
      world.setRenderingSuspended(true);world.camera.copy(fixed);helpers.refreshSelection(world.camera);measured.renderScene(true);shadow.autoUpdate=false;shadow.needsUpdate=false;
      beforeGeometry=await geometry();const budgets=helpers.budgets(),contacts=fieldSurveyTargets(456,992,80);
      let vertices=0,changedLitter=0,litterReductions=0,protectedLitterChanges=0,protectedMismatches=0,actualCandidateMismatches=0,wetEdgeNonzero=0,heightMismatches=0,invalidWeights=0,maxLitterChange=0;
      for(const record of records)for(let index=0;index<record.position.count;index++){
        const x=record.position.getX(index),z=record.position.getZ(index),distance=trackDistance(x,z),baseline=groundBlendAtBaseline(x,z,distance),candidate=groundBlendAt(x,z,distance),offset=index*4;
        record.trailDistances[index]=distance;vertices++;if(record.position.getY(index)!==Math.fround(terrainHeight(x,z)))heightMismatches++;
        for(let channel=0;channel<4;channel++){
          const old=Math.fround(baseline[channel]),current=record.candidate[offset+channel];record.baseline[offset+channel]=old;
          if(current!==Math.fround(candidate[channel]))actualCandidateMismatches++;
          if(!Number.isFinite(current)||current<0||current>1)invalidWeights++;
          if(channel!==1&&current!==old)protectedMismatches++;
        }
        const delta=record.candidate[offset+1]-record.baseline[offset+1];if(delta!==0)changedLitter++;if(delta<0)litterReductions++;if((baseline[2]===1||baseline[3]===1)&&delta!==0)protectedLitterChanges++;maxLitterChange=Math.max(maxLitterChange,Math.abs(delta));
        if(Math.abs(x-centre(z))-halfWidth(z)<=1.1&&record.candidate[offset+1]!==0)wetEdgeNonzero++;
      }
      const actualTreeHash=await jsonHash(measured.trees);
      result.foundation={tiles:records.length,vertices,changedLitter,litterReductions,protectedLitterChanges,maxLitterChange,protectedMismatches,actualCandidateMismatches,wetEdgeNonzero,heightMismatches,invalidWeights,
        baselineWeights:await weightHash('baseline'),candidateWeights:await weightHash('candidate'),geometry:beforeGeometry,
        treeCount:measured.trees.length,treeHash:actualTreeHash,expectedTreeHash:treeFingerprint,surveyContacts:contacts,
        limits:'The saved actual candidate buffers are checked against current source, then only their contents are swapped. Bank, track and rock channels remain exact; the existing shader layer order and every terrain height/other attribute stay unchanged. The survey contacts are a labelled 456/992/80 mm fictional fixture.'};
      if(!changedLitter||litterReductions||protectedLitterChanges||protectedMismatches||actualCandidateMismatches||wetEdgeNonzero||heightMismatches||invalidWeights||measured.trees.length!==691||actualTreeHash!==treeFingerprint||!same(contacts.map(contact=>contact.contactMm),[3000,2500,992,376]))throw new Error('Ground source, protected weights, geometry or canonical tree/contact gate failed.');
      const localSamples:{kind:string;x:number;z:number;nearestTree:number;screen:number[];baseline:number[];candidate:number[]}[]=[];
      const sample=(kind:string,x:number,z:number)=>{
        const projected=new T.Vector3(x,terrainHeight(x,z),z).project(world.camera);if(Math.abs(projected.x)>.95||Math.abs(projected.y)>.95||Math.abs(projected.z)>1)return;
        const bankDistance=Math.abs(x-centre(z))-halfWidth(z),distance=trackDistance(x,z);if(bankDistance<4.2||distance<2)return;
        const nearestTree=Math.min(...measured.trees.map(tree=>Math.hypot(x-tree.x,z-tree.z)));
        if(kind==='open-gap'&&nearestTree<7)return;
        const baseline=[...groundBlendAtBaseline(x,z,distance)],candidate=[...groundBlendAt(x,z,distance)];
        localSamples.push({kind,x,z,nearestTree,screen:[projected.x,projected.y],baseline,candidate});
      };
      for(const tree of measured.trees)sample('near-actual-gum',tree.x+tree.radius*.8,tree.z+tree.radius*.25);
      for(let z=-126;z<=126;z+=3)for(let x=-126;x<=126;x+=3)sample('open-gap',x,z);
      result.coverage={nearGums:localSamples.filter(point=>point.kind==='near-actual-gum').sort((a,b)=>b.candidate[1]-a.candidate[1]).slice(0,12),openGaps:localSamples.filter(point=>point.kind==='open-gap').sort((a,b)=>a.candidate[1]-b.candidate[1]).slice(0,12),
        limits:'Projected dry-bank samples use the actual tree centres. Open-gap samples are at least 7 m from any centre. They locate rendered evidence; they do not claim uniform litter under every crown or an ecological calibration.'};
      const baseline=capture(false),baselineRepeat=capture(false),candidate=capture(true),candidateRepeat=capture(true);
      const strip=({pixels:ignored,...rest}:ReturnType<typeof capture>)=>rest;
      apply(false);render();const baselineAudit=helpers.drawAudit();apply(true);render();const candidateAudit=helpers.drawAudit();
      result.visual={baseline:strip(baseline),candidate:strip(candidate),difference:difference(baseline.pixels,candidate.pixels),baselineRepeat:difference(baseline.pixels,baselineRepeat.pixels),candidateRepeat:difference(candidate.pixels,candidateRepeat.pixels),baselineAudit,candidateAudit};
      // A temporary unlit red channel exposes the actual vertex litter weight.
      // It is a labelled mask, not another ground shader or production effect.
      mask=new T.ShaderMaterial({vertexShader:'attribute vec4 rdGroundBlend; varying float litter; void main(){litter=rdGroundBlend.y; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',fragmentShader:'varying float litter; void main(){gl_FragColor=vec4(litter,0.0,0.0,1.0);}',toneMapped:false});
      for(const record of records)(record.mesh as T.Mesh).material=mask;
      const maskBaseline=capture(false),maskCandidate=capture(true);
      result.mask={meaning:'DEV-only unlit red = actual interpolated rdGroundBlend.y. Other scene objects retain their original materials and can occlude ground.',baseline:strip(maskBaseline),candidate:strip(maskCandidate),difference:difference(maskBaseline.pixels,maskCandidate.pixels)};
      for(const record of records)record.mesh.material=record.material;mask.dispose();mask=undefined;apply(true);render();
      result.state={camera:camera(),elapsed:measured.elapsed,stage:measured.stage,exposure:world.renderer.toneMappingExposure,budgets,maps,cacheEnabled:measured.shadowCache?.peek().enabled??false};
      result.shaderAfter=shader();
      result.visualGate={naturalChange:result.visual.difference.changedPixels>0,maskChange:result.mask.difference.changedPixels>0,baselineRepeatExact:result.visual.baselineRepeat.changedPixels===0,candidateRepeatExact:result.visual.candidateRepeat.changedPixels===0,
        sameDraws:baseline.calls===candidate.calls&&baseline.triangles===candidate.triangles,noShadowDraws:[baselineAudit,candidateAudit].every(audit=>audit.rows.filter(row=>row.pass==='shadow').every(row=>row.calls===0)),mapsUnchanged:same(mapState(),maps),allLayerMapsPresent:maps.layers.every(layer=>!!layer.uuid&&!!layer.width&&!!layer.height),shaderLinked:result.shaderAfter.allLinked,glClean:result.shaderAfter.glError===gl.NO_ERROR};
      if(Object.values(result.visualGate).some(pass=>pass!==true))throw new Error('Natural colour/mask, repeat image or fixed-work gate failed. Timing was not run.');
      if(includeBuildCost){
        const compute=(candidate:boolean)=>{const blend=candidate?groundBlendAt:groundBlendAtBaseline,start=performance.now();let checksum=0,count=0;
          for(const record of records)for(let index=0;index<record.position.count;index++){const weights=blend(record.position.getX(index),record.position.getZ(index),record.trailDistances[index]);checksum+=weights[0]+weights[1]*3+weights[2]*5+weights[3]*7;count++;}
          return {candidate,vertices:count,elapsedMs:performance.now()-start,checksum};};
        const warmup=[compute(false),compute(true)],legs=[false,true,true,false].map((candidate,index)=>({label:['A1','B1','B2','A2'][index],...compute(candidate)}));
        const a=(legs[0].elapsedMs+legs[3].elapsedMs)/2,b=(legs[1].elapsedMs+legs[2].elapsedMs)/2;
        result.weightBuildCost={warmup,legs,baselineMeanMs:a,candidateMeanMs:b,deltaMs:b-a,baselineDriftMs:Math.abs(legs[3].elapsedMs-legs[0].elapsedMs),checksumsStable:legs.every(leg=>leg.checksum===warmup[leg.candidate?1:0].checksum&&leg.vertices===vertices),
          limits:'Four actual-all-vertex ABBA passes after one warm pass per function, with precomputed trail distances. Wall CPU time includes position reads, the weight function and a checksum. No GPU uploads or matrices occur inside the measured passes. This is weight computation only; field construction, textures, other mesh work and total world startup are not timed.'};
      }
      if(sampleCount){
        type TimerExtension={TIME_ELAPSED_EXT:number;GPU_DISJOINT_EXT:number};
        const extension=gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExtension|null,debug=gl.getExtension('WEBGL_debug_renderer_info');
        result.hardware={renderer:debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),vendor:debug?gl.getParameter(debug.UNMASKED_VENDOR_WEBGL):gl.getParameter(gl.VENDOR),userAgent:navigator.userAgent};
        result.defaultTimerExtension={name:'EXT_disjoint_timer_query_webgl2',available:!!extension,specialBrowserFlags:false};
        for(const enabled of [false,true]){apply(enabled);for(let i=0;i<45;i++){await nextFrame();render();}}
        const warmedResources=resources(),legs=[];
        for(const [index,enabled] of [false,true,true,false].entries()){
          apply(enabled);for(let i=0;i<15;i++){await nextFrame();render();}
          const gpu:number[]=[],dispatch:number[]=[],completion:number[]=[],calls:number[]=[],triangles:number[]=[],pending:{query:WebGLQuery;index:number}[]=[],invalid:{index:number;reason:string}[]=[];
          const poll=()=>{if(extension&&gl.getParameter(extension.GPU_DISJOINT_EXT)){for(const item of pending){invalid.push({index:item.index,reason:'GPU disjoint'});gl.deleteQuery(item.query);}pending.length=0;return;}
            for(let cursor=pending.length-1;cursor>=0;cursor--){const item=pending[cursor];if(!gl.getQueryParameter(item.query,gl.QUERY_RESULT_AVAILABLE))continue;const nanos=Number(gl.getQueryParameter(item.query,gl.QUERY_RESULT));if(nanos>0&&Number.isFinite(nanos))gpu.push(nanos/1e6);else invalid.push({index:item.index,reason:'Invalid GPU duration'});gl.deleteQuery(item.query);pending.splice(cursor,1);}};
          try{
            if(!extension)gl.finish();
            for(let frame=0;frame<sampleCount;frame++){
              await nextFrame();poll();const query=extension&&pending.length<16?gl.createQuery():null;
              if(extension&&!query)invalid.push({index:frame,reason:'Query backlog or allocation failure'});if(query)gl.beginQuery(extension!.TIME_ELAPSED_EXT,query);
              const start=performance.now();let work;
              try{work=render();}finally{dispatch.push(performance.now()-start);if(query){gl.endQuery(extension!.TIME_ELAPSED_EXT);pending.push({query,index:frame});}}
              if(!extension){gl.finish();completion.push(performance.now()-start);}calls.push(work!.calls);triangles.push(work!.triangles);
            }
            const deadline=performance.now()+5000;while(pending.length&&performance.now()<deadline){await nextFrame();poll();}for(const item of pending)invalid.push({index:item.index,reason:'GPU query deadline'});
          }finally{for(const item of pending)gl.deleteQuery(item.query);}
          legs.push({label:['A1','B1','B2','A2'][index],candidate:enabled,gpuMainRenderMs:summary(gpu),renderDispatchCpuMs:summary(dispatch),renderCompletionMs:summary(completion),calls:summary(calls),triangles:summary(triangles),invalidQueries:invalid,
            raw:{gpuMainRenderMs:gpu,renderDispatchCpuMs:dispatch,renderCompletionMs:completion},resources:resources(),budgets:helpers.budgets(),camera:camera(),elapsed:measured.elapsed});
        }
        const metric=extension?'gpuMainRenderMs':'renderCompletionMs',valid=legs.every(leg=>leg[metric].samples===sampleCount&&leg.invalidQueries.length===0),values=legs.map(leg=>leg[metric].median??NaN),a=(values[0]+values[3])/2,b=(values[1]+values[2])/2,threshold=Math.min(.3,a*.05),drift=Math.abs(values[3]-values[0]),deltas=[values[1]-values[0],values[2]-values[3]];
        const workloadStable=legs.every(leg=>leg.calls.min===baseline.calls&&leg.calls.max===baseline.calls&&leg.triangles.min===baseline.triangles&&leg.triangles.max===baseline.triangles&&same(leg.budgets,budgets)&&same(leg.resources,warmedResources));
        const gate=!valid||!workloadStable||drift>threshold?'inconclusive':deltas.every(delta=>delta>threshold)?'fail':b-a>threshold?'inconclusive':'pass';
        result.timing={legs,metric,validQueries:valid,workloadStable,warmedResources,baselineMedianMs:a,candidateMedianMs:b,deltaMs:b-a,deltaPercent:(b-a)/a*100,thresholdMs:threshold,baselineDriftMs:drift,legDeltaMs:deltas,gate,
          definition:'Four ABBA legs, 60 actual whole-main renders each. Only vertex weights differ; shadows and simulation are held. Fail only if both B1-A1 and B2-A2 exceed min(0.3 ms, 5% baseline), while A1/A2 drift stays within that bound. Invalid queries, workload mismatch or drift is inconclusive.',
          limits:extension?'GPU queries surround the actual main renderer. This is whole-scene render cost, not isolated material instructions or gameplay FPS.':'Default Edge has no timer extension. gl.finish before each leg and after each measured render gives CPU + GPU completion latency, not absolute GPU time or gameplay FPS.'};
      }
      result.invariants={geometryUnchanged:same(beforeGeometry,await geometry()),budgetsStable:same(budgets,helpers.budgets()),mapsUnchanged:same(maps,mapState()),elapsedFrozen:measured.elapsed===saved.elapsed,stageUnchanged:measured.stage===saved.stage,
        cameraFixed:world.camera.matrixWorld.equals(fixed.matrixWorld)&&world.camera.projectionMatrix.equals(fixed.projectionMatrix),cacheDisabled:!(measured.shadowCache?.peek().enabled??false),shadowsHeld:!shadow.autoUpdate&&!shadow.needsUpdate,shaderLinked:shader().allLinked};
    }catch(error){result.error=error instanceof Error?error.message:String(error);}
    finally{
      for(const record of records){record.mesh.material=record.material;record.attribute.array.set(record.candidate);record.attribute.needsUpdate=true;}mask?.dispose();
      world.camera.copy(cameraSaved);helpers.refreshSelection(world.camera);world.renderer.toneMappingExposure=saved.exposure;shadow.autoUpdate=false;shadow.needsUpdate=false;render();
      const geometryRestored=beforeGeometry?same(beforeGeometry,await geometry()):true;
      world.setRenderingSuspended(saved.suspended);shadow.autoUpdate=saved.auto;shadow.needsUpdate=saved.dirty;measured.lastShadowRefresh=saved.last;active=false;
      result.restoration={weights:records.every(record=>record.attribute.array.every((value,index)=>value===record.candidate[index])),attributes:records.every(record=>record.mesh.geometry.getAttribute('rdGroundBlend')===record.attribute),materials:records.every(record=>record.mesh.material===record.material),geometry:geometryRestored,
        maps:same(maps,mapState()),materialHooks:material.onBeforeCompile===saved.compile&&material.customProgramCacheKey===saved.key,discoveryPointer:material.userData.rdUniforms===saved.discovery,
        camera:world.camera.position.equals(cameraSaved.position)&&world.camera.quaternion.equals(cameraSaved.quaternion)&&world.camera.projectionMatrix.equals(cameraSaved.projectionMatrix),suspension:measured.renderingSuspended===saved.suspended,elapsed:measured.elapsed===saved.elapsed,stage:measured.stage===saved.stage,exposure:world.renderer.toneMappingExposure===saved.exposure,
        shadowFlags:shadow.autoUpdate===saved.auto&&shadow.needsUpdate===saved.dirty&&measured.lastShadowRefresh===saved.last};
      result.restoreLimits='Existing weight buffers are uploaded for each variant and restored byte-for-byte. Their upload version counters therefore advance intentionally. No geometry, maps, scoring, survey or visit inputs are changed.';
    }
    return result;
  };
  return {groundLitterState,groundLitterProbe};
}

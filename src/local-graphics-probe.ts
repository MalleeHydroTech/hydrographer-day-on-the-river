import * as T from 'three';
import {watchGraphicsHealth,type GraphicsFailure} from './graphics-health';

/** Isolated, opt-in local diagnostic. Does not load game assets or create a visit. */
export async function runLocalGraphicsProbe(canvas:HTMLCanvasElement,loading:HTMLElement){
  const heading=document.createElement('h1');heading.textContent='Checking phone graphics';
  const status=document.createElement('p');loading.replaceChildren(heading,status);loading.hidden=false;
  document.querySelector<HTMLElement>('#interface')!.hidden=true;
  let renderer:T.WebGLRenderer|undefined,cleanup:(()=>void)|undefined;
  let failure:GraphicsFailure|undefined;
  const results:Record<string,unknown>[]=[];
  const save=async(step:string,data:Record<string,unknown>)=>{
    const response=await fetch('/api/graphics-diagnostic',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:'graphics-probe',step,browser:navigator.userAgent,...data})});
    if(!response.ok)throw Error('Could not save local test results.');
  };
  try {
    renderer=new T.WebGLRenderer({canvas,antialias:false,alpha:false,preserveDrawingBuffer:false});renderer.setPixelRatio(1);renderer.setSize(320,320,false);
    const gl=renderer.getContext(),debug=gl.getExtension('WEBGL_debug_renderer_info');
    await save('context',{context:gl.getContextAttributes(),renderer:gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL??gl.RENDERER),vendor:gl.getParameter(debug?.UNMASKED_VENDOR_WEBGL??gl.VENDOR),parallelCompile:!!gl.getExtension('KHR_parallel_shader_compile')});
    cleanup=watchGraphicsHealth(canvas,renderer,value=>{failure=value;});
    const scene=new T.Scene();scene.background=new T.Color('#224238');
    const camera=new T.PerspectiveCamera(45,1,.1,20);camera.position.set(3,2,4);camera.lookAt(0,0,0);
    scene.add(new T.HemisphereLight(0xffffff,0x665544,2));const sun=new T.DirectionalLight(0xffffff,3);sun.position.set(2,4,3);scene.add(sun);
    const geometry=new T.BoxGeometry(1,1,1),floor=new T.Mesh(new T.PlaneGeometry(8,8),new T.MeshStandardMaterial({color:'#9a8465'}));floor.rotation.x=-Math.PI/2;floor.position.y=-.7;floor.receiveShadow=true;
    const materials=[new T.MeshBasicMaterial({color:'#d2bd63'}),new T.MeshStandardMaterial({color:'#d2bd63',roughness:.65}),new T.MeshStandardMaterial({color:'#d2bd63',roughness:.65})];
    const box=new T.Mesh(geometry,materials[0]);box.rotation.y=.3;scene.add(box);
    const stages=['unlit box','lit material','shadowed material','instanced material','textured material'];
    for(const step of stages){
      status.textContent=step;
      if(step==='lit material')box.material=materials[1];
      if(step==='shadowed material'){renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFShadowMap;sun.castShadow=true;sun.shadow.mapSize.set(512,512);box.castShadow=true;scene.add(floor);}
      if(step==='instanced material'){
        const mesh=new T.InstancedMesh(geometry,materials[2],2);mesh.setMatrixAt(0,new T.Matrix4().makeTranslation(-.65,0,0));mesh.setMatrixAt(1,new T.Matrix4().makeTranslation(.65,0,0));mesh.castShadow=true;scene.remove(box);scene.add(mesh);
      }
      if(step==='textured material'){
        const texture=new T.DataTexture(new Uint8Array([230,185,90,255,95,115,75,255,95,115,75,255,230,185,90,255]),2,2);texture.needsUpdate=true;materials[2].map=texture;materials[2].needsUpdate=true;
      }
      renderer.render(scene,camera);
      const pixel=new Uint8Array(4);gl.readPixels(160,160,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
      await new Promise(resolve=>setTimeout(resolve,250));
      const shader=failure?.shader;
      const result={step,lost:gl.isContextLost(),pixel:[...pixel],failure:failure?.code,shader:shader?{program:shader.program,vertex:shader.vertex,fragment:shader.fragment,contextLost:shader.contextLost,vertexCompiled:shader.vertexCompiled,fragmentCompiled:shader.fragmentCompiled,linked:shader.linked}:null};
      results.push(result);await save(step,result);
      if(failure||result.lost)throw Error(`Stopped at ${step}. Diagnostic saved on your computer.`);
    }
    await save('complete',{results});heading.textContent='Graphics test complete';status.textContent='All five checks passed. Results saved on your computer.';
  }catch(error){heading.textContent='Graphics test stopped';status.textContent=error instanceof Error?error.message:String(error);}
  finally{cleanup?.();renderer?.dispose();}
}

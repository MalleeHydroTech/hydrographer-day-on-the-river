import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {createSurveyEquipment} from './survey-equipment';
import type {LevelSetup} from './survey-levelling';

export interface SurveySetupViewOptions {
  setup:LevelSetup;
  onTurn:(screw:0|1|2,step:number)=>void;
}
/** Demand-rendered close view of the same level used in the river scene.
 * No animation loop, model download, shadows or continuously running context. */
export function createSurveySetupView(host:HTMLElement,options:SurveySetupViewOptions){
  let setup=options.setup,disposed=false,frame=0;
  const equipment=createSurveyEquipment({staffFace:false}),level=equipment.group.getObjectByName('survey-level')!;
  equipment.setSight({x:0,y:0,z:0},{x:0,y:0,z:4},1.5);
  const scene=new T.Scene();scene.background=new T.Color('#e1e5df');
  // Move the entire instrument rigidly into an inspection coordinate system.
  // The in-world model and authored HI remain untouched.
  scene.add(equipment.group);equipment.group.position.y=-1.5;
  equipment.group.getObjectByName('survey-staff')!.visible=false;
  equipment.group.getObjectByName('survey-tripod')!.visible=false;
  scene.add(new T.HemisphereLight('#f8fbff','#6d7460',2));
  const key=new T.DirectionalLight('#fff5df',3.3);key.position.set(-.5,1,.7);scene.add(key);
  const fill=new T.DirectionalLight('#e0efff',1.5);fill.position.set(.8,.4,-.5);scene.add(fill);
  const camera=new T.PerspectiveCamera(32,1,.005,10);
  camera.position.set(.34,.30,.38);
  const renderer=new T.WebGLRenderer({antialias:true,powerPreference:'low-power'});
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));
  renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;
  const canvas=renderer.domElement;canvas.tabIndex=0;
  canvas.dataset.surveySetup='level';
  canvas.setAttribute('aria-label','Optical level and levelling screws. Drag a screw to turn it. Use the screw controls below with a keyboard.');
  host.append(canvas);
  const controls=new OrbitControls(camera,canvas);
  controls.target.set(0,-.055,0);controls.enableDamping=false;controls.enablePan=false;
  controls.minDistance=.035;controls.maxDistance=.85;controls.maxPolarAngle=Math.PI*.85;controls.update();
  const render=()=>{
    frame=0;if(disposed)return;renderer.render(scene,camera);
    if(import.meta.env.DEV){
      const rect=canvas.getBoundingClientRect(),testRay=new T.Raycaster();
      canvas.dataset.screwPoints=JSON.stringify([0,1,2].map(i=>{
        const point=level.getObjectByName(`levelling-screw-${i}`)!.getWorldPosition(new T.Vector3()).project(camera);
        testRay.setFromCamera(new T.Vector2(point.x,point.y),camera);
        const hit=testRay.intersectObject(level,true)[0];
        return {x:rect.left+(point.x+1)*rect.width/2,y:rect.top+(1-point.y)*rect.height/2,visible:hit?.object.userData.surveyScrew===i};
      }));
    }
  };
  const schedule=()=>{if(!disposed&&!frame)frame=requestAnimationFrame(render);};
  controls.addEventListener('change',schedule);
  const events=new AbortController(),ray=new T.Raycaster(),pointer=new T.Vector2();
  const tools=document.createElement('div');tools.className='survey-setup-view-tools';
  tools.innerHTML='<button type="button" data-view="screws">Screws</button><button type="button" data-view="bubble">Bubble</button><button type="button" data-view="whole">Whole level</button>';
  host.append(tools);
  tools.addEventListener('click',event=>{
    const view=(event.target as HTMLElement).closest<HTMLButtonElement>('[data-view]')?.dataset.view;
    if(!view)return;
    if(view==='bubble'){
      controls.target.set(-.028,.0515,.030);camera.position.copy(controls.target).add(new T.Vector3(.001,.095,.008));
    }else if(view==='screws'){
      controls.target.set(0,-.103,0);camera.position.set(.23,-.055,.25);
    }else{controls.target.set(0,-.055,0);camera.position.set(.34,.30,.38);}
    controls.update();schedule();
  },{signal:events.signal});
  let drag:{id:number;screw:0|1|2;x:number;step:number;moved:boolean}|null=null;
  const pick=(event:PointerEvent)=>{
    const rect=canvas.getBoundingClientRect();
    pointer.set((event.clientX-rect.left)/rect.width*2-1,1-(event.clientY-rect.top)/rect.height*2);
    scene.updateMatrixWorld(true);camera.updateMatrixWorld();ray.setFromCamera(pointer,camera);
    // Respect the casing: an occluded screw must not be operated through it.
    const hit=ray.intersectObject(level,true)[0];
    return hit?.object.userData.surveyScrew as 0|1|2|undefined;
  };
  canvas.addEventListener('pointerdown',event=>{
    if(event.button!==0)return;
    const screw=pick(event);if(screw===undefined)return;
    event.preventDefault();event.stopImmediatePropagation();controls.enabled=false;
    drag={id:event.pointerId,screw,x:event.clientX,step:setup.screws[screw],moved:false};
    canvas.setPointerCapture(event.pointerId);canvas.focus({preventScroll:true});
  },{signal:events.signal,capture:true});
  canvas.addEventListener('pointermove',event=>{
    if(!drag||drag.id!==event.pointerId)return;
    const amount=Math.round((event.clientX-drag.x)/12),step=Math.max(-12,Math.min(12,drag.step+amount));
    if(amount)drag.moved=true;
    if(step!==setup.screws[drag.screw])options.onTurn(drag.screw,step);
  },{signal:events.signal});
  const end=(event:PointerEvent)=>{
    if(!drag||drag.id!==event.pointerId)return;
    const active=drag;drag=null;controls.enabled=true;
    if(canvas.hasPointerCapture(event.pointerId))canvas.releasePointerCapture(event.pointerId);
    if(event.type==='pointerup'&&!active.moved)options.onTurn(active.screw,Math.max(-12,Math.min(12,setup.screws[active.screw]+(event.shiftKey?-1:1))));
  };
  canvas.addEventListener('pointerup',end,{signal:events.signal});
  canvas.addEventListener('pointercancel',end,{signal:events.signal});
  const setSetup=(next:LevelSetup)=>{if(disposed)return;setup=next;equipment.setLevelling(next);schedule();};
  const resize=()=>{
    if(disposed)return;
    const width=Math.max(1,host.clientWidth),height=Math.max(1,host.clientHeight);
    renderer.setSize(width,height);camera.aspect=width/height;camera.updateProjectionMatrix();schedule();
  };
  const observer=new ResizeObserver(resize);observer.observe(host);resize();setSetup(setup);
  return {setSetup,dispose:()=>{
    if(disposed)return;disposed=true;events.abort();observer.disconnect();cancelAnimationFrame(frame);
    controls.dispose();equipment.dispose();renderer.dispose();renderer.forceContextLoss();canvas.remove();tools.remove();
  }};
}

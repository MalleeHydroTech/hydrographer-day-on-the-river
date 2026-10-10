import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { fetchLosslessModelBytes } from './lossless-model-loader';
import { disposeInspectionModel } from './model-resources';
export { disposeInspectionModel } from './model-resources';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import './current-meter-viewer.css';

/** Fits the whole object in both portrait and landscape without changing its scale. */
export function meterCameraDistance(radius:number, verticalFov:number, aspect:number) {
  const vertical=T.MathUtils.degToRad(verticalFov)/2;
  const limiting=Math.min(vertical,Math.atan(Math.tan(vertical)*aspect));
  return radius/Math.sin(limiting)*1.18;
}


/** Separate, demand-rendered inspection. Never changes the river model or visit. */
export class CurrentMeterViewer {
  private scene=new T.Scene();
  private camera=new T.PerspectiveCamera(36,1,.0001,10);
  private renderer:T.WebGLRenderer;
  private studioEnvironment:T.WebGLRenderTarget;
  private controls:OrbitControls;
  private resizeObserver:ResizeObserver;
  private events=new AbortController();
  private request=new AbortController();
  private frame=0;
  private previousTime=0;
  private spinRemaining=0;
  private disposed=false;
  private model:T.Group|null=null;
  private rotor:T.Object3D|null=null;
  private radius=.1;
  private hasFramed=false;
  private surface:HTMLElement;
  private status:HTMLElement;
  private spinButton:HTMLButtonElement;
  private resetButton:HTMLButtonElement;

  constructor(private host:HTMLElement, private environment:T.Texture|null, private reducedMotion=false) {
    host.innerHTML='<div class="meter-inspection-surface"><p class="meter-inspection-status" role="status">Picking up the meter...</p></div><div class="meter-inspection-tools"><p id="meter-inspection-help">Drag to rotate. Scroll or pinch to zoom. Right-drag or use two fingers to pan.</p><div class="actions"><button type="button" class="secondary" data-meter="reset" disabled>Reset view</button><button type="button" data-meter="spin" disabled>Spin propeller</button></div></div>';
    this.surface=host.querySelector('.meter-inspection-surface')!;
    this.status=host.querySelector('.meter-inspection-status')!;
    this.spinButton=host.querySelector('[data-meter="spin"]')!;
    this.resetButton=host.querySelector('[data-meter="reset"]')!;
    this.renderer=new T.WebGLRenderer({antialias:true,alpha:true,powerPreference:'low-power'});
    this.renderer.setPixelRatio(Math.min(devicePixelRatio,2));
    this.renderer.outputColorSpace=T.SRGBColorSpace;
    this.renderer.toneMapping=T.ACESFilmicToneMapping;this.renderer.toneMappingExposure=.95;
    this.renderer.setClearColor(0x000000,0);
    const canvas=this.renderer.domElement;
    canvas.tabIndex=0;canvas.setAttribute('aria-label','Mick’s long-lost current meter. Arrow keys pan; Shift and arrows rotate; plus and minus zoom.');
    canvas.setAttribute('aria-describedby','meter-inspection-help');
    this.surface.append(canvas);
    // PMREM render targets belong to their renderer's GPU context. Generate an
    // inspection environment here rather than sharing the river's GPU target.
    const room=new RoomEnvironment(),generator=new T.PMREMGenerator(this.renderer);
    this.studioEnvironment=generator.fromScene(room,.04);room.dispose();generator.dispose();
    this.scene.environment=this.studioEnvironment.texture;this.scene.environmentIntensity=.9;
    this.scene.add(new T.HemisphereLight('#edf5fa','#8f8270',.85));
    const key=new T.DirectionalLight('#fff3de',2);key.position.set(-1,2,3);this.scene.add(key);
    const rim=new T.DirectionalLight('#c6e2f6',1.2);rim.position.set(2,.8,-1);this.scene.add(rim);
    const fill=new T.DirectionalLight('#f4eee1',.5);fill.position.set(-2,-.7,-1);this.scene.add(fill);
    this.controls=new OrbitControls(this.camera,canvas);
    this.controls.enableDamping=false;this.controls.autoRotate=false;this.controls.rotateSpeed=.8;
    this.controls.screenSpacePanning=true;this.controls.zoomToCursor=true;
    this.controls.listenToKeyEvents(canvas);
    this.controls.addEventListener('change',this.schedule);
    const options={signal:this.events.signal};
    canvas.addEventListener('pointerdown',()=>canvas.focus({preventScroll:true}),options);
    canvas.addEventListener('keydown',this.keyboard,options);
    this.resetButton.addEventListener('click',()=>this.reset(),options);
    this.spinButton.addEventListener('click',()=>this.spin(),options);
    document.addEventListener('visibilitychange',this.visibility,options);
    this.resizeObserver=new ResizeObserver(()=>this.resize());this.resizeObserver.observe(this.surface);
    this.resize();void this.load();
  }

  private async load() {
    try {
      const url=new URL(`${import.meta.env.BASE_URL}models/oss-pc1-field.glb`,document.baseURI);
      const bytes=await fetchLosslessModelBytes(url.href,this.request.signal);
      if(this.disposed)return;
      const gltf=await new GLTFLoader().parseAsync(bytes,new URL('.',url).href);
      if(this.disposed){disposeInspectionModel(gltf.scene,this.environment);return;}
      this.model=gltf.scene;
      const bounds=new T.Box3().setFromObject(this.model),centre=bounds.getCenter(new T.Vector3());
      this.radius=Math.max(.001,bounds.getBoundingSphere(new T.Sphere()).radius);
      this.model.position.sub(centre);this.scene.add(this.model);
      this.rotor=this.model.getObjectByName('meter_propeller')??null;
      this.controls.minDistance=this.radius*.28;this.controls.maxDistance=this.radius*18;
      this.controls.maxTargetRadius=this.radius*2;
      this.camera.near=this.radius*.004;this.camera.far=this.radius*60;
      this.status.hidden=true;this.spinButton.disabled=!this.rotor;this.resetButton.disabled=false;
      this.reset();
    } catch(error) {
      if(this.disposed||this.request.signal.aborted)return;
      this.status.textContent='The meter could not be loaded. Put it down and try again.';
      this.host.dataset.loadError=error instanceof Error?error.message:'Model unavailable';
    }
  }

  reset() {
    if(!this.model||this.disposed)return;
    const distance=meterCameraDistance(this.radius,this.camera.fov,this.camera.aspect);
    this.camera.updateProjectionMatrix();
    this.camera.position.copy(new T.Vector3(.55,.38,1).normalize().multiplyScalar(distance));
    this.controls.target.set(0,0,0);this.controls.update();this.hasFramed=true;this.schedule();
  }

  spin() {
    if(!this.rotor||this.disposed)return;
    if(this.reducedMotion){this.rotor.rotation.x+=Math.PI/2;this.schedule();return;}
    this.spinRemaining=3;this.previousTime=0;this.schedule();
  }

  private keyboard=(event:KeyboardEvent)=>{
    if(!['+','=','-','_'].includes(event.key))return;
    event.preventDefault();event.stopPropagation();
    const direction=this.camera.position.clone().sub(this.controls.target);
    const distance=T.MathUtils.clamp(direction.length()*(event.key==='-'||event.key==='_'?1.15:1/1.15),this.controls.minDistance,this.controls.maxDistance);
    this.camera.position.copy(this.controls.target).add(direction.setLength(distance));this.controls.update();this.schedule();
  };

  private resize() {
    if(this.disposed)return;
    const {width,height}=this.surface.getBoundingClientRect();if(width<1||height<1)return;
    this.camera.aspect=width/height;this.camera.updateProjectionMatrix();
    this.renderer.setSize(width,height,false);
    // Preserve the player's chosen angle/zoom when the viewport changes.
    if(!this.hasFramed&&this.model)this.reset();else this.schedule();
  }

  private visibility=()=>{
    if(document.hidden){cancelAnimationFrame(this.frame);this.frame=0;this.previousTime=0;}
    else this.schedule();
  };
  private schedule=()=>{
    if(this.disposed||document.hidden||this.frame)return;
    this.frame=requestAnimationFrame(this.draw);
  };
  private draw=(now:number)=>{
    this.frame=0;if(this.disposed||document.hidden)return;
    if(this.rotor&&this.spinRemaining>0){
      const dt=this.previousTime?Math.min((now-this.previousTime)/1000,.05):0;
      this.rotor.rotation.x+=dt*this.spinRemaining*12;this.spinRemaining=Math.max(0,this.spinRemaining-dt);
    }
    this.previousTime=now;this.renderer.render(this.scene,this.camera);
    if(this.spinRemaining>0)this.schedule();else this.previousTime=0;
  };

  dispose() {
    if(this.disposed)return;this.disposed=true;
    cancelAnimationFrame(this.frame);this.frame=0;this.request.abort();this.events.abort();this.resizeObserver.disconnect();
    this.controls.removeEventListener('change',this.schedule);this.controls.dispose();
    if(this.model){disposeInspectionModel(this.model,this.environment);this.scene.remove(this.model);this.model=null;}
    this.scene.environment=null;
    this.studioEnvironment.dispose();
    this.renderer.dispose();this.renderer.forceContextLoss();this.renderer.domElement.remove();
    this.host.replaceChildren();
  }
}

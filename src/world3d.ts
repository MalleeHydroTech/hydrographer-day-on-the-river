import * as T from 'three';
import { WorldCameraOrbit, cameraOrbitOffset, screenWalkDirection } from './world-camera-orbit';
import { createSurveyEquipment, type SurveyPosition } from './survey-equipment';
import { surveyWaterTarget, surveyWaterBedTarget, surveyInstrumentSetup } from './survey-targets';
import { createSurveyPlateContact } from './survey-plate-contact';
import { createSurveyAssistant } from './survey-assistant';
import { LEVEL_SIGHTS, fieldSetupComplete, type LevelSightId } from './field-survey';
import { SURVEY_OCCUPATION_INTERACTION_RADIUS_M } from './visit';
import { createBenchmarkWitnessFace } from './field-wayfinding';
import { loadLosslessGltf } from './lossless-model-loader';
import { disposeInspectionModel } from './model-resources';
import { ground, water, waterSurfaceLevel, scatter, makeLog, standard, stoneMaterial, updateSceneryVisibility } from './scenery';
import { NativeWildlife } from './wildlife';
import { Understorey } from './understorey';
import { SITE, START, SURVEY_MARKS, type SiteId, type SitePoint, type DiscoveryId, terrainHeight, findPath, walkable, nearestSite, sightRadius, sightCost, visibilityAt, centre, westBank, eastBank } from './site';
import { animateHuman, plantHumanFeet } from './human-motion';
import { animateHumanLocomotion, poseHumanLocomotionReview, stepHumanLocomotionReview } from './human-locomotion';
import { prepareHuman } from './human-rig';
import { prepareStation, stationInspectionFrame, updateStationTransmissionVisibility } from './station-inspection';
import { createOrificeInstallation } from './orifice-installation';
import { ORIFICE_INSTALLATION } from './orifice-installation';
import { createRawHeadModel } from './raw-head-model';
import type { RawHeadTool } from './raw-head';
import { GcoBubbles } from './gco-bubbles';
import { hs40PressureKpa, initialHs40State, type Hs40Action, type Hs40State } from './hs40-operations';
import {hs40LedMode,updateHs40StatusLed} from './hs40-status-led';
import { drawLoggerDisplay, drawWL3100Display, loggerDisplayStrings, LOGGER_DISPLAY_SIZE, WL3100_DISPLAY_SIZE } from './logger-display';
import {initialIrisMenu,pressIrisKey,type IrisKey} from './iris-menu';
import { addGaugingReachDetail } from './reach-detail';
import { createRiverHabitat } from './river-habitat';
import { createFloodWrack } from './flood-wrack';
import { createBendBankDetail } from './bend-bank-detail';
import { createFlowTrackerTagline, FLOWTRACKER_PREVIEW_DURATION } from './flowtracker-tagline';
import { createFieldMeterVisual } from './field-meter-visual';
import { PLATE, GAUGE_CONTACT, worldHeightForRow } from './gauge';
import type { VisitState } from './domain/types';
import { currentWaterStageMm } from './domain/state';
import { BushSoundscape } from './soundscape';
import { REVEAL_HALF, beyondWorkingSite } from './site';
import { createRiverLighting } from './river-lighting';
import { setHumanBlink } from './human-expression';
import { createStaticShadowCache } from './static-shadow-cache';
import { createFishingNook, createLostCurrentMeter, replaceLostCurrentMeterDetail, createFloodBoot } from './discovery-models';
import { fishingResult } from './discoveries';
import { DiscoveryGlow } from './discovery-glow';
import { addGaugingSignpost, addTbmPaint } from './field-wayfinding';
import { createFieldDiary, FIELD_DIARY_PAGES, setFieldDiaryPage } from './diary-model';
import { diaryInspectionFrame } from './diary-inspection';
import { createPressureChartRecorder, fitRecorderStraps } from './recorder-model';
import { createCableway } from './cableway-model';
import { seatTbmPlaque } from './tbm-plaque';
import { prepareSurfbee, surfbeeCorridor, surfbeePose, SURFBEE_DURATION, type SurfbeeEnvelope } from './surfbee-deployment';
import { chooseGraphicsProfile, graphicsSettings } from './graphics-profile';
import { PinchGesture } from './pinch-gesture';

const vec = (p:{x:number;z:number},y=0)=>new T.Vector3(p.x,y,p.z);
const assets = (p:string)=>`${import.meta.env.BASE_URL}${p}`;
const SHADOW_INTERVAL_MS=1000/15;

export class RiverWorld {
  readonly scene = new T.Scene();
  onRenderError: (error: unknown) => void = () => {};
  private readonly graphics = graphicsSettings(chooseGraphicsProfile(location.search, {
    touch: navigator.maxTouchPoints > 0, width: screen.width, height: screen.height,
  }), window.devicePixelRatio);
  private surveyEquipment: ReturnType<typeof createSurveyEquipment> | null = null;
  private surveyPlateContact: ReturnType<typeof createSurveyPlateContact> | null = null;
  private surveyAssistant: ReturnType<typeof createSurveyAssistant> | null = null;
  private surveyHumanSource:T.Group|null=null;
  private inspectSurveySight:LevelSightId|null=null;

  surveyOccupationPosition(setup:1|2):{x:number;z:number}|null {
    const run=this.state?.activeLevelRun;
    if(!run||run.revision!==this.state?.observationRevision||this.state?.finished)return null;
    const occupation=run.occupations?.[setup];
    return occupation?{x:occupation.x,z:occupation.z}:null;
  }
  nearbySurveyOccupation():1|2|null {
    const setup=this.surveyOccupationPosition(2)?2:this.surveyOccupationPosition(1)?1:null;
    if(!setup)return null;
    const position=this.surveyOccupationPosition(setup)!;
    return Math.hypot(this.player.position.x-position.x,this.player.position.z-position.z)<=SURVEY_OCCUPATION_INTERACTION_RADIUS_M?setup:null;
  }

  setSurveySight(id: LevelSightId | null): void {
    if (!id || !this.state?.activeLevelRun) {
      const inspecting=!!this.inspectSurveySight;
      this.inspectSurveySight=null;
      if (this.surveyEquipment) this.surveyEquipment.group.visible = false;
      this.surveyAssistant?.setStaff(null,terrainHeight);
      const run=this.state?.activeLevelRun;
      if(run?.occupations&&run.revision===this.state?.observationRevision&&!this.state?.finished){
        const setup=run.occupations[2]?2:run.occupations[1]?1:null;
        if(setup)this.setSurveySight(setup===1?(run.benchmarkMm!==undefined&&fieldSetupComplete(run,1)?'tbm-fs':'bm-bs'):'tbm-bs');
      }
      if(inspecting)this.updateInspection();
      return;
    }
    const run = this.state.activeLevelRun;
    const sight = LEVEL_SIGHTS.find(s => s.id === id)!;
    if(run.occupations?.[2]&&sight.setup===1)throw new Error('Move setup 1 explicitly before observing it again.');
    const setup = surveyInstrumentSetup(sight.setup,run);
    let target:SurveyPosition;
    if (id === 'bm-bs' || id === 'bm-fs') target = { x: SITE.benchmark.x, y: (run.benchmarkMm??3000)/1000, z: SITE.benchmark.z };
    else if (id === 'tbm-bs' || id === 'tbm-fs') target = { x: SITE['benchmark-2'].x, y: SURVEY_MARKS['benchmark-2'].contactElevation, z: SITE['benchmark-2'].z };
    else if (id === 'water-a' || id === 'water-b') {
      const waterTarget=run.waterMethod==='bed-depth'?surveyWaterBedTarget(run.stageMm,run.waterBedDepthMm!,setup.origin):surveyWaterTarget(run.stageMm);
      if (!waterTarget) { this.setSurveySight(null); return; }
      target=waterTarget;
    }
    else {
      if(!this.surveyPlateContact)throw new Error('The gauge survey reference is missing.');
      target=this.surveyPlateContact.target();
    }
    if (!this.surveyEquipment) {
      this.surveyEquipment = createSurveyEquipment();
      this.surveyEquipment.group.traverse(object=>{if(object instanceof T.Mesh){for(const material of Array.isArray(object.material)?object.material:[object.material])this.applyDiscovery(material);}});
      this.scene.add(this.surveyEquipment.group);
    }
    this.surveyEquipment.setSight(setup.origin,target,setup.hi,terrainHeight);
    this.surveyEquipment.setLevelling(run.levelling?.[sight.setup]??null);
    this.surveyEquipment.setStaffPlumb(run.staffPlumb?.[id]??null,run.staffPlumb && run.waterMethod==='bed-depth' && (id==='water-a'||id==='water-b')?terrainHeight:undefined);
    this.surveyEquipment.group.visible = this.inspectSurveySight===id||!!run.occupations;
    const keepChangePoint=run.benchmarkMm!==undefined&&!!run.occupations&&!run.occupations[2]&&fieldSetupComplete(run,1)&&id==='tbm-fs';
    this.surveyEquipment.group.getObjectByName('survey-staff')!.visible=this.inspectSurveySight===id||keepChangePoint;
    if(!this.surveyAssistant&&this.surveyHumanSource){
      this.surveyAssistant=createSurveyAssistant(this.surveyHumanSource);
      this.scene.add(this.surveyAssistant.group);
    }
    this.surveyAssistant?.setStaff(this.inspectSurveySight===id||keepChangePoint?this.surveyEquipment.group.getObjectByName('survey-staff')!:null,terrainHeight);
    this.renderer.shadowMap.needsUpdate=true;
  }
  surveyStaffLiftM():number {
    return this.surveyEquipment?.group.getObjectByName('survey-staff')?.userData.contactLiftM??0;
  }
  readonly camera = new T.OrthographicCamera(-20,20,14,-14,.1,180);
  readonly renderer:T.WebGLRenderer;
  onContext:(site:SitePoint|null,screen:{x:number;y:number})=>void=()=>{};
  onInteract:()=>void=()=>{};
  onYowie:()=>void=()=>{};
  onSnake:()=>void=()=>{};
  onDropBear:()=>void=()=>{};
  onFishingResult:(message:string)=>void=()=>{};
  onHs40Control:(role:'river'|'calibrate'|'rate')=>void=()=>{};
  onHs40Action:(action:Hs40Action)=>boolean=()=>false;
  onHs40ZoomChange:()=>void=()=>{};
  onSiteHistory:()=>void=()=>{};
  private irisMenu=initialIrisMenu();
  private cabinetFocus:'hs40'|'logger'|'sensor'|'solar'|null=null;
  private cabinetTarget:T.Vector3|null=null;
  private lighting?:ReturnType<typeof createRiverLighting>;
  private shadowCache?:ReturnType<typeof createStaticShadowCache>;
  private discoveryProps=new Map<string,T.Group>();
  private discoveryGlows:DiscoveryGlow[]=[];
  private revealRevision=0;
  private inspectFind:DiscoveryId|null=null;
  private diaryOpen=false;
  private recorderOpen=false;
  private recorderTurns=0;
  private meterSpin=0;
  private bootTip=0;
  private castTime=0;
  private castNumber=0;
  private fishingFloat!:T.Mesh;
  private fishingLine!:T.Line;
  private fishingRipple!:T.Mesh;
  private sound:BushSoundscape;
  private yowie=new T.Group();
  private yowieTime=-1;
  private yowieCaught=false;
  private snakeCaught=false;
  private dropBearCaught=false;
  private player = new T.Group();
  private kit = new T.Group();
  private treeKit = new T.Group();
  private station?:ReturnType<typeof prepareStation>;
  private hs40Centre=new T.Vector3();
  private hs40Closeup=false;
  private hs40Beaker:T.Group|null=null;
  private hs40BeakerBubble:T.Mesh|null=null;
  private hs40TestHose:T.Mesh<T.TubeGeometry,T.MeshStandardMaterial>|null=null;
  private hs40KitPick:T.Mesh|null=null;
  private hs40OrificeRest:T.Vector3|null=null;
  private gco?:GcoBubbles;
  private inspectGco=false;
  private rawHeadRuler:T.Group|null=null;
  private hs40State:Hs40State=initialHs40State();
  private hs40Gesture:{role:string;pointerId:number;startX:number;startY:number;startRate:number;startAngle:number;
    pivot:T.Object3D;startLocal:T.Vector3;startWorld:T.Vector3}|null=null;
  private stationCanvas?:HTMLCanvasElement;
  private stationTexture?:T.CanvasTexture;
  private pressureCanvas?:HTMLCanvasElement;
  private pressureTexture?:T.CanvasTexture;
  private stationDisplayKey='';
  private inspectCabinet=false;
  private stationPanelSize={width:360,height:500};
  private anchoredInspectionTools=false;
  private stationToolBounds=new Map<string,T.Box3>();
  private inspectionViewport={left:0,top:0,width:0,height:0};
  private currentMeter: T.Group | null = null;
  private currentMeterLoad: Promise<void> | null = null;
  private currentMeterLod = new T.Group();
  private landscape!:T.Mesh;
  private river!:ReturnType<typeof water>;
  private riverHabitat!:ReturnType<typeof createRiverHabitat>;
  private floodWrack!:ReturnType<typeof createFloodWrack>;
  private flowTagline!:ReturnType<typeof createFlowTrackerTagline>;
  private flowOperator!:T.Group;
  private fieldMeter!:ReturnType<typeof createFieldMeterVisual>;
  private log!:T.Group;
  private plate = new T.Group();
  private plateBase = new T.Vector3();
  private stage=.456;
  private state:VisitState|null=null;
  private paused=false;
  private renderingSuspended=false;
  private inspect=false;
  private inspectMark:'benchmark'|'benchmark-2'|null=null;
  private surveyCover:T.Object3D|null=null;
  private reduced=false;
  private keys=new Set<string>();
  private route:{x:number;z:number}[]=[];
  private ray=new T.Raycaster();
  private mouse=new T.Vector2();
  private focus=new T.Vector3();
  private orthoHeight=25;
  private inspectionMagnification=1;
  private cameraZoomMode='';
  private frameTime=performance.now();
  private resetFrameTiming=true;
  private lastShadowRefresh=-Infinity;
  private sampleStart=performance.now();
  private sampleFrames=0;
  private elapsed=0;
  private lastReveal=-100;
  private lastRevealInputs:{x:number;z:number;radius:number;size:number;costs:Float32Array}|null=null;
  private wildlife!:NativeWildlife;
  private understorey!:Understorey;
  private trees:{x:number;z:number;radius:number}[]=[];
  private ring!:T.Mesh;
  private carry!:T.Object3D;
  private deployment!:T.Object3D;
  private deploymentEnvelope!:SurfbeeEnvelope;
  private deploymentPropellers:T.Object3D[]=[];
  private deploymentCorridor:{left:number;right:number}|null=null;
  private surfbeeReview:{position:T.Vector3;quaternion:T.Quaternion;visible:boolean}|null=null;
  private humanReview:{walking:boolean;side:boolean;face:boolean;blink?:number;
    locomotion?:{origin:{x:number;z:number};ground:(x:number,z:number)=>number;start:number;at?:number;mode:'straight'|'turn-stop'}}|null=null;
  private wadingRod!:T.Object3D;
  private probeParts:{object:T.Object3D;base:number}[]=[];
  private deploymentTime=0;
  private flowReviewStart=-1;
  private measurementId='';
  private fogSize=192;
  private discovery=new Uint8Array(192*192);
  private fogBytes=new Uint8Array(192*192*4);
  private sightCosts=new Float32Array(192*192);
  private revealTexture=new T.DataTexture(this.fogBytes,192,192,T.RGBAFormat);
  private fogMaterials=new Set<T.Material>();
  private screenVec=new T.Vector3();
  private disposed=false;
  private abort=new AbortController();

  constructor(private canvas:HTMLCanvasElement){
    this.sound=new BushSoundscape(canvas);
    this.renderer=new T.WebGLRenderer({canvas,antialias:this.graphics.antialias,alpha:false,preserveDrawingBuffer:this.graphics.preserveDrawingBuffer,powerPreference:'high-performance'});
    this.renderer.setPixelRatio(this.graphics.pixelRatio);
    canvas.dataset.graphicsProfile=this.graphics.environment?'standard':'compatible';
    this.renderer.shadowMap.enabled=this.graphics.shadows&&!(import.meta.env.DEV&&new URLSearchParams(location.search).get('graphics-isolate')==='shadows');
    this.renderer.shadowMap.type=T.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate=false;
    this.renderer.shadowMap.needsUpdate=true;
    this.renderer.outputColorSpace=T.SRGBColorSpace;
    this.renderer.toneMapping=T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure=1.02;
    this.scene.background=new T.Color('#b8c7bc');
    this.scene.fog=new T.FogExp2('#b8c7bc',.003);
    this.revealTexture.minFilter=T.LinearFilter;this.revealTexture.magFilter=T.LinearFilter;
  }

  async init(){
    for(let y=0;y<this.fogSize;y++)for(let x=0;x<this.fogSize;x++)this.sightCosts[y*this.fogSize+x]=sightCost(x/this.fogSize*REVEAL_HALF*2-REVEAL_HALF,y/this.fogSize*REVEAL_HALF*2-REVEAL_HALF);
    this.lighting=createRiverLighting(this.scene,this.renderer,this.graphics);this.lighting.update(START);
    this.landscape=ground(this.scene);this.river=water(this.scene);
    this.riverHabitat=createRiverHabitat(this.scene,waterSurfaceLevel);
    this.floodWrack=createFloodWrack(this.scene,waterSurfaceLevel);
    createBendBankDetail(this.scene);
    this.flowTagline=createFlowTrackerTagline(this.scene,waterSurfaceLevel,this.stage);
    const loaded=await Promise.allSettled(['models/river-duty-kit.glb','models/native-wildlife.glb','models/river-understorey.glb','models/oss-pc1-field-lod.glb','models/surfbee-adcp.glb','models/hydrographer-hands-boots-20261005.glb','models/eucalypt-canopy.glb','models/station-cabinet.glb','models/wtw-cond3310-field-meter.glb','models/river-understorey-lod.glb','models/murray-cod-realism.glb'].map(path=>loadLosslessGltf(assets(path),this.abort.signal)));
    const failure=loaded.find(result=>result.status==='rejected');
    if(this.disposed||this.abort.signal.aborted||failure){
      for(const result of loaded)if(result.status==='fulfilled')disposeInspectionModel(result.value.scene);
      throw failure?.reason??this.abort.signal.reason??new Error('World closed while loading.');
    }
    const [result,native,plants,meterLod,surfbee,human,canopy,station,fieldMeter,lod,fish]=loaded.map(result=>{
      if(result.status==='rejected')throw result.reason;
      return result.value;
    });
    this.currentMeterLod=meterLod.scene;
    this.kit=result.scene;
    this.treeKit=canopy.scene;
    this.treeKit.traverse(o=>{if(o instanceof T.Mesh){o.castShadow=true;o.receiveShadow=true;}});
    const yowie=native.scene.getObjectByName('yowie');
    if(yowie){this.yowie=yowie.clone(true) as T.Group;this.yowie.traverse(o=>{if(o instanceof T.Mesh){o.castShadow=true;o.receiveShadow=true;}});}
    this.yowie.visible=false;this.scene.add(this.yowie);
    this.kit.traverse(o=>{if(o instanceof T.Mesh){o.castShadow=true;o.receiveShadow=true;for(const m of Array.isArray(o.material)?o.material:[o.material]){if(m instanceof T.MeshStandardMaterial){m.side=T.DoubleSide;}}}});
    this.trees=scatter(this.scene,this.kit,plants.scene,this.treeKit);
    this.riverHabitat.addSnag(plants.scene,this.treeKit);
    addGaugingReachDetail(this.scene);
    this.understorey=new Understorey(this.scene,plants.scene,lod.scene,this.treeKit);
    this.place('field_ute',-14.6,9,0,terrainHeight(-14.6,9)-.0695);
    this.station=prepareStation(station.scene);this.station.model.position.set(SITE.shelter.x,terrainHeight(SITE.shelter.x,SITE.shelter.z),SITE.shelter.z);this.scene.add(this.station.model);
    this.station.model.updateMatrixWorld(true);
    const hs40=this.station.model.getObjectByName('hs40_bubbler');
    if(hs40)new T.Box3().setFromObject(hs40).getCenter(this.hs40Centre);
    if(hs40)this.addHs40Beaker(hs40);
    this.setHs40State(this.hs40State);
    this.stationCanvas=document.createElement('canvas');Object.assign(this.stationCanvas,LOGGER_DISPLAY_SIZE);
    this.stationTexture=new T.CanvasTexture(this.stationCanvas);this.stationTexture.flipY=false;this.stationTexture.colorSpace=T.SRGBColorSpace;
    this.station.screen.material=new T.MeshBasicMaterial({map:this.stationTexture,toneMapped:false});
    if(this.station.pressureScreen){
      this.pressureCanvas=document.createElement('canvas');Object.assign(this.pressureCanvas,WL3100_DISPLAY_SIZE);
      this.pressureTexture=new T.CanvasTexture(this.pressureCanvas);this.pressureTexture.flipY=false;this.pressureTexture.colorSpace=T.SRGBColorSpace;
      this.station.pressureScreen.material=new T.MeshBasicMaterial({map:this.pressureTexture,toneMapped:false});
    }
    this.scene.add(createOrificeInstallation().root);
    this.rawHeadRuler=createRawHeadModel('tape');this.rawHeadRuler.visible=false;this.scene.add(this.rawHeadRuler);
    this.gco=new GcoBubbles(this.scene);
    this.gco.setRateBpm(this.hs40State.bubbleRateBpm);
    const permanentMark=this.place('benchmark_marker',SITE.benchmark.x,SITE.benchmark.z,0,SURVEY_MARKS.benchmark.contactElevation);
    permanentMark.add(createBenchmarkWitnessFace());
    this.surveyCover=permanentMark.getObjectByName('survey_lid_hinge')??null;
    const tbmReference=this.place('reference_bolt',SITE['benchmark-2'].x,SITE['benchmark-2'].z,.4,SURVEY_MARKS['benchmark-2'].contactElevation);
    this.addReferenceBedrock(tbmReference);
    this.place('instrument_case',-12.6,10.2,.2);
    this.log=makeLog(this.scene);
    await this.buildGauge();
    this.surveyHumanSource=human.scene;
    this.player=prepareHuman(human.scene);this.player.position.copy(vec(START,terrainHeight(START.x,START.z)));this.scene.add(this.player);
    this.flowOperator=prepareHuman(human.scene);this.flowOperator.name='FlowTracker operator';this.flowOperator.visible=false;this.scene.add(this.flowOperator);
    this.carry=this.model('instrument_case');this.carry.position.set(.38,.33,0);this.carry.scale.setScalar(.75);this.player.add(this.carry);this.carry.visible=false;
    this.fieldMeter=createFieldMeterVisual(fieldMeter.scene);this.player.add(this.fieldMeter.root);
    const vessel=prepareSurfbee(surfbee.scene);this.deployment=vessel.model;this.deploymentEnvelope=vessel.envelope;this.deploymentPropellers=vessel.propellers;
    this.deployment.visible=false;this.scene.add(this.deployment);
    this.wadingRod=this.model('adv_tripod');this.wadingRod.visible=false;this.scene.add(this.wadingRod);
    this.wadingRod.traverse(object=>{if(object.name.toLowerCase().startsWith('probe'))this.probeParts.push({object,base:object.position.y});});
    this.ring=new T.Mesh(new T.RingGeometry(.32,.37,48),new T.MeshBasicMaterial({color:'#f0d49a',transparent:true,opacity:.8,side:T.DoubleSide,depthWrite:false}));this.ring.rotation.x=-Math.PI/2;this.scene.add(this.ring);
    const cod=fish.scene.getObjectByName('murray_cod');
    if(!cod)throw new Error('The detailed Murray cod asset is missing.');
    native.scene.add(cod);
    this.wildlife=new NativeWildlife(this.scene,native.scene,this.kit,this.treeKit);this.addSurveyProps();
    this.scene.traverse(o=>{if(o instanceof T.Mesh&&o!==this.ring){for(const m of Array.isArray(o.material)?o.material:[o.material])this.applyDiscovery(m);}});
    this.focus.copy(this.player.position);this.focus.y=.6;
    this.resize();this.bindInput();this.updateReveal(true);
    if(import.meta.env.DEV)this.shadowCache=createStaticShadowCache(this.renderer,this.lighting!.sun,{enabled:false});
    // Draw before hiding the loading screen so initial rendering failures are visible.
    this.frame();
    this.renderer.setAnimationLoop(()=>{
      try { this.frame(); }
      catch (error) { this.renderer.setAnimationLoop(null); this.onRenderError(error); }
    });
  }

  private model(name:string){const source=(name.startsWith('eucalypt_')?this.treeKit:this.kit).getObjectByName(name);if(!source)throw new Error(`Model ${name} is missing from the Blender kit.`);return source.clone(true);}
  private place(name:string,x:number,z:number,angle=0,y=terrainHeight(x,z)){
    const o=this.model(name);o.position.set(x,y,z);o.rotation.y=angle;this.scene.add(o);return o;
  }

  private async buildGauge(){
    const texture=await new T.TextureLoader().loadAsync(assets('textures/staff-gauge.png'));
    texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=Math.min(8,this.renderer.capabilities.getMaxAnisotropy());
    const height=(texture.image as HTMLImageElement).height;
    const bottom=worldHeightForRow(height,0),top=worldHeightForRow(0,0),w=PLATE.widthM;
    const g=new T.PlaneGeometry(w,top-bottom);g.translate(0,(top+bottom)/2,0);
    const face=new T.Mesh(g,new T.MeshStandardMaterial({map:texture,roughness:.30,metalness:.09,side:T.DoubleSide}));face.name='Calibrated enamel staff plate';face.position.z=.018;
    face.material.userData.rdSubmerged=true;
    this.plate.add(face);
    const backing=new T.Mesh(new T.BoxGeometry(.18,top-bottom+.06,.038),standard('#695f49',.84));backing.position.set(0,(top+bottom)/2,-.013);backing.castShadow=true;this.plate.add(backing);
    backing.material.userData.rdSubmerged=true;
    // The supplied plate artwork already contains the fixing heads at their original positions.
    const z=SITE.gauge.z,x=westBank(z)+.22;this.plateBase.set(x,0,z);this.plate.position.copy(this.plateBase);
    this.plate.rotation.y=-.3;this.scene.add(this.plate);
    this.surveyPlateContact=createSurveyPlateContact(this.plate);
    const support=new T.Mesh(new T.CylinderGeometry(.025,.025,1.6,10),standard('#7e857e',.4));support.position.set(x-.025,.25,z-.05);support.castShadow=true;this.scene.add(support);
  }

  private addSurveyProps(){
    this.discoveryProps.set('signpost',addGaugingSignpost(this.scene));
    const cableway=createCableway();this.scene.add(cableway);this.discoveryProps.set('old-cableway',cableway);
    const cablewayTarget=cableway.userData.inspectionTarget;
    const cablewayGlow=new DiscoveryGlow(new T.Vector3(cablewayTarget.x,cablewayTarget.y+.45,cablewayTarget.z),3,terrainHeight(cablewayTarget.x,cablewayTarget.z));
    this.discoveryGlows.push(cablewayGlow);this.scene.add(cablewayGlow.mesh);if(cablewayGlow.ring)this.scene.add(cablewayGlow.ring);
    for(const [id,make] of [['fishing',createFishingNook],['lost-meter',()=>createLostCurrentMeter(this.currentMeter,this.currentMeterLod)],['flood-boot',createFloodBoot],['field-diary',createFieldDiary],['chart-recorder',createPressureChartRecorder]] as const){
      const point=SITE[id],prop=make();prop.position.set(point.x+.55,terrainHeight(point.x+.55,point.z),point.z);
      if(id==='fishing')prop.rotation.y=Math.PI;
      if(id==='chart-recorder'){
        prop.position.y+=.95;
        const tree=this.model('eucalypt_0');tree.position.set(0,-1.03,-.33);tree.scale.setScalar(.8);
        prop.add(tree);
        prop.updateMatrixWorld(true);
        const strapFit=fitRecorderStraps(prop,tree);this.canvas.dataset.recorderStrapMisses=String(strapFit.missedVertices);
        const outlet=prop.getObjectByName('recorder_orifice_outlet')!.getWorldPosition(new T.Vector3());
        const points=[outlet,new T.Vector3(outlet.x,terrainHeight(outlet.x,outlet.z)+.08,outlet.z)];
        const endX=eastBank(point.z)-1.2;
        for(let i=1;i<=24;i++){
          const x=outlet.x+(endX-outlet.x)*i/24,z=outlet.z+Math.sin(i/24*Math.PI)*.3;
          points.push(new T.Vector3(x,terrainHeight(x,z)+.035,z));
        }
        const pipe=new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(points),96,.009,7,false),standard('#302f29',.93));
        pipe.name='Old recorder orifice line';pipe.castShadow=true;pipe.receiveShadow=true;this.scene.add(pipe);prop.attach(pipe);
        const anchor=new T.Mesh(new T.SphereGeometry(.12,12,8),standard('#777467'));anchor.scale.set(1,.55,.7);anchor.position.copy(points.at(-1)!);this.scene.add(anchor);prop.attach(anchor);
      }
      prop.userData.inspectionHidden=true;this.scene.add(prop);this.discoveryProps.set(id,prop);
      const glow=new DiscoveryGlow(prop.position.clone().add(new T.Vector3(0,id==='lost-meter'?.62:id==='field-diary'?.34:id==='fishing'?.64:.44,0)),id==='lost-meter'?0:2,terrainHeight(prop.position.x,prop.position.z),.72,(id==='field-diary'||id==='fishing') ? .06 : 0);
      this.discoveryGlows.push(glow);this.scene.add(glow.mesh);if(glow.ring)this.scene.add(glow.ring);
    }
    this.fishingFloat=new T.Mesh(new T.SphereGeometry(.06,12,8),new T.MeshStandardMaterial({color:'#db623d',roughness:.4}));
    this.fishingFloat.scale.set(1,2,1);this.fishingFloat.visible=false;this.scene.add(this.fishingFloat);
    const lineGeometry=new T.BufferGeometry().setFromPoints([new T.Vector3(),new T.Vector3()]);
    this.fishingLine=new T.Line(lineGeometry,new T.LineBasicMaterial({color:'#e4dcc0',transparent:true,opacity:.65}));
    this.fishingLine.visible=false;this.fishingLine.frustumCulled=false;this.scene.add(this.fishingLine);
    this.fishingRipple=new T.Mesh(new T.RingGeometry(.25,.28,48),new T.MeshBasicMaterial({color:'#d6ded1',transparent:true,opacity:.5,side:T.DoubleSide,depthWrite:false}));
    this.fishingRipple.rotation.x=-Math.PI/2;this.fishingRipple.visible=false;this.scene.add(this.fishingRipple);
  }

  private addHs40Beaker(hs40:T.Object3D){
    const beaker=new T.Group();beaker.name='hs40_test_beaker';beaker.userData.hs40Control='test_beaker';
    beaker.position.set(.235,.075,.205);
    const glass=new T.Mesh(new T.CylinderGeometry(.047,.04,.09,24,1,true),new T.MeshPhysicalMaterial({
      color:'#dbe9e8',roughness:.15,metalness:0,transparent:true,opacity:.35,side:T.DoubleSide,depthWrite:false,
    }));glass.position.y=.045;beaker.add(glass);
    const base=new T.Mesh(new T.CylinderGeometry(.04,.04,.004,24),standard('#a6b6b3',.35));base.position.y=.002;beaker.add(base);
    const rim=new T.Mesh(new T.TorusGeometry(.047,.003,6,24),standard('#c4d0ca',.23));rim.rotation.x=Math.PI/2;rim.position.y=.09;beaker.add(rim);
    const water=new T.Mesh(new T.CircleGeometry(.039,24),new T.MeshBasicMaterial({color:'#a4c7c3',transparent:true,opacity:.54,side:T.DoubleSide,depthWrite:false}));
    water.rotation.x=-Math.PI/2;water.position.y=.055;beaker.add(water);
    for(const y of [.035,.065]){
      const graduation=new T.Mesh(new T.TorusGeometry(.043,.0007,4,24),standard('#a5b8b3',.55));
      graduation.rotation.x=Math.PI/2;graduation.position.y=y;beaker.add(graduation);
    }
    const bubble=new T.Mesh(new T.SphereGeometry(.006,10,8),new T.MeshBasicMaterial({color:'#f4ffff',transparent:true,opacity:.75,depthWrite:false}));
    bubble.name='HS23QC visible test bubble';bubble.position.set(0,.016,.005);bubble.visible=false;beaker.add(bubble);this.hs40BeakerBubble=bubble;
    beaker.traverse(child=>{if(child instanceof T.Mesh)child.userData.hs40Control='test_beaker';});
    hs40.add(beaker);beaker.visible=false;this.hs40Beaker=beaker;
    const curve=new T.CatmullRomCurve3([
      new T.Vector3(.052,.417,.123),new T.Vector3(.11,.36,.22),
      new T.Vector3(.27,.24,.26),new T.Vector3(.235,.14,.205),
    ]);
    const hose=new T.Mesh(new T.TubeGeometry(curve,30,.0035,6,false),standard('#d4ddd6',.37));
    hose.name='HS23QC test hose';hose.visible=false;hs40.add(hose);this.hs40TestHose=hose;
    const orifice=hs40.getObjectByName('hs40_test_orifice');
    if(orifice)this.hs40OrificeRest=orifice.position.clone();
    // Thin physical hose and plug need a finger-sized pick target at this camera scale.
    const kitPick=new T.Mesh(new T.BoxGeometry(.16,.25,.10),new T.MeshBasicMaterial({transparent:true,opacity:0,depthWrite:false}));
    kitPick.name='HS23QC pick area';kitPick.userData.hs40Control='pick_up_test_kit';
    kitPick.position.set(.34,.44,.19);hs40.add(kitPick);this.hs40KitPick=kitPick;
  }

  private addReferenceBedrock(reference:T.Object3D){
    const point=SITE['benchmark-2'],positions:number[]=[point.x,2.491,point.z],indices:number[]=[];
    const segments=32;
    for(let ring=1;ring<=5;ring++)for(let i=0;i<segments;i++){
      const angle=i/segments*Math.PI*2,radius=ring/5*(1.03+.14*Math.sin(angle*3)+.07*Math.cos(angle*7));
      const x=point.x+Math.cos(angle)*radius*1.18,z=point.z+Math.sin(angle)*radius*.84;
      positions.push(x,terrainHeight(x,z)+.006+.003*Math.sin(angle*5+ring),z);
    }
    for(let i=0;i<segments;i++)indices.push(0,1+(i+1)%segments,1+i);
    for(let ring=0;ring<4;ring++)for(let i=0;i<segments;i++){
      const a=1+ring*segments+i,b=1+ring*segments+(i+1)%segments,c=a+segments,d=b+segments;
      indices.push(a,b,c,b,d,c);
    }
    const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));geometry.setIndex(indices);geometry.computeVertexNormals();
    const material=stoneMaterial(geometry);material.color.set('#8a8980');
    const rock=new T.Mesh(geometry,material);rock.name='TBM 01 exposed bedrock';rock.receiveShadow=true;this.scene.add(rock);addTbmPaint(rock,point);seatTbmPlaque(reference,rock,point);
  }

  private applyDiscovery(mat:T.Material){
    if(this.fogMaterials.has(mat))return;this.fogMaterials.add(mat);
    const surfaceCompile=mat.onBeforeCompile.bind(mat),surfaceKey=mat.customProgramCacheKey();
    mat.onBeforeCompile=(shader,renderer)=>{
      surfaceCompile(shader,renderer);
      shader.uniforms.rdReveal={value:this.revealTexture};shader.uniforms.rdInspect={value:this.inspect||this.inspectMark||this.inspectFind||this.inspectGco||this.surfbeeReview||this.humanReview||this.inspectCabinet?1:0};
      shader.uniforms.rdPlayer={value:this.player.position};
      shader.uniforms.rdStage={value:this.stage};
      mat.userData.rdUniforms=shader.uniforms;
      shader.vertexShader='varying vec3 rdWorld;\n'+shader.vertexShader;
      shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>',`#include <project_vertex>
        vec4 rdPosition = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          rdPosition = instanceMatrix * rdPosition;
        #endif
        rdWorld = (modelMatrix * rdPosition).xyz;`);
      shader.fragmentShader='uniform sampler2D rdReveal; uniform float rdInspect; uniform float rdStage; uniform vec3 rdPlayer; varying vec3 rdWorld;\n'+shader.fragmentShader;
      const recess=mat.userData.surveyRecess?`if(distance(rdWorld.xz,vec2(${SITE.benchmark.x.toFixed(8)},${SITE.benchmark.z.toFixed(8)}))<0.078)discard;`:'';
      const cutaway=mat.userData.rdOccluder?`
        vec3 rdPlayerView = (viewMatrix * vec4(rdPlayer + vec3(0.0,1.0,0.0),1.0)).xyz;
        vec3 rdTreeView = (viewMatrix * vec4(rdWorld,1.0)).xyz;
        float rdCut = (1.0-smoothstep(1.0,2.4,length(rdTreeView.xy-rdPlayerView.xy))) * step(rdPlayerView.z+0.4,rdTreeView.z) * 0.94;
        diffuseColor.a *= 1.0-rdCut;
      `:'';
      // The physical water plane remains the reading contact. Wet enamel changes
      // at that height, not gradually over the next 60 mm of printed graduations.
      const underwater=mat.userData.rdSubmerged?`float rdDepth = 1.0-smoothstep(rdStage-${GAUGE_CONTACT.halfWidthM.toFixed(4)},rdStage+${GAUGE_CONTACT.halfWidthM.toFixed(4)},rdWorld.y);
        outgoingLight = mix(outgoingLight,vec3(0.09,0.18,0.135),rdDepth*${GAUGE_CONTACT.submergedTint.toFixed(2)});`:'';
      shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`${recess}${cutaway}${underwater}
        float rdVisible = mix(texture2D(rdReveal, clamp((rdWorld.xz + ${REVEAL_HALF.toFixed(1)}) / ${(REVEAL_HALF*2).toFixed(1)}, 0.0, 1.0)).r, 1.0, rdInspect);
        outgoingLight = mix(vec3(0.045,0.060,0.052), outgoingLight, 0.23 + 0.77*rdVisible);
        #include <opaque_fragment>`);
    };
    mat.customProgramCacheKey=()=> `${surfaceKey}-river-duty-discovery-7-${!!mat.userData.rdOccluder}-${!!mat.userData.rdSubmerged}-${!!mat.userData.surveyRecess}`;
  }

  private updateReveal(force=false){
    const r=sightRadius(this.player.position.x,this.player.position.z),n=this.fogSize;
    const px=this.player.position.x,pz=this.player.position.z;
    // Advance the scheduled tick even when its inputs did not change. Camera,
    // animation and water-stage changes do not alter the authored sight rules.
    this.lastReveal=this.elapsed;
    const prior=this.lastRevealInputs;
    if(!force&&prior&&prior.x===px&&prior.z===pz&&prior.radius===r&&prior.size===n&&prior.costs===this.sightCosts)return;
    const origin={x:px,z:pz},point={x:0,z:0};
    const cost=(x:number,z:number)=>this.sightCosts[Math.max(0,Math.min(n-1,Math.round((z+REVEAL_HALF)/(REVEAL_HALF*2)*n)))*n+Math.max(0,Math.min(n-1,Math.round((x+REVEAL_HALF)/(REVEAL_HALF*2)*n)))];
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){
      const wx=x/n*REVEAL_HALF*2-REVEAL_HALF,wz=y/n*REVEAL_HALF*2-REVEAL_HALF,d=Math.hypot(wx-px,wz-pz),i=y*n+x;
      point.x=wx;point.z=wz;
      let visible=d<r?visibilityAt(origin,point,r,cost):0;
      // The whole control, including the obstruction, is revealed on its bank approach.
      if(Math.hypot(px-SITE.control.x,pz-SITE.control.z)<6&&Math.hypot(wx-centre(12),wz-12)<9)visible=1;
      this.discovery[i]=Math.max(this.discovery[i],Math.round(visible*255));
      const v=Math.max(this.discovery[i]*.51,visible*255);this.fogBytes[i*4]=v;this.fogBytes[i*4+1]=v;this.fogBytes[i*4+2]=v;this.fogBytes[i*4+3]=255;
    }this.revealTexture.needsUpdate=true;this.revealRevision++;
    this.lastRevealInputs={x:px,z:pz,radius:r,size:n,costs:this.sightCosts};
  }

  private bindInput(){
    const signal=this.abort.signal;
    window.addEventListener('resize',()=>this.resize(),{signal});
    window.addEventListener('blur',()=>{this.keys.clear();this.worldOrbit.cancel();},{signal});
    document.addEventListener('visibilitychange',()=>{
      this.resetFrameTiming=true;this.frameTime=performance.now();
      this.sampleStart=this.frameTime;this.sampleFrames=0;
      if(document.hidden)this.keys.clear();
      else this.renderer.shadowMap.needsUpdate=true;
    },{signal});
    window.addEventListener('keydown',e=>{
      if(e.defaultPrevented)return;
      if(e.key==='Escape'&&this.cabinetFocus){e.preventDefault();this.focusStationPart(null);return;}
      if(this.surfbeeReview||this.humanReview){if(e.key==='Escape')this.inspectGauge(false);return;}
      if((e.target as HTMLElement)?.closest('input,textarea,select,button,dialog,[role="dialog"]'))return;
      if((e.key==='['||e.key===']')&&!e.repeat){e.preventDefault();this.rotateWorldCamera(e.key==='['?-1:1);return;}
      if((e.key==='PageUp'||e.key==='PageDown')&&this.canOrbitWorld()){e.preventDefault();this.worldOrbit.tilt(e.key==='PageUp'?1:-1);return;}
      if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' ','w','a','s','d','W','A','S','D'].includes(e.key)){e.preventDefault();this.keys.add(e.key.toLowerCase());}
      if(e.key.toLowerCase()==='e'&&!e.repeat&&!this.paused)this.onInteract();
    },{signal});
    window.addEventListener('keyup',e=>this.keys.delete(e.key.toLowerCase()),{signal});
    const pinch=new PinchGesture();let touchStart:PointerEvent|null=null;let touchDragging=false;let suppressClickUntil=0;
    const cancelTouch=()=>{pinch.clear();touchStart=null;touchDragging=false;suppressClickUntil=0;if(this.hs40Gesture){this.hs40Gesture=null;this.setHs40State(this.hs40State);}};
    window.addEventListener('blur',cancelTouch,{signal});
    const pointerDownAction=(e:PointerEvent)=>{
      if(this.worldOrbit.dragging||this.surfbeeReview||this.humanReview||e.button!==0)return;
      const rect=this.canvas.getBoundingClientRect();this.mouse.set((e.clientX-rect.left)/rect.width*2-1,-(e.clientY-rect.top)/rect.height*2+1);
      this.ray.setFromCamera(this.mouse,this.camera);
      if(this.inspectCabinet&&this.station){
        let selected:T.Object3D|null=null;
        let onHs40=false;
        const hits=this.ray.intersectObject(this.station.model,true);
        for(const hit of hits){
          let part:T.Object3D|null=hit.object;
          if(part.userData.siteHistory){this.onSiteHistory();return;}
          if(part.userData.irisKey){
            if(this.cabinetFocus!=='logger')this.focusStationPart('logger');
            else this.pressLoggerKey(part.userData.irisKey as IrisKey);
            return;
          }
          while(part&&part!==this.station.model){
            if(part.name==='iris270_logger'){this.focusStationPart('logger');return;}
            if(part.name==='Victron_SmartSolar_MPPT_75-15'){this.focusStationPart('solar');return;}
            if(part.name==='hs40_bubbler')break;
            part=part.parent;
          }
          // A visible enclosure surface stops selection through its backplate.
          if(!hit.object.userData.irisKey&&!hit.object.userData.siteHistory)break;
        }
        if(import.meta.env.DEV)this.canvas.dataset.hs40Hits=hits.slice(0,12).map(hit=>{
          let n:T.Object3D|null=hit.object;
          while(n&&n!==this.station!.model){if(n.userData.hs40Control)return `${n.name}:${n.userData.hs40Control}`;n=n.parent;}
          return hit.object.name;
        }).join('|');
        for(const hit of hits){
          let control:T.Object3D|null=hit.object;
          while(control&&control!==this.station.model){
            if(control.name==='hs40_bubbler')onHs40=true;
            if(control.userData.hs40Control){selected=control;break;}
            control=control.parent;
          }
          if(selected)break;
        }
        if((selected||onHs40)&&!this.hs40Closeup){this.setHs40Zoomed(true);return;}
        if(!selected&&this.hs40Closeup&&onHs40){return;}
        if(!selected&&this.hs40Closeup){this.setHs40Zoomed(false);return;}
        if(selected){
          const role=selected.userData.hs40Control as string;
          if(role==='bubble_rate_lock'){
            this.onHs40Action({type:'rate-lock',loose:!this.hs40State.rateLockLoose});return;
          }
          if(role==='test_beaker'){
            if(this.hs40State.testPortConnected)this.onHs40Action(this.hs40State.testOrificeImmersed
              ?{type:'count-bubbles'}:{type:'immerse-test-orifice',immersed:true});
            return;
          }
          if(role==='quick_test_port'){
            if(this.hs40State.testPortConnected)this.onHs40Action({type:'disconnect-test-port'});
            return;
          }
          const pivot=role==='pick_up_test_kit'
            ?this.station.model.getObjectByName('hs40_test_kit')??selected:selected;
          this.hs40Gesture={role,pointerId:e.pointerId,startX:e.clientX,startY:e.clientY,
            startRate:this.hs40State.bubbleRateBpm,startAngle:pivot.rotation.z,pivot,
            startLocal:pivot.position.clone(),startWorld:pivot.getWorldPosition(new T.Vector3())};
          if(e.pointerType!=='touch')this.canvas.setPointerCapture(e.pointerId);e.preventDefault();
        }
        return;
      }
      if(this.paused)return;
      const hit=this.ray.intersectObject(this.landscape)[0];
      if(hit)this.route=findPath(this.getPosition(),{x:hit.point.x,z:hit.point.z},true);
    };
    window.addEventListener('click',e=>{if(performance.now()<suppressClickUntil&&(e as PointerEvent).pointerType==='touch'){e.preventDefault();e.stopImmediatePropagation();}},{signal,capture:true});
    window.addEventListener('pointerdown',e=>{
      if(e.target===this.canvas&&e.pointerType!=='touch'&&this.worldOrbit.begin(e.pointerId,e.button,e.clientX,this.canOrbitWorld(),e.clientY)){
        e.preventDefault();this.canvas.setPointerCapture(e.pointerId);this.route=[];this.keys.clear();return;
      }
      if(e.pointerType!=='touch'){if(e.target===this.canvas)pointerDownAction(e);return;}
      const target=e.target as Element;
      const onCanvas=target===this.canvas;
      if(!onCanvas&&(!target.closest('.context-panel,[data-inspection-anchor]')||target.closest('input,textarea,select,dialog')))return;
      if(onCanvas){e.preventDefault();this.canvas.setPointerCapture(e.pointerId);}
      if(pinch.down(e.pointerId,e.clientX,e.clientY)){
        e.preventDefault();e.stopPropagation();suppressClickUntil=Infinity;
        for(const id of pinch.pointerIds)this.canvas.setPointerCapture(id);
        touchStart=null;touchDragging=false;this.route=[];
        if(this.hs40Gesture){this.hs40Gesture=null;this.setHs40State(this.hs40State);}
      }else touchStart=onCanvas?e:null;
    },{signal,capture:true});
    window.addEventListener('pointermove',e=>{
      if(this.worldOrbit.dragging&&!this.canOrbitWorld())this.worldOrbit.cancel();
      if(this.worldOrbit.move(e.pointerId,e.clientX,e.clientY)){e.preventDefault();return;}
      if(e.pointerType==='touch'){
        if(!pinch.count)return;
        const scale=pinch.move(e.pointerId,e.clientX,e.clientY);
        if(scale!==null){e.preventDefault();e.stopPropagation();this.zoomCamera(scale);return;}
        if(pinch.suppressTap)return;
        if(touchStart&&!touchDragging&&this.inspectCabinet&&Math.hypot(e.clientX-touchStart.clientX,e.clientY-touchStart.clientY)>6){touchDragging=true;pointerDownAction(touchStart);}
        if(!touchDragging)return;
      }
      const gesture=this.hs40Gesture;
      if(!gesture||gesture.pointerId!==e.pointerId)return;
      const dx=e.clientX-gesture.startX;
      if(gesture.role==='pick_up_test_kit'||gesture.role==='immerse_test_orifice'){
        const rect=this.canvas.getBoundingClientRect();
        const world=gesture.startWorld.clone();
        world.addScaledVector(new T.Vector3(1,0,0).applyQuaternion(this.camera.quaternion),dx*(this.camera.right-this.camera.left)/rect.width);
        world.addScaledVector(new T.Vector3(0,1,0).applyQuaternion(this.camera.quaternion),-(e.clientY-gesture.startY)*(this.camera.top-this.camera.bottom)/rect.height);
        gesture.pivot.position.copy(gesture.pivot.parent!.worldToLocal(world));
      }else gesture.pivot.rotation.z=T.MathUtils.clamp(gesture.startAngle-dx*.012,-1.57,1.57);
      this.renderer.shadowMap.needsUpdate=true;
    },{signal,capture:true});
    window.addEventListener('pointerup',e=>{
      if(this.worldOrbit.end(e.pointerId)){e.preventDefault();if(this.canvas.hasPointerCapture(e.pointerId))this.canvas.releasePointerCapture(e.pointerId);return;}
      if(e.pointerType==='touch'){
        if(!pinch.count)return;
        const tap=pinch.up(e.pointerId);
        if(!pinch.count&&suppressClickUntil===Infinity)suppressClickUntil=performance.now()+150;
        if(!tap){touchStart=null;touchDragging=false;return;}
        if(touchStart&&!touchDragging)pointerDownAction(touchStart);
        touchStart=null;touchDragging=false;
      }
      const gesture=this.hs40Gesture;
      if(!gesture||gesture.pointerId!==e.pointerId)return;
      this.hs40Gesture=null;
      const dx=e.clientX-gesture.startX;
      if(gesture.role==='pick_up_test_kit'||gesture.role==='immerse_test_orifice'){
        const target=this.station?.model.getObjectByName(this.hs40State.testPortConnected?'hs40_test_beaker':'hs40_test_port_socket');
        const rect=this.canvas.getBoundingClientRect();
        if(target){
          const pos=target.getWorldPosition(new T.Vector3()).project(this.camera);
          const x=rect.left+(pos.x+1)*rect.width/2,y=rect.top+(1-pos.y)*rect.height/2;
          if(Math.hypot(e.clientX-x,e.clientY-y)<72)this.onHs40Action(this.hs40State.testPortConnected
            ?{type:'immerse-test-orifice',immersed:true}:{type:'connect-test-port'});
        }
        this.setHs40State(this.hs40State);return;
      }
      if(gesture.role==='river_line_open_close_purge'){
        const positions=['open','close','purge'] as const;
        const current=positions.indexOf(this.hs40State.riverValve);
        const target=Math.abs(dx)>22
          ?positions[T.MathUtils.clamp(current+(dx>0?1:-1),0,2)]
          :this.hs40State.riverValve==='open'?'close'
            :this.hs40State.riverValve==='purge'?'close'
              :this.hs40State.safeToOpenAtMs!==null?'open':'purge';
        this.onHs40Action({type:'river-valve',position:target});
      }else if(gesture.role==='calibrate_open'){
        const position=Math.abs(dx)>22?(dx>0?'calibrate':'open')
          :(this.hs40State.calibrateValve==='open'?'calibrate':'open');
        this.onHs40Action({type:'calibrate-valve',position});
      }else if(gesture.role==='bubble_rate_adjustment'){
        if(Math.abs(dx)>4){
          const bpm=T.MathUtils.clamp(gesture.startRate+Math.round(dx/4),1,45);
          this.onHs40Action({type:'set-bubble-rate',bpm});
        }else this.onHs40Action({type:'set-bubble-rate',bpm:gesture.startRate});
      }
      this.setHs40State(this.hs40State);
    },{signal,capture:true});
    window.addEventListener('pointercancel',e=>{
      this.worldOrbit.end(e.pointerId);
      if(e.pointerType==='touch'){pinch.up(e.pointerId);touchStart=null;touchDragging=false;if(!pinch.count&&suppressClickUntil===Infinity)suppressClickUntil=performance.now()+150;}
      if(this.hs40Gesture?.pointerId===e.pointerId){this.hs40Gesture=null;this.setHs40State(this.hs40State);}
    },{signal,capture:true});
    this.canvas.addEventListener('wheel',e=>{if(this.inspectSurveySight)return;e.preventDefault();this.zoomCamera(Math.exp(e.deltaY*.0015));},{signal,passive:false});
    this.canvas.addEventListener('auxclick',e=>{if(e.button===1)e.preventDefault();},{signal});
  }

  private worldOrbit=new WorldCameraOrbit();
  private canOrbitWorld(){
    return !this.paused&&!this.inspect&&!this.inspectMark&&!this.inspectFind&&!this.inspectGco&&!this.inspectSurveySight&&!this.inspectCabinet&&!this.surfbeeReview&&!this.humanReview;
  }
  rotateWorldCamera(direction=1){if(this.canOrbitWorld())this.worldOrbit.cycle(direction);}

  private zoomCamera(scale:number){
    if(this.inspectSurveySight)return;
    const inspecting=this.inspect||this.inspectMark||this.inspectFind||this.inspectGco||this.surfbeeReview||this.humanReview||this.inspectCabinet;
    if(inspecting)this.inspectionMagnification=T.MathUtils.clamp(this.inspectionMagnification/scale,.5,6);
    else this.orthoHeight=T.MathUtils.clamp(this.orthoHeight*scale,2.4,45);
    this.resize();
  }

  private resize(){
    const zoomMode=this.inspectCabinet?`cabinet-${this.cabinetFocus}`:this.inspect?'gauge':this.inspectMark??this.inspectFind??(this.inspectGco?'gco':this.inspectSurveySight?'survey':this.humanReview?'human':this.surfbeeReview?'surfbee':'world');
    if(zoomMode!==this.cameraZoomMode){this.cameraZoomMode=zoomMode;this.inspectionMagnification=1;}
    this.camera.zoom=zoomMode==='world'||zoomMode==='survey'?1:this.inspectionMagnification;
    document.body.classList.toggle('camera-inspection',zoomMode!=='world'&&zoomMode!=='survey');
    const width=this.canvas.clientWidth||window.innerWidth,height=this.canvas.clientHeight||window.innerHeight;
    const markArea=Math.max(160,width-402),markSpan=this.inspectMark==='benchmark'?.48:.19;
    const smallFind=this.inspectFind==='lost-meter'||this.inspectFind==='field-diary',findSpan=smallFind?.36:this.inspectFind==='chart-recorder'?1.75:this.inspectFind==='old-cableway'?2.7:this.inspectFind==='signpost'?2.2:.75;
    const stationFrame=this.inspectCabinet?(this.anchoredInspectionTools
      ?{half:Math.max(.95,1.85*height/(2*Math.max(240,width-96)),1.3*height/(2*Math.max(240,height-180))),offsetX:0,offsetY:-24,below:false}
      :stationInspectionFrame(width,height,this.stationPanelSize.width,this.stationPanelSize.height)):null;
    if(stationFrame&&this.cabinetFocus){
      const dimensions=this.cabinetFocus==='hs40'?[.44,.65]:this.cabinetFocus==='logger'?[.18,.24]:this.cabinetFocus==='sensor'?[.20,.14]:[.20,.20];
      stationFrame.half=Math.max(dimensions[1]*.65,dimensions[0]*height/(2*Math.max(200,width-120)));
      stationFrame.offsetY=-12;
    }
    const diaryFrame=this.inspectFind==='field-diary'?diaryInspectionFrame(width,height,this.diaryOpen):null;
    const humanHalf=this.humanReview?.face?Math.max(.28,.24*height/width):Math.max(1.5,.7*height/width);
    this.renderer.setSize(width,height,false);const half=stationFrame?.half??(this.inspectSurveySight?1.35:this.inspectGco?Math.max(.85,1.7*height/(markArea*1.8)):this.humanReview?humanHalf:this.surfbeeReview?Math.max(1.25,1.25*height/width):diaryFrame?.half??(this.inspect?.22:this.inspectFind?Math.max(smallFind?.30:this.inspectFind==='chart-recorder'?1:this.inspectFind==='old-cableway'?1.4:this.inspectFind==='signpost'?1.15:.65,findSpan*height/(markArea*1.8)):this.inspectMark?Math.max(this.inspectMark==='benchmark'?.36:.19,markSpan*height/(markArea*1.8)):this.orthoHeight/2)),aspect=width/height;
    this.camera.left=-half*aspect;this.camera.right=half*aspect;this.camera.top=half;this.camera.bottom=-half;
    if(stationFrame)this.camera.setViewOffset(width,height,stationFrame.offsetX,stationFrame.offsetY,width,height);
    else if(diaryFrame)this.camera.setViewOffset(width,height,diaryFrame.offsetX,diaryFrame.offsetY,width,height);
    else if((this.inspect||this.inspectMark||this.inspectFind||this.inspectGco)&&!this.anchoredInspectionTools)this.camera.setViewOffset(width,height,Math.min(194,width*.25),0,width,height);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    const rect=this.canvas.getBoundingClientRect();
    this.inspectionViewport={left:rect.left,top:rect.top,width:rect.width,height:rect.height};
  }

  private renderScene(forceShadows=false){
    const now=performance.now();
    if(this.lighting?.update(this.player.position))this.renderer.shadowMap.needsUpdate=true;
    // Keep the full shadow map, but avoid rebuilding it for every animation frame.
    if(forceShadows||this.renderer.shadowMap.needsUpdate||now-this.lastShadowRefresh>=SHADOW_INTERVAL_MS){
      this.renderer.shadowMap.needsUpdate=true;this.lastShadowRefresh=now;
    }
    this.camera.updateMatrixWorld();
    this.understorey.update(this.player.position,this.camera);
    updateSceneryVisibility(this.scene,this.camera);
    this.renderer.render(this.scene,this.camera);
  }

  private frame(){
    if(this.disposed)return;const now=performance.now();
    if(document.hidden||this.renderingSuspended){
      this.frameTime=now;this.sampleStart=now;this.sampleFrames=0;this.resetFrameTiming=true;return;
    }
    const dt=this.resetFrameTiming?0:Math.min((now-this.frameTime)/1000,.045);
    if(this.resetFrameTiming){this.sampleStart=now;this.sampleFrames=0;this.resetFrameTiming=false;}
    this.frameTime=now;this.elapsed+=dt;
    let moving=false;
    if(!this.paused&&!this.worldOrbit.dragging&&!this.inspectSurveySight&&!this.surfbeeReview&&!this.humanReview&&!this.fieldMeter.sampling&&this.castTime<=0){
      const kx=(this.keys.has('d')||this.keys.has('arrowright')?1:0)-(this.keys.has('a')||this.keys.has('arrowleft')?1:0);
      const ky=(this.keys.has('s')||this.keys.has('arrowdown')?1:0)-(this.keys.has('w')||this.keys.has('arrowup')?1:0);
      let dx=0,dz=0;
      if(kx||ky){this.route=[];const direction=screenWalkDirection(kx,ky,this.worldOrbit.yaw);dx=direction.x;dz=direction.z;}
      else if(this.route.length){const dest=this.route[0];dx=dest.x-this.player.position.x;dz=dest.z-this.player.position.z;const d=Math.hypot(dx,dz);if(d<.15){if(walkable(dest.x,dest.z,true)){this.player.position.x=dest.x;this.player.position.z=dest.z;}this.route.shift();dx=dz=0;}else{dx/=d;dz/=d;}}
      const speed=3.5*dt,px=this.player.position.x,pz=this.player.position.z,access=true;
      if(dx||dz){
        if(walkable(px+dx*speed,pz+dz*speed,access)){this.player.position.x+=dx*speed;this.player.position.z+=dz*speed;moving=true;}
        else if(walkable(px+dx*speed,pz,access)){this.player.position.x+=dx*speed;moving=true;}
        else if(walkable(px,pz+dz*speed,access)){this.player.position.z+=dz*speed;moving=true;}
        else this.route=[];
        if(moving)this.player.rotation.y=Math.atan2(dx,dz);
      }
    }
    if(!this.humanReview?.locomotion)this.player.position.y=terrainHeight(this.player.position.x,this.player.position.z);
    this.sound.update(this.player.position,moving,this.elapsed);
    this.updateYowie(dt);
    if(this.humanReview){
      const locomotion=this.humanReview.locomotion;
      if(locomotion){
        if(locomotion.at===undefined){
          stepHumanLocomotionReview(this.player,(this.elapsed-locomotion.start)%4.3,locomotion.origin,locomotion.ground,locomotion.mode);
          // Show the real controller as a stationary review, without moving
          // the visit player through obstacles or discovery/hazard regions.
          this.player.position.x=locomotion.origin.x;this.player.position.z=locomotion.origin.z;
          this.player.updateMatrixWorld(true);
        }
      }else{
        this.player.position.y+=animateHuman(this.player,this.elapsed,this.humanReview.walking??moving);
        plantHumanFeet(this.player,terrainHeight);
      }
    }else animateHumanLocomotion(this.player,this.elapsed,moving,terrainHeight);
    if(import.meta.env.DEV&&this.humanReview?.blink!==undefined)setHumanBlink(this.player,this.humanReview.blink);
    this.fieldMeter.update(this.elapsed,this.reduced);
    if(this.surveyCover){const opened=this.inspectMark==='benchmark'||!!this.state?.inspected.benchmark;this.surveyCover.rotation.x=T.MathUtils.damp(this.surveyCover.rotation.x,opened?-1.92:0,9,this.reduced?1:dt);}
    this.ring.position.copy(this.player.position);this.ring.position.y=terrainHeight(this.player.position.x,this.player.position.z)+.045;
    if(this.station){
      this.station.door.rotation.y=T.MathUtils.damp(this.station.door.rotation.y,this.inspectCabinet?-1.95:0,10,this.reduced?1:dt);
      updateStationTransmissionVisibility(this.station,this.inspectCabinet);
    }
    this.ring.visible=!this.inspectCabinet&&!this.inspect&&!this.inspectMark&&!this.inspectFind&&!this.inspectGco&&!this.inspectSurveySight&&!this.surfbeeReview&&!this.humanReview;
    this.river.update(this.elapsed,this.stage,this.reduced);
    this.riverHabitat.update(this.elapsed,this.stage,this.reduced);
    this.gco?.update(dt,waterSurfaceLevel(-2.7,this.stage),this.reduced);
    this.updateHs40Indicators();
    this.wildlife.update(dt,this.elapsed,this.player.position,this.reduced,this.stage,true);
    if(!this.paused&&!this.snakeCaught&&!this.state?.finished&&this.wildlife.snakeContact(this.player.position)){
      this.snakeCaught=true;this.route=[];this.keys.clear();this.onSnake();
    }
    if(!this.paused&&!this.snakeCaught&&!this.dropBearCaught&&!this.state?.finished&&this.wildlife.dropBearContact(this.player.position)){
      this.dropBearCaught=true;this.route=[];this.keys.clear();this.onDropBear();
    }
    this.animateDeployment(dt);
    this.animateDiscoveries(dt);
    if(this.elapsed-this.lastReveal>.32)this.updateReveal();
    if(this.inspectSurveySight){
      this.positionSurveyCamera();
    }else if(this.inspectCabinet&&this.station){
      const target=this.cabinetFocus&&this.cabinetTarget?this.cabinetTarget:this.station.model.position.clone().add(new T.Vector3(-.20,1.65,.1));
      this.camera.position.copy(target).add(new T.Vector3(this.cabinetFocus?.15:.65,this.cabinetFocus?.06:.26,3.5));this.camera.lookAt(target);
    }else if(this.humanReview){
      const target=this.player.position.clone().add(new T.Vector3(0,this.humanReview.face?1.66:.76,0));
      const offset=new T.Vector3(this.humanReview.side?3:.4,.15,this.humanReview.side?.2:3).applyAxisAngle(new T.Vector3(0,1,0),this.player.rotation.y);
      this.camera.position.copy(target).add(offset);this.camera.lookAt(target);
    }else if(this.surfbeeReview){
      const target=this.deployment.position.clone().add(new T.Vector3(0,.12,0));
      this.camera.position.copy(target).add(new T.Vector3(1.8,1.6,2.2));this.camera.lookAt(target);
    }else if(this.inspectGco){
      const point=ORIFICE_INSTALLATION.chamber;
      const target=new T.Vector3(point.x+.13,(point.y+.055+this.stage)/2,point.z);
      this.camera.position.copy(target).add(new T.Vector3(.48,.34,2.35));this.camera.lookAt(target);
    }else if(this.inspect){
      const target=this.plateBase.clone().add(new T.Vector3(0,this.stage+.075,0));
      const front=new T.Vector3(0,0,1).applyAxisAngle(new T.Vector3(0,1,0),this.plate.rotation.y);
      this.camera.position.copy(target).addScaledVector(front,2.8).add(new T.Vector3(0,.95,0));this.camera.lookAt(target);
    }else if(this.inspectFind){
      const prop=this.discoveryProps.get(this.inspectFind)!;
      const target=prop.position.clone().add(new T.Vector3(this.inspectFind==='chart-recorder'?-.15:0,this.inspectFind==='lost-meter'?.09:this.inspectFind==='field-diary'?.05:this.inspectFind==='chart-recorder'?.20:this.inspectFind==='signpost'?1.05:.27,this.inspectFind==='lost-meter'?-.035:0));
      if(this.inspectFind==='old-cableway'){const point=prop.userData.inspectionTarget;target.set(point.x,point.y,point.z);}
      if(this.inspectFind==='field-diary'){
        const frame=diaryInspectionFrame(this.canvas.clientWidth,this.canvas.clientHeight,this.diaryOpen);
        target.copy(prop.position).add(new T.Vector3(frame.targetX,frame.targetY,frame.targetZ));
      }
      this.camera.position.copy(target).add(this.inspectFind==='field-diary'&&this.diaryOpen?new T.Vector3(0,2,.12):this.inspectFind==='old-cableway'?new T.Vector3(-1,1.3,2):this.inspectFind==='signpost'?new T.Vector3(-2,.7,1):this.inspectFind==='chart-recorder'?new T.Vector3(.5,.65,1.8):new T.Vector3(.8,1.0,1.2));this.camera.lookAt(target);
    }else if(this.inspectMark){
      const point=SITE[this.inspectMark],level=SURVEY_MARKS[this.inspectMark].contactElevation;
      const target=new T.Vector3(point.x,level+(this.inspectMark==='benchmark'?0:.045),point.z);
      this.camera.position.copy(target).add(this.inspectMark==='benchmark'?new T.Vector3(.18,.85,.24):new T.Vector3(.40,.66,.62));this.camera.lookAt(target);
    }else{
      const flowPlaying=this.flowReviewStart>=0||this.deploymentTime>0&&this.state?.gauging.attempts.at(-1)?.methodId==='adv';
      // Follow the operator's body at its actual ground height. A sideways
      // offset or follow lag pushes them out of the frame at close zoom.
      this.focus.copy((flowPlaying?this.flowOperator:this.player).position).add(new T.Vector3(0,.8,0));
      const offset=cameraOrbitOffset(this.worldOrbit.yaw,this.worldOrbit.elevation);
      this.camera.position.set(this.focus.x+offset.x,this.focus.y+offset.y,this.focus.z+offset.z);this.camera.lookAt(this.focus);
    }
    for(const glow of this.discoveryGlows)glow.update(this.player.position,this.camera,this.elapsed,this.reduced,this.inspect||!!this.inspectMark||!!this.inspectFind||this.inspectGco||!!this.inspectSurveySight||this.inspectCabinet);
    if(import.meta.env.DEV&&this.hs40Closeup&&this.station){
      this.camera.updateMatrixWorld();this.station.model.updateMatrixWorld(true);
      for(const [name,key] of [['hs40_test_kit','hs40KitScreen'],['hs40_test_port_socket','hs40PortScreen'],['hs40_test_beaker','hs40BeakerScreen']] as const){
        const part=this.station.model.getObjectByName(name);
        if(part){const p=new T.Box3().setFromObject(part).getCenter(new T.Vector3()).project(this.camera);
          this.canvas.dataset[key]=`${Math.round((p.x+1)*this.canvas.clientWidth/2)},${Math.round((1-p.y)*this.canvas.clientHeight/2)}`;}
      }
    }
    const occupation=this.nearbySurveyOccupation();
    const position=occupation&&this.surveyOccupationPosition(occupation);
    const occupationSite=occupation&&position?{...SITE[occupation===1?'benchmark':'benchmark-2'],...position,name:`Level setup ${occupation}`,radius:SURVEY_OCCUPATION_INTERACTION_RADIUS_M}:null;
    const site=this.castTime>0||this.inspectSurveySight||this.surfbeeReview||this.humanReview?null:occupationSite??nearestSite(this.player.position.x,this.player.position.z);
    this.screenVec.copy(this.inspectMark?vec(SITE[this.inspectMark],SURVEY_MARKS[this.inspectMark].contactElevation):this.inspect?this.plateBase:this.player.position).add(new T.Vector3(0,this.inspectMark?.04:this.inspect?this.stage+.075:2.12,0)).project(this.camera);
    this.onContext(site,{x:(this.screenVec.x*.5+.5)*this.canvas.clientWidth+(this.inspect?Math.max(80,this.canvas.clientHeight*PLATE.widthM/.44/2-14):0),y:(-.5*this.screenVec.y+.5)*this.canvas.clientHeight});
    this.renderScene();
    if(++this.sampleFrames&&now-this.sampleStart>1500){
      this.canvas.dataset.renderFps=String(Math.round(this.sampleFrames*1000/(now-this.sampleStart)));
      this.canvas.dataset.renderCalls=String(this.renderer.info.render.calls);
      this.canvas.dataset.renderTriangles=String(this.renderer.info.render.triangles);
      this.canvas.dataset.playerPosition=`${this.player.position.x.toFixed(2)},${this.player.position.z.toFixed(2)}`;
      this.sampleStart=now;this.sampleFrames=0;
    }
  }

  private animateDeployment(dt:number){
    if(this.surfbeeReview||this.inspectSurveySight)return;
    if(this.flowReviewStart>=0){
      const elapsed=this.elapsed-this.flowReviewStart;
      if(elapsed>=FLOWTRACKER_PREVIEW_DURATION){this.flowReviewStart=-1;this.wadingRod.visible=false;this.flowOperator.visible=false;this.flowTagline.setActive(false);this.player.visible=true;}
      else{this.placeFlowEquipment(elapsed);return;}
    }
    if(this.deploymentTime<=0)return;
    this.deploymentTime=Math.max(0,this.deploymentTime-dt);
    const attempt=this.state?.gauging.attempts.at(-1);if(!attempt)return;
    const z=SITE[attempt.sectionId==='shallow'?'shallow-section':'deep-section'].z;
    if(attempt.methodId==='adcp'){
      this.deploymentCorridor??=surfbeeCorridor(z,this.deploymentEnvelope,westBank,eastBank);
      const pose=surfbeePose(SURFBEE_DURATION-this.deploymentTime,this.stage,z,this.deploymentEnvelope,this.deploymentCorridor);
      this.deployment.position.set(pose.x,pose.y,pose.z);this.deployment.rotation.y=pose.heading;
      if(!this.reduced)for(const propeller of this.deploymentPropellers)propeller.rotateZ(dt*19);
    }else this.placeFlowEquipment(FLOWTRACKER_PREVIEW_DURATION-this.deploymentTime);
    if(!this.deploymentTime){this.deployment.visible=false;this.wadingRod.visible=false;this.flowOperator.visible=false;this.flowTagline.setActive(false);this.player.visible=true;}
  }

  private placeFlowEquipment(elapsed:number){
    const pose=this.flowTagline.pose(elapsed,FLOWTRACKER_PREVIEW_DURATION);
    this.wadingRod.position.set(pose.rod.x,pose.bedY,pose.rod.z);
    for(const part of this.probeParts)part.object.position.y=part.base+pose.depthM*.4-.2;
    this.flowOperator.position.set(pose.operator.x,terrainHeight(pose.operator.x,pose.operator.z),pose.operator.z);
    this.flowOperator.rotation.y=Math.atan2(pose.rod.x-pose.operator.x,pose.rod.z-pose.operator.z);
    this.flowOperator.position.y+=animateHuman(this.flowOperator,this.elapsed,!pose.measuring&&!this.reduced);
    plantHumanFeet(this.flowOperator,terrainHeight);
    this.flowTagline.setActive(true);this.wadingRod.visible=true;this.flowOperator.visible=true;
    this.player.visible=false;
  }

  castLine(cast:number){
    if(this.castTime>0||this.state?.finished)return;
    this.castTime=5.5;this.castNumber=cast;this.route=[];this.keys.clear();
    this.wildlife.disturbFishAt(eastBank(SITE.fishing.z)-2.1,SITE.fishing.z-.7,this.elapsed);
    this.discoveryProps.get('fishing')!.getObjectByName('fishing_line')!.visible=false;
    this.fishingFloat.visible=true;this.fishingLine.visible=true;this.fishingRipple.visible=true;
    this.sound.playDiscovery('cast');
  }
  playDiscovery(kind:'meter'|'boot'|'diary'|'recorder'){
    if(kind==='meter'){this.meterSpin=3;this.sound.playDiscovery('meter');}
    else if(kind==='boot'){this.bootTip=1.6;this.sound.playDiscovery('catch');}
    else if(kind==='diary'){this.diaryOpen=!this.diaryOpen;if(this.inspectFind==='field-diary')this.resize();}
    else this.recorderOpen=!this.recorderOpen;
  }
  isDiscoveryOpen(kind:'diary'|'recorder'){return kind==='diary'?this.diaryOpen:this.recorderOpen;}
  diaryPage(){return {index:this.discoveryProps.get('field-diary')?.userData.pageIndex??0,count:FIELD_DIARY_PAGES.length};}
  turnDiaryPage(direction:-1|1){
    if(!this.diaryOpen)return this.diaryPage().index;
    const diary=this.discoveryProps.get('field-diary');
    return diary?setFieldDiaryPage(diary,this.diaryPage().index+direction):0;
  }
  recorderStep(){return this.recorderTurns;}
  advanceRecorderChart(){if(this.recorderOpen)this.recorderTurns=Math.min(3,this.recorderTurns+1);return this.recorderTurns;}
  private animateDiscoveries(dt:number){
    const cover=this.discoveryProps.get('field-diary')?.getObjectByName('diary_cover');
    if(cover)cover.rotation.z=T.MathUtils.damp(cover.rotation.z,this.diaryOpen?2.35:.13,8,this.reduced?1:dt);
    const door=this.discoveryProps.get('chart-recorder')?.getObjectByName('recorder_door');
    if(door)door.rotation.y=T.MathUtils.damp(door.rotation.y,this.recorderOpen?-1.8:0,8,this.reduced?1:dt);
    const chart=this.discoveryProps.get('chart-recorder')?.getObjectByName('recorder_chart_drum');
    if(chart)chart.rotation.x=T.MathUtils.damp(chart.rotation.x,-this.recorderTurns*Math.PI/2,7,this.reduced?1:dt);
    const rotor=this.discoveryProps.get('lost-meter')?.getObjectByName('meter_propeller');
    if(rotor&&this.meterSpin>0){if(!this.reduced)rotor.rotation.x+=dt*this.meterSpin*12;this.meterSpin=Math.max(0,this.meterSpin-dt);}
    const boot=this.discoveryProps.get('flood-boot');
    if(boot){this.bootTip=Math.max(0,this.bootTip-dt);boot.rotation.z=this.reduced?0:Math.sin(Math.min(1,this.bootTip/1.6)*Math.PI)*-.35;}
    if(this.castTime<=0)return;
    // Paused panels and background tabs never complete a hidden cast.
    if(this.paused)return;
    const before=this.castTime;this.castTime=Math.max(0,this.castTime-dt);
    const elapsed=5.5-this.castTime,progress=this.reduced?1:Math.min(1,elapsed/.8);
    const nook=this.discoveryProps.get('fishing')!,rod=nook.getObjectByName('fishing_rod');
    if(rod)rod.rotation.z=this.reduced?0:Math.sin(progress*Math.PI)*.3+(elapsed>4.2?Math.sin(elapsed*9)*.035:0);
    nook.updateMatrixWorld(true);
    const tip=new T.Vector3(1.03,1.56,0).applyMatrix4(rod?.matrixWorld??nook.matrixWorld);
    const waterLevel=waterSurfaceLevel(SITE.fishing.z-.7,this.stage);
    const target=new T.Vector3(eastBank(SITE.fishing.z)-2.1,waterLevel+.03,SITE.fishing.z-.7);
    this.fishingFloat.position.copy(tip).lerp(target,progress);
    if(!this.reduced)this.fishingFloat.position.y+=Math.sin(progress*Math.PI)*.65+Math.sin(elapsed*5)*.015;
    const points=this.fishingLine.geometry.attributes.position as T.BufferAttribute;
    points.setXYZ(0,tip.x,tip.y,tip.z);points.setXYZ(1,this.fishingFloat.position.x,this.fishingFloat.position.y,this.fishingFloat.position.z);points.needsUpdate=true;
    this.fishingRipple.position.copy(target);this.fishingRipple.position.y=waterLevel+.008;
    this.fishingRipple.scale.setScalar(this.reduced?1:1+(elapsed%1.4)*1.9);
    (this.fishingRipple.material as T.MeshBasicMaterial).opacity=this.reduced?.16:.38*(1-(elapsed%1.4)/1.4);
    if(before>1.25&&this.castTime<=1.25)this.sound.playDiscovery('reel');
    if(!this.castTime){
      this.fishingFloat.visible=false;this.fishingLine.visible=false;this.fishingRipple.visible=false;
      if(rod)rod.rotation.z=0;
      nook.getObjectByName('fishing_line')!.visible=true;
      this.sound.playDiscovery('catch');this.onFishingResult(fishingResult(this.castNumber));
    }
  }

  setVisit(state:VisitState){
    if (!state.activeLevelRun || state.activeLevelRun.revision !== state.observationRevision || state.finished) this.setSurveySight(null);
    const previous=this.state;
    if(this.surfbeeReview||this.humanReview)this.inspectGauge(false);
    if(this.state&&this.state.runId!==state.runId){
      this.player.position.copy(vec(START,terrainHeight(START.x,START.z)));
      this.focus.copy(this.player.position);this.route=[];this.keys.clear();
      this.discovery.fill(0);this.fogBytes.fill(0);this.lastReveal=-100;this.lastRevealInputs=null;
      this.inspectGauge(false);this.paused=false;
      this.wildlife?.reset();
      this.yowie.visible=false;this.yowieTime=-1;this.yowieCaught=false;this.snakeCaught=false;this.dropBearCaught=false;this.sound.reset();delete this.canvas.dataset.yowie;
      this.measurementId='';this.deploymentTime=0;this.flowReviewStart=-1;
      this.castTime=0;this.meterSpin=0;this.bootTip=0;this.diaryOpen=false;this.recorderOpen=false;this.recorderTurns=0;const diary=this.discoveryProps.get('field-diary');if(diary)setFieldDiaryPage(diary,0);this.fishingFloat.visible=false;this.fishingLine.visible=false;this.fishingRipple.visible=false;
      const nook=this.discoveryProps.get('fishing');if(nook){nook.getObjectByName('fishing_line')!.visible=true;nook.getObjectByName('fishing_rod')!.rotation.z=0;}
      this.deployment.visible=false;this.wadingRod.visible=false;this.flowOperator.visible=false;this.flowTagline.setActive(false);this.player.visible=true;
      this.fieldMeter?.reset();
    }
    this.state=state;this.updateStationDisplay(state);this.stage=currentWaterStageMm(state)/1000;
    if(state.activeLevelRun?.occupations||previous?.activeLevelRun?.occupations)this.setSurveySight(this.inspectSurveySight);
    if(this.flowTagline&&Math.abs(this.flowTagline.transect.stage-this.stage)>.0001){
      this.flowTagline.dispose();this.flowTagline=createFlowTrackerTagline(this.scene,waterSurfaceLevel,this.stage);
    }
    for(const material of this.fogMaterials){if(material.userData.rdUniforms)material.userData.rdUniforms.rdStage.value=this.stage;}
    this.plate.position.y=state.adjustmentMm/1000;
    if(this.log)this.log.visible=state.control.condition!=='cleared';
    if(this.carry)this.carry.visible=!!state.carriedGaugingMethod||!!state.instrument.selectedSpareId&&!state.instrument.exchangeComplete||state.instrument.exchangeComplete&&!state.instrument.removedInstrumentReturned;
    if(this.fieldMeter){
      this.fieldMeter.setCarried(state.gauging.fieldMeterCarried);
      if(!previous||previous.runId===state.runId){
        for(const section of ['shallow','deep'] as const){
          const observation=state.gauging.spotChecks[section];
          if(observation&&!previous?.gauging.spotChecks[section]){
            const landmark=SITE[section==='shallow'?'shallow-section':'deep-section'];
            const z=T.MathUtils.clamp(this.player.position.z,landmark.z-1,landmark.z+1);
            const x=westBank(z)+.45;
            const level=waterSurfaceLevel(z,this.stage);
            const immersion=Math.min(.065,Math.max(.015,level-terrainHeight(x,z)-.025));
            this.route=[];this.keys.clear();
            this.player.rotation.y=Math.atan2(x-this.player.position.x,z-this.player.position.z);
            this.fieldMeter.showObservation(observation,this.elapsed,new T.Vector3(x,level-immersion,z),level);
          }
        }
      }
    }
    if(this.deployment){const a=state.gauging.attempts.at(-1);
      if(a&&a.id!==this.measurementId){this.measurementId=a.id;this.deploymentCorridor=null;this.deploymentTime=a.suitable?(a.methodId==='adv'?FLOWTRACKER_PREVIEW_DURATION:SURFBEE_DURATION):0;this.deployment.visible=a.suitable&&a.methodId==='adcp';this.wadingRod.visible=a.suitable&&a.methodId==='adv';this.flowOperator.visible=a.suitable&&a.methodId==='adv';this.flowTagline.setActive(this.flowOperator.visible);if(this.deploymentTime)this.animateDeployment(0);}
      if(state.finished){this.deploymentTime=0;this.deployment.visible=false;this.wadingRod.visible=false;this.flowOperator.visible=false;this.flowTagline.setActive(false);this.player.visible=true;}
    }
    this.renderer.shadowMap.needsUpdate=true;
  }
  setPaused(paused:boolean){this.paused=paused;this.keys.clear();if(paused)this.route=[];}
  setHs40State(state:Hs40State){
    const previousRate=this.hs40State.bubbleRateBpm;
    this.hs40State=state;
    if(this.station){
      const pivots:[string,string][]=[
        ['hs40_river_valve_handle',state.riverValve],
        ['hs40_calibrate_valve_handle',state.calibrateValve],
      ];
      for(const [name,position] of pivots){
        const pivot=this.station.model.getObjectByName(name);
        const radians=pivot?.userData.positionRadians?.[position];
        if(pivot&&typeof radians==='number')pivot.rotation.z=-radians;
      }
      const rate=this.station.model.getObjectByName('hs40_bubble_rate_knob');
      if(rate)rate.rotation.z=-(state.bubbleRateBpm-30)/30*Math.PI*.65;
      const lock=this.station.model.getObjectByName('hs40_rate_lock_screw');
      if(lock)lock.rotation.z=state.rateLockLoose?-.65:0;
      const kit=this.station.model.getObjectByName('hs40_test_kit');
      if(kit&&!this.hs40Gesture){
        const parked=kit.userData.parkedLocalBlender as number[]|undefined;
        if(state.testPortConnected)kit.position.set(.052,.417,.068);
        else if(parked?.length===3)kit.position.set(parked[0],parked[2],.16);
      }
      if(this.hs40Beaker)this.hs40Beaker.visible=state.testPortConnected;
      if(this.hs40TestHose)this.hs40TestHose.visible=state.testPortConnected;
      this.hs40KitPick?.layers.set(state.testPortConnected?1:0);
      const orifice=this.station.model.getObjectByName('hs40_test_orifice');
      if(orifice&&this.hs40OrificeRest){
        if(state.testOrificeImmersed&&this.hs40Beaker){
          this.station.model.updateMatrixWorld(true);
          const target=this.hs40Beaker.localToWorld(new T.Vector3(0,.044,0));
          orifice.position.copy(orifice.parent!.worldToLocal(target));
        }else orifice.position.copy(this.hs40OrificeRest);
      }
      this.updateHs40Indicators();
    }
    if(previousRate!==state.bubbleRateBpm)this.gco?.setRateBpm(state.bubbleRateBpm);
    this.renderer.shadowMap.needsUpdate=true;
  }
  private updateHs40Indicators(){
    if(!this.station)return;
    const now=performance.now();
    const pressure=hs40PressureKpa(this.hs40State,now);
    const needle=this.station.model.getObjectByName('hs40_receiver_needle');
    if(needle)needle.rotation.z=-(-2.27+T.MathUtils.clamp(pressure/1000,0,1)*4.54);
    const lamp=this.station.model.getObjectByName('hs40_controller_status_led');
    updateHs40StatusLed(lamp??null,hs40LedMode(this.hs40State,now));
    if(this.hs40BeakerBubble){
      this.hs40BeakerBubble.visible=this.hs40State.testOrificeImmersed;
      const phase=(this.elapsed*this.hs40State.bubbleRateBpm/60)%1;
      this.hs40BeakerBubble.position.set(Math.sin(this.elapsed*3)*.003,.016+phase*.055,.005);
      this.hs40BeakerBubble.scale.setScalar(.65+phase*.7);
    }
  }
  inspectStation(){this.endSurveyInspection();this.endSurfbeeReview();this.humanReview=null;this.hs40Closeup=false;this.cabinetFocus=null;this.inspect=false;this.inspectMark=null;this.inspectFind=null;this.inspectGco=false;this.inspectCabinet=true;this.updateInspection();}
  stationFocus(){return this.inspectCabinet?this.cabinetFocus:null;}
  focusStationPart(part:'hs40'|'logger'|'sensor'|'solar'|null){
    if(!this.inspectCabinet)return;
    this.cabinetFocus=part;this.hs40Closeup=part==='hs40';
    const names={hs40:'hs40_bubbler',logger:'iris270_logger',sensor:'wl3100_screen',solar:'Victron_SmartSolar_MPPT_75-15'};
    const item=part?this.station?.model.getObjectByName(names[part]):null;
    this.cabinetTarget=null;
    if(item){
      item.updateWorldMatrix(true,true);
      // Focus the instrument itself. Its test kit and hoses extend beyond it.
      this.cabinetTarget=part==='hs40'?item.localToWorld(new T.Vector3(0,.325,.08)):new T.Box3().setFromObject(item).getCenter(new T.Vector3());
    }
    this.inspectionMagnification=1;this.resize();this.onHs40ZoomChange();
  }
  pressLoggerKey(key:IrisKey){this.irisMenu=pressIrisKey(this.irisMenu,key);if(this.state)this.updateStationDisplay(this.state);}
  isHs40Zoomed(){return this.inspectCabinet&&this.hs40Closeup;}
  setHs40Zoomed(zoomed:boolean){
    if(!this.inspectCabinet||this.hs40Closeup===zoomed)return;
    this.focusStationPart(zoomed?'hs40':null);
  }
  setStationPanelSize(width:number,height:number){
    if(!this.inspectCabinet||this.stationPanelSize.width===width&&this.stationPanelSize.height===height)return;
    this.stationPanelSize={width,height};this.resize();
  }
  setAnchoredInspectionTools(enabled:boolean){
    if(this.anchoredInspectionTools===enabled)return;
    this.anchoredInspectionTools=enabled;this.resize();
  }
  /** Screen bounds belong to the inspected equipment, never the walking avatar. */
  inspectionAnchor(site:SitePoint,part:'object'|'logger'|'hs40'|'sensor'|'solar'|'history'|'mount'='object'){
    let box:T.Box3|undefined;
    if(site.id==='shelter'&&this.station){
      const controlsOnly=part==='hs40'&&!this.hs40Closeup;
      const name=part==='solar'?'Victron_SmartSolar_MPPT_75-15':part==='history'?'site_history_paper':controlsOnly?'hs40_operator_controls':part==='logger'?'iris270_logger':part==='hs40'||part==='object'&&this.hs40Closeup?'hs40_bubbler':part==='sensor'?'wl3100_screen':'iris270_logger';
      box=part==='history'?undefined:this.stationToolBounds.get(name);
      if(!box){
        const names=controlsOnly?['hs40_river_valve_handle','hs40_calibrate_valve_handle','hs40_bubble_rate_knob']:[name];
        const objects=names.map(key=>this.station!.model.getObjectByName(key));
        if(objects.every((object):object is T.Object3D=>!!object)){
          box=new T.Box3();
          for(const object of objects){object.updateWorldMatrix(true,true);box.union(new T.Box3().setFromObject(object));}
        }else if(controlsOnly){
          const object=this.station.model.getObjectByName('hs40_bubbler');
          if(object){object.updateWorldMatrix(true,true);box=new T.Box3().setFromObject(object);}
        }
        if(box&&part!=='history')this.stationToolBounds.set(name,box);
      }
    }
    if(!box){
      let centre=new T.Vector3(site.x,terrainHeight(site.x,site.z)+.35,site.z),size=new T.Vector3(.35,.35,.35);
      if(site.id==='gauge'){
        centre=this.plateBase.clone().add(new T.Vector3(0,this.stage+(part==='mount'?.18:.045),0));
        size.set(PLATE.widthM,.075,PLATE.widthM*.25);
      }else if(site.id==='benchmark'||site.id==='benchmark-2'){
        centre.y=SURVEY_MARKS[site.id].contactElevation+.04;size.set(.12,.08,.12);
      }else if(site.id==='gco'){
        const reference=ORIFICE_INSTALLATION.chamber;centre.set(reference.x+.13,(reference.y+.055+this.stage)/2,reference.z);size.set(.2,.25,.15);
      }else if(this.discoveryProps.has(site.id as DiscoveryId)){
        const object=this.discoveryProps.get(site.id as DiscoveryId)!;
        centre.copy(object.position).add(new T.Vector3(0,site.id==='signpost'?1.05:.18,0));
      }else if(site.id==='vehicle'){centre.y+=.9;size.set(1.4,1,2);}
      box=new T.Box3().setFromCenterAndSize(centre,size);
    }
    this.camera.updateMatrixWorld();
    const rect=this.inspectionViewport;
    let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
    for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z]){
      this.screenVec.set(x,y,z).project(this.camera);
      const sx=rect.left+(this.screenVec.x+1)*rect.width/2,sy=rect.top+(1-this.screenVec.y)*rect.height/2;
      left=Math.min(left,sx);right=Math.max(right,sx);top=Math.min(top,sy);bottom=Math.max(bottom,sy);
    }
    return {left,right,top,bottom,x:(left+right)/2,y:(top+bottom)/2};
  }
  private updateStationDisplay(state:VisitState){
    if(!this.station||!this.stationCanvas||!this.stationTexture)return;
    const key=JSON.stringify([loggerDisplayStrings(state),this.irisMenu]);if(key===this.stationDisplayKey)return;
    const context=this.stationCanvas.getContext('2d');if(!context)throw new Error('Logger display canvas is unavailable.');
    drawLoggerDisplay(context,state,undefined,this.irisMenu);this.stationTexture.needsUpdate=true;this.stationDisplayKey=key;
    if(this.pressureCanvas&&this.pressureTexture){const pressureContext=this.pressureCanvas.getContext('2d');if(pressureContext){drawWL3100Display(pressureContext,state);this.pressureTexture.needsUpdate=true;}}
  }
  inspectGauge(show:boolean){this.endSurveyInspection();this.endSurfbeeReview();this.humanReview=null;this.hs40Closeup=false;this.inspectCabinet=false;this.inspectGco=false;this.inspect=show;this.inspectMark=null;this.inspectFind=null;this.updateInspection();}
  /** The player operates the level through its inspection view. Their walking
   * transform stays at the mark; only the staff assistant occupies the target. */
  inspectSurvey(id:LevelSightId|null):void {
    if(id===null){
      if(!this.inspectSurveySight)return;
      this.endSurveyInspection();this.updateInspection();return;
    }
    if(!this.state?.activeLevelRun||this.state.finished)return;
    this.inspectGauge(false);
    this.inspectSurveySight=id;
    this.setSurveySight(id);
    this.updateInspection();
    this.positionSurveyCamera();
  }
  private endSurveyInspection():void {
    if(!this.inspectSurveySight)return;
    this.inspectSurveySight=null;
    this.setSurveySight(null);
  }
  private positionSurveyCamera():void {
    if(!this.inspectSurveySight||!this.surveyEquipment)return;
    const sight=LEVEL_SIGHTS.find(item=>item.id===this.inspectSurveySight)!;
    const setup=surveyInstrumentSetup(sight.setup,this.state?.activeLevelRun??undefined);
    const staff=this.surveyEquipment.group.getObjectByName('survey-staff-zero')!.getWorldPosition(new T.Vector3());
    const target=new T.Vector3(staff.x,setup.hi,staff.z);
    const eye=new T.Vector3(setup.origin.x,setup.hi,setup.origin.z);
    // Beyond the objective housing, on the same horizontal optical axis.
    const forward=target.clone().sub(eye).normalize();
    this.camera.position.copy(eye).addScaledVector(forward,.25);
    this.camera.lookAt(target);
    this.camera.updateMatrixWorld();
  }
  inspectOrifice(tool:RawHeadTool|null){
    this.inspectGauge(false);this.inspectGco=true;
    if(this.rawHeadRuler){
      this.scene.remove(this.rawHeadRuler);
      this.rawHeadRuler.traverse(object=>{
        if(!(object instanceof T.Mesh))return;
        object.geometry.dispose();
        const materials=Array.isArray(object.material)?object.material:[object.material];
        for(const material of materials)material.dispose();
      });
    }
    this.rawHeadRuler=createRawHeadModel(tool??'tape');
    this.rawHeadRuler.visible=!!tool;
    this.scene.add(this.rawHeadRuler);
    this.updateInspection();
  }
  /** Local graphics review only. No movement, visit actions or scoring changes. */
  reviewHuman(walking=false,side=false,face=false,blink?:number){
    this.inspectGauge(false);this.keys.clear();this.route=[];
    this.humanReview={walking,side,face,blink};this.updateInspection();
  }
  /** Development harness uses the same distance-driven gait as normal play. */
  reviewHumanLocomotion(side=false,at?:number,mode:'straight'|'turn-stop'='straight'){
    this.reviewHuman(false,side);
    const origin={x:this.player.position.x,z:this.player.position.z};
    const floor=terrainHeight(origin.x,origin.z),ground=()=>floor;
    this.humanReview!.locomotion={origin,ground,start:this.elapsed,at,mode};
    poseHumanLocomotionReview(this.player,at??0,origin,ground,mode);
    this.player.position.x=origin.x;this.player.position.z=origin.z;this.player.updateMatrixWorld(true);
    this.updateInspection();
  }
  /** Development-only visual preview. No gauging attempt or score is created. */
  reviewFlowTracker(){
    if(this.flowReviewStart>=0){this.flowReviewStart=-1;this.flowTagline.setActive(false);this.wadingRod.visible=false;this.flowOperator.visible=false;this.player.visible=true;return;}
    this.inspectGauge(false);this.keys.clear();this.route=[];
    const site=SITE['shallow-section'];this.player.position.set(site.x,terrainHeight(site.x,site.z),site.z);
    this.focus.copy(this.player.position);this.orthoHeight=18;this.flowReviewStart=this.elapsed;
    this.placeFlowEquipment(0);this.resize();this.updateReveal();
  }
  /** Called only by the development graphics harness; no visit actions or score changes. */
  reviewSurfbee(){
    if(this.surfbeeReview){this.inspectGauge(false);return;}
    this.inspectGauge(false);this.keys.clear();this.route=[];
    this.surfbeeReview={position:this.deployment.position.clone(),quaternion:this.deployment.quaternion.clone(),visible:this.deployment.visible};
    const z=SITE['deep-section'].z;
    this.deployment.position.set(centre(z),this.stage-this.deploymentEnvelope.waterlineY,z);this.deployment.rotation.set(0,0,0);this.deployment.visible=true;this.updateInspection();
  }
  private endSurfbeeReview(){if(this.surfbeeReview){this.deployment.position.copy(this.surfbeeReview.position);this.deployment.quaternion.copy(this.surfbeeReview.quaternion);this.deployment.visible=this.surfbeeReview.visible;this.surfbeeReview=null;}}
  inspectSurveyMark(id:'benchmark'|'benchmark-2'|null){this.endSurveyInspection();this.endSurfbeeReview();this.humanReview=null;this.inspectCabinet=false;this.inspectGco=false;this.inspect=false;this.inspectFind=null;this.inspectMark=id;this.updateInspection();}
  private loadCurrentMeterDetail(): Promise<void> {
    if(this.currentMeter||this.disposed)return Promise.resolve();
    if(this.currentMeterLoad)return this.currentMeterLoad;
    this.canvas.dataset.meterDetail='loading';
    this.currentMeterLoad=loadLosslessGltf(assets('models/oss-pc1-field.glb'),this.abort.signal).then(result=>{
      if(this.disposed){disposeInspectionModel(result.scene);return;}
      const prop=this.discoveryProps.get('lost-meter');
      if(!prop){disposeInspectionModel(result.scene);throw new Error('The current meter case is unavailable.');}
      replaceLostCurrentMeterDetail(prop,result.scene);
      result.scene.traverse(object=>{if(object instanceof T.Mesh){for(const material of Array.isArray(object.material)?object.material:[object.material])this.applyDiscovery(material);}});
      this.currentMeter=result.scene;
      this.canvas.dataset.meterDetail='ready';
      this.renderer.shadowMap.needsUpdate=true;
    }).catch(()=>{
      if(!this.disposed)this.canvas.dataset.meterDetail='unavailable';
      // Retain the complete distant model and allow the next inspection to retry.
    }).finally(()=>{this.currentMeterLoad=null;});
    return this.currentMeterLoad;
  }
  inspectDiscovery(id:DiscoveryId){this.endSurveyInspection();this.endSurfbeeReview();this.humanReview=null;this.inspectCabinet=false;this.inspectGco=false;this.inspect=false;this.inspectMark=null;this.inspectFind=id;if(id==='lost-meter')void this.loadCurrentMeterDetail();this.updateInspection();}
  private updateInspection(){
    if(this.station){
      this.station.inspectionLight.visible=this.inspectCabinet;
      // Restore clear components before the door begins moving. Closing waits
      // for the measured enclosure threshold in frame().
      updateStationTransmissionVisibility(this.station,this.inspectCabinet);
    }
    const show=this.inspect||!!this.inspectMark||!!this.inspectFind||this.inspectGco||!!this.inspectSurveySight||!!this.surfbeeReview||!!this.humanReview||this.inspectCabinet;
    this.player.visible=!!this.humanReview||!show;
    if(this.surveyEquipment)this.surveyEquipment.group.visible=!!this.inspectSurveySight||!!this.state?.activeLevelRun?.occupations&&!!(this.surveyOccupationPosition(1)||this.surveyOccupationPosition(2));
    const run=this.state?.activeLevelRun;
    const heldChangePoint=!show&&run?.benchmarkMm!==undefined&&!!run?.occupations?.[1]&&!run.occupations[2]
      &&run.revision===this.state?.observationRevision&&!this.state?.finished&&fieldSetupComplete(run,1);
    if(this.surveyAssistant)this.surveyAssistant.group.visible=!!this.inspectSurveySight||heldChangePoint;
    this.wildlife?.setVisible(!show);this.scene.traverse(o=>{if(o.userData.inspectionHidden)o.visible=!show||this.inspectCabinet;});if(this.inspectFind)this.discoveryProps.get(this.inspectFind)!.visible=true;if(this.rawHeadRuler)this.rawHeadRuler.visible=this.inspectGco&&!!this.state?.rawHeadTool;const showFlow=!show&&(this.flowReviewStart>=0||this.deploymentTime>0&&this.state?.gauging.attempts.at(-1)?.methodId==='adv');this.flowTagline?.setActive(showFlow);if(this.flowOperator)this.flowOperator.visible=showFlow;for(const m of this.fogMaterials){if(m.userData.rdUniforms)m.userData.rdUniforms.rdInspect.value=show?1:0;}this.renderer.shadowMap.needsUpdate=true;this.resize();
  }
  setReducedMotion(reduced:boolean){this.reduced=reduced;}
  unlockAudio(){this.sound.unlock();}
  setAudioEnabled(enabled:boolean){this.sound.setEnabled(enabled);}
  setAudioVolume(volume:number){this.sound.setVolume(volume);}
  private updateYowie(dt:number){
    if(this.yowieCaught||this.state?.finished)return;
    const p=this.player.position;
    if(this.yowieTime<0&&!this.paused&&beyondWorkingSite(p.x,p.z)){
      this.yowieTime=0;this.setPaused(true);this.yowie.visible=true;
      const length=Math.hypot(p.x,p.z);this.yowie.position.set(p.x+p.x/length*5,0,p.z+p.z/length*5);
      this.canvas.dataset.yowie='approaching';
    }
    if(this.yowieTime<0)return;
    this.yowieTime+=dt;
    const dx=p.x-this.yowie.position.x,dz=p.z-this.yowie.position.z,d=Math.hypot(dx,dz);
    if(d>.8){this.yowie.position.x+=dx/d*dt*3.2;this.yowie.position.z+=dz/d*dt*3.2;}
    this.yowie.position.y=terrainHeight(this.yowie.position.x,this.yowie.position.z);
    this.yowie.rotation.y=Math.atan2(dx,dz);
    for(const [name,sign] of [['yowie_arm_L',-1],['yowie_arm_R',1],['yowie_leg_L',1],['yowie_leg_R',-1]] as const){const joint=this.yowie.getObjectByName(name);if(joint)joint.rotation.x=this.reduced?0:Math.sin(this.yowieTime*9)*.4*sign;}
    if(this.yowieTime>1.8){this.yowieCaught=true;this.canvas.dataset.yowie='caught';this.onYowie();}
  }
  getPosition(){return {x:this.player.position.x,z:this.player.position.z};}
  setRenderingSuspended(suspended:boolean){this.renderingSuspended=suspended;this.resetFrameTiming=true;if(!suspended)this.renderer.shadowMap.needsUpdate=true;}
  getMinimapState(){return {x:this.player.position.x,z:this.player.position.z,heading:this.player.rotation.y,discovery:this.discovery,size:this.fogSize,halfExtent:REVEAL_HALF,revision:this.revealRevision,inspecting:this.inspect||!!this.inspectMark||!!this.inspectFind||this.inspectGco||!!this.inspectSurveySight||!!this.surfbeeReview||!!this.humanReview||this.inspectCabinet};}
  capture(){this.renderScene(true);return this.canvas.toDataURL('image/jpeg',.80);}
  dispose(){if(this.disposed)return;this.disposed=true;this.abort.abort();this.renderer.setAnimationLoop(null);this.riverHabitat?.dispose();this.river?.dispose();this.surveyAssistant?.dispose();this.surveyEquipment?.dispose();this.surveyPlateContact?.dispose();this.sound.dispose();this.shadowCache?.dispose();this.lighting?.dispose();this.gco?.dispose();this.flowTagline?.dispose();this.floodWrack?.dispose();this.fieldMeter?.dispose();for(const glow of this.discoveryGlows)glow.dispose();this.stationTexture?.dispose();this.pressureTexture?.dispose();this.station?.dispose();this.renderer.dispose();}
}


import * as T from 'three';

export type StationTransmissionPart = { mesh: T.Mesh; originallyVisible: boolean };
type StationTransmissionVisibility = { door: T.Object3D; transmissionParts: StationTransmissionPart[] };

// Only these current exported parts have closed-enclosure occlusion evidence.
// New clear parts remain visible until their own coverage has been verified.
const INTERIOR_TRANSMISSION_PATHS = [
  'hs40_bubbler/hs40_test_kit/hs23qc_test_kit/Station_hs23qc_test_kit_parts/Torus013_2',
  'hs40_bubbler/Station_hs40_bubbler_parts/Cube122_8',
  'iris270_logger/Station_iris270_logger_parts/Cube182_6',
  'Station_exterior_and_equipment/Cone046_11',
];

/** The measured closed enclosure conceals its internal clear tubes and lenses. */
export function updateStationTransmissionVisibility(station: StationTransmissionVisibility, openingRequested: boolean): boolean {
  const exposed = openingRequested || Math.abs(station.door.rotation.y) > .01;
  let changed = false;
  for (const { mesh, originallyVisible } of station.transmissionParts) {
    const visible = exposed && originallyVisible;
    if (mesh.visible !== visible) { mesh.visible = visible; changed = true; }
  }
  return changed;
}

/** Frame the open instrument bay beside the panel, with the door allowed off-frame. */
export function stationInspectionFrame(width:number,height:number,panelWidth=360,panelHeight=500){
  const margin=18,top=78,below=width<850&&height>width;
  const region=below
    ?{left:margin,right:width-margin,top:Math.min(top+panelHeight+18,height-220),bottom:height-24}
    :{left:margin,right:Math.max(margin+160,width-panelWidth-36),top:top,bottom:height-24};
  const availableWidth=Math.max(160,region.right-region.left),availableHeight=Math.max(180,region.bottom-region.top);
  const half=Math.max(.76,1.85*height/(2*availableWidth),1.30*height/(2*availableHeight));
  return {half,offsetX:width/2-(region.left+region.right)/2,offsetY:height/2-(region.top+region.bottom)/2,below};
}

export function prepareStation(scene:T.Object3D){
  const source=scene.getObjectByName('station_cabinet');
  if(!source)throw new Error('Station cabinet root is missing.');
  const model=source.clone(true),door=model.getObjectByName('cabinet_door_hinge'),screen=model.getObjectByName('logger_screen');
  if(!door||!(screen instanceof T.Mesh)||!screen.geometry.attributes.uv)throw new Error('Station needs its door hinge and UV-mapped logger screen.');
  model.traverse(o=>{if(o instanceof T.Mesh){o.castShadow=true;o.receiveShadow=true;}});
  screen.castShadow=false;screen.receiveShadow=false;
  // The landscape's 50 m shadow map cannot resolve terminal and cable detail.
  // A short-range fill resolves contact shadows inside the open enclosure.
  const inspectionLight=new T.SpotLight('#f4f3e9',8,5,.75,.85,2);
  inspectionLight.position.set(.65,2.7,1.85);
  inspectionLight.target.position.set(0,1.65,-.1);
  inspectionLight.castShadow=true;inspectionLight.shadow.mapSize.set(1024,1024);
  inspectionLight.shadow.camera.near=.1;inspectionLight.shadow.camera.far=5;
  inspectionLight.shadow.bias=-.0001;inspectionLight.shadow.normalBias=.001;
  inspectionLight.visible=false;model.add(inspectionLight,inspectionLight.target);
  const pressureScreen=model.getObjectByName('wl3100_screen');
  if(!(pressureScreen instanceof T.Mesh)||!pressureScreen.geometry.attributes.uv)throw new Error('Station needs its UV-mapped WL3100 screen.');
  pressureScreen.castShadow=false;pressureScreen.receiveShadow=false;
  // Ray targets sit on the existing membrane keys and document, not a UI card.
  const hitMaterial=new T.MeshBasicMaterial({visible:false});
  const hitGeometry=new T.BoxGeometry(.020,.020,.004);
  const logger=model.getObjectByName('iris270_logger');
  for(const [key,x,y] of [['enter',.015,.002],['left',-.008,.002],['right',.038,.002],['down',.015,-.022],['up',.015,.026]] as const){
    const hit=new T.Mesh(hitGeometry,hitMaterial);hit.name=`iris_key_${key}`;hit.position.set(x,y,.042);hit.userData.irisKey=key;logger?.add(hit);
  }
  const paperGeometry=new T.BoxGeometry(.365,.270,.012),paper=new T.Mesh(paperGeometry,hitMaterial);
  paper.name='site_history_paper';paper.position.set(.558,-.205,-.011);paper.userData.siteHistory=true;door.add(paper);
  const printMaterials=new Map<T.Material,T.Material>();
  const preparePrint=(material:T.Material)=>{
    if(material.name!=='Station printed equipment atlas')return material;
    let local=printMaterials.get(material);
    if(!local){
      local=material.clone();
      // The atlas contains antialiased glyph coverage. Hard masking removes
      // narrow strokes as mipmaps shrink them. Blend that coverage like ink,
      // keeping depth testing against the cabinet but not writing decal depth.
      // Double-sided transparent materials otherwise cost two render passes.
      local.alphaTest=.001;
      local.transparent=true;
      local.depthWrite=false;
      local.forceSinglePass=true;
      printMaterials.set(material,local);
    }
    return local;
  };
  model.traverse(object=>{
    if(object instanceof T.Mesh){
      object.material=Array.isArray(object.material)?object.material.map(preparePrint):preparePrint(object.material);
      const materials=Array.isArray(object.material)?object.material:[object.material];
      // Printed ink does not cast a separate floating glyph shadow. Mixed
      // housing primitives retain their existing shadow behaviour.
      if(materials.every(material=>material.name==='Station printed equipment atlas'))object.castShadow=false;
    }
  });
  const transmissionParts: StationTransmissionPart[] = [];
  for (const path of INTERIOR_TRANSMISSION_PATHS) {
    const object = path.split('/').reduce<T.Object3D | undefined>((parent, name) => parent?.children.find(child => child.name === name), model);
    if (!(object instanceof T.Mesh)) continue;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    if (materials.some(material => material instanceof T.MeshPhysicalMaterial && material.name === 'Station physical clear' && material.transmission > 0)) {
      transmissionParts.push({ mesh: object, originallyVisible: object.visible });
    }
  }
  updateStationTransmissionVisibility({ door, transmissionParts }, false);
  let disposed=false;
  return {model,door,screen,pressureScreen,inspectionLight,transmissionParts,
    dispose(){
      if(disposed)return;
      disposed=true;
      hitGeometry.dispose();paperGeometry.dispose();hitMaterial.dispose();
      for(const material of printMaterials.values())material.dispose();
      printMaterials.clear();
      inspectionLight.shadow.map?.dispose();
    },
  };
}

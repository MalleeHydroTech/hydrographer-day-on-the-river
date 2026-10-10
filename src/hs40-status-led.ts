import * as T from 'three';
import {hs40CompressorRunning, type Hs40State} from './hs40-operations';

export type Hs40LedMode='green'|'white'|'dark';

// The Series II has one controller LED. Normal operation flashes green at
// 1 Hz; it holds white during a pump-up cycle. Faults are outside this visit.
export function hs40LedMode(state:Hs40State,now:number):Hs40LedMode{
  if(hs40CompressorRunning(state,now))return 'white';
  return Math.floor(now/500)%2===0?'green':'dark';
}

export function updateHs40StatusLed(lamp:T.Object3D|null,mode:Hs40LedMode):void{
  if(!lamp)return;
  lamp.visible=mode!=='dark';
  const lens=lamp.children.find((child):child is T.Mesh=>child instanceof T.Mesh);
  if(!lens)return;
  if(!lens.userData.hs40OwnMaterial){
    const original=Array.isArray(lens.material)?lens.material[0]:lens.material;
    if(!(original instanceof T.MeshStandardMaterial))return;
    lens.material=original.clone();
    lens.userData.hs40OwnMaterial=true;
  }
  // Prepare even a dark lens before discovery shader compilation. A later
  // material clone would JSON-copy runtime uniforms, including render textures,
  // and miss the initial world's discovery-material registration.
  if(mode==='dark')return;
  const material=lens.material as T.MeshStandardMaterial;
  const colour=mode==='white'?0xf1f4eb:0x68c67e;
  material.color.setHex(colour);
  material.emissive.setHex(colour);
  material.emissiveIntensity=mode==='white'?1.0:.64;
}

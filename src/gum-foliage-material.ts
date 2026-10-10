import * as T from 'three';

// Multipliers work in linear colour space. The GLB retains its authored
// per-blade tints and 1024 px albedo, normal and roughness maps.
const foliageTones = [
  new T.Color().setRGB(.96, .98, .91),
  new T.Color().setRGB(.98, .95, .82),
  new T.Color().setRGB(.91, .97, .92),
] as const;
export type GumFoliageFinish={variant:number;original:T.Color;finished:T.Color};
const finishes=new WeakMap<T.MeshStandardMaterial,GumFoliageFinish>();
type LeafLightingState={enabled:boolean;reviewKeyRoot?:string};
const leafLighting=new WeakMap<T.MeshStandardMaterial,LeafLightingState>();
const lightAnchor = '#include <lights_fragment_begin>';
const backlitLeaf = `${lightAnchor}
#if ( NUM_DIR_LIGHTS == 1 )
  // The direct light has already received Three's directional shadow factor.
  float rdLeafBack = max( 0.0, -dot( geometryNormal, directionalLight.direction ) );
  reflectedLight.indirectDiffuse += diffuseColor.rgb
    * min( directLight.color, vec3( 1.0 ) )
    * ( 0.12 * rdLeafBack * rdLeafBack );
#endif`;

/** The local review compares finished colour with and without leaf lighting. */
export function leafLightingBaselineRequested(search:string,dev:boolean){
  if(!dev)return false;
  const params=new URLSearchParams(search);
  return params.has('graphics-review')&&params.has('leaf-lighting-baseline');
}

/** Keep authored maps and tints. Only sunlit, back-facing leaf pixels gain light. */
export function finishGumFoliage(
  material:T.MeshStandardMaterial,variant:number,baseline=false,
  lightingBaseline=leafLightingBaselineRequested(typeof location==='undefined'?'':location.search,import.meta.env.DEV),
){
  const original=material.color.clone();
  const finished=original.clone().multiply(foliageTones[variant]??foliageTones[0]);
  finishes.set(material,{variant,original,finished});
  if(!baseline)material.color.copy(finished);
  if(lightingBaseline)return material;
  const state:LeafLightingState={enabled:true};
  leafLighting.set(material,state);
  const compile=material.onBeforeCompile.bind(material),key=material.customProgramCacheKey();
  material.onBeforeCompile=(shader,renderer)=>{
    compile(shader,renderer);
    if(state.enabled)shader.fragmentShader=shader.fragmentShader.replace(lightAnchor,backlitLeaf);
  };
  material.customProgramCacheKey=()=>`${key}-gum-leaf-backlight-1`;
  material.needsUpdate=true;
  return material;
}

/** DEV paired review: keep the same discovery-wrapped material and switch programs. */
export function setGumLeafLightingReview(material:T.MeshStandardMaterial,enabled:boolean,dev=import.meta.env.DEV){
  if(!dev)return false;
  const state=leafLighting.get(material);
  if(!state)return false;
  state.reviewKeyRoot??=material.customProgramCacheKey();
  state.enabled=enabled;
  material.customProgramCacheKey=()=>`${state.reviewKeyRoot}-gum-leaf-review-${state.enabled?'on':'off'}`;
  material.needsUpdate=true;
  return true;
}

/** Undefined means this material uses the plain baseline program. */
export function gumLeafLightingEnabled(material:T.MeshStandardMaterial){
  return leafLighting.get(material)?.enabled;
}

/** The local review reads exact pre/post colours, including non-white GLB tint. */
export function gumFoliageFinish(material:T.MeshStandardMaterial){
  return finishes.get(material);
}

/** Matched review views can use ?graphics-review&canopy-baseline in local dev. */
export function canopyBaselineRequested(search:string,dev:boolean){
  if(!dev)return false;
  const params=new URLSearchParams(search);
  return params.has('graphics-review')&&params.has('canopy-baseline');
}

import * as T from 'three';

const patched=new WeakSet<T.Material>();
const radiusLine='float radius = shadowRadius * texelSize.x;';
const include='#include <shadowmap_pars_fragment>';
const cacheVersion='human-pcf-radius-0.5-v1';

/** Keep the world penumbra while avoiding visible PCF sampling grain on faces. */
export function applyHumanShadow(material:T.Material){
  if(patched.has(material))return;
  const chunk=T.ShaderChunk.shadowmap_pars_fragment;
  if(chunk.split(radiusLine).length!==2)throw new Error('Human shadow patch: Three.js PCF radius source changed.');
  const humanChunk=chunk.replace(radiusLine,'float radius = min( shadowRadius, 0.5 ) * texelSize.x;');
  const previousHook=material.onBeforeCompile,previousKey=material.customProgramCacheKey;
  material.onBeforeCompile=function(shader,renderer){
    previousHook.call(this,shader,renderer);
    if(shader.fragmentShader.split(include).length!==2)throw new Error('Human shadow patch: expected one shadow fragment include.');
    shader.fragmentShader=shader.fragmentShader.replace(include,humanChunk);
  };
  material.customProgramCacheKey=function(){
    const key=previousKey===T.Material.prototype.customProgramCacheKey?previousHook.toString():previousKey.call(this);
    return `${key}|${cacheVersion}`;
  };
  patched.add(material);
  material.needsUpdate=true;
}

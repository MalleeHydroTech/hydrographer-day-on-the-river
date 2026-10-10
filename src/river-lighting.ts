import * as T from 'three';
import {createRiverSky} from './river-sky';

const lightingReview=new WeakMap<T.Scene,(enabled:boolean)=>Record<string,unknown>>();
/** Local review only. Unsupported/phone profiles retain their original path. */
export function setRiverLightingReview(scene:T.Scene,enabled:boolean){
  if(!import.meta.env.DEV)throw new Error('Lighting comparison is development only');
  const set=lightingReview.get(scene);if(!set)throw new Error('Standard environment lighting is required');
  return set(enabled);
}

/** Original outdoor radiance map: cool sky, warm horizon and muted earth. */
export function createRiverLighting(scene:T.Scene,renderer:T.WebGLRenderer,options:{shadowMapSize?:number;environment?:boolean}={}){
  const hemisphere=new T.HemisphereLight('#d3e3ed','#79664d',1.45);
  const sun=new T.DirectionalLight('#ffebce',3.2);
  const shadowSize=options.shadowMapSize??2048;
  sun.castShadow=true;sun.shadow.mapSize.set(shadowSize,shadowSize);
  Object.assign(sun.shadow.camera,{left:-25,right:25,top:25,bottom:-25,near:.1,far:95});
  sun.shadow.bias=-.00012;sun.shadow.normalBias=.022;sun.shadow.radius=2;
  scene.add(hemisphere,sun,sun.target);
  // Some WebGL 2 phones cannot render to the floating-point targets used by PMREM.
  // Direct sun and hemisphere lighting remain available without that optional path.
  let environment:T.WebGLRenderTarget|null=null;
  let originalEnvironment:T.WebGLRenderTarget|null=null;
  if(options.environment!==false&&(renderer.extensions.has('EXT_color_buffer_float')||renderer.extensions.has('EXT_color_buffer_half_float'))){
    const directional=renderer.domElement?.dataset?.graphicsProfile==='standard';
    const sky=createRiverSky(directional);
    const makeEnvironment=(data:Float32Array)=>{
      const source=new T.DataTexture(data,sky.width,sky.height,T.RGBAFormat,T.FloatType);
      source.mapping=T.EquirectangularReflectionMapping;source.needsUpdate=true;
      const generator=new T.PMREMGenerator(renderer);
      try{return generator.fromEquirectangular(source);}
      finally{source.dispose();generator.dispose();}
    };
    // Exactly one PMREM target for production. The old sky is lazy DEV evidence.
    environment=makeEnvironment(sky.data);
    scene.environment=environment.texture;scene.environmentIntensity=sky.environmentIntensity;
    hemisphere.intensity=sky.hemisphereIntensity;
    if(import.meta.env.DEV&&directional){
      const acceptedTexture=environment.texture;
      let originalSky:ReturnType<typeof createRiverSky>|undefined;
      lightingReview.set(scene,(enabled)=>{
        if(!enabled&&!originalEnvironment){
          originalSky=createRiverSky(false);originalEnvironment=makeEnvironment(originalSky.data);
        }
        scene.environment=enabled?acceptedTexture:originalEnvironment!.texture;
        scene.environmentIntensity=enabled?sky.environmentIntensity:originalSky!.environmentIntensity;
        hemisphere.intensity=enabled?sky.hemisphereIntensity:originalSky!.hemisphereIntensity;
        return {candidate:enabled,hemisphereIntensity:hemisphere.intensity,environmentIntensity:scene.environmentIntensity,
          diffuseSphereMean:{original:originalSky?.diffuseSphereMean??sky.diffuseSphereMean,candidate:sky.diffuseSphereMean},
          sourceSize:[sky.width,sky.height],extraDraws:0,extraRuntimeTextureFetches:0,
          restored:enabled?scene.environment===acceptedTexture&&scene.environmentIntensity===sky.environmentIntensity&&hemisphere.intensity===sky.hemisphereIntensity
            :scene.environment===originalEnvironment!.texture&&scene.environmentIntensity===.38&&hemisphere.intensity===1.45,
          limits:'Spherical-average diffuse energy estimate, not equal brightness at each surface. Original PMREM allocated only on DEV comparison request; phone fallback unchanged.'};
      });
    }
  }
  let lastX=Infinity,lastZ=Infinity;
  return {
    sun,
    update(position:{x:number;z:number}){
      // Snap to shadow texels so the foliage shadows do not shimmer as we walk.
      const texel=50/shadowSize,x=Math.round(position.x/texel)*texel,z=Math.round(position.z/texel)*texel;
      if(Math.abs(x-lastX)<.6&&Math.abs(z-lastZ)<.6)return false;
      lastX=x;lastZ=z;sun.target.position.set(x,0,z);sun.position.set(x-17,29,z+13);
      sun.target.updateMatrixWorld();return true;
    },
    dispose(){environment?.dispose();originalEnvironment?.dispose();lightingReview.delete(scene);sun.shadow.map?.dispose();scene.remove(hemisphere,sun,sun.target);scene.environment=null;},
  };
}

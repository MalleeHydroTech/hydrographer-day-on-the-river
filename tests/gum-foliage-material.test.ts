import {describe,expect,it} from 'vitest';
import * as T from 'three';
import {
  canopyBaselineRequested,finishGumFoliage,gumFoliageFinish,gumLeafLightingEnabled,
  leafLightingBaselineRequested,setGumLeafLightingReview,
} from '../src/gum-foliage-material';

function compile(material:T.MeshStandardMaterial){
  const shader={uniforms:{},vertexShader:T.ShaderLib.standard.vertexShader,
    fragmentShader:T.ShaderLib.standard.fragmentShader};
  material.onBeforeCompile(shader as Parameters<typeof material.onBeforeCompile>[0],{} as T.WebGLRenderer);
  return shader.fragmentShader;
}

describe('river-gum foliage finish',()=>{
  it('retains authored maps and material settings while tinting foliage',()=>{
    const map=new T.Texture(),normalMap=new T.Texture(),roughnessMap=new T.Texture();
    const source=new T.MeshStandardMaterial({color:'#ffffff',map,normalMap,roughnessMap,side:T.DoubleSide,roughness:.84,vertexColors:true});
    const baseline=source.clone(),candidate=source.clone();
    finishGumFoliage(baseline,1,true);
    finishGumFoliage(candidate,1);
    expect(gumFoliageFinish(candidate)?.original.equals(source.color)).toBe(true);
    expect(gumFoliageFinish(candidate)?.finished.equals(candidate.color)).toBe(true);
    expect(gumFoliageFinish(baseline)?.finished.equals(candidate.color)).toBe(true);
    expect(baseline.color.equals(source.color)).toBe(true);
    expect(candidate.color.equals(source.color)).toBe(false);
    expect(candidate.map).toBe(map);
    expect(candidate.normalMap).toBe(normalMap);
    expect(candidate.roughnessMap).toBe(roughnessMap);
    expect(candidate.side).toBe(source.side);
    expect(candidate.roughness).toBe(source.roughness);
    expect(candidate.vertexColors).toBe(true);
    for(const material of [source,baseline,candidate])material.dispose();
    for(const texture of [map,normalMap,roughnessMap])texture.dispose();
  });

  it('gives the three gum variants distinct muted tones',()=>{
    const values=[0,1,2].map(variant=>finishGumFoliage(new T.MeshStandardMaterial(),variant).color);
    expect(new Set(values.map(colour=>colour.getHexString())).size).toBe(3);
    for(const colour of values)for(const channel of ['r','g','b'] as const){
      expect(colour[channel]).toBeGreaterThan(.8);
      expect(colour[channel]).toBeLessThanOrEqual(1);
    }
  });

  it('limits the baseline switch to the local graphics review',()=>{
    expect(canopyBaselineRequested('?graphics-review&canopy-baseline',true)).toBe(true);
    expect(canopyBaselineRequested('?canopy-baseline',true)).toBe(false);
    expect(canopyBaselineRequested('?graphics-review&canopy-baseline',false)).toBe(false);
  });

  it('adds a capped, shadow-aware reverse-light term after Three direct lighting',()=>{
    const original=new T.MeshStandardMaterial({side:T.DoubleSide});
    const baseline=original.clone(),candidate=original.clone();
    finishGumFoliage(baseline,0,false,true);
    finishGumFoliage(candidate,0,false,false);
    expect(gumLeafLightingEnabled(baseline)).toBeUndefined();
    expect(gumLeafLightingEnabled(candidate)).toBe(true);
    const plain=compile(baseline),lit=compile(candidate);
    const anchor='#include <lights_fragment_begin>';
    expect(T.ShaderChunk.lights_fragment_begin).toContain('directLight.color *=');
    expect(T.ShaderChunk.lights_fragment_begin).toContain('getShadow( directionalShadowMap');
    expect(lit.indexOf(anchor)).toBeGreaterThan(-1);
    expect(lit.indexOf('rdLeafBack')).toBeGreaterThan(lit.indexOf(anchor));
    expect(lit).toContain('#if ( NUM_DIR_LIGHTS == 1 )');
    expect(lit).toContain('min( directLight.color, vec3( 1.0 ) )');
    expect(lit).toContain('diffuseColor.rgb');
    expect(plain).not.toContain('rdLeafBack');
    expect(lit).toContain('#include <alphamap_fragment>');
    expect(lit).toContain('#include <opaque_fragment>');
    expect(candidate.customProgramCacheKey()).not.toBe(baseline.customProgramCacheKey());
    expect(candidate.color.equals(baseline.color)).toBe(true);
    for(const material of [original,baseline,candidate])material.dispose();
  });

  it('switches exact shader paths without removing a later discovery wrapper',()=>{
    const map=new T.Texture(),material=new T.MeshStandardMaterial({map,side:T.DoubleSide,opacity:.73});
    finishGumFoliage(material,2,false,false);
    const foliageCompile=material.onBeforeCompile.bind(material),foliageKey=material.customProgramCacheKey();
    material.onBeforeCompile=(shader,renderer)=>{
      foliageCompile(shader,renderer);
      shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',
        '/* discovery cutaway */\n#include <opaque_fragment>');
    };
    material.customProgramCacheKey=()=>`${foliageKey}-discovery`;
    expect(compile(material)).toContain('rdLeafBack');
    expect(setGumLeafLightingReview(material,false,false)).toBe(false);
    expect(setGumLeafLightingReview(material,false,true)).toBe(true);
    expect(gumLeafLightingEnabled(material)).toBe(false);
    const offKey=material.customProgramCacheKey(),off=compile(material);
    expect(off).not.toContain('rdLeafBack');
    expect(off).toContain('/* discovery cutaway */');
    expect(setGumLeafLightingReview(material,true,true)).toBe(true);
    expect(gumLeafLightingEnabled(material)).toBe(true);
    const onKey=material.customProgramCacheKey(),on=compile(material);
    expect(on).toContain('rdLeafBack');
    expect(on).toContain('/* discovery cutaway */');
    expect(onKey).not.toBe(offKey);
    expect(setGumLeafLightingReview(material,false,true)).toBe(true);
    expect(material.customProgramCacheKey()).toBe(offKey);
    expect(material.map).toBe(map);
    expect(material.opacity).toBe(.73);
    expect(material.side).toBe(T.DoubleSide);
    material.dispose();map.dispose();
  });

  it('uses an independent DEV review switch for the original lighting path',()=>{
    expect(leafLightingBaselineRequested('?graphics-review&leaf-lighting-baseline',true)).toBe(true);
    expect(leafLightingBaselineRequested('?leaf-lighting-baseline',true)).toBe(false);
    expect(leafLightingBaselineRequested('?graphics-review&leaf-lighting-baseline',false)).toBe(false);
    expect(leafLightingBaselineRequested('?graphics-review&canopy-baseline',true)).toBe(false);
  });
});

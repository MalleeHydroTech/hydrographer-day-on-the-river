import { describe,it,expect,vi } from 'vitest';
import * as T from 'three';
import { applyHumanShadow } from '../src/human-shadow';

function compile(material:T.Material,fragmentShader='#include <shadowmap_pars_fragment>'){
  const shader={fragmentShader,vertexShader:'',uniforms:{}} as Parameters<T.Material['onBeforeCompile']>[0];
  material.onBeforeCompile(shader,{} as T.WebGLRenderer);
  return shader.fragmentShader;
}

describe('human shadow sampling',()=>{
  it('changes only the directional PCF radius and leaves global world shader intact',()=>{
    const chunk=T.ShaderChunk.shadowmap_pars_fragment,world=new T.MeshStandardMaterial(),human=new T.MeshStandardMaterial();
    const worldKey=world.customProgramCacheKey();
    applyHumanShadow(human);
    const result=compile(human);
    expect(result).toBe(chunk.replace('float radius = shadowRadius * texelSize.x;','float radius = min( shadowRadius, 0.5 ) * texelSize.x;'));
    expect(T.ShaderChunk.shadowmap_pars_fragment).toBe(chunk);
    expect(world.customProgramCacheKey()).toBe(worldKey);
    expect(compile(world)).toBe('#include <shadowmap_pars_fragment>');
  });
  it('preserves previous hooks, material binding and custom program identity',()=>{
    const material=new T.MeshStandardMaterial();
    const previous=vi.fn(function(this:T.Material,shader:Parameters<T.Material['onBeforeCompile']>[0]){
      expect(this).toBe(material);shader.fragmentShader+='\n// existing hook';
    });
    material.onBeforeCompile=previous;material.customProgramCacheKey=()=> 'existing-key';
    applyHumanShadow(material);
    expect(compile(material)).toContain('// existing hook');expect(previous).toHaveBeenCalledOnce();
    expect(material.customProgramCacheKey()).toBe('existing-key|human-pcf-radius-0.5-v1');
  });
  it('is idempotent for shared cloned human materials and supports a later wrapper',()=>{
    const material=new T.MeshStandardMaterial();applyHumanShadow(material);
    const hook=material.onBeforeCompile,key=material.customProgramCacheKey(),version=material.version;
    applyHumanShadow(material);
    expect(material.onBeforeCompile).toBe(hook);expect(material.version).toBe(version);expect(material.customProgramCacheKey()).toBe(key);
    material.onBeforeCompile=function(shader,renderer){hook.call(this,shader,renderer);shader.fragmentShader+='\n// discovery';};
    expect(compile(material)).toContain('// discovery');
  });
  it('fails explicitly on incompatible shader source rather than silently losing the fix',()=>{
    const material=new T.MeshStandardMaterial();applyHumanShadow(material);
    expect(()=>compile(material,'void main(){}')).toThrow('expected one shadow fragment include');
    const chunk=T.ShaderChunk.shadowmap_pars_fragment;
    try{
      T.ShaderChunk.shadowmap_pars_fragment=chunk.replace('float radius = shadowRadius * texelSize.x;','float changedRadius = 1.0;');
      expect(()=>applyHumanShadow(new T.MeshStandardMaterial())).toThrow('PCF radius source changed');
    }finally{T.ShaderChunk.shadowmap_pars_fragment=chunk;}
  });
});

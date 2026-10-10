import {describe,it,expect,vi} from 'vitest';
import * as T from 'three';
import {groundSurfaceMaterial} from '../src/ground-surfaces';

// Exercise the real compile hook without DOM texture generation or networking.
vi.mock('../src/terrain-detail',async()=>{
  const T=await import('three');return {detailedEarthTexture:()=>new T.DataTexture(new Uint8Array([128,128,128,255]),1,1)};
});
vi.mock('../src/surface-textures',async()=>{
  const T=await import('three');return {applySurfaceAlbedo:()=>{},loadAlbedo:()=>Promise.resolve(new T.DataTexture(new Uint8Array([128,128,128,255]),1,1))};
});

function compiledGround(profile: 'standard' | 'compatible' = 'compatible',reviewFlag?:boolean){
  const material=groundSurfaceMaterial(256);
  if(reviewFlag!==undefined)material.userData.rdGroundVariationReview=reviewFlag;
  const shader={vertexShader:T.ShaderLib.standard.vertexShader,fragmentShader:T.ShaderLib.standard.fragmentShader,
    uniforms:T.UniformsUtils.clone(T.ShaderLib.standard.uniforms)};
  material.onBeforeCompile(shader as Parameters<typeof material.onBeforeCompile>[0],
    {domElement:{dataset:{graphicsProfile:profile}}} as unknown as T.WebGLRenderer);
  const map=shader.fragmentShader.slice(shader.fragmentShader.indexOf('vec3 rdSoil'),shader.fragmentShader.indexOf('#endif',shader.fragmentShader.indexOf('vec3 rdSoil')));
  material.map?.dispose();material.bumpMap?.dispose();material.dispose();return {shader,map};
}

describe('ground texture derivatives',()=>{
  it('computes explicit UV gradients in uniform flow before every conditional layer fetch',()=>{
    const {map}=compiledGround(),firstBranch=map.indexOf('if (rdGroundWeights.y');
    for(const expression of ['dFdx(rdGroundXZ)','dFdy(rdGroundXZ)','dFdx(rdGroundWarp)','dFdy(rdGroundWarp)']){
      expect(map.indexOf(expression)).toBeGreaterThanOrEqual(0);expect(map.indexOf(expression)).toBeLessThan(firstBranch);
    }
    expect(map.slice(firstBranch)).not.toMatch(/dFd[xy]\s*\(/);
    expect(map.match(/texture2D\s*\(/g)).toHaveLength(1);
    expect(map).toContain('texture2D(map, vMapUv + rdGroundWarp)');
    expect(map.match(/textureGrad\s*\(/g)).toHaveLength(6);
  });

  it('retains conditional skipping and the authored metric UV scale and warp derivative for each layer',()=>{
    const {map}=compiledGround(),flat=map.replace(/\s+/g,' ');
    const layers=[
      ['rdLitter','2.8','+','.55','rdGroundWeights.y > .001'],
      ['rdGravel','2.6','-','.45','rdGroundWeights.x > .001'],
      ['rdSilt','2.5','+','.32','rdBankDamp > .01'],
      ['rdTrack','2.4','-','.3','rdGroundWeights.z > .001'],
      ['rdFloodplain','2.6','+','.42','rdDepositWeight > .001'],
      ['rdRock','2.0','+','.35','rdGroundWeights.w > .001'],
    ];
    for(const [sampler,scale,sign,warp,condition] of layers){
      const fetch=`textureGrad(${sampler}, rdGroundXZ/${scale} ${sign} rdGroundWarp*${warp}, rdGroundDx/${scale} ${sign} rdWarpDx*${warp}, rdGroundDy/${scale} ${sign} rdWarpDy*${warp})`;
      expect(flat).toContain(fetch);
      const position=flat.indexOf(fetch),prefix=flat.slice(0,position),lastBranch=prefix.lastIndexOf('if (');
      expect(prefix.slice(lastBranch)).toContain(`if (${condition}) {`);
    }
  });

  it('keeps composed optical relief after reconvergence without extra bump-map reads or vertex displacement',()=>{
    const {shader,map}=compiledGround();
    expect(map).toContain('rdGroundHeight = dot(rdGround, vec3(.2126, .7152, .0722))');
    expect(shader.fragmentShader).toContain('vec2(dFdx(rdGroundHeight), dFdy(rdGroundHeight)) * rdRelief');
    expect(shader.fragmentShader).not.toMatch(/texture(?:2D|Grad)\s*\(bumpMap/);
    expect(shader.vertexShader).toContain('#include <begin_vertex>');
    expect(shader.vertexShader).not.toMatch(/transformed\s*[.+-]?=/);
  });

  it('adds only earth and conditional gravel variation on the standard renderer',()=>{
    const {shader,map}=compiledGround('standard');
    expect(shader.vertexShader).toContain('varying float rdGroundVariant');
    expect(shader.fragmentShader.match(/vec3 rdGroundVariedSample\(/g)).toHaveLength(1);
    expect(map.match(/rdGroundVariedSample\(/g)).toHaveLength(2);
    expect(map).toContain('rdGroundVariedSample(map, rdEarthUv, dFdx(rdEarthUv), dFdy(rdEarthUv))');
    expect(map).toContain('rdGroundVariedSample(rdGravel, rdGroundXZ/2.6 - rdGroundWarp*.45');
    const gravel=map.indexOf('rdGroundVariedSample(rdGravel');
    expect(map.slice(0,gravel).lastIndexOf('if (rdGroundWeights.x > .001)')).toBeGreaterThan(0);
    expect(map.match(/textureGrad\s*\(/g)).toHaveLength(5);
    for(const layer of ['rdLitter','rdSilt','rdTrack','rdFloodplain','rdRock']){
      expect(map).toContain(`textureGrad(${layer},`);
      expect(map).not.toContain(`rdGroundVariedSample(${layer},`);
    }
    // Explicit gradients are supplied before divergent branches, never taken
    // from discontinuous hashed offsets inside the sampling helper.
    const helper=shader.fragmentShader.slice(shader.fragmentShader.indexOf('vec3 rdGroundVariedSample'),shader.fragmentShader.indexOf('uniform sampler2D rdLitter'));
    expect(helper.match(/textureGrad\s*\(/g)).toHaveLength(2);
    expect(helper).not.toMatch(/dFd[xy]\s*\(/);
    expect(helper).toContain('uv + offsetA, dx, dy');
    expect(helper).toContain('uv + offsetB, dx, dy');
    expect(map.slice(map.indexOf('if (rdGroundWeights.y'))).not.toMatch(/dFd[xy]\s*\(/);
  });

  it('leaves the compatible phone shader free of extra varyings and texture reads',()=>{
    const {shader,map}=compiledGround('compatible');
    expect(shader.vertexShader).not.toContain('rdGroundVariant');
    expect(shader.fragmentShader).not.toContain('rdGroundVariedSample');
    expect(shader.fragmentShader).not.toContain('rdGroundTileOffset');
    expect(map.match(/texture2D\s*\(/g)).toHaveLength(1);
    expect(map.match(/textureGrad\s*\(/g)).toHaveLength(6);
  });

  it('uses the exact original sampling shader for the development A/B baseline',()=>{
    const baseline=compiledGround('standard',false),phone=compiledGround('compatible');
    expect(baseline.shader.vertexShader).toBe(phone.shader.vertexShader);
    expect(baseline.shader.fragmentShader).toBe(phone.shader.fragmentShader);
    expect(compiledGround('standard',true).shader.fragmentShader).toContain('rdGroundVariedSample');
  });
});

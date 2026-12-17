import * as T from 'three';
import { centre, halfWidth, trackDistance } from './site';
import { detailedEarthTexture } from './terrain-detail';
import { applySurfaceAlbedo, loadAlbedo } from './surface-textures';
import { groundLitterTreePositions } from './scenery-layout';
import { createGroundLitterField } from './ground-litter-field';

const clamp = (n: number) => Math.max(0, Math.min(1, n));
const smooth = (a: number, b: number, n: number) => {
  const t = clamp((n - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const hash = (x: number, z: number, seed: number) => {
  let h = Math.imul(x + seed, 374761393) ^ Math.imul(z - seed, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};
function noise(x: number, z: number, seed: number) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = smooth(0, 1, x - ix), fz = smooth(0, 1, z - iz);
  const top = hash(ix, iz, seed) * (1 - fx) + hash(ix + 1, iz, seed) * fx;
  const bottom = hash(ix, iz + 1, seed) * (1 - fx) + hash(ix + 1, iz + 1, seed) * fx;
  return top * (1 - fz) + bottom * fz;
}

/** Bank gravel, gum litter, compacted track and exposed control rock, in that order. */
export function groundBlendAtBaseline(x: number, z: number, distanceToTrail = trackDistance(x, z)): readonly [number, number, number, number] {
  const bankDistance = Math.abs(x - centre(z)) - halfWidth(z);
  const patch = .56 * noise(x * .095, z * .095, 0x67c32) + .44 * noise(x * .27, z * .27, 815);
  const bank = 1 - smooth(.05, 3.8, bankDistance + (patch - .5) * .7);
  const trail = (1 - smooth(.55, 1.85, distanceToTrail + (patch - .5) * .16)) * smooth(.1, 1.35, bankDistance);
  const rock = Math.exp(-(((z - 12) / 4.8) ** 2)) * (1 - smooth(1.2, 3.3, bankDistance)) * .82;
  // At the bend, gravel stays at the wet edge but gives way to irregular
  // dry-bank deposits above it. The compacted walking line stays legible.
  const bend = smooth(-55, -48, z) * (1 - smooth(-34, -27, z));
  const upperBank = smooth(.3, 1.65, bankDistance + (patch - .5) * .7);
  const dryGravelLoss = bend * upperBank * (.60 + .35 * smooth(.31, .64, patch)) * (1 - trail);
  // Fallen gum leaves begin above the damp bank, then break into broad,
  // irregular patches beneath the canopy instead of leaving a bare ochre mat.
  const litter = smooth(1.1, 4.2, bankDistance) * smooth(.31, .53, patch) * .88 * (1 - trail * .95);
  return [clamp(bank * (1 - rock) * (1 - dryGravelLoss)), clamp(litter), clamp(trail), clamp(rock)];
}

const litterField=createGroundLitterField(groundLitterTreePositions());
/** Existing photographs follow the actual gum crowns. Wet bank, trail and rock retain priority. */
export function groundBlendAt(x:number,z:number,distanceToTrail=trackDistance(x,z)):readonly [number,number,number,number]{
  const baseline=groundBlendAtBaseline(x,z,distanceToTrail);
  const bankDistance=Math.abs(x-centre(z))-halfWidth(z);
  const dry=smooth(1.1,3.4,bankDistance);
  const protectedSurface=(1-baseline[2])**2*(1-baseline[3])**2;
  if(dry===0||protectedSurface===0)return baseline;
  const treeLitter=litterField.at(x,z)*dry*protectedSurface;
  return [baseline[0],Math.max(baseline[1],treeLitter),baseline[2],baseline[3]];
}

function flatTexture(red: number, green: number, blue: number) {
  const texture = new T.DataTexture(new Uint8Array([red, green, blue, 255]), 1, 1);
  texture.colorSpace = T.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** Material response only. Moisture changes light response, never the bed datum. */
export function groundSurfaceResponse(weights: readonly [number, number, number, number], moisture: number) {
  const damp = clamp(weights[0]) ** 2.1 * clamp(moisture);
  const roughness = .96 - damp * .39 - clamp(weights[2]) * .10 - clamp(weights[3]) * .08;
  return { damp, roughness: Math.max(.52, Math.min(.98, roughness)), colourScale: 1 - damp * .16 };
}

/** Authored albedos share a single terrain material and the existing tile culling. */
export function groundSurfaceMaterial(worldSize: number) {
  const soil = detailedEarthTexture();
  const bump = soil.clone();
  bump.colorSpace = T.NoColorSpace;
  const layers = {
    rdLitter: { value: flatTexture(90, 72, 58) as T.Texture },
    rdGravel: { value: flatTexture(172, 158, 132) as T.Texture },
    rdSilt: { value: flatTexture(105, 95, 82) as T.Texture },
    rdRock: { value: flatTexture(117, 112, 103) as T.Texture },
    rdTrack: { value: flatTexture(146, 119, 91) as T.Texture },
    rdFloodplain: { value: flatTexture(151, 131, 109) as T.Texture },
  };
  const material = new T.MeshStandardMaterial({
    name: 'Varied Australian river ground', color: '#ffffff', vertexColors: true,
    map: soil, bumpMap: bump, bumpScale: .007, roughness: 1,
  });
  material.userData.surveyRecess = true;
  material.userData.groundLayers = 'loading';
  material.onBeforeCompile = (shader, renderer) => {
    // The compatible profile retains its proven phone sampling path. Profiles
    // are fixed for a renderer's lifetime, so its shader cache cannot mix them.
    const variedTiles = renderer.domElement?.dataset.graphicsProfile === 'standard'
      && !(import.meta.env.DEV && material.userData.rdGroundVariationReview === false);
    Object.assign(shader.uniforms, layers);
    shader.vertexShader = `attribute vec4 rdGroundBlend;
      varying vec4 rdGroundWeights;
      varying vec2 rdGroundXZ;
      varying vec2 rdGroundWarp;
      varying float rdGroundBroad;
      varying float rdGroundFlood;
      varying float rdGroundMoisture;
      varying float rdGroundTrailScuff;
      float rdGroundHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float rdGroundNoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(rdGroundHash(i), rdGroundHash(i + vec2(1.0, 0.0)), f.x),
                   mix(rdGroundHash(i + vec2(0.0, 1.0)), rdGroundHash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      ` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>',
      `#include <begin_vertex>
       rdGroundWeights = rdGroundBlend;
       rdGroundXZ = position.xz;
       rdGroundWarp = vec2(sin(position.z*.39 + sin(position.x*.11)),
                           cos(position.x*.37 + sin(position.z*.13))) * .12;
       rdGroundBroad = .95 + .035*sin(position.x*.17 + sin(position.z*.08))
                            + .025*cos(position.z*.12 + sin(position.x*.05));
       // Overbank deposits break up the repeated dry-earth canvas. Keep the
       // walk track, wet bank, bedrock and dense gum litter legible above it.
       float rdBroadSilt = rdGroundNoise(position.xz * .075 + vec2(19.2, 71.8));
       float rdSmallSilt = rdGroundNoise(position.xz * .19 + vec2(53.7, 9.3));
       // The same broad patch mutes the dry bend shoulder in vertex colour.
       float rdBendDryBank = smoothstep(-55.0, -48.0, position.z)
                           * (1.0 - smoothstep(-34.0, -27.0, position.z))
                           * smoothstep(.07, .25, rdGroundWeights.x)
                           * (1.0 - smoothstep(.63, .90, rdGroundWeights.x))
                           * (1.0 - rdGroundWeights.z);
       rdGroundBroad *= 1.0 - rdBendDryBank * (.09 + .12 * rdBroadSilt);
       rdGroundFlood = smoothstep(.17, .54, rdBroadSilt * .72 + rdSmallSilt * .28) * .94;
       rdGroundFlood *= (1.0 - rdGroundWeights.x * .75)
                      * (1.0 - rdGroundWeights.y * .65)
                      * (1.0 - rdGroundWeights.w);
       // Irregular overbank deposits interrupt the pale shoulder without
       // covering the wet gravel at the waterline or creating a solid band.
       float rdShoulder = smoothstep(.08, .38, rdGroundWeights.x)
                        * (1.0 - smoothstep(.68, .95, rdGroundWeights.x));
       float rdDeposit = smoothstep(.18, .60, rdBroadSilt * .45 + rdSmallSilt * .55);
       rdGroundFlood = max(rdGroundFlood, rdShoulder * (.20 + .72 * rdDeposit)
                         * (1.0 - rdGroundWeights.y * .65)
                         * (1.0 - rdGroundWeights.w));
       rdGroundMoisture = .54 + .46 * rdSmallSilt;
       rdGroundTrailScuff = smoothstep(.38, .72, rdSmallSilt) * .30;`);
    shader.fragmentShader = 'uniform sampler2D rdLitter; uniform sampler2D rdGravel; uniform sampler2D rdSilt; uniform sampler2D rdRock; uniform sampler2D rdTrack; uniform sampler2D rdFloodplain; varying vec4 rdGroundWeights; varying vec2 rdGroundXZ; varying vec2 rdGroundWarp; varying float rdGroundBroad; varying float rdGroundFlood; varying float rdGroundMoisture; varying float rdGroundTrailScuff; float rdGroundHeight;\n' + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
      #ifdef USE_MAP
        vec3 rdSoil = texture2D(map, vMapUv + rdGroundWarp).rgb;
        vec3 rdGround = rdSoil;
        // Implicit texture derivatives are undefined inside varying branches.
        // Evaluate gradients before branching, retaining conditional fetches.
        vec2 rdGroundDx = dFdx(rdGroundXZ), rdGroundDy = dFdy(rdGroundXZ);
        vec2 rdWarpDx = dFdx(rdGroundWarp), rdWarpDy = dFdy(rdGroundWarp);
        if (rdGroundWeights.y > .001) {
          vec3 rdLeaves = textureGrad(rdLitter, rdGroundXZ/2.8 + rdGroundWarp*.55,
                                     rdGroundDx/2.8 + rdWarpDx*.55, rdGroundDy/2.8 + rdWarpDy*.55).rgb;
          rdGround = mix(rdGround, rdLeaves, rdGroundWeights.y);
        }
        if (rdGroundWeights.x > .001) {
          vec3 rdAlluvium = textureGrad(rdGravel, rdGroundXZ/2.6 - rdGroundWarp*.45,
                                       rdGroundDx/2.6 - rdWarpDx*.45, rdGroundDy/2.6 - rdWarpDy*.45).rgb;
          // Wet silt follows the irregular bank blend, while gravel stays on
          // the higher shoulder. Both use metric textures within one material.
          float rdBankDamp = pow(rdGroundWeights.x, 2.1) * rdGroundMoisture;
          if (rdBankDamp > .01) {
            vec3 rdWetSilt = textureGrad(rdSilt, rdGroundXZ/2.5 + rdGroundWarp*.32,
                                        rdGroundDx/2.5 + rdWarpDx*.32, rdGroundDy/2.5 + rdWarpDy*.32).rgb;
            rdAlluvium = mix(rdAlluvium, rdWetSilt, rdBankDamp);
          }
          rdGround = mix(rdGround, rdAlluvium, rdGroundWeights.x);
        }
        if (rdGroundWeights.z > .001) {
          vec3 rdCompacted = textureGrad(rdTrack, rdGroundXZ/2.4 - rdGroundWarp*.3,
                                        rdGroundDx/2.4 - rdWarpDx*.3, rdGroundDy/2.4 - rdWarpDy*.3).rgb;
          rdCompacted *= 1.0 - rdGroundTrailScuff * .48;
          rdGround = mix(rdGround, rdCompacted, rdGroundWeights.z);
        }
        // Fine deposited silt scuffs the path without hiding its compacted soil.
        float rdDepositWeight = max(rdGroundFlood * (1.0 - rdGroundWeights.z * .78),
                                    rdGroundTrailScuff * rdGroundWeights.z);
        if (rdDepositWeight > .001) {
          vec3 rdOverbank = textureGrad(rdFloodplain, rdGroundXZ/2.6 + rdGroundWarp*.42,
                                       rdGroundDx/2.6 + rdWarpDx*.42, rdGroundDy/2.6 + rdWarpDy*.42).rgb
                            * vec3(.88, .91, .94);
          rdGround = mix(rdGround, rdOverbank, rdDepositWeight);
        }
        if (rdGroundWeights.w > .001) {
          vec3 rdBedrock = textureGrad(rdRock, rdGroundXZ/2.0 + rdGroundWarp*.35,
                                      rdGroundDx/2.0 + rdWarpDx*.35, rdGroundDy/2.0 + rdWarpDy*.35).rgb;
          rdGround = mix(rdGround, rdBedrock, rdGroundWeights.w);
        }
        // Derive modest relief from the albedos already sampled above. This is
        // an optical approximation, not a measured displacement map. It avoids
        // the three extra reads of the former generic dirt bump at every pixel.
        rdGroundHeight = dot(rdGround, vec3(.2126, .7152, .0722));
        float rdDamp = pow(clamp(rdGroundWeights.x, 0.0, 1.0), 2.1) * rdGroundMoisture;
        diffuseColor.rgb *= rdGround * rdGroundBroad * (1.0 - rdDamp * .16);
      #endif`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `
      #include <roughnessmap_fragment>
      float rdDampRoughness = pow(clamp(rdGroundWeights.x, 0.0, 1.0), 2.1) * rdGroundMoisture;
      roughnessFactor = clamp(.96 - rdDampRoughness * .39
                            - rdGroundWeights.z * .10 - rdGroundWeights.w * .08, .52, .98);`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `
      #ifdef USE_BUMPMAP
        float rdRelief = mix(.008, .003, rdGroundWeights.x) * (1.0 - rdGroundWeights.z * .35);
        normal = perturbNormalArb(-vViewPosition, normal,
                                 vec2(dFdx(rdGroundHeight), dFdy(rdGroundHeight)) * rdRelief, faceDirection);
      #endif`);
    if (variedTiles) {
      // Only the two most conspicuous photographs use a second fetch. Reusing
      // their existing UV scale preserves pebble size and the other layers.
      // At each integer phase, the previous B offset equals the next A offset.
      // This makes the crossfade continuous without a grid of hard UV seams.
      shader.vertexShader = 'varying float rdGroundVariant;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace('rdGroundXZ = position.xz;',
        `rdGroundXZ = position.xz;
         rdGroundVariant = rdGroundNoise(position.xz * .11 + vec2(83.7, 29.4)) * 11.0;`);
      shader.fragmentShader = `varying float rdGroundVariant;
        vec2 rdGroundTileOffset(float phase) {
          return fract(sin(vec2(phase * 127.1 + 37.3, phase * 311.7 + 91.7)) * 43758.5453);
        }
        vec3 rdGroundVariedSample(sampler2D photograph, vec2 uv, vec2 dx, vec2 dy) {
          float phase = floor(rdGroundVariant);
          vec2 offsetA = rdGroundTileOffset(phase);
          vec2 offsetB = rdGroundTileOffset(phase + 1.0);
          // Offsets are translations, so the original gradients remain valid.
          // Do not differentiate the discontinuous hash or floor operations.
          vec3 a = textureGrad(photograph, uv + offsetA, dx, dy).rgb;
          vec3 b = textureGrad(photograph, uv + offsetB, dx, dy).rgb;
          return mix(a, b, smoothstep(.12, .88, fract(rdGroundVariant)));
        }
        ` + shader.fragmentShader;
      // Earth gradients are evaluated before the existing varying branches.
      // Gravel already supplies explicit metric and warp derivatives.
      shader.fragmentShader = shader.fragmentShader.replace(
        'vec3 rdSoil = texture2D(map, vMapUv + rdGroundWarp).rgb;',
        `vec2 rdEarthUv = vMapUv + rdGroundWarp;
         vec3 rdSoil = rdGroundVariedSample(map, rdEarthUv, dFdx(rdEarthUv), dFdy(rdEarthUv));`);
      shader.fragmentShader = shader.fragmentShader.replace(
        `textureGrad(rdGravel, rdGroundXZ/2.6 - rdGroundWarp*.45,
                                       rdGroundDx/2.6 - rdWarpDx*.45, rdGroundDy/2.6 - rdWarpDy*.45).rgb`,
        `rdGroundVariedSample(rdGravel, rdGroundXZ/2.6 - rdGroundWarp*.45,
                                       rdGroundDx/2.6 - rdWarpDx*.45, rdGroundDy/2.6 - rdWarpDy*.45)`);
    }
  };
  material.customProgramCacheKey = () => 'australian-ground-layers-9';
  material.userData.surfaceResponse = 'authored-albedo-relief-wet-bank';
  applySurfaceAlbedo(material, 'earth', [worldSize, worldSize]);
  Promise.all([loadAlbedo('gum-litter'), loadAlbedo('bank-gravel'), loadAlbedo('damp-silt'), loadAlbedo('bedrock'), loadAlbedo('compacted-track'), loadAlbedo('floodplain-silt')]).then(([litter, gravel, silt, rock, track, floodplain]) => {
    layers.rdLitter.value = litter;
    layers.rdGravel.value = gravel;
    layers.rdSilt.value = silt;
    layers.rdRock.value = rock;
    layers.rdTrack.value = track;
    layers.rdFloodplain.value = floodplain;
    material.userData.groundLayers = 'ready';
  }, () => { material.userData.groundLayers = 'partial-fallback'; });
  return material;
}

import * as T from 'three';

/** Visible wave displacement only. The gauge contact remains the exact stage. */
export function waterWaveOffset(x: number, z: number, time: number, rippleScale: number, reduced = false) {
  if (reduced || Math.abs(z + 1.1) < 2.5) return 0;
  const still = Math.exp(-((x + .05) ** 2 + (z + 1.1) ** 2) / 2);
  return Math.sin(z * 2.3 + time * .7 + x) * .005 * (1 - still) * rippleScale;
}

/** Reuse the one water bump map with reach-specific strength. */
export function waterReachNormalChunk() {
  const source = T.ShaderChunk.normal_fragment_maps;
  const varied = source.replace('dHdxy_fwd(), faceDirection', 'dHdxy_fwd() * riverOptics.z, faceDirection');
  if (varied === source) throw new Error('Three.js water bump hook changed.');
  return varied;
}

/** One existing draw and bump texture. Small waves run on the GPU. */
export function createWaterSurfaceMaterial(ripples: T.Texture) {
  const clock = { value: 0 }, motion = { value: 1 };
  const material = new T.MeshStandardMaterial({
    vertexColors: true, bumpMap: ripples, bumpScale: .046, transparent: true,
    opacity: 1, roughness: .22, metalness: 0, side: T.DoubleSide, depthWrite: false,
  });
  material.onBeforeCompile = shader => {
    shader.uniforms.rdWaterTime = clock;
    shader.uniforms.rdWaterMotion = motion;
    shader.vertexShader = 'attribute vec3 reachOptics; varying vec3 riverOptics; uniform float rdWaterTime; uniform float rdWaterMotion;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      riverOptics = reachOptics;
      float rdStill = abs(position.z + 1.1) < 2.5 ? 1.0
                    : exp(-((position.x + .05) * (position.x + .05)
                          + (position.z + 1.1) * (position.z + 1.1)) / 2.0);
      transformed.y += sin(position.z * 2.3 + rdWaterTime * .7 + position.x)
                     * .005 * (1.0 - rdStill) * reachOptics.z * rdWaterMotion;`);
    shader.fragmentShader = 'varying vec3 riverOptics;\n' + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= riverOptics.x;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = riverOptics.y;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', waterReachNormalChunk());
    // A restrained sky tint strengthens at grazing angles. This is an optical
    // cue, not a scene reflection or an extra reflection render pass.
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      float rdFacing = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
      float rdSkyReflect = .018 + .16 * pow(1.0 - rdFacing, 5.0);
      outgoingLight = mix(outgoingLight, vec3(.43, .56, .56), rdSkyReflect);
      #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => 'depth-aware-reach-water-3-gpu-wave';
  material.userData.waterWave = 'gpu-stage-preserving';
  material.userData.reflection = 'bounded-sky-tint';
  return { material, update(time: number, reduced: boolean) {
    clock.value = time; motion.value = reduced ? 0 : 1;
  } };
}

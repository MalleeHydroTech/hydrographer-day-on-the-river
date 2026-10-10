import * as T from 'three';
import { centre, halfWidth, terrainHeight, SITE, WORLD_HALF } from './site';
import { channelBedElevation, channelPointBar } from './section-geometry';

type WaterLevel = (z: number, stage: number) => number;
export interface RiverFlowEntry {
  fromZ: number; spanZ: number; offsetZ: number; speed: number;
  fraction: number; width: number; length: number; angle: number; heightOffset: number;
  alignFlow?: boolean; sway?: number; fadeM?: number;
  orbit?: { x: number; z: number; radiusX: number; radiusZ: number; phase: number; angularSpeed: number };
}
export interface RiverFlowPose { x: number; y: number; z: number; depth: number; angle: number; alpha: number }
export interface RiverFlowBinding { sample(index: number, clock?: number): RiverFlowPose; dispose(): void }

// One decorative lookup per scene. Nearest sampling plus explicit interpolation
// works without the optional float-linear texture extension. The ~125 mm rows
// retain the narrow control fall; the calibrated water geometry is unchanged.
// Keep both dimensions within a 2048 texture limit. RGBA32F allocation and each
// stage upload: 2,129,920 bytes. CPU field plus cached bed: 2,662,400 bytes.
const COLUMNS = 65, ROWS = 2048;
const clamp = (value: number, low = 0, high = 1) => Math.max(low, Math.min(high, value));
const smooth = (value: number) => { const t = clamp(value); return t * t * (3 - 2 * t); };
const wrap = (value: number, length: number) => ((value % length) + length) % length;
const flows = new WeakMap<T.Scene, RiverFlow>();

const vertexHeader = `
attribute vec4 rdFlowPath;
attribute vec4 rdFlowShape;
attribute vec4 rdFlowStyle;
attribute vec4 rdFlowOrbit;
uniform sampler2D rdFlowField;
uniform vec2 rdFlowGrid;
uniform float rdFlowTime;
varying float rdFlowAlpha;
vec4 rdFlowSample(float z, float fraction) {
  vec2 cell = vec2(clamp((fraction+1.0)*.5,0.0,1.0),clamp((z+${WORLD_HALF.toFixed(1)})/${(WORLD_HALF * 2).toFixed(1)},0.0,1.0))*(rdFlowGrid-1.0);
  vec2 lo = floor(cell), hi = min(lo+1.0,rdFlowGrid-1.0), blend = fract(cell);
  vec4 a = texture2D(rdFlowField,(lo+.5)/rdFlowGrid);
  vec4 b = texture2D(rdFlowField,(vec2(hi.x,lo.y)+.5)/rdFlowGrid);
  vec4 c = texture2D(rdFlowField,(vec2(lo.x,hi.y)+.5)/rdFlowGrid);
  vec4 d = texture2D(rdFlowField,(hi+.5)/rdFlowGrid);
  vec4 result = mix(mix(a,b,blend.x),mix(c,d,blend.x),blend.y);
  // Conservative clearance keeps a fleck off dry rock between sample centres.
  result.z = min(min(a.z,b.z),min(c.z,d.z));
  return result;
}
`;
const vertexPlacement = `
  #include <begin_vertex>
  float rdTravel = mod(rdFlowPath.z+rdFlowTime*rdFlowPath.w,rdFlowPath.y);
  float rdZ = rdFlowPath.x+rdTravel;
  float rdFraction = rdFlowShape.x;
  float rdOrbitAngle = rdFlowPath.z+rdFlowTime*rdFlowPath.w;
  float rdX = 0.0;
  if(rdFlowOrbit.w>0.5) {
    rdX = rdFlowPath.x+rdFlowOrbit.x*cos(rdOrbitAngle);
    rdZ = rdFlowPath.y+rdFlowOrbit.y*sin(rdOrbitAngle);
    vec4 left = rdFlowSample(rdZ,-1.0), right = rdFlowSample(rdZ,1.0);
    rdFraction = (rdX-(left.x+right.x)*.5)/max(.001,(right.x-left.x)*.5);
  }
  vec4 rdChannel = rdFlowSample(rdZ,rdFraction);
  if(rdFlowOrbit.w<0.5) rdX = rdChannel.x;
  float rdTangent = rdFlowOrbit.w>0.5
    ? atan(-rdFlowOrbit.x*sin(rdOrbitAngle)*rdFlowPath.w,rdFlowOrbit.y*cos(rdOrbitAngle)*rdFlowPath.w)
    : rdChannel.w;
  float rdAngle = rdFlowShape.w + rdTangent*rdFlowStyle.y
    + rdFlowStyle.z*sin(rdFlowTime*.8+rdFlowOrbit.z);
  vec2 rdLocal = position.xy*rdFlowShape.yz;
  float rdCos = cos(rdAngle), rdSin = sin(rdAngle);
  transformed = vec3(rdX+rdCos*rdLocal.x-rdSin*rdLocal.y,
    rdChannel.y+rdFlowStyle.x+position.z,
    rdZ-rdSin*rdLocal.x-rdCos*rdLocal.y);
  rdFlowAlpha = smoothstep(.025,.035,rdChannel.z)*step(abs(rdFraction),1.0);
  if(rdFlowOrbit.w<0.5 && rdFlowStyle.w>0.0)
    rdFlowAlpha *= smoothstep(0.0,rdFlowStyle.w,rdTravel)
      * smoothstep(0.0,rdFlowStyle.w,rdFlowPath.y-rdTravel);
`;

export class RiverFlow {
  readonly clock = { value: 0 };
  readonly texture: T.DataTexture;
  readonly stats = { bedSamples: 0, fullTerrainCalls: 0, rowCopiedSamples: 0, stageUpdates: 0, bindings: 0 };
  private readonly data = new Float32Array(COLUMNS * ROWS * 4);
  private readonly bed = new Float32Array(COLUMNS * ROWS);
  private previousStage = Number.NaN;
  private previousTime: number | null = null;
  private released = false;

  constructor(private readonly scene: T.Scene, private readonly waterLevel: WaterLevel) {
    for (let row = 0; row < ROWS; row++) {
      const z = -WORLD_HALF + row * WORLD_HALF * 2 / (ROWS - 1);
      const c = centre(z), w = halfWidth(z);
      const dc = (centre(z + .1) - centre(z - .1)) / .2;
      const dw = (halfWidth(z + .1) - halfWidth(z - .1)) / .2;
      // Sufficient conditions for terrainHeight to equal the row bed exactly:
      // no point bar or survey blend, bank/hill blends both zero, and a control
      // exponent beyond double-precision underflow. Everything else falls back
      // to the authoritative terrain function. Exhaustive Float32 tests protect
      // these conditions against later changes to that function.
      const plainRow = channelPointBar(z) === null && Math.abs(z - 12) > 9
        && Math.abs(z - SITE.benchmark.z) >= 3.6 && Math.abs(z - SITE['benchmark-2'].z) >= 3.6;
      const rowBed = plainRow ? channelBedElevation(z) : 0;
      for (let col = 0; col < COLUMNS; col++) {
        const fraction = col / (COLUMNS - 1) * 2 - 1, cell = row * COLUMNS + col, x = c + fraction * w;
        this.data[cell * 4] = x;
        this.data[cell * 4 + 3] = Math.atan2(dc + fraction * dw, 1);
        if (plainRow && Math.abs(x - c) - w <= -1.05) {
          this.bed[cell] = rowBed; this.stats.rowCopiedSamples++;
        } else {
          this.bed[cell] = terrainHeight(x, z); this.stats.fullTerrainCalls++;
        }
        this.stats.bedSamples++;
      }
    }
    this.texture = new T.DataTexture(this.data, COLUMNS, ROWS, T.RGBAFormat, T.FloatType);
    this.texture.name = 'Decorative river flow channel and wetness';
    this.texture.minFilter = this.texture.magFilter = T.NearestFilter;
    this.texture.generateMipmaps = false;
    this.texture.userData.riverFlowPreparation = Object.freeze({
      width: COLUMNS, height: ROWS, bedSamples: this.stats.bedSamples,
      fullTerrainCalls: this.stats.fullTerrainCalls, rowCopiedSamples: this.stats.rowCopiedSamples,
      textureBytes: this.data.byteLength, cpuCacheBytes: this.data.byteLength + this.bed.byteLength,
    });
    this.updateStage(.456);
  }

  private updateStage(stage: number) {
    if (stage === this.previousStage) return;
    for (let row = 0; row < ROWS; row++) {
      const z = -WORLD_HALF + row * WORLD_HALF * 2 / (ROWS - 1), level = this.waterLevel(z, stage);
      for (let col = 0; col < COLUMNS; col++) {
        const cell = row * COLUMNS + col;
        this.data[cell * 4 + 1] = level; this.data[cell * 4 + 2] = level - this.bed[cell];
      }
    }
    this.previousStage = stage; this.texture.needsUpdate = true; this.stats.stageUpdates++;
  }

  update(time: number, stage: number, reduced: boolean) {
    this.updateStage(stage);
    if (this.previousTime === null) { if (!reduced) this.clock.value = Math.max(0, time); }
    else if (!reduced) this.clock.value += Math.max(0, time - this.previousTime);
    this.previousTime = time;
  }

  /** CPU diagnostic of the same cached field, never called by frame animation. */
  sample(z: number, fraction: number) {
    const u = clamp((fraction + 1) / 2) * (COLUMNS - 1), v = clamp((z + WORLD_HALF) / (WORLD_HALF * 2)) * (ROWS - 1);
    const x0 = Math.floor(u), x1 = Math.min(x0 + 1, COLUMNS - 1), y0 = Math.floor(v), y1 = Math.min(y0 + 1, ROWS - 1);
    const offsets = [y0 * COLUMNS + x0, y0 * COLUMNS + x1, y1 * COLUMNS + x0, y1 * COLUMNS + x1].map(i => i * 4);
    const mix = (a: number, b: number, weight: number) => a + (b - a) * weight;
    const at = (channel: number) => mix(mix(this.data[offsets[0] + channel], this.data[offsets[1] + channel], u - x0),
      mix(this.data[offsets[2] + channel], this.data[offsets[3] + channel], u - x0), v - y0);
    return { x: at(0), y: at(1), depth: Math.min(...offsets.map(i => this.data[i + 2])), angle: at(3) };
  }

  sampleEntry(entry: RiverFlowEntry, time = this.clock.value): RiverFlowPose {
    const travel = wrap(entry.offsetZ + time * entry.speed, entry.spanZ);
    let z = entry.fromZ + travel, fraction = entry.fraction, x: number | undefined, tangent: number | undefined;
    if (entry.orbit) {
      const orbit = entry.orbit, phase = orbit.phase + time * orbit.angularSpeed;
      x = orbit.x + orbit.radiusX * Math.cos(phase); z = orbit.z + orbit.radiusZ * Math.sin(phase);
      const left = this.sample(z, -1).x, right = this.sample(z, 1).x;
      fraction = (x - (left + right) / 2) / ((right - left) / 2);
      tangent = Math.atan2(-orbit.radiusX * Math.sin(phase) * orbit.angularSpeed, orbit.radiusZ * Math.cos(phase) * orbit.angularSpeed);
    }
    const field = this.sample(z, fraction), fade = entry.fadeM ?? 0;
    const seam = entry.orbit || !fade ? 1 : smooth(travel / fade) * smooth((entry.spanZ - travel) / fade);
    return { x: x ?? field.x, y: field.y + entry.heightOffset, z, depth: field.depth,
      angle: entry.angle + (entry.alignFlow ? tangent ?? field.angle : 0) + (entry.sway ?? 0) * Math.sin(time * .8 + entry.offsetZ),
      alpha: smooth((field.depth - .025) / .01) * (Math.abs(fraction) <= 1 ? 1 : 0) * seam };
  }

  /** Bind existing XY-plane geometry. Counts, colours, UVs and maps stay intact. */
  bind(mesh: T.InstancedMesh, entries: readonly RiverFlowEntry[]): RiverFlowBinding {
    if (this.released) throw new Error('River flow has been released.');
    if (entries.length !== mesh.count) throw new Error('River flow entries must match the existing instance count.');
    if (Array.isArray(mesh.material)) throw new Error('River flow requires one existing material per cue family.');
    const path: number[] = [], shape: number[] = [], style: number[] = [], orbit: number[] = [];
    const identity = new T.Matrix4(), bounds = new T.Box3(), boundPoint = new T.Vector3();
    mesh.geometry.computeBoundingSphere();
    let padding = 0;
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i], o = e.orbit;
      if (!(e.spanZ > 0)) throw new Error('River flow paths require a positive length.');
      path.push(...(o ? [o.x, o.z, o.phase, o.angularSpeed] : [e.fromZ, e.spanZ, e.offsetZ, e.speed]));
      shape.push(e.fraction, e.width, e.length, e.angle);
      style.push(e.heightOffset, e.alignFlow ? 1 : 0, e.sway ?? 0, e.fadeM ?? 0);
      orbit.push(o?.radiusX ?? 0, o?.radiusZ ?? 0, e.offsetZ, o ? 1 : 0);
      mesh.setMatrixAt(i, identity);
      padding = Math.max(padding, mesh.geometry.boundingSphere!.radius * Math.max(e.width, e.length));
      if (o) {
        bounds.expandByPoint(boundPoint.set(o.x - o.radiusX, -1, o.z - o.radiusZ));
        bounds.expandByPoint(boundPoint.set(o.x + o.radiusX, 2, o.z + o.radiusZ));
      } else {
        const steps = Math.max(1, Math.ceil(e.spanZ));
        for (let j = 0; j <= steps; j++) {
          const z = e.fromZ + e.spanZ * j / steps, x = centre(z) + e.fraction * halfWidth(z);
          bounds.expandByPoint(boundPoint.set(x, -1, z)); bounds.expandByPoint(boundPoint.set(x, 2, z));
        }
      }
    }
    for (const [name, values] of [['rdFlowPath', path], ['rdFlowShape', shape], ['rdFlowStyle', style], ['rdFlowOrbit', orbit]] as const)
      mesh.geometry.setAttribute(name, new T.InstancedBufferAttribute(new Float32Array(values), 4));
    mesh.instanceMatrix.setUsage(T.StaticDrawUsage); mesh.instanceMatrix.needsUpdate = true;
    // Positions now live in the vertex shader. A CPU sphere at identity cannot
    // represent these full-reach cue families. No new draw or shadow pass.
    mesh.frustumCulled = false;
    // Transparent sorting still needs the full route centre, especially for the
    // local control foam. Do not let Three infer an identity-space sort sphere.
    bounds.expandByScalar(padding + .5);
    mesh.boundingBox = bounds; mesh.boundingSphere = bounds.getBoundingSphere(new T.Sphere());
    mesh.userData.riverFlow = 'static-attributes-gpu';
    const material = mesh.material, compile = material.onBeforeCompile.bind(material), key = material.customProgramCacheKey();
    material.onBeforeCompile = (shader, renderer) => {
      compile(shader, renderer);
      shader.uniforms.rdFlowField = { value: this.texture };
      shader.uniforms.rdFlowGrid = { value: new T.Vector2(COLUMNS, ROWS) };
      shader.uniforms.rdFlowTime = this.clock;
      shader.vertexShader = vertexHeader + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', vertexPlacement);
      // These authored plane normals point along local +Z. Rotate them into
      // world +Y too; otherwise standard-material leaves are incorrectly lit.
      shader.vertexShader = shader.vertexShader.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal = vec3(normal.x,normal.z,-normal.y);');
      shader.fragmentShader = 'varying float rdFlowAlpha;\n' + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= rdFlowAlpha;');
    };
    material.customProgramCacheKey = () => `${key}-river-flow-gpu-1`;
    material.needsUpdate = true; this.stats.bindings++;
    let disposed = false;
    return {
      sample: (index, time) => this.sampleEntry(entries[index], time),
      dispose: () => {
        if (disposed) return; disposed = true;
        if (--this.stats.bindings === 0) { this.texture.dispose(); this.released = true; flows.delete(this.scene); }
      },
    };
  }
}

/** Water and habitat use one clock and cache even when both update each frame. */
export function getRiverFlow(scene: T.Scene, waterLevel: WaterLevel): RiverFlow {
  let flow = flows.get(scene);
  if (!flow) { flow = new RiverFlow(scene, waterLevel); flows.set(scene, flow); }
  return flow;
}

import { centre, halfWidth, terrainHeight, trackDistance } from './site';

type Point = { x: number; z: number };
export const AUDIO_CLIPS = ['bush', 'kookaburra', 'cockatoo', 'magpie', 'galah', 'lorikeet', 'currawong', 'frogs', 'insects'] as const;
type Clip = typeof AUDIO_CLIPS[number];
type Bird = 'kookaburra' | 'cockatoo' | 'magpie' | 'galah' | 'lorikeet' | 'currawong';
type Ambience = 'bush' | 'frogs' | 'insects';
export type DiscoverySound = 'cast' | 'catch' | 'meter' | 'reel';
type Layer = { gain: GainNode; pan: StereoPannerNode };
type BirdVoice = { until: number; source: Point; pan: StereoPannerNode; start: number; flight: boolean };
const BIRDS: readonly { name: Bird; first: number; gap: number; gain: number; length: number; offset: number; flight: boolean }[] = [
  {name:'cockatoo', first:2, gap:35, gain:.23, length:16, offset:0, flight:true},
  {name:'magpie', first:10, gap:32, gain:.14, length:12, offset:5, flight:false},
  {name:'lorikeet', first:18, gap:38, gain:.20, length:12, offset:0, flight:true},
  {name:'kookaburra', first:26, gap:48, gain:.19, length:14, offset:0, flight:false},
  {name:'galah', first:34, gap:36, gain:.21, length:13, offset:0, flight:true},
  {name:'currawong', first:42, gap:44, gain:.17, length:13, offset:0, flight:false},
];
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export function soundAt(point: Point) {
  const bank = Math.abs(point.x - centre(point.z)) - halfWidth(point.z);
  const control = Math.hypot(point.x - centre(12), point.z - 12);
  const surface = bank < 2.5 || control < 6 || terrainHeight(point.x, point.z) > 2.2 ? 'rock' : trackDistance(point.x, point.z) < 1.8 ? 'track' : 'leaves';
  const bankWater = .006 + .052 / (1 + (Math.max(0, bank) / 4) ** 2);
  const controlWater = .17 / (1 + (control / 7) ** 2);
  return { surface, bankWater, controlWater, water: bankWater + controlWater, bush: surface === 'leaves' ? .15 : .11 };
}
export function soundPan(listener: Point, source: Point) {
  const dx = source.x - listener.x, dz = source.z - listener.z;
  return clamp((dx - dz) * .707 / Math.max(8, Math.hypot(dx, dz)), -.85, .85);
}

/** Local Web Audio mixer. Context creation is confined to a user gesture. */
export class BushSoundscape {
  private context?: AudioContext;
  private master?: GainNode;
  private compressor?: DynamicsCompressorNode;
  private buffers = new Map<Clip, AudioBuffer>();
  private effects = new Map<string, AudioBuffer>();
  private sources = new Set<AudioBufferSourceNode>();
  private water?: Layer;
  private bankWater?: Layer;
  private wind?: Layer;
  private insects?: Layer;
  private enabled = true;
  private volume = .65;
  private disposed = false;
  private started = false;
  private beds = new Map<Ambience, { layer: Layer; next: number }>();
  private nextCalls = new Map<Bird, number>();
  private birdVoices: BirdVoice[] = [];
  private stepDistance = 0;
  private stepLeft = false;
  private previous?: Point;
  private position: Point = { x: -10.6, z: 10.2 };
  private loading?: Promise<void>;
  private abort = new AbortController();
  private errors = 0;
  private calls = 0;
  private steps = 0;
  private lastDiscovery = -Infinity;

  constructor(private canvas: HTMLCanvasElement) {
    document.addEventListener('visibilitychange', () => this.syncContext(), { signal: this.abort.signal });
    window.addEventListener('pageshow', () => this.syncContext(), { signal: this.abort.signal });
    window.addEventListener('focus', () => this.syncContext(), { signal: this.abort.signal });
    // A tablet may interrupt an unlocked context without hiding the page.
    // Retry from the next gesture, without creating audio before Begin visit.
    const resumeFromGesture = () => {
      if (this.context && this.context.state !== 'running' && this.enabled) this.syncContext();
    };
    window.addEventListener('pointerdown', resumeFromGesture, { signal: this.abort.signal, passive: true });
    window.addEventListener('keydown', resumeFromGesture, { signal: this.abort.signal });
  }

  unlock() {
    if (this.disposed) return;
    if (!this.context) {
      const Context = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Context) { this.canvas.dataset.audioState = 'unavailable'; return; }
      try { this.context = new Context({ latencyHint: 'interactive' }); }
      catch (error) { this.canvas.dataset.audioState = 'unavailable'; console.warn('Audio output is unavailable', error); return; }
      this.master = this.context.createGain();
      this.master.gain.value = 0;
      this.compressor = this.context.createDynamicsCompressor();
      this.compressor.threshold.value = -12; this.compressor.knee.value = 12;
      this.compressor.ratio.value = 3; this.compressor.attack.value = .015; this.compressor.release.value = .3;
      this.master.connect(this.compressor).connect(this.context.destination);
      this.loading = this.load();
    }
    this.syncContext();
    void this.loading;
  }

  private async load() {
    const context = this.context!;
    await Promise.all(AUDIO_CLIPS.map(async name => {
      try {
        const response = await fetch(`${import.meta.env.BASE_URL}audio/${name}.mp3`, { signal: this.abort.signal });
        if (!response.ok) throw new Error(`Audio ${response.status}`);
        const buffer = await context.decodeAudioData(await response.arrayBuffer());
        if (this.disposed) return;
        // Normalise conservatively. Do not boost background noise by more than 4x.
        let peak = 0;
        for (let c = 0; c < buffer.numberOfChannels; c++) { const data = buffer.getChannelData(c); for (const sample of data) peak = Math.max(peak, Math.abs(sample)); }
        const factor = Math.min(4, .8 / Math.max(.001, peak));
        for (let c = 0; c < buffer.numberOfChannels; c++) { const data = buffer.getChannelData(c); for (let i = 0; i < data.length; i++) data[i] *= factor; }
        this.buffers.set(name, buffer);
        this.canvas.dataset.audioClips = String(this.buffers.size);
      } catch (error) { if (!this.disposed) { this.errors++; this.canvas.dataset.audioErrors = String(this.errors); console.warn(`Could not load ${name} sound`, error); } }
    }));
  }

  private syncContext() {
    const context = this.context;
    if (!context || this.disposed || context.state === 'closed') return;
    if (!this.enabled || document.hidden) {
      this.master!.gain.setValueAtTime(0, context.currentTime);
      void context.suspend().catch(() => {});
    } else {
      void context.resume().then(() => {
        if (!this.disposed && this.enabled && !document.hidden) {
          this.master!.gain.setTargetAtTime(this.volume, context.currentTime, .12);
          this.canvas.dataset.audioState = context.state;
        }
      }).catch(() => { if (!this.disposed) this.canvas.dataset.audioState = 'gesture-required'; });
    }
    this.canvas.dataset.audioState = this.enabled ? (document.hidden ? 'hidden' : context.state) : 'muted';
  }

  setEnabled(enabled: boolean) { this.enabled = enabled; this.syncContext(); }
  setVolume(volume: number) { this.volume = clamp(Number.isFinite(volume) ? volume : .65, 0, 1); this.syncContext(); }

  private layer(filterType: BiquadFilterType, frequency: number, gain: number, seed: number): Layer {
    const context = this.context!, buffer = context.createBuffer(1, context.sampleRate * 8, context.sampleRate), data = buffer.getChannelData(0);
    let brown = 0;
    const phase = seed * .017;
    for (let i = 0; i < data.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
      const white = ((seed >>> 0) / 4294967296) * 2 - 1;
      brown = (brown + .025 * white) / 1.025;
      const t = i / context.sampleRate;
      // Different incommensurate swells keep the bed from sounding like a pulse.
      const drift = .74 + .15 * Math.sin(t * 2.31 + phase) + .1 * Math.sin(t * .83);
      const seam = Math.min(1, i / (context.sampleRate * .12), (data.length - 1 - i) / (context.sampleRate * .12));
      data[i] = (filterType === 'lowpass' ? brown * 3 : white * .3) * drift * seam;
    }
    const source = context.createBufferSource(); source.buffer = buffer; source.loop = true;
    const filter = context.createBiquadFilter(); filter.type = filterType; filter.frequency.value = frequency; filter.Q.value = .6;
    const level = context.createGain(); level.gain.value = gain;
    const pan = context.createStereoPanner(); source.connect(filter).connect(level).connect(pan).connect(this.master!);
    this.sources.add(source); source.start();
    return { gain: level, pan };
  }

  private play(buffer: AudioBuffer, gain: number, pan: number, offset = 0, length = buffer.duration, fade = .2, output = this.master!) {
    const context = this.context!, now = context.currentTime, duration = Math.min(length, buffer.duration - offset);
    if (duration <= 0) return;
    const source = context.createBufferSource(); source.buffer = buffer;
    const level = context.createGain(), panner = context.createStereoPanner(); panner.pan.value = pan;
    source.connect(level).connect(panner).connect(output);
    level.gain.setValueAtTime(0, now); level.gain.linearRampToValueAtTime(gain, now + Math.min(fade, duration / 3));
    level.gain.setValueAtTime(gain, now + Math.max(duration / 2, duration - fade)); level.gain.linearRampToValueAtTime(0, now + duration);
    this.sources.add(source);
    source.onended = () => { this.sources.delete(source); source.disconnect(); level.disconnect(); panner.disconnect(); };
    source.start(now, offset, duration);
    return { source, level, panner, duration };
  }

  /** Real field recordings carry the habitat. Each bed has an independent,
   * slowly changing bus so moving inland never leaves a loud river chorus behind.
   * Adjacent plays overlap through fades; no hard-loop seam or pitch shifting.
   */
  private ambience(name: Ambience, gain: number, pan: number, now: number) {
    const buffer = this.buffers.get(name);
    if (!buffer) return;
    let bed = this.beds.get(name);
    if (!bed) {
      const context = this.context!, level = context.createGain(), panner = context.createStereoPanner();
      level.gain.value = 0; level.connect(panner).connect(this.master!);
      bed = { layer: { gain: level, pan: panner }, next: now }; this.beds.set(name, bed);
    }
    bed.layer.gain.gain.setTargetAtTime(gain, now, 1.8);
    bed.layer.pan.pan.setTargetAtTime(pan, now, 1.2);
    if (now >= bed.next) {
      const fade = Math.min(5, buffer.duration / 4);
      this.play(buffer, 1, 0, 0, buffer.duration, fade, bed.layer.gain);
      // The frog source is a night recording. Use a quiet occasional wet-edge
      // phrase, not a continuous nocturnal chorus over this daytime scene.
      bed.next = name === 'frogs' ? now + buffer.duration + 15 + Math.random()*20 : now + Math.max(.5, buffer.duration - fade);
    }
  }

  private birds(now: number) {
    this.birdVoices = this.birdVoices.filter(voice => voice.until > now);
    for (const voice of this.birdVoices) {
      const travel = voice.flight ? (now - voice.start) * 1.6 : 0;
      voice.pan.pan.setTargetAtTime(soundPan(this.position, {x:voice.source.x+travel,z:voice.source.z+travel*.35}),now,.4);
    }
    for (const bird of BIRDS) {
      if (now < (this.nextCalls.get(bird.name) ?? Infinity) || this.birdVoices.length >= 2) continue;
      const buffer = this.buffers.get(bird.name);
      if (!buffer) { this.nextCalls.set(bird.name, now + 2); continue; }
      const angle = this.calls * 2.399, distance = 10 + (this.calls % 3) * 5;
      const source = { x:this.position.x+Math.cos(angle)*distance, z:this.position.z+Math.sin(angle)*distance };
      const offset = Math.min(bird.offset, Math.max(0,buffer.duration-bird.length));
      const voice = this.play(buffer,bird.gain,soundPan(this.position,source),offset,bird.length,.8);
      if (voice) {
        this.birdVoices.push({until:now+voice.duration,source,pan:voice.panner,start:now,flight:bird.flight});
        this.calls++; this.canvas.dataset.audioLastBird=bird.name;
      }
      this.nextCalls.set(bird.name, now + bird.gap + Math.random() * 18);
    }
  }

  private effect(key: string, length: number, synth: (t: number, noise: number) => number) {
    const cached = this.effects.get(key);
    if (cached) return cached;
    const context = this.context!;
    const buffer = context.createBuffer(1, Math.max(1, Math.floor(context.sampleRate * length)), context.sampleRate);
    const data = buffer.getChannelData(0);
    let seed = 2166136261;
    for (const char of key) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619);
    for (let i = 0; i < data.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
      const t = i / context.sampleRate;
      const edge = Math.min(1, t / .003, (length - t) / .015);
      data[i] = clamp(synth(t, (seed >>> 0) / 2147483648 - 1) * Math.max(0, edge), -.9, .9);
    }
    this.effects.set(key, buffer);
    return buffer;
  }

  private footstep(surface: string) {
    const variant = this.steps % 3, length = surface === 'leaves' ? .28 : .19;
    const buffer = this.effect(`step:${surface}:${variant}`, length, (t, noise) => {
      const attack = Math.sin(t * Math.PI * 2 * ((surface === 'rock' ? 132 : 78) + variant * 9)) * Math.exp(-t * 40) * .32;
      const heel = noise * Math.exp(-t * (surface === 'leaves' ? 17 : 34));
      const toe = t > .045 ? noise * Math.exp(-(t - .045) * 33) * .3 : 0;
      return attack + (heel + toe) * (surface === 'leaves' ? .57 : surface === 'track' ? .3 : .15);
    });
    this.stepLeft = !this.stepLeft; this.steps++;
    this.play(buffer, .2, this.stepLeft ? -.12 : .12, 0, length, .008);
  }

  /** Original, quiet foley. Never creates or resumes an audio context. */
  playDiscovery(kind: DiscoverySound) {
    const context = this.context;
    if (!context || this.disposed || !this.enabled || document.hidden || context.state !== 'running') return;
    if (context.currentTime - this.lastDiscovery < .18) return;
    this.lastDiscovery = context.currentTime;
    const length = { cast: .9, catch: 1.15, meter: .7, reel: .65 }[kind];
    const buffer = this.effect(`discovery:${kind}`, length, (t, noise) => {
      if (kind === 'cast') {
        const swish = Math.sin(Math.PI * clamp(t / .5, 0, 1)) ** 2 * noise * .23;
        const splash = t > .51 ? noise * Math.exp(-(t - .51) * 17) * .52 : 0;
        return swish + splash;
      }
      if (kind === 'catch') {
        return [0, .19, .48, .76].reduce((sum, onset, i) => sum + (t >= onset ? noise * Math.exp(-(t - onset) * 21) * (.53 - i * .09) : 0), 0);
      }
      if (kind === 'reel') {
        const cycle = (t * 23) % 1;
        return noise * Math.exp(-cycle * 18) * .31 * Math.sin(Math.PI * t / length);
      }
      // Small, uneven metal contacts from a lifted current meter, not a fanfare.
      return [0, .13, .31].reduce((sum, onset, i) => {
        const dt = t - onset;
        return sum + (dt >= 0 ? Math.exp(-dt * 24) * (noise * .1 + Math.sin(dt * 2 * Math.PI * (1370 + i * 91)) * .16 + Math.sin(dt * 2 * Math.PI * 2213) * .09) : 0);
      }, 0);
    });
    this.play(buffer, kind === 'meter' ? .27 : .32, 0, 0, length, .004);
    this.canvas.dataset.audioDiscovery = kind;
  }

  update(position: Point, moving: boolean, time: number) {
    this.position = { x: position.x, z: position.z };
    const context = this.context;
    if (!context || context.state !== 'running' || !this.enabled || document.hidden) { this.previous = this.position; return; }
    if (!this.started) {
      this.water = this.layer('bandpass', 780, 0, 513);
      this.bankWater = this.layer('lowpass', 1600, 0, 913);
      this.wind = this.layer('lowpass', 450, .028, 721);
      this.insects = this.layer('bandpass', 5100, .012, 331);
      this.started = true;
      for (const bird of BIRDS) this.nextCalls.set(bird.name,context.currentTime+bird.first);
    }
    const now = context.currentTime, local = soundAt(position);
    this.water!.gain.gain.setTargetAtTime(local.controlWater, now, .4);
    this.water!.pan.pan.setTargetAtTime(soundPan(position, { x: centre(12), z: 12 }), now, .25);
    this.bankWater!.gain.gain.setTargetAtTime(local.bankWater, now, .4);
    this.bankWater!.pan.pan.setTargetAtTime(soundPan(position, { x: centre(position.z), z: position.z }), now, .4);
    this.wind!.gain.gain.setTargetAtTime(.024 + .013 * (1 + Math.sin(time * .19)) / 2, now, .8);
    const insectSwell = .56 + .2 * Math.sin(time * .43) + .13 * Math.sin(time * 1.17 + 1.4);
    this.insects!.gain.gain.setTargetAtTime(this.buffers.has('insects') ? 0 : (local.surface === 'leaves' ? .014 : .006) * insectSwell, now, .35);
    const riverPan=soundPan(position,{x:centre(position.z),z:position.z});
    this.ambience('bush',local.bush*1.25,0,now);
    this.ambience('frogs',.018+local.bankWater*1.1,riverPan,now);
    this.ambience('insects',(local.surface==='leaves'?.080:.045)*insectSwell,-riverPan*.4,now);
    this.birds(now);
    if (moving && this.previous) {
      this.stepDistance += Math.min(.3, Math.hypot(position.x - this.previous.x, position.z - this.previous.z));
      if (this.stepDistance > 1.3) { this.stepDistance %= 1.3; this.footstep(local.surface); }
    } else this.stepDistance = 1.1;
    this.previous = this.position;
    this.canvas.dataset.audioState = 'running';
    this.canvas.dataset.audioSurface = local.surface;
    this.canvas.dataset.audioWater = local.water.toFixed(3);
    this.canvas.dataset.audioCalls = String(this.calls);
    this.canvas.dataset.audioBirdVoices = String(this.birdVoices.length);
    this.canvas.dataset.audioBeds = [...this.beds.keys()].join(',');
    this.canvas.dataset.audioSteps = String(this.steps);
  }

  reset() { this.stepDistance = 0; this.previous = undefined; this.lastDiscovery = -Infinity; }
  dispose() {
    if (this.disposed) return;
    this.disposed = true; this.abort.abort();
    for (const source of this.sources) { try { source.stop(); } catch {} source.disconnect(); }
    this.sources.clear(); this.buffers.clear(); this.effects.clear(); this.master?.disconnect(); this.compressor?.disconnect();
    for(const bed of this.beds.values()){bed.layer.gain.disconnect();bed.layer.pan.disconnect();}this.beds.clear();this.birdVoices=[];
    void this.context?.close().catch(() => {});
  }
}

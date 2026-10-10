import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUDIO_CLIPS, BushSoundscape, soundAt, soundPan } from '../src/soundscape';
import { centre, halfWidth } from '../src/site';

class Parameter {
  value = 0;
  setValueAtTime = vi.fn((value: number) => { this.value = value; });
  setTargetAtTime = vi.fn((value: number) => { this.value = value; });
  linearRampToValueAtTime = vi.fn((value: number) => { this.value = value; });
}
class Node {
  gain = new Parameter(); pan = new Parameter(); frequency = new Parameter(); Q = new Parameter();
  threshold = new Parameter(); knee = new Parameter(); ratio = new Parameter();
  attack = new Parameter(); release = new Parameter();
  connect(node: Node) { return node; }
  disconnect = vi.fn();
}
class Buffer {
  numberOfChannels = 1;
  private data: Float32Array;
  constructor(public duration: number, public name = 'generated', samples = 32) { this.data = new Float32Array(samples).fill(.1); }
  getChannelData() { return this.data; }
}
class Source extends Node {
  buffer?: Buffer; loop = false; onended?: () => void;
  start = vi.fn();
  stop = vi.fn(() => this.onended?.());
}
class Context {
  state = 'suspended'; currentTime = 0; sampleRate = 8000;
  destination = new Node(); sources: Source[] = [];
  resume = vi.fn(async () => { this.state = 'running'; });
  suspend = vi.fn(async () => { this.state = 'suspended'; });
  close = vi.fn(async () => { this.state = 'closed'; });
  createGain() { return new Node(); }
  createDynamicsCompressor() { return new Node(); }
  createBiquadFilter() { return new Node(); }
  createStereoPanner() { return new Node(); }
  createBuffer(_channels: number, length: number, rate: number) { return new Buffer(length / rate, 'generated', length); }
  createBufferSource() { const source = new Source(); this.sources.push(source); return source; }
  async decodeAudioData(data: ArrayBuffer) {
    const name = AUDIO_CLIPS[new Uint8Array(data)[0]];
    return new Buffer(name === 'bush' || name === 'insects' ? 30 : name === 'frogs' ? 10 : 20, name);
  }
}
let context: Context;
let documentStub: EventTarget & { hidden: boolean };
let windowStub: EventTarget & { AudioContext: new () => Context };
let sounds: BushSoundscape[] = [];
const canvas = () => ({ dataset: {} as Record<string, string> });
const loaded = (sound: BushSoundscape) => (sound as unknown as { loading: Promise<void> }).loading;

beforeEach(() => {
  documentStub = Object.assign(new EventTarget(), { hidden: false });
  windowStub = Object.assign(new EventTarget(), { AudioContext: class extends Context {
    constructor() { super(); context = this; }
  } });
  vi.stubGlobal('document', documentStub); vi.stubGlobal('window', windowStub);
  vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
    ok: true, status: 200,
    arrayBuffer: async () => new Uint8Array([AUDIO_CLIPS.findIndex(name => url.includes(name + '.mp3'))]).buffer,
  })));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { sounds.forEach(sound => sound.dispose()); sounds = []; vi.unstubAllGlobals(); vi.restoreAllMocks(); });
function fixture() {
  const surface = canvas(), sound = new BushSoundscape(surface as unknown as HTMLCanvasElement);
  sounds.push(sound); return { sound, surface };
}

describe('audio lifecycle', () => {
  it('keeps quiet bank water close upstream while the distant control fades', () => {
    const nearControl = soundAt({ x: centre(12), z: 12 });
    const upstreamBank = { x: centre(-58) - halfWidth(-58) - 1, z: -58 };
    const upstream = soundAt(upstreamBank);
    const inland = soundAt({ x: upstreamBank.x - 40, z: -58 });
    expect(nearControl.controlWater).toBeGreaterThan(upstream.controlWater * 20);
    expect(upstream.bankWater).toBeGreaterThan(inland.bankWater * 5);
    expect(soundPan(upstreamBank, { x: centre(-58), z: -58 })).toBeGreaterThan(0);
    expect(soundPan({ x: centre(-58) + halfWidth(-58) + 1, z: -58 }, { x: centre(-58), z: -58 })).toBeLessThan(0);
  });

  it('only plays discovery foley after a gesture, respects mute/background, and reuses bounded buffers', async () => {
    const { sound, surface } = fixture();
    sound.playDiscovery('meter'); expect(fetch).not.toHaveBeenCalled();
    sound.unlock(); await loaded(sound);
    for (const [index, kind] of (['cast', 'catch', 'meter', 'reel'] as const).entries()) {
      context.currentTime = index + 1; sound.playDiscovery(kind);
      const data = context.sources.at(-1)!.buffer!.getChannelData();
      expect(data.every(value => Number.isFinite(value) && Math.abs(value) <= .901)).toBe(true);
      expect(data.some(value => Math.abs(value) > .01)).toBe(true);
    }
    const meter = context.sources[2].buffer;
    context.currentTime = 6; sound.playDiscovery('meter');
    expect(context.sources.at(-1)!.buffer).toBe(meter);
    const count = context.sources.length;
    sound.playDiscovery('meter'); expect(context.sources).toHaveLength(count);
    sound.setEnabled(false); context.currentTime = 7; sound.playDiscovery('cast');
    expect(context.sources).toHaveLength(count);
    sound.setEnabled(true); await Promise.resolve();
    documentStub.hidden = true; sound.playDiscovery('cast'); expect(context.sources).toHaveLength(count);
    documentStub.hidden = false; sound.dispose(); sound.playDiscovery('meter'); expect(context.sources).toHaveLength(count);
    expect(surface.dataset.audioDiscovery).toBe('meter');
  });

  it('cycles three cached footfalls instead of allocating a buffer for every step', async () => {
    const { sound } = fixture(); sound.unlock(); await loaded(sound);
    const takeStep = (sound as unknown as { footstep(surface: string): void }).footstep.bind(sound);
    for (let i = 0; i < 7; i++) takeStep('track');
    expect(new Set(context.sources.map(source => source.buffer)).size).toBe(3);
    expect(context.sources[0].buffer).toBe(context.sources[3].buffer);
    expect(context.sources[0].buffer!.getChannelData()).not.toEqual(context.sources[1].buffer!.getChannelData());
  });

  it('keeps audio optional when the browser cannot create an output context', () => {
    windowStub.AudioContext = class extends Context { constructor() { super(); throw new Error('Audio output unavailable'); } };
    const { sound, surface } = fixture();
    expect(() => sound.unlock()).not.toThrow();
    expect(surface.dataset.audioState).toBe('unavailable');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('continues the bird sequence when one recording fails', async () => {
    const fetchAsset = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation((input, init) => String(input).includes('kookaburra.mp3')
      ? Promise.resolve({ ok: false, status: 404 } as Response) : fetchAsset(input, init));
    const { sound, surface } = fixture(); sound.unlock(); await loaded(sound);
    sound.update({ x: -10, z: 10 }, false, 0);
    context.currentTime = 5; sound.update({ x: -10, z: 10 }, false, 5);
    context.currentTime = 10; sound.update({ x: -10, z: 10 }, false, 10);
    expect(surface.dataset.audioErrors).toBe('1');
    expect(context.sources.filter(source => ['magpie', 'cockatoo'].includes(source.buffer?.name ?? '')).map(source => source.buffer!.name)).toEqual(['cockatoo', 'magpie']);
    expect(surface.dataset.audioCalls).toBe('2');
  });

  it('loads real habitat recordings and schedules all six birds with no more than two foreground voices',async()=>{
    vi.spyOn(Math,'random').mockReturnValue(.5);
    const {sound,surface}=fixture();sound.unlock();await loaded(sound);
    expect(surface.dataset.audioClips).toBe('9');
    for(let second=0;second<=120;second++){
      context.currentTime=second;sound.update({x:-10,z:10},false,second);
      expect(Number(surface.dataset.audioBirdVoices)).toBeLessThanOrEqual(2);
    }
    const voices=context.sources.filter(source=>['galah','lorikeet','cockatoo','magpie','kookaburra','currawong'].includes(source.buffer?.name??''));
    expect(new Set(voices.map(source=>source.buffer!.name))).toEqual(new Set(['galah','lorikeet','cockatoo','magpie','kookaburra','currawong']));
    expect(voices.length).toBeGreaterThanOrEqual(10);
    expect(voices.every(source=>!source.loop)).toBe(true);
    expect(surface.dataset.audioBeds).toBe('bush,frogs,insects');
  });

  it('spaces frog phrases apart, crossfades natural beds and quietens them away from habitat',async()=>{
    vi.spyOn(Math,'random').mockReturnValue(.5);
    const {sound}=fixture();sound.unlock();await loaded(sound);
    const bank={x:centre(-58)-halfWidth(-58)-1,z:-58};
    sound.update(bank,false,0);
    const internals=sound as unknown as { beds:Map<string,{layer:{gain:Node;pan:Node};next:number}>; insects:{gain:Node} };
    const frog=internals.beds.get('frogs')!,insects=internals.beds.get('insects')!,wetGain=frog.layer.gain.gain.value;
    expect(frog.next).toBe(35);
    expect(internals.insects.gain.gain.value).toBe(0);
    context.currentTime=26;sound.update(bank,false,26);
    expect(context.sources.filter(source=>source.buffer?.name==='frogs')).toHaveLength(1);
    expect(context.sources.filter(source=>source.buffer?.name==='bush')).toHaveLength(2);
    sound.update({x:bank.x-40,z:bank.z},false,26);
    expect(frog.layer.gain.gain.value).toBeLessThan(wetGain*.5);
    expect(insects.layer.gain.gain.value).toBeGreaterThan(0);
    context.currentTime=35;sound.update(bank,false,35);
    expect(context.sources.filter(source=>source.buffer?.name==='frogs')).toHaveLength(2);
  });

  it('resumes on visibility or a later tablet gesture, but never overrides mute', async () => {
    const { sound } = fixture(); sound.unlock(); await loaded(sound);
    documentStub.hidden = true; documentStub.dispatchEvent(new Event('visibilitychange'));
    expect(context.state).toBe('suspended');
    documentStub.hidden = false; documentStub.dispatchEvent(new Event('visibilitychange'));
    await Promise.resolve(); expect(context.state).toBe('running');
    context.state = 'interrupted'; windowStub.dispatchEvent(new Event('pointerdown'));
    await Promise.resolve(); expect(context.state).toBe('running');
    sound.setEnabled(false);
    const resumes = context.resume.mock.calls.length;
    windowStub.dispatchEvent(new Event('pointerdown')); windowStub.dispatchEvent(new Event('focus'));
    expect(context.resume).toHaveBeenCalledTimes(resumes);
    expect(context.state).toBe('suspended');
  });

  it('never produces steps while stationary and disposes sources/listeners only once', async () => {
    const { sound, surface } = fixture(); sound.unlock(); await loaded(sound);
    for (let i = 0; i < 5; i++) sound.update({ x: -10, z: 10 }, false, i);
    expect(surface.dataset.audioSteps).toBe('0');
    for (let i = 1; i < 6; i++) sound.update({ x: -10 + i * .2, z: 10 }, true, i);
    expect(Number(surface.dataset.audioSteps)).toBeGreaterThan(0);
    const resumes = context.resume.mock.calls.length;
    sound.dispose(); sound.dispose(); windowStub.dispatchEvent(new Event('focus'));
    expect(context.close).toHaveBeenCalledTimes(1);
    expect(context.sources.every(source => source.stop.mock.calls.length === 1)).toBe(true);
    expect(context.resume).toHaveBeenCalledTimes(resumes);
  });
});

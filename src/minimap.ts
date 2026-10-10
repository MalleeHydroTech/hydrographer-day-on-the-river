import { centre, halfWidth, terrainHeight, trackDistance } from './site';
import './minimap.css';

export interface MinimapState {
  x: number;
  z: number;
  /** World rotation: zero faces positive Z. */
  heading: number;
  discovery: Uint8Array;
  size: number;
  halfExtent: number;
  revision: number;
  inspecting: boolean;
}

/** North is negative Z, matching the north-up terrain image. */
export function mapPoint(x: number, z: number, halfExtent: number, pixels: number) {
  const scale = pixels / (2 * halfExtent);
  return { x: (x + halfExtent) * scale, y: (z + halfExtent) * scale };
}

export function mapHeading(heading: number) { return Math.PI - heading; }

/** Unexplored pixels contain no terrain information, including hidden finds. */
export function shadeExploredTerrain(base: Uint8ClampedArray, discovery: Uint8Array, output: Uint8ClampedArray) {
  for (let i = 0; i < discovery.length; i++) {
    const amount = discovery[i] / 255;
    const offset = i * 4;
    output[offset] = 25 + (base[offset] - 25) * amount;
    output[offset + 1] = 39 + (base[offset + 1] - 39) * amount;
    output[offset + 2] = 35 + (base[offset + 2] - 35) * amount;
    output[offset + 3] = 255;
  }
}

/** A quiet orientation aid. No objectives, route, task labels or hidden finds. */
export class FieldMinimap {
  readonly element = document.createElement('div');
  private canvas = document.createElement('canvas');
  private terrain = document.createElement('canvas');
  private context: CanvasRenderingContext2D | null;
  private terrainContext: CanvasRenderingContext2D | null;
  private base: ImageData | null = null;
  private explored: ImageData | null = null;
  private revision = -1;
  private halfExtent = 0;
  private lastDraw = -Infinity;
  private visible = false;
  private readonly pixels = 384;

  constructor() {
    this.element.className = 'minimap';
    this.element.hidden = true;
    this.element.setAttribute('role', 'img');
    this.element.setAttribute('aria-label', 'North-up map of explored ground. The arrow marks your location and direction.');
    this.canvas.width = this.canvas.height = this.pixels;
    this.canvas.setAttribute('aria-hidden', 'true');
    this.element.append(this.canvas);
    this.context = this.canvas.getContext('2d');
    this.terrainContext = this.terrain.getContext('2d');
    // The map is not a movement target. A tap must not walk behind it.
    this.element.addEventListener('pointerdown', event => event.stopPropagation());
    this.element.addEventListener('click', event => event.stopPropagation());
  }

  setVisible(visible: boolean) {
    this.visible = visible;
    this.element.hidden = !visible;
    if (visible) this.lastDraw = -Infinity;
  }

  update(state: MinimapState, now = performance.now()) {
    this.element.hidden = !this.visible || state.inspecting;
    const ctx = this.context, terrainCtx = this.terrainContext;
    if (this.element.hidden || document.hidden || !ctx || !terrainCtx || now - this.lastDraw < 125) return;
    this.lastDraw = now;
    if (!this.base || this.base.width !== state.size || this.halfExtent !== state.halfExtent) this.makeTerrain(state);
    if (!this.base || !this.explored) return;
    if (state.revision !== this.revision) {
      shadeExploredTerrain(this.base.data, state.discovery, this.explored.data);
      terrainCtx.putImageData(this.explored, 0, 0);
      this.revision = state.revision;
    }
    ctx.clearRect(0, 0, this.pixels, this.pixels);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.terrain, 0, 0, this.pixels, this.pixels);
    const point = mapPoint(state.x, state.z, state.halfExtent, this.pixels);
    ctx.save();
    ctx.translate(Math.max(12, Math.min(this.pixels - 12, point.x)), Math.max(12, Math.min(this.pixels - 12, point.y)));
    ctx.rotate(mapHeading(state.heading));
    ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(8, 8); ctx.lineTo(0, 4); ctx.lineTo(-8, 8); ctx.closePath();
    ctx.lineJoin = 'round'; ctx.lineWidth = 4; ctx.strokeStyle = '#17372f'; ctx.stroke();
    ctx.fillStyle = '#fff4c5'; ctx.fill(); ctx.restore();
    ctx.fillStyle = '#edf0dc'; ctx.font = '600 21px system-ui'; ctx.textAlign = 'center'; ctx.fillText('N', this.pixels / 2, 29);
    const scaleWidth = 20 * this.pixels / (state.halfExtent * 2);
    ctx.lineWidth = 2; ctx.strokeStyle = '#d0d8c5';
    ctx.beginPath(); ctx.moveTo(20, this.pixels - 26); ctx.lineTo(20, this.pixels - 20); ctx.lineTo(20 + scaleWidth, this.pixels - 20); ctx.lineTo(20 + scaleWidth, this.pixels - 26); ctx.stroke();
    ctx.font = '17px system-ui'; ctx.textAlign = 'left'; ctx.fillText('20 m', 20, this.pixels - 34);
  }

  private makeTerrain(state: MinimapState) {
    const ctx = this.terrainContext!;
    this.terrain.width = this.terrain.height = state.size;
    this.base = ctx.createImageData(state.size, state.size);
    this.explored = ctx.createImageData(state.size, state.size);
    this.halfExtent = state.halfExtent;
    this.revision = -1;
    const data = this.base.data, step = 2 * state.halfExtent / state.size;
    for (let row = 0; row < state.size; row++) for (let col = 0; col < state.size; col++) {
      const x = col * step - state.halfExtent, z = row * step - state.halfExtent;
      const bankDistance = Math.abs(x - centre(z)) - halfWidth(z);
      const y = terrainHeight(x, z);
      const relief = Math.max(-10, Math.min(10, (terrainHeight(x - step, z - step) - y) * 20));
      const colour = bankDistance < 0 ? [83, 134, 129] : bankDistance < 2 ? [162, 154, 111] : trackDistance(x, z) < 1.2 ? [159, 145, 106] : [102, 123, 84];
      const i = (row * state.size + col) * 4;
      data[i] = colour[0] + relief; data[i + 1] = colour[1] + relief; data[i + 2] = colour[2] + relief; data[i + 3] = 255;
    }
  }
}

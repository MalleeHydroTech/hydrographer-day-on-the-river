import type { VisitState } from './domain/types';
import { currentGaugeReadingMm } from './domain/state';
import { rowForReading, PLATE } from './gauge';
import { drawLoggerDisplay, drawWL3100Display } from './logger-display';

/** Active LCD bounds in cabinet.jpg. Update alongside a replacement photograph. */
export const CABINET_PHOTO_LCD = { x: 897, y: 174, width: 48, height: 23 } as const;
export const CABINET_PHOTO_WL3100_LCD = { x: 624, y: 442, width: 77, height: 22 } as const;

// These authored views depict the fictional site. Numeric surfaces are rendered
// from the visit snapshot; image generation never invents a measurement scale.
const images = new Map<string, Promise<HTMLImageElement>>();
function loadImage(path: string): Promise<HTMLImageElement> {
  const url = `${import.meta.env.BASE_URL}${path}`;
  let promise = images.get(url);
  if (!promise) {
    promise = new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => { images.delete(url); reject(new Error(`Photo unavailable: ${path}`)); };
      image.src = url;
    });
    images.set(url, promise);
  }
  return promise;
}

export function photoAsset(id: string, state: VisitState): string | null {
  if (id === 'benchmark') return 'benchmark-cover';
  if (id.startsWith('gauge-')) return 'gauge-backdrop';
  if (id.startsWith('cabinet-')) return 'cabinet';
  if (id === 'control-after') return state.control.condition === 'cleared' ? 'control-after' : 'control-before';
  if (['surroundings', 'shelter', 'benchmark', 'benchmark-2', 'shallow-section', 'deep-section', 'control-before'].includes(id)) return id;
  return null;
}

/** Contact row is fixed in the backdrop; plate position follows its true reading.
 * 159 image pixels represent the 130 mm enamel width. The supplied photograph
 * is scaled uniformly, retaining the calibrated pitch and all original marks.
 */
export function photoPlateGeometry(readingMm: number) {
  const width = 159, sourceWidth = 520, scale = width / sourceWidth;
  return { x: 689, y: 608 - rowForReading(readingMm) * scale, width,
    height: 4000 * scale, waterY: 608, pixelsPerMm: PLATE.pixelsPerMm * scale };
}

export async function capturePhoto(id: string, state: VisitState, _fallback: () => string): Promise<string> {
  const asset = photoAsset(id, state);
  if (!asset) {
    throw new Error('Unknown photograph view.');
  }
  try {
    const backdrop = await loadImage(`photos/${asset}.jpg`);
    const canvas = document.createElement('canvas');
    canvas.width = backdrop.naturalWidth; canvas.height = backdrop.naturalHeight;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Photo canvas is unavailable.');
    context.drawImage(backdrop, 0, 0);
    if (id.startsWith('gauge-')) {
      const plate = await loadImage('textures/staff-gauge.png');
      const geometry = photoPlateGeometry(currentGaugeReadingMm(state));
      context.save();
      context.shadowColor = 'rgba(30, 25, 16, .28)'; context.shadowBlur = 3; context.shadowOffsetX = 2;
      context.drawImage(plate, geometry.x, geometry.y, geometry.width, geometry.height);
      context.restore();
      // The water contact has no offset, broad white stripe or invented ticks.
      context.save();
      context.beginPath(); context.rect(geometry.x, geometry.waterY, geometry.width, canvas.height - geometry.waterY); context.clip();
      context.fillStyle = 'rgba(66, 91, 64, .28)'; context.fillRect(geometry.x, geometry.waterY, geometry.width, canvas.height);
      context.globalAlpha = .12; context.drawImage(backdrop, 0, 0);
      context.restore();
      context.strokeStyle = 'rgba(42, 68, 59, .6)'; context.lineWidth = .6;
      context.beginPath(); context.moveTo(geometry.x, geometry.waterY); context.lineTo(geometry.x + geometry.width, geometry.waterY); context.stroke();
    } else if (id.startsWith('cabinet-')) {
      drawLoggerDisplay(context, state, CABINET_PHOTO_LCD);
      drawWL3100Display(context, state, CABINET_PHOTO_WL3100_LCD);
    }
    return canvas.toDataURL('image/jpeg', .92);
  } catch (error) {
    // A wide world screenshot cannot stand in for required measurement evidence.
    // The caller retains the evidence only after this capture succeeds.
    throw new Error('The photograph could not be prepared. Try again.', { cause: error });
  }
}

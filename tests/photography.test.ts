import { afterEach, describe, expect, it, vi } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { createInitialVisitState } from '../src/domain/state';
import { CABINET_PHOTO_LCD, CABINET_PHOTO_WL3100_LCD, capturePhoto, photoAsset, photoPlateGeometry } from '../src/photography';
import { applyVisitAction } from '../src/visit';
import { SITE, type SiteId } from '../src/site';
import { loggerDisplayStrings, LOGGER_DISPLAY_SIZE, WL3100_DISPLAY_SIZE } from '../src/logger-display';

afterEach(() => vi.unstubAllGlobals());

function jpegDimensions(bytes: Buffer) {
  expect(bytes.subarray(0, 2).toString('hex')).toBe('ffd8');
  let offset = 2;
  while (offset + 8 < bytes.length) {
    expect(bytes[offset++]).toBe(0xff);
    let marker = bytes[offset++];
    while (marker === 0xff) marker = bytes[offset++];
    if (marker === 0xd9 || marker === 0xda) break;
    const segmentLength = bytes.readUInt16BE(offset);
    if ([0xc0, 0xc1, 0xc2, 0xc3].includes(marker)) {
      return { width: bytes.readUInt16BE(offset + 5), height: bytes.readUInt16BE(offset + 3) };
    }
    offset += segmentLength;
  }
  throw new Error('JPEG has no supported frame header');
}

describe('authored site photographs', () => {
  const state = createInitialVisitState();
  it('does not depict a cleared control when the player only reports it', () => {
    expect(photoAsset('control-after', { ...state, control: { ...state.control, condition: 'reported' } })).toBe('control-before');
    expect(photoAsset('control-after', { ...state, control: { ...state.control, condition: 'cleared' } })).toBe('control-after');
  });
  it('bundles each required photograph as a real JPEG, independent of generated-image cache paths', () => {
    for (const id of ['surroundings', 'shelter', 'benchmark', 'benchmark-2', 'gauge-range', 'gauge-corrected', 'gauge-post-control', 'cabinet-RV-101', 'cabinet-RV-204', 'shallow-section', 'deep-section', 'control-before', 'control-after']) {
      const name = photoAsset(id, { ...state, control: { ...state.control, condition: 'cleared' } });
      const path = new URL(`../public/photos/${name}.jpg`, import.meta.url);
      expect(existsSync(path)).toBe(true);
      expect(readFileSync(path).subarray(0, 2).toString('hex')).toBe('ffd8');
    }
  });
  it.each([464, 456, 406])('places the photographed .500 edge above the %i mm water contact', reading => {
    const layout = photoPlateGeometry(reading);
    // Row2011 is the independently measured .500 leading edge in the supplied PNG.
    const printed500Y = layout.y + 2011 * layout.width / 520;
    expect((layout.waterY - printed500Y) / layout.pixelsPerMm).toBeCloseTo(500 - reading, 0);
  });

  it.each(['gauge-range', 'cabinet-RV-101', 'control-before', 'benchmark', 'benchmark-2'])('rejects a failed %s asset instead of retaining unrelated evidence', async id => {
    vi.stubGlobal('Image', class FailedImage {
      onerror: (() => void) | null = null;
      set src(_value: string) { queueMicrotask(() => this.onerror?.()); }
    });
    const fallback = vi.fn(() => 'data:image/jpeg;base64,wide-world-view');
    await expect(capturePhoto(id, state, fallback)).rejects.toThrow('could not be prepared');
    expect(fallback).not.toHaveBeenCalled();
  });

});

describe('cabinet photograph LCD composition', () => {
  it('keeps the replacement JPEG at the native dimensions used for both live display overlays', () => {
    const bytes = readFileSync(new URL('../public/photos/cabinet.jpg', import.meta.url));
    const { width, height } = jpegDimensions(bytes);
    expect({ width, height }).toEqual({ width: 1536, height: 1024 });
    for (const rect of [CABINET_PHOTO_LCD, CABINET_PHOTO_WL3100_LCD]) {
      expect(rect.x).toBeGreaterThanOrEqual(0);
      expect(rect.y).toBeGreaterThanOrEqual(0);
      expect(rect.x + rect.width).toBeLessThanOrEqual(width);
      expect(rect.y + rect.height).toBeLessThanOrEqual(height);
    }
  });
  it('captures the shared live readings before and after exchange and control clearance', async () => {
    // Exercise the actual photograph compositor and LCD drawing helper. These
    // are drawing-command assertions, not claims about browser pixel legibility.
    vi.resetModules();
    const photograph = await import('../src/photography');
    const draw = {
      drawImage: vi.fn(), save: vi.fn(), restore: vi.fn(), translate: vi.fn(), scale: vi.fn(),
      fillText: vi.fn(), fillRect: vi.fn(), fillStyle: '', font: '', globalAlpha: 1,
      shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0, shadowColor: '', textAlign: '', textBaseline: '',
    };
    const canvas = { width: 0, height: 0, getContext: vi.fn(() => draw), toDataURL: vi.fn(() => 'encoded-test-image') };
    vi.stubGlobal('Image', class LoadedImage {
      naturalWidth = 1536; naturalHeight = 1024; onload: (() => void) | null = null;
      set src(_value: string) { queueMicrotask(() => this.onload?.()); }
    });
    vi.stubGlobal('document', { createElement: vi.fn(() => canvas) });
    let state = createInitialVisitState({ now: new Date('2026-09-23T01:00:00Z'), runId: 'cabinet-photo-test' });
    const take = (type: string, site: SiteId) => {
      state = applyVisitAction(state, { type, site, x: SITE[site].x, z: SITE[site].z });
    };
    const fallback = vi.fn(() => 'wide-world-view');
    async function capture(expected: { rawLevel: string; waterLevel: string; battery: string }) {
      draw.fillText.mockClear(); draw.drawImage.mockClear();draw.translate.mockClear();draw.scale.mockClear();
      const before = JSON.stringify(state);
      expect(await photograph.capturePhoto(`cabinet-${state.instrument.installedId}`, state, fallback)).toBe('encoded-test-image');
      expect(loggerDisplayStrings(state)).toEqual(expected);
      expect(draw.fillText.mock.calls.map(call => call[0])).toEqual([
        'BATTERY', expected.battery, 'RAW LEVEL', expected.rawLevel, 'WATER LEVEL', expected.waterLevel,
        'WL3100', `Level ${expected.rawLevel}`,
      ]);
      const rect = photograph.CABINET_PHOTO_LCD;
      expect(draw.translate).toHaveBeenNthCalledWith(1,rect.x, rect.y);
      expect(draw.scale).toHaveBeenNthCalledWith(1,rect.width / LOGGER_DISPLAY_SIZE.width, rect.height / LOGGER_DISPLAY_SIZE.height);
      const pressureRect=photograph.CABINET_PHOTO_WL3100_LCD;
      expect(draw.translate).toHaveBeenNthCalledWith(2,pressureRect.x,pressureRect.y);
      expect(draw.scale).toHaveBeenNthCalledWith(2,pressureRect.width/WL3100_DISPLAY_SIZE.width,pressureRect.height/WL3100_DISPLAY_SIZE.height);
      expect(draw.drawImage).toHaveBeenCalledOnce();
      expect(draw.drawImage.mock.invocationCallOrder[0]).toBeLessThan(draw.fillText.mock.invocationCallOrder[0]);
      expect(canvas.width).toBe(1536); expect(canvas.height).toBe(1024);
      expect(canvas.toDataURL).toHaveBeenLastCalledWith('image/jpeg', .92);
      expect(JSON.stringify(state)).toBe(before); expect(fallback).not.toHaveBeenCalled();
    }
    const arrival = { rawLevel: '0.706 m', waterLevel: '0.456 m', battery: '13.2 V' };
    await capture(arrival);
    take('inspect', 'shelter'); take('inspect-instrument', 'shelter');
    take('inspect', 'vehicle'); take('select-spare', 'vehicle'); take('exchange-instrument', 'shelter');
    expect(state.instrument.installedId).toBe('RV-204'); await capture(arrival);
    take('inspect', 'control'); take('clear-control', 'control'); take('settle-control', 'control');
    await capture({ rawLevel: '0.656 m', waterLevel: '0.406 m', battery: '13.2 V' });
    expect(state.photos).toHaveLength(0); expect(state.fieldObservations).toHaveLength(0);
  });
});

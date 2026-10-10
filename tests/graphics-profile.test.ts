import { describe, expect, it } from 'vitest';
import { chooseGraphicsProfile, graphicsSettings } from '../src/graphics-profile';

describe('phone graphics profile', () => {
  it('uses physical screen size even if the phone requests a desktop-width page', () => {
    expect(chooseGraphicsProfile('', { touch: true, width: 448, height: 998 })).toBe('compatible');
    expect(chooseGraphicsProfile('', { touch: true, width: 998, height: 448 })).toBe('compatible');
  });
  it('preserves normal desktop and tablet settings', () => {
    expect(chooseGraphicsProfile('', { touch: false, width: 1920, height: 1080 })).toBe('standard');
    expect(chooseGraphicsProfile('', { touch: true, width: 768, height: 1024 })).toBe('standard');
    expect(graphicsSettings('standard', 3)).toEqual({ antialias: true, preserveDrawingBuffer: true, pixelRatio: 1.65, shadowMapSize: 2048, environment: true, shadows:true });
  });
  it('allows controlled same-device comparisons without changing browser flags', () => {
    expect(chooseGraphicsProfile('?graphics=standard', { touch: true, width: 448, height: 998 })).toBe('standard');
    expect(chooseGraphicsProfile('?graphics=compatible', { touch: false, width: 1920, height: 1080 })).toBe('compatible');
    expect(graphicsSettings('compatible', 3)).toEqual({ antialias: false, preserveDrawingBuffer: false, pixelRatio: 1, shadowMapSize: 1024, environment: false, shadows:false });
  });
});

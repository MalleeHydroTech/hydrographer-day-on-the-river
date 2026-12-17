import { describe, expect, it, vi } from 'vitest';
import { createInitialVisitState, currentGaugeReadingMm } from '../src/domain/state';
import { SITE, type SiteId } from '../src/site';
import { applyVisitAction, loggerFace, LOGGER_FACE_FIXTURE } from '../src/visit';
import { drawLoggerDisplay, drawWL3100Display, loggerDisplayStrings, LOGGER_DISPLAY_SIZE } from '../src/logger-display';

function fixture() {
  let state = createInitialVisitState({ now: new Date('2026-09-23T01:00:00Z'), runId: 'logger-display-test' });
  const take = (type: string, site: SiteId) => {
    state = applyVisitAction(state, { type, site, x: SITE[site].x, z: SITE[site].z });
  };
  return { get state() { return state; }, take };
}
function canvasFixture() {
  return {
    save: vi.fn(), restore: vi.fn(), translate: vi.fn(), scale: vi.fn(), fillRect: vi.fn(), fillText: vi.fn(),
    fillStyle: '', font: '', textAlign: 'left' as CanvasTextAlign, textBaseline: 'alphabetic' as CanvasTextBaseline,
    globalAlpha: .2, shadowBlur: 8, shadowOffsetX: 2, shadowOffsetY: 2, shadowColor: '#000',
  };
}
const arrival = { rawLevel: '0.706 m', waterLevel: '0.456 m', battery: '13.2 V' };
const cleared = { rawLevel: '0.656 m', waterLevel: '0.406 m', battery: '13.2 V' };

describe('shared logger LCD surface', () => {
  it('paints selected iRIS sensor and power pages without recording observations',()=>{
    const f=fixture(),before=JSON.stringify(f.state);
    const paint=(screen:'power'|'sensors'|'reading',selection=0)=>{
      const canvas=canvasFixture();drawLoggerDisplay(canvas,f.state,undefined,{screen,selection});
      expect(canvas.restore).toHaveBeenCalledOnce();
      return canvas.fillText.mock.calls.map(call=>call[0]);
    };
    expect(paint('power')).toEqual(['000902  TAVI CREEK','POWER SUPPLY','Battery   13.2 V','Solar     18.4 V']);
    expect(paint('sensors',1)).toEqual(['000902  TAVI CREEK','SENSORS','  Raw level','> Gauge height']);
    expect(paint('reading',0)).toEqual(['000902  TAVI CREEK','RAW LEVEL','0.706 m']);
    expect(paint('reading',1)).toEqual(['000902  TAVI CREEK','GAUGE HEIGHT','0.456 m']);
    expect(JSON.stringify(f.state)).toBe(before);
    f.take('inspect','control');f.take('clear-control','control');f.take('settle-control','control');
    expect(paint('reading',0).at(-1)).toBe('0.656 m');
    expect(paint('reading',1).at(-1)).toBe('0.406 m');
    expect(paint('power').slice(-2)).toEqual(['Battery   13.2 V','Solar     18.4 V']);
  });
  it('shows zero-offset sensor head on WL3100 and applies the orifice datum once in the logger',()=>{
    const f=fixture(),context=canvasFixture();
    expect(drawWL3100Display(context,f.state)).toBe('0.706 m');
    expect(context.fillText.mock.calls.map(c=>c[0])).toEqual(['WL3100','Level 0.706 m']);
    const initial=loggerFace(f.state);
    expect(initial.rawLevelMm+LOGGER_FACE_FIXTURE.orificeDatumMm).toBe(initial.waterLevelMm);
    f.take('inspect','control');f.take('clear-control','control');f.take('settle-control','control');
    const settled=canvasFixture();expect(drawWL3100Display(settled,f.state)).toBe('0.656 m');
    expect(settled.fillText.mock.calls.at(-1)?.[0]).toBe(`Level ${loggerDisplayStrings(f.state).rawLevel}`);
    const after=loggerFace(f.state);
    expect(after.rawLevelMm+LOGGER_FACE_FIXTURE.orificeDatumMm).toBe(406);
  });
  it('uses the actual logger fixture before and after exchanging the pressure sensor', () => {
    const f = fixture();
    expect(loggerDisplayStrings(f.state)).toEqual(arrival);
    expect(f.state.instrument.installedId).toBe('RV-101');
    f.take('inspect', 'shelter'); f.take('inspect-instrument', 'shelter');
    f.take('inspect', 'vehicle'); f.take('select-spare', 'vehicle'); f.take('exchange-instrument', 'shelter');
    expect(f.state.instrument.installedId).toBe('RV-204');
    expect(loggerDisplayStrings(f.state)).toEqual(arrival);
    expect(loggerFace(f.state)).toEqual({ rawLevelMm: 706, waterLevelMm: 456, batteryVolts: 13.2, solarVolts: 18.4 });
    expect(drawWL3100Display(canvasFixture(),f.state)).toBe('0.706 m');
  });

  it('paints identical WL3100 sensor head in physical and photographic surfaces without recording it',()=>{
    const f=fixture(),before=JSON.stringify(f.state),physical=canvasFixture(),photo=canvasFixture();
    expect(drawWL3100Display(physical,f.state)).toBe(drawWL3100Display(photo,f.state,{x:180,y:250,width:160,height:40}));
    expect(physical.fillText.mock.calls).toEqual(photo.fillText.mock.calls);
    expect(JSON.stringify(f.state)).toBe(before);
    const invalid=canvasFixture();
    expect(()=>drawWL3100Display(invalid,f.state,{x:0,y:0,width:0,height:160})).toThrow(RangeError);
    expect(invalid.save).not.toHaveBeenCalled();
  });

  it('keeps the logger stable through staff plate corrections, then follows the changed water stage', () => {
    const f = fixture();
    expect(currentGaugeReadingMm(f.state)).toBe(464);
    f.take('inspect', 'benchmark'); f.take('survey', 'benchmark'); f.take('inspect', 'gauge'); f.take('adjust-up', 'gauge');
    expect(currentGaugeReadingMm(f.state)).toBe(456);
    expect(loggerDisplayStrings(f.state)).toEqual(arrival);
    f.take('inspect', 'control'); f.take('clear-control', 'control'); f.take('settle-control', 'control');
    expect(loggerDisplayStrings(f.state)).toEqual(cleared);
    expect(currentGaugeReadingMm(f.state)).toBe(406);
  });

  it('paints the same reading strings into physical and photographic LCD rectangles without recording them', () => {
    const f = fixture(), before = JSON.stringify(f.state);
    const physical = canvasFixture(), photograph = canvasFixture();
    expect(drawLoggerDisplay(physical, f.state)).toEqual(arrival);
    expect(drawLoggerDisplay(photograph, f.state, { x: 400, y: 240, width: 168, height: 84 })).toEqual(arrival);
    expect(physical.fillText.mock.calls).toEqual(photograph.fillText.mock.calls);
    expect(physical.fillText.mock.calls.map(call => call[0])).toEqual([
      'BATTERY', '13.2 V', 'RAW LEVEL', '0.706 m', 'WATER LEVEL', '0.456 m',
    ]);
    expect(physical.scale).toHaveBeenCalledWith(1, 1);
    expect(photograph.translate).toHaveBeenCalledWith(400, 240);
    expect(photograph.scale).toHaveBeenCalledWith(168 / LOGGER_DISPLAY_SIZE.width, 84 / LOGGER_DISPLAY_SIZE.height);
    expect(physical.save).toHaveBeenCalledOnce(); expect(physical.restore).toHaveBeenCalledOnce();
    expect(JSON.stringify(f.state)).toBe(before);
    expect(f.state.fieldObservations).toHaveLength(0);
    expect(f.state.loggerCurrentReadingMm).toBeNull();
  });

  it('restores the caller canvas state if drawing fails and rejects invalid rectangles before drawing', () => {
    const f = fixture(), context = canvasFixture();
    context.fillText.mockImplementationOnce(() => { throw new Error('drawing failed'); });
    expect(() => drawLoggerDisplay(context, f.state)).toThrow('drawing failed');
    expect(context.restore).toHaveBeenCalledOnce();
    const invalid = canvasFixture();
    expect(() => drawLoggerDisplay(invalid, f.state, { x: 0, y: 0, width: 0, height: 256 })).toThrow(RangeError);
    expect(invalid.save).not.toHaveBeenCalled();
  });
});

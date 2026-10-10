import {afterEach, describe, expect, it, vi} from 'vitest';
import {buildSurveyStaffFaceSvg, surveyReadingToY} from '../src/survey-scope';
import {buildEFaceModuleGeometry} from './fixtures/cc8-staff-model';
import {buildSurveyWaterDepthSvg, createSurveyWaterDepth, parseSurveyWaterDepth, surveyWaterDepthGeometry} from '../src/survey-water-depth';

describe('supported water-depth view', () => {
  it('uses exact CC8 E marks and orientation at the lower staff bands', () => {
    const svg = buildSurveyStaffFaceSvg(0, 200);
    for (const band of [0, 1]) {
      const source = buildEFaceModuleGeometry(band, 180);
      expect(svg).toContain(`data-decimetre="${band}" data-e-orientation="${source.orientation}"`);
      // CC8's numeral-box is a placement envelope, rendered as the shared numeral strokes.
      for (const rect of source.rectangles.filter(rect => rect.role !== 'numeral-box')) {
        expect(svg).toContain(`data-e-face-role="${rect.role}" x="${rect.x}" y="${rect.y}" width="${rect.width}" height="${rect.height}" fill="${source.colour}"`);
      }
      expect(svg).toContain('data-e-face-role="numeral-box"><line');
    }
    expect(svg).toContain('y="-360"');
    expect(svg).not.toContain('data-central-hair');
  });
  it('places water above the supported zero with no four-millimetre or shoe offset', () => {
    for (const mm of [0, 1, 79, 80, 81, 100, 200, 999, 5000]) {
      const g = surveyWaterDepthGeometry(mm);
      expect((g.toeY - g.waterlineY) / g.pixelsPerMm).toBeCloseTo(mm, 10);
      // The same physical mark position as the independent existing sight geometry.
      const faceY = g.toeY + (surveyReadingToY(mm, 0) - 360) * g.faceScale;
      expect(faceY).toBeCloseTo(g.waterlineY, 10);
    }
    const g = surveyWaterDepthGeometry(80);
    expect(g.toeY).toBe(410);
    expect(g.waterlineY).toBe(266);
    expect(g.faceHeightMm).toBe(200);
  });
  it('shows a bed, shoe, water body and surface without printing or filling the answer', () => {
    const svg = buildSurveyWaterDepthSvg(80, 'depth-a');
    expect(svg).toContain('data-supported-bed="true"');
    expect(svg).toContain('data-staff-shoe="true"');
    expect(svg).toContain('data-water-surface="true" d="M0 266 H520"');
    expect(svg).toContain('data-staff-face="cc8"');
    expect(svg).toContain('url(#depth-a-water)');
    expect(svg).not.toContain('0.080');
    expect(svg).not.toContain('80 mm');
    expect(svg).not.toContain('crosshair');
    expect(svg).not.toContain('data-central-hair');
  });
  it('rejects invalid calibration and SVG identifiers', () => {
    for (const mm of [-1, .1, 5001, NaN, Infinity]) {
      expect(() => buildSurveyWaterDepthSvg(mm)).toThrow(RangeError);
    }
    expect(() => buildSurveyWaterDepthSvg(80, 'bad"id')).toThrow(RangeError);
    expect(() => buildSurveyStaffFaceSvg(0, 0)).toThrow(RangeError);
    expect(() => buildSurveyStaffFaceSvg(200, 100)).toThrow(RangeError);
    expect(() => buildSurveyStaffFaceSvg(0, 5001)).toThrow(RangeError);
  });
});

describe('independent water-depth entry', () => {
  it('returns integer millimetres from manually entered metres', () => {
    for (const [value, mm] of [['.080', 80], ['0,080', 80], [' 0.079 ', 79], ['1.5', 1500], ['0', 0], ['5.000', 5000]] as const) {
      expect(parseSurveyWaterDepth(value)).toBe(mm);
    }
  });
  it('rejects empty, over-precision, ambiguous and out-of-range input', () => {
    for (const value of ['', ' ', '0.0801', '80mm', '1e-3', '-0.080', '5.001', '0.08.0', 'NaN']) {
      expect(parseSurveyWaterDepth(value)).toBeNull();
    }
  });
});

// Minimal DOM harness tests capture/listener lifecycle without a browser dependency.
class ElementStub extends EventTarget {
  innerHTML = ''; textContent = ''; className = ''; value = ''; focused = false; removed = false;
  attributes = new Map<string, string>();
  nodes = new Map<string, ElementStub>();
  children: ElementStub[] = [];
  querySelector(selector: string) { return this.nodes.get(selector); }
  append(node: ElementStub) { this.children.push(node); }
  remove() { this.removed = true; }
  focus() { this.focused = true; }
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  removeAttribute(name: string) { this.attributes.delete(name); }
}
afterEach(() => vi.unstubAllGlobals());

describe('depth capture lifecycle', () => {
  function setup() {
    const host = new ElementStub(), root = new ElementStub();
    const input = new ElementStub(), feedback = new ElementStub(), form = new ElementStub();
    root.nodes.set('.survey-water-depth-target', new ElementStub());
    root.nodes.set('.survey-water-depth-view', new ElementStub());
    root.nodes.set('[name="depth"]', input);
    root.nodes.set('[role="status"]', feedback);
    root.nodes.set('form', form);
    vi.stubGlobal('document', {createElement: () => root});
    const record = vi.fn();
    const handle = createSurveyWaterDepth(host as unknown as HTMLElement, {expectedDepthMm: 80, onRecord: record});
    const submit = () => form.dispatchEvent(new Event('submit', {cancelable: true}));
    return {host, root, input, feedback, record, handle, submit};
  }
  it('starts blank, rejects an empty entry and records only the entered depth', () => {
    const s = setup();
    expect(s.input.value).toBe('');
    expect(s.root.innerHTML).not.toMatch(/value=/);
    s.submit();
    expect(s.record).not.toHaveBeenCalled();
    expect(s.input.attributes.get('aria-invalid')).toBe('true');
    expect(s.input.focused).toBe(true);
    expect(s.feedback.textContent).toContain('nearest millimetre');
    s.input.value = '0.079';
    s.submit();
    expect(s.record).toHaveBeenCalledExactlyOnceWith(79);
    expect(s.input.attributes.has('aria-invalid')).toBe(false);
  });
  it('clears a new observation and stops all submission listeners after disposal', () => {
    const s = setup(), nextRecord = vi.fn();
    s.input.value = '0.080';
    s.handle.setObservation({expectedDepthMm: 100, targetLabel: 'Repeated water level', onRecord: nextRecord});
    expect(s.input.value).toBe('');
    s.input.value = '0.099'; s.submit();
    expect(nextRecord).toHaveBeenCalledExactlyOnceWith(99);
    expect(s.record).not.toHaveBeenCalled();
    s.handle.dispose(); s.handle.dispose(); s.submit();
    expect(nextRecord).toHaveBeenCalledTimes(1);
    expect(s.root.removed).toBe(true);
    s.handle.setObservation({expectedDepthMm: 80, onRecord: s.record});
    expect(s.input.value).toBe('0.099');
  });
});

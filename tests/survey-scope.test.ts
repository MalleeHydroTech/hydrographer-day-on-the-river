import {describe, expect, it} from 'vitest';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {buildSurveyScopeSvg, parseSurveyObservation, surveyReadingToY, yToSurveyReading, SURVEY_SCOPE_PROVENANCE} from '../src/survey-scope';
import {readingToY, buildEFaceModuleGeometry} from './fixtures/cc8-staff-model';

describe('CC8 survey sight calibration', () => {
  it('retains the exact source reference inside the portable game tests', () => {
    const fixture=readFileSync(new URL('./fixtures/cc8-staff-model.ts',import.meta.url));
    const provenance=JSON.parse(readFileSync(new URL('./fixtures/cc8-staff-model.provenance.json',import.meta.url),'utf8'));
    expect(createHash('sha256').update(fixture).digest('hex')).toBe(provenance.sha256);
    expect(provenance.sha256).toBe(SURVEY_SCOPE_PROVENANCE.sha256);
    expect(provenance.sourcePath).toBe(SURVEY_SCOPE_PROVENANCE.source);
  });
  it('puts every reading on the same central hair over the full working staff range', () => {
    for (let mm = 1500; mm <= 4500; mm += 7) {
      for (const zoom of [1, 1.6, 2, 3]) {
        expect(surveyReadingToY(mm, mm, zoom)).toBe(360);
        expect(yToSurveyReading(360, mm, zoom)).toBe(mm);
        const mark = Math.floor(mm / 100) * 100;
        // Independent source calibration, including sub-decimetre interpolation.
        expect(surveyReadingToY(mark, mm, zoom)).toBeCloseTo(readingToY(mark / 1000, mm / 1000, zoom), 8);
        expect(yToSurveyReading(surveyReadingToY(mark, mm, zoom), mm, zoom)).toBeCloseTo(mark, 8);
      }
    }
  });
  it('places greater elevations above the crosshair and keeps millimetre interpolation through zoom', () => {
    expect(surveyReadingToY(2375, 2374, 2)).toBeCloseTo(356.4);
    expect(surveyReadingToY(2373, 2374, 2)).toBeCloseTo(363.6);
    expect(yToSurveyReading(356.4, 2374, 2)).toBeCloseTo(2375);
  });
  it('preserves the canonical E-face boundary, orientation and colour at metre changes', () => {
    const svg = buildSurveyScopeSvg(2000, 1, 60);
    for (const band of [19, 20, 21]) {
      const geometry = buildEFaceModuleGeometry(band, 180);
      expect(svg).toContain(`data-decimetre="${band}" data-e-orientation="${geometry.orientation}"`);
      const boundary = geometry.rectangles.find(rect => rect.role === 'boundary-rule')!;
      expect(svg).toContain(`data-e-face-role="boundary-rule" x="${boundary.x}" y="0" width="${boundary.width}" height="${boundary.height}" fill="${geometry.colour}"`);
    }
  });
  it('shows a continuous staff around the sight without printing the answer or target-specific text', () => {
    const svg = buildSurveyScopeSvg(2374, 2, 60);
    expect(svg).toContain('data-decimetre="23"');
    expect(svg).toContain('data-decimetre="24"');
    expect(svg).toContain('data-central-hair="true"');
    expect(svg).not.toContain('2.374');
    expect(svg).not.toContain('2374');
    expect(svg.match(/data-decimetre=/g)!.length).toBeLessThanOrEqual(9);
  });
  it('rejects invalid calibration and keeps independent scope SVG identifiers', () => {
    for (const mm of [-1, 5001, NaN, Infinity]) expect(() => buildSurveyScopeSvg(mm)).toThrow(RangeError);
    expect(() => buildSurveyScopeSvg(2000, 0)).toThrow(RangeError);
    expect(() => buildSurveyScopeSvg(2000, 4)).toThrow(RangeError);
    expect(() => buildSurveyScopeSvg(2000, 2, NaN)).toThrow(RangeError);
    expect(() => buildSurveyScopeSvg(2000, 2, 60, 'bad"id')).toThrow(RangeError);
    expect(buildSurveyScopeSvg(2000, 2, 60, 'sight-a')).toContain('url(#sight-a-clip)');
  });
});

describe('observed reading entry', () => {
  it('accepts independently entered metres and returns integer millimetres', () => {
    expect(parseSurveyObservation(' 2.374 ')).toBe(2374);
    expect(parseSurveyObservation('4,500')).toBe(4500);
    expect(parseSurveyObservation('1.5')).toBe(1500);
    expect(parseSurveyObservation('.999')).toBe(999);
    expect(parseSurveyObservation('0')).toBe(0);
    expect(parseSurveyObservation('5.000')).toBe(5000);
  });
  it('rejects empty, ambiguous, out-of-range and non-millimetre entries', () => {
    for (const text of ['', ' ', '2m', '2.3749', '2.3.4', 'NaN', 'Infinity', '1e3', '-1', '5.001']) {
      expect(parseSurveyObservation(text)).toBeNull();
    }
  });
});

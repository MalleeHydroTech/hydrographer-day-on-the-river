import {buildSurveyStaffFaceSvg, parseSurveyObservation, SURVEY_SCOPE_PROVENANCE} from './survey-scope';
import './survey-water-depth.css';

export const SURVEY_WATER_DEPTH_PROVENANCE = SURVEY_SCOPE_PROVENANCE;

export interface SurveyWaterDepthObservation {
  /** Render calibration only. This is never entered or recorded for the player. */
  expectedDepthMm: number;
  targetLabel?: string;
  onRecord: (enteredDepthMm: number) => void;
}
export interface SurveyWaterDepthHandle {
  setObservation: (observation: SurveyWaterDepthObservation) => void;
  dispose: () => void;
}

function checkDepth(mm: number): void {
  if (!Number.isInteger(mm) || mm < 0 || mm > 5000) {
    throw new RangeError('Water depth must be an integer between 0 and 5000 mm.');
  }
}

/** Shared face coordinates rise from the supported shoe, with no surface offset. */
export function surveyWaterDepthGeometry(expectedDepthMm: number) {
  checkDepth(expectedDepthMm);
  const faceHeightMm = Math.min(5000, Math.max(200, Math.ceil((expectedDepthMm + 100) / 100) * 100));
  const pixelsPerMm = 360 / faceHeightMm;
  const toeY = 410;
  return {
    toeY, faceHeightMm, pixelsPerMm,
    waterlineY: toeY - expectedDepthMm * pixelsPerMm,
    faceScale: pixelsPerMm / 1.8,
    staffLeft: 236,
    staffWidth: 93.6 * pixelsPerMm / 1.8,
  };
}

/** Syntax/range validation only. Domain rules decide whether an observation is correct. */
export function parseSurveyWaterDepth(value: string): number | null {
  return parseSurveyObservation(value);
}

/** A supported staff in water, without a telescope hair or numeric answer caption. */
export function buildSurveyWaterDepthSvg(expectedDepthMm: number, id = 'survey-water-depth'): string {
  if (!/^[a-zA-Z][\w-]*$/.test(id)) throw new RangeError('Depth view identifier is invalid.');
  const g = surveyWaterDepthGeometry(expectedDepthMm);
  const right = g.staffLeft + g.staffWidth;
  const waterHeight = g.toeY - g.waterlineY;
  return `<svg class="survey-water-depth-svg" viewBox="0 0 520 480" role="img" aria-labelledby="${id}-title ${id}-desc"><title id="${id}-title">Staff at the water surface</title><desc id="${id}-desc">The staff shoe rests on the bed. Read where the water surface crosses the staff face.</desc><defs><linearGradient id="${id}-water" x2="0" y2="1"><stop stop-color="#557d80" stop-opacity=".27"/><stop offset="1" stop-color="#375a55" stop-opacity=".12"/></linearGradient><linearGradient id="${id}-bed" x2="0" y2="1"><stop stop-color="#97876b"/><stop offset="1" stop-color="#766e59"/></linearGradient></defs><rect width="520" height="480" fill="#d9dfd7"/><path d="M0 300 Q80 270 170 308 T520 298 V480H0Z" fill="#bcc4b2"/><rect x="0" y="${g.waterlineY}" width="520" height="${480 - g.waterlineY}" fill="url(#${id}-water)"/><path data-supported-bed="true" d="M0 410 Q90 402 180 410 H${right + 24} Q420 400 520 410 V480H0Z" fill="url(#${id}-bed)"/><g fill="#beb198" stroke="#83785f" stroke-width="1"><ellipse cx="60" cy="429" rx="24" ry="9"/><ellipse cx="151" cy="440" rx="17" ry="7"/><ellipse cx="414" cy="428" rx="27" ry="9"/><ellipse cx="465" cy="455" rx="13" ry="6"/></g><g transform="translate(${g.staffLeft} ${g.toeY}) scale(${g.faceScale})">${buildSurveyStaffFaceSvg(0, g.faceHeightMm)}</g><rect data-staff-shoe="true" x="${g.staffLeft - 1}" y="${g.toeY - 5}" width="${g.staffWidth + 2}" height="5" fill="#9a9e9b" stroke="#515f5c" stroke-width="1"/><rect x="${g.staffLeft}" y="${g.waterlineY}" width="${g.staffWidth}" height="${waterHeight}" fill="#557d80" opacity=".12"/><g fill="none" stroke="#52787b" stroke-width="1.3" opacity=".7"><path d="M48 ${g.waterlineY + 7} Q100 ${g.waterlineY + 2} 154 ${g.waterlineY + 7}"/><path d="M${right + 22} ${g.waterlineY + 9} Q${right + 65} ${g.waterlineY + 4} 476 ${g.waterlineY + 9}"/></g><path data-water-surface="true" d="M0 ${g.waterlineY} H520" fill="none" stroke="#34676d" stroke-width="1.4"/><path d="M${g.staffLeft - 18} ${g.waterlineY + 2} Q${g.staffLeft - 8} ${g.waterlineY - 1} ${g.staffLeft} ${g.waterlineY} M${right} ${g.waterlineY} Q${right + 8} ${g.waterlineY - 1} ${right + 18} ${g.waterlineY + 2}" fill="none" stroke="#34676d" stroke-width="1"/></svg>`;
}

let sequence = 0;

/** Independent manual capture. No WebGL context, animation loop or asset download. */
export function createSurveyWaterDepth(host: HTMLElement, initial: SurveyWaterDepthObservation): SurveyWaterDepthHandle {
  checkDepth(initial.expectedDepthMm);
  let observation = initial, disposed = false;
  const id = `survey-water-depth-${++sequence}`;
  const abort = new AbortController();
  const root = document.createElement('section');
  root.className = 'survey-scope survey-water-depth';
  root.innerHTML = `<header><strong class="survey-water-depth-target"></strong></header><div class="survey-water-depth-view"></div><form class="survey-scope-record"><label for="${id}-reading">Water depth (m)</label><div><input id="${id}-reading" name="depth" inputmode="decimal" type="text" autocomplete="off" spellcheck="false" aria-describedby="${id}-feedback"/><button type="submit">Record depth</button></div><p id="${id}-feedback" role="status" aria-live="polite"></p></form>`;
  const target = root.querySelector<HTMLElement>('.survey-water-depth-target')!;
  const view = root.querySelector<HTMLElement>('.survey-water-depth-view')!;
  const reading = root.querySelector<HTMLInputElement>('[name="depth"]')!;
  const feedback = root.querySelector<HTMLElement>('[role="status"]')!;
  const setObservation = (next: SurveyWaterDepthObservation) => {
    if (disposed) return;
    checkDepth(next.expectedDepthMm);
    observation = next;
    target.textContent = next.targetLabel ?? 'Water surface';
    view.innerHTML = buildSurveyWaterDepthSvg(next.expectedDepthMm, id);
    reading.value = '';
    reading.removeAttribute('aria-invalid');
    feedback.textContent = '';
  };
  root.querySelector('form')!.addEventListener('submit', event => {
    event.preventDefault();
    const entered = parseSurveyWaterDepth(reading.value);
    if (entered === null) {
      feedback.textContent = 'Enter 0 to 5 m, to the nearest millimetre.';
      reading.setAttribute('aria-invalid', 'true');
      reading.focus();
      return;
    }
    reading.removeAttribute('aria-invalid');
    feedback.textContent = 'Recorded.';
    observation.onRecord(entered);
  }, {signal: abort.signal});
  setObservation(initial);
  host.append(root);
  return {
    setObservation,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      abort.abort();
      root.remove();
    },
  };
}

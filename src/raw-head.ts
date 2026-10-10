import type { VisitState } from './domain/types';
import { currentWaterStageMm } from './domain/state';

export type RawHeadTool = 'tape' | 'staff';

// Authored ideal site: level, gas-tight chamber with its active interface at
// the lower opening. The project owner's 110 mm top correction is retained for this
// simulation; overall manufacturer dimensions do not establish a calibrated
// top-to-interface offset for every real GCO. See GCO_DATUM_REVIEW_2026-10-05.md.
export const GCO_TOP_ABOVE_ORIFICE_MM = 110;
export const GCO_TOP_GAUGE_MM = -140;
export const RAW_HEAD_REFERENCE = 'Top of fixed GCO chamber';

export function waterAboveGcoTopMm(state: VisitState): number {
  return currentWaterStageMm(state) - GCO_TOP_GAUGE_MM;
}

// An E-face has printed centimetre bands. The enlarged view lets the player
// estimate the last millimetre between bands; it does not invent 1 mm marks.
function staffFaceMarks(bottomMm: number, topMm: number, y: (mm: number) => number): string {
  const marks: string[] = [];
  for (let band = Math.floor(bottomMm / 100); band <= Math.floor(topMm / 100); band++) {
    const upperY = y((band + 1) * 100);
    const height = y(band * 100) - upperY;
    const colour = band % 2 === 0 ? '#202629' : '#c93435';
    const reversed = band % 2 === 0;
    const edge = reversed ? 105 : 177;
    const arm = reversed ? 105 : 126;
    marks.push(`<g fill="${colour}">`);
    marks.push(`<rect x="${edge}" y="${upperY}" width="13" height="${height * .5}"/>`);
    for (const offset of [0, .2, .4]) {
      marks.push(`<rect x="${arm}" y="${upperY + offset * height}" width="64" height="${height * .1}"/>`);
    }
    for (const offset of [.6, .8]) {
      marks.push(`<rect x="${reversed ? 105 : 151}" y="${upperY + offset * height}" width="39" height="${height * .1}"/>`);
    }
    marks.push(`<rect x="105" y="${upperY}" width="85" height="${Math.max(1.3, height * .008)}"/></g>`);
  }
  return marks.join('');
}

function surveyStaffScaleSvg(headMm: number): string {
  const top = Math.min(1000, Math.ceil((headMm + 80) / 100) * 100);
  const bottom = Math.max(0, top - 400);
  const y = (mm: number) => 342 - (mm - bottom) * .75;
  const fineBottom = Math.max(0, Math.floor((headMm - 1) / 20) * 20);
  const fineY = (mm: number) => 162 - (mm - fineBottom) * 7;
  const labels: string[] = [];
  for (let mm = Math.ceil(bottom / 100) * 100; mm <= top; mm += 100) {
    labels.push(`<text x="72" y="${y(mm) - 8}" font-size="17" fill="#202629">${(mm / 1000).toFixed(1)}</text>`);
  }
  const fineLabels: string[] = [];
  for (let mm = Math.ceil(fineBottom / 10) * 10; mm <= fineBottom + 20; mm += 10) {
    fineLabels.push(`<text x="207" y="${fineY(mm) + 4}" font-size="12" fill="#202629">${(mm / 1000).toFixed(3)}</text>`);
  }
  return `<div class="raw-head-scales" role="img" aria-label="Metric survey staff against the water surface, measured from the fixed GCO top. The enlarged E-face lets you estimate a millimetre between printed centimetre bands."><svg class="raw-head-scale" viewBox="0 0 292 390" aria-hidden="true">
    <defs><clipPath id="raw-head-staff-overview"><rect x="63" y="22" width="137" height="324"/></clipPath></defs>
    <rect x="63" y="22" width="137" height="324" rx="3" fill="#f7f8f5" stroke="#8c9598" stroke-width="3"/>
    <g clip-path="url(#raw-head-staff-overview)">${staffFaceMarks(bottom, top, y)}${labels.join('')}</g>
    <path d="M20 ${y(headMm)}H263" stroke="#257f9e" stroke-width="3"/>
    <path d="M21 ${y(headMm) + 5}q10 4 20 0t20 0t20 0t20 0t20 0t20 0t20 0t20 0t20 0t20 0t20 0" fill="none" stroke="#62b3c4" stroke-width="2"/>
    <text x="203" y="${Math.max(30, y(headMm) - 9)}" font-size="13" fill="#14566a">water</text>
    <text x="16" y="375" font-size="13" fill="#e8e7de">m above GCO top</text>
  </svg><svg class="raw-head-fine" viewBox="0 0 292 185" aria-hidden="true">
    <defs><clipPath id="raw-head-staff-enlarged"><rect x="62" y="18" width="138" height="149"/></clipPath></defs>
    <rect x="62" y="18" width="138" height="149" rx="3" fill="#f7f8f5" stroke="#8c9598" stroke-width="2"/>
    <g clip-path="url(#raw-head-staff-enlarged)">${staffFaceMarks(fineBottom, fineBottom + 20, fineY)}</g>
    ${fineLabels.join('')}
    <path d="M30 ${fineY(headMm)}H247" stroke="#257f9e" stroke-width="2.5"/>
    <text x="13" y="181" font-size="12" fill="#e8e7de">Enlarged face: estimate to 1 mm</text>
  </svg></div>`;
}

/** Deterministic, millimetre-based instrument view. No generated artwork sets a reading. */
export function rawHeadScaleSvg(headMm: number, tool: RawHeadTool): string {
  if (tool === 'staff') return surveyStaffScaleSvg(headMm);
  const top = Math.min(1000, Math.ceil((headMm + 80) / 100) * 100);
  const bottom = Math.max(0, top - 400);
  const y = (mm: number) => 342 - (mm - bottom) * .75;
  const ticks: string[] = [];
  for (let mm = Math.ceil(bottom / 10) * 10; mm <= top; mm += 10) {
    const major = mm % 100 === 0;
    const length = major ? 44 : mm % 50 === 0 ? 31 : 19;
    ticks.push(`<path d="M${tool === 'tape' ? 86 : 85} ${y(mm)}h${length}" stroke="#202524" stroke-width="${major ? 2 : 1.2}"/>`);
    if (major) ticks.push(`<text x="148" y="${y(mm) + 5}" font-size="16" fill="#202524">${(mm / 1000).toFixed(1)}</text>`);
  }
  const waterY = y(headMm);
  const face = tool === 'tape' ? '#eac842' : '#f1eee5';
  const fineBottom = Math.floor((headMm - 1) / 20) * 20;
  const fineY = (mm:number) => 162 - (mm - fineBottom) * 7;
  const fineTicks:string[] = [];
  for(let mm=fineBottom;mm<=fineBottom+20;mm++){
    const major=mm%10===0,mid=mm%5===0;
    fineTicks.push(`<path d="M85 ${fineY(mm)}h${major?51:mid?39:22}" stroke="#202524" stroke-width="${major?1.8:1}"/>`);
    if(major||mid)fineTicks.push(`<text x="144" y="${fineY(mm)+4}" font-size="${major?13:11}" fill="#202524">${(mm/1000).toFixed(3)}</text>`);
  }
  return `<div class="raw-head-scales" role="img" aria-label="${tool === 'tape' ? 'Metric measuring tape' : 'Metric survey staff'} against the water surface, measured from the top of the fixed GCO. The lower view shows one millimetre divisions."><svg class="raw-head-scale" viewBox="0 0 292 390" aria-hidden="true">
    <rect x="63" y="22" width="137" height="324" rx="5" fill="${face}" stroke="#55594f" stroke-width="3"/>
    ${ticks.join('')}
    <path d="M20 ${waterY}H263" stroke="#257f9e" stroke-width="3"/>
    <path d="M21 ${waterY + 5}q10 4 20 0t20 0t20 0t20 0t20 0t20 0t20 0t20 0t20 0t20 0t20 0t20 0" fill="none" stroke="#62b3c4" stroke-width="2"/>
    <text x="203" y="${Math.max(30, waterY - 9)}" font-size="13" fill="#14566a">water</text>
    <text x="16" y="375" font-size="13" fill="#e8e7de">m above GCO top</text>
  </svg><svg class="raw-head-fine" viewBox="0 0 292 185" aria-hidden="true">
    <rect x="62" y="18" width="138" height="149" rx="4" fill="${face}" stroke="#55594f" stroke-width="2"/>
    ${fineTicks.join('')}
    <path d="M30 ${fineY(headMm)}H247" stroke="#257f9e" stroke-width="2.5"/>
    <text x="13" y="181" font-size="12" fill="#e8e7de">1 mm divisions</text>
  </svg></div>`;
}

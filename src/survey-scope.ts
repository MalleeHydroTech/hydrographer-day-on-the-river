import './survey-scope.css';
import {staffContactLiftM,staffEyepieceMatrix,staffIsPlumb,type StaffPlumbState,type StaffLeanAxis} from './staff-plumb';

/** Geometry adapted from the existing CC8 staff face. CC8 files remain unchanged. */
export const SURVEY_SCOPE_PROVENANCE = {
  source: 'Survey Staff Simulator/app/staff-model.ts',
  sha256: 'd758a9d70639bf093e39bbaa164c67a210033898de679f3512483430f94a76ad',
  vanillaSource: 'Survey Logbook/staff-model.js (historical source reference)',
  vanillaSha256: '2cab43281af330d5b06147221596bceb7352d1178d14ef3f26539a34eaf2eeec',
  limits: 'Calibrated CC8 E-face and fixed central hair. Optional horizontal stadia use K=100 and zero additive constant from the retained CC8 exercise. Apparent size, staff lean and shoe contact are authored simulations, not instrument calibration. No simulated collimation or sight-length correction.',
} as const;

export interface SurveySight {
  readingMm: number;
  targetLabel: string;
  observationKind?: 'Backsight' | 'Intermediate sight' | 'Foresight';
  onRecord: (enteredMm: number) => void;
  staffPlumb?:StaffPlumbState;
  staffContactLiftM?:number;
  onStaffTurn?:(axis:StaffLeanAxis,step:number)=>void;
  onStaffCheck?:()=>void;
  /** Horizontal distance drives optics only. It is never shown or entered for the player. */
  distanceM?:number;
  onRecordDistance?:(upperMm:number,lowerMm:number)=>void;
}
export interface SurveyScopeHandle {
  setSight: (sight: SurveySight) => void;
  dispose: () => void;
  setStaffPlumb?:(state:StaffPlumbState,liftM?:number)=>void;
}
const SIZE = 720;
const CENTRE = SIZE / 2;
const PIXELS_PER_MM = 1.8;
const MODULE_HEIGHT = 180;
const MODULE_WIDTH = MODULE_HEIGHT * .52;
const FACE_LEFT = CENTRE - MODULE_WIDTH / 2;
const MIN_ZOOM = 1;
const MAX_ZOOM = 3;
const REFERENCE_DISTANCE_M = 20;
const STADIA_HALF_OFFSET_PX = PIXELS_PER_MM * REFERENCE_DISTANCE_M * 5;
const E_RECTS = [
  ['boundary-rule', .17, 0, .66, .008], ['stem', .17, 0, .19, .5],
  ['arm-top', .17, 0, .38, .1], ['arm-middle', .17, .2, .38, .1],
  ['arm-bottom', .17, .4, .38, .1], ['block-upper', .17, .6, .19, .1],
  ['block-lower', .17, .8, .19, .1],
] as const;
// These are CC8's condensed upright numeral strokes, not a substituted font.
const NUMERALS: Record<string, readonly (readonly number[])[]> = {
  '0': [[.14,.07,.86,.07],[.86,.07,.86,.93],[.86,.93,.14,.93],[.14,.93,.14,.07]],
  '1': [[.24,.22,.5,.07],[.5,.07,.5,.93],[.2,.93,.8,.93]],
  '2': [[.14,.1,.84,.1],[.84,.1,.84,.46],[.84,.46,.14,.46],[.14,.46,.14,.93],[.14,.93,.86,.93]],
  '3': [[.14,.1,.84,.1],[.84,.1,.84,.93],[.14,.5,.78,.5],[.14,.93,.84,.93]],
  '4': [[.14,.1,.14,.5],[.14,.5,.86,.5],[.78,.07,.78,.93]],
  '5': [[.84,.1,.14,.1],[.14,.1,.14,.5],[.14,.5,.84,.5],[.84,.5,.84,.93],[.84,.93,.14,.93]],
  '6': [[.84,.1,.14,.1],[.14,.1,.14,.93],[.14,.5,.84,.5],[.84,.5,.84,.93],[.84,.93,.14,.93]],
  '7': [[.14,.1,.86,.1],[.8,.1,.36,.93]],
  '8': [[.14,.07,.86,.07],[.14,.5,.86,.5],[.14,.93,.86,.93],[.14,.07,.14,.93],[.86,.07,.86,.93]],
  '9': [[.14,.07,.86,.07],[.14,.07,.14,.5],[.14,.5,.86,.5],[.86,.07,.86,.93],[.14,.93,.86,.93]],
};
function checkReading(mm: number) {
  if (!Number.isFinite(mm) || mm < 0 || mm > 5000) throw new RangeError('Survey staff reading must be between 0 and 5000 mm.');
}
function checkZoom(zoom: number) {
  if (!Number.isFinite(zoom) || zoom < MIN_ZOOM || zoom > MAX_ZOOM) throw new RangeError('Survey scope zoom must be between 1 and 3.');
}
function distanceScale(distanceM?:number):number {
  if(distanceM===undefined)return 1;
  if(!Number.isFinite(distanceM)||distanceM<3||distanceM>60)throw new RangeError('Survey sight distance must be between 3 and 60 m.');
  return REFERENCE_DISTANCE_M/distanceM;
}
export function surveyReadingToY(markMm: number, readingMm: number, zoom = 1,distanceM?:number): number {
  checkReading(readingMm); checkZoom(zoom);
  if (!Number.isFinite(markMm)) throw new RangeError('Staff mark must be finite.');
  return CENTRE - (markMm - readingMm) * PIXELS_PER_MM * zoom * distanceScale(distanceM);
}
export function yToSurveyReading(y: number, readingMm: number, zoom = 1,distanceM?:number): number {
  checkReading(readingMm); checkZoom(zoom);
  if (!Number.isFinite(y)) throw new RangeError('Sight position must be finite.');
  return readingMm + (CENTRE - y) / (PIXELS_PER_MM * zoom * distanceScale(distanceM));
}
/** Horizontal, plumb staff only. K=100, C=0, matching the retained CC8 exercise. */
export function surveyStadiaReadings(readingMm:number,distanceM:number):{upperMm:number;lowerMm:number} {
  checkReading(readingMm);distanceScale(distanceM);
  return {upperMm:readingMm+distanceM*5,lowerMm:readingMm-distanceM*5};
}
/** Syntax validation only. Correctness belongs to the survey/visit domain. */
export function parseSurveyObservation(value: string): number | null {
  const text = value.trim().replace(',', '.');
  if (!/^(?:\d+(?:\.\d{1,3})?|\.\d{1,3})$/.test(text)) return null;
  const mm = Math.round(Number(text) * 1000);
  return mm >= 0 && mm <= 5000 ? mm : null;
}
/** Validate manual syntax and hair order, without comparing against a hidden answer. */
export function parseSurveyStadiaObservations(upper:string,lower:string):{upperMm:number;lowerMm:number}|null {
  const upperMm=parseSurveyObservation(upper),lowerMm=parseSurveyObservation(lower);
  return upperMm===null||lowerMm===null||upperMm<=lowerMm?null:{upperMm,lowerMm};
}
function bandSvg(band: number, readingMm: number): string {
  const reverse = Math.abs(band) % 2 === 0;
  const colour = Math.abs(Math.floor(band / 10)) % 2 === 0 ? '#202629' : '#c93435';
  const rects = E_RECTS.map(([role, x, y, w, h]) => {
    const left = reverse ? MODULE_WIDTH - x * MODULE_WIDTH - w * MODULE_WIDTH : x * MODULE_WIDTH;
    return `<rect data-e-face-role="${role}" x="${left}" y="${y * MODULE_HEIGHT}" width="${w * MODULE_WIDTH}" height="${h * MODULE_HEIGHT}" fill="${colour}"/>`;
  }).join('');
  const boxWidth = .37 * MODULE_WIDTH;
  const boxLeft = reverse ? MODULE_WIDTH - .46 * MODULE_WIDTH - .37 * MODULE_WIDTH : .46 * MODULE_WIDTH;
  const digits = String(band).padStart(2, '0');
  const glyphWidth = boxWidth * .34, glyphGap = boxWidth * .08, glyphHeight = MODULE_HEIGHT * .31;
  const firstX = boxLeft + (boxWidth - digits.length * glyphWidth - (digits.length - 1) * glyphGap) / 2;
  const glyphY = MODULE_HEIGHT * .93 - glyphHeight;
  const strokes = [...digits].flatMap((digit, index) => NUMERALS[digit].map(([x1,y1,x2,y2]) => {
    const x = firstX + index * (glyphWidth + glyphGap);
    return `<line x1="${x + x1 * glyphWidth}" y1="${glyphY + y1 * glyphHeight}" x2="${x + x2 * glyphWidth}" y2="${glyphY + y2 * glyphHeight}" stroke="${colour}" stroke-width="3.24" stroke-linecap="square"/>`;
  })).join('');
  return `<g data-decimetre="${band}" data-e-orientation="${reverse ? 'reverse' : 'normal'}" transform="translate(${FACE_LEFT} ${surveyReadingToY((band + 1) * 100, readingMm)})">${rects}<g data-e-face-role="numeral-box">${strokes}</g></g>`;
}
/** Shared CC8 face fragment. Zero is y=0; height rises at 1.8 SVG units/mm. */
export function buildSurveyStaffFaceSvg(minMm: number, maxMm: number): string {
  checkReading(minMm); checkReading(maxMm);
  if (maxMm <= minMm) throw new RangeError('Staff face range must increase.');
  const first = Math.floor(minMm / 100);
  const last = Math.min(49, Math.ceil(maxMm / 100) - 1);
  const bands = Array.from({length: last - first + 1}, (_, index) => bandSvg(first + index, 0)).join('');
  const top = surveyReadingToY(maxMm, 0), height = (maxMm - minMm) * PIXELS_PER_MM;
  return `<svg data-staff-face="cc8" x="0" y="${-maxMm * PIXELS_PER_MM}" width="${MODULE_WIDTH}" height="${height}" viewBox="${FACE_LEFT} ${top} ${MODULE_WIDTH} ${height}" overflow="hidden"><rect x="${FACE_LEFT}" y="${top}" width="${MODULE_WIDTH}" height="${height}" fill="#f7f8f5"/><rect x="${FACE_LEFT + 7}" y="${top}" width="5" height="${height}" fill="#d5d9d8"/><rect x="${FACE_LEFT + MODULE_WIDTH - 12}" y="${top}" width="5" height="${height}" fill="#d5d9d8"/>${bands}</svg>`;
}
/** Raster face for the 3D staff. Coordinates share the eyepiece geometry above. */
export function paintSurveyStaffFace(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  if (width <= 0 || height <= 0 || !Number.isFinite(width + height)) throw new RangeError('Staff texture dimensions must be positive.');
  ctx.save();
  ctx.setTransform(width / MODULE_WIDTH, 0, 0, height / (MODULE_HEIGHT * 50), 0, 0);
  ctx.fillStyle = '#f7f8f5'; ctx.fillRect(0, 0, MODULE_WIDTH, MODULE_HEIGHT * 50);
  ctx.fillStyle = '#d5d9d8'; ctx.fillRect(7, 0, 5, MODULE_HEIGHT * 50); ctx.fillRect(MODULE_WIDTH - 12, 0, 5, MODULE_HEIGHT * 50);
  for (let band = 0; band < 50; band++) {
    ctx.save(); ctx.translate(0, (49 - band) * MODULE_HEIGHT);
    const reverse = band % 2 === 0;
    const colour = Math.floor(band / 10) % 2 === 0 ? '#202629' : '#c93435';
    ctx.fillStyle = colour;
    for (const [,x,y,w,h] of E_RECTS) {
      ctx.fillRect(reverse ? MODULE_WIDTH - x * MODULE_WIDTH - w * MODULE_WIDTH : x * MODULE_WIDTH, y * MODULE_HEIGHT, w * MODULE_WIDTH, h * MODULE_HEIGHT);
    }
    const boxWidth = .37 * MODULE_WIDTH;
    const boxLeft = reverse ? MODULE_WIDTH - .46 * MODULE_WIDTH - .37 * MODULE_WIDTH : .46 * MODULE_WIDTH;
    const glyphWidth = boxWidth * .34, gap = boxWidth * .08, glyphHeight = MODULE_HEIGHT * .31;
    const firstX = boxLeft + (boxWidth - 2 * glyphWidth - gap) / 2;
    const top = MODULE_HEIGHT * .93 - glyphHeight;
    ctx.strokeStyle = colour; ctx.lineWidth = 3.24; ctx.lineCap = 'square'; ctx.lineJoin = 'miter';
    [...String(band).padStart(2, '0')].forEach((digit, index) => {
      const left = firstX + index * (glyphWidth + gap);
      for (const [x1,y1,x2,y2] of NUMERALS[digit]) {
        ctx.beginPath(); ctx.moveTo(left + x1 * glyphWidth, top + y1 * glyphHeight); ctx.lineTo(left + x2 * glyphWidth, top + y2 * glyphHeight); ctx.stroke();
      }
    });
    ctx.restore();
  }
  ctx.restore();
}
let scopeSequence = 0;
/** Geometry contains only the visible staff graduations, never a hidden answer label. */
export function buildSurveyScopeSvg(readingMm: number, zoom = 2, focus = 60, id = 'survey-scope',projection?:{staff:StaffPlumbState;liftM?:number},distanceM?:number): string {
  checkReading(readingMm); checkZoom(zoom);
  if (!Number.isFinite(focus) || focus < 0 || focus > 100) throw new RangeError('Focus must be between 0 and 100.');
  if (!/^[a-zA-Z][\w-]*$/.test(id)) throw new RangeError('Scope identifier is invalid.');
  const apparentZoom=zoom*distanceScale(distanceM);
  const halfWindowMm = CENTRE / (PIXELS_PER_MM * apparentZoom);
  const lower = Math.max(0, Math.floor((readingMm - halfWindowMm - 50) / 100));
  const upper = Math.min(49, Math.ceil((readingMm + halfWindowMm + 50) / 100));
  const bands = Array.from({length: upper - lower + 1}, (_, index) => bandSvg(lower + index, readingMm)).join('');
  const top = surveyReadingToY((upper + 1) * 100, readingMm);
  const bottom = surveyReadingToY(lower * 100, readingMm);
  const blur = Math.abs(focus - 60) * .11;
  const stadiaOffset=distanceM===undefined?172:STADIA_HALF_OFFSET_PX*zoom;
  const stadiaStart=distanceM===undefined?255:CENTRE-105*zoom;
  const stadiaEnd=distanceM===undefined?465:CENTRE+105*zoom;
  const svg = `<svg class="survey-scope-svg" viewBox="0 0 720 720" role="img" aria-labelledby="${id}-title ${id}-desc"><title id="${id}-title">Survey staff through the level</title><desc id="${id}-desc">${distanceM===undefined?'Read the staff at the central horizontal crosshair.':'Read the central, upper and lower horizontal hairs on the staff.'}</desc><defs><clipPath id="${id}-clip"><circle cx="360" cy="360" r="318"/></clipPath><filter id="${id}-focus" x="-30%" y="-10%" width="160%" height="120%"><feGaussianBlur stdDeviation="${blur}"/></filter><linearGradient id="${id}-bank" x2="0" y2="1"><stop stop-color="#b0b7a1"/><stop offset=".54" stop-color="#889878"/><stop offset="1" stop-color="#baad8c"/></linearGradient></defs><circle cx="360" cy="360" r="346" fill="#27352f"/><g clip-path="url(#${id}-clip)"><rect width="720" height="720" fill="url(#${id}-bank)"/><path d="M0 500 Q180 410 320 480 T720 450 V720 H0Z" fill="#9a9f83" opacity=".6"/><g transform="translate(360 360) scale(${apparentZoom}) translate(-360 -360)" filter="url(#${id}-focus)"><rect x="${FACE_LEFT}" y="${top}" width="${MODULE_WIDTH}" height="${bottom - top}" fill="#f7f8f5" stroke="#8c9598" stroke-width="2"/><rect x="${FACE_LEFT + 7}" y="${top}" width="5" height="${bottom - top}" fill="#d5d9d8"/><rect x="${FACE_LEFT + MODULE_WIDTH - 12}" y="${top}" width="5" height="${bottom - top}" fill="#d5d9d8"/>${bands}</g><g fill="none" stroke="#15221c" stroke-width=".85"><path data-central-hair="true" d="M54 360H666 M360 54V666"/><path data-stadia-hairs="true" d="M${stadiaStart} ${CENTRE-stadiaOffset}H${stadiaEnd} M${stadiaStart} ${CENTRE+stadiaOffset}H${stadiaEnd}" stroke-width=".55"/></g></g><circle cx="360" cy="360" r="323" fill="none" stroke="#68756b" stroke-width="7"/></svg>`;
  if(!projection)return svg;
  const lift=projection.liftM??staffContactLiftM(projection.staff,{x:0,y:0,z:0},0);
  const matrix=staffEyepieceMatrix(readingMm,projection.staff,lift).join(' ');
  const opener=`<g transform="translate(360 360) scale(${apparentZoom}) translate(-360 -360)" filter="url(#${id}-focus)">`;
  return svg.replace(opener,opener+`<g data-staff-pose="true" transform="matrix(${matrix})">`)
    .replace(`${bands}</g><g fill="none"`,`${bands}</g></g><g fill="none"`);
}

/** No animation loop, WebGL context, image download or answer auto-fill. */
export function createSurveyScope(host: HTMLElement, initial: SurveySight): SurveyScopeHandle {
  checkReading(initial.readingMm);
  distanceScale(initial.distanceM);
  let sight = initial, zoom = initial.distanceM===undefined?2:1, focus = 42, disposed = false;
  const id = `survey-scope-${++scopeSequence}`;
  const abort = new AbortController();
  const root = document.createElement('section');
  root.className = 'survey-scope';
  const staffControls=initial.staffPlumb?`<section class="survey-staff-plumb"><svg class="survey-staff-bubble" viewBox="0 0 64 64" role="img" aria-label="Staff level bubble"><circle cx="32" cy="32" r="29" fill="#dce8df" stroke="#426352" stroke-width="3"/><path d="M32 6V58M6 32H58" stroke="#708779" stroke-width=".6"/><circle cx="32" cy="32" r="5" fill="none" stroke="#304d3c"/><circle data-staff-bubble cx="32" cy="32" r="4" fill="#fff" stroke="#557661"/></svg><div class="survey-staff-axes">${(['fore','side'] as const).map(axis=>`<label>${axis==='fore'?'Fore / aft':'Sideways'}<output data-staff-angle="${axis}"></output><div><button type="button" data-staff-less="${axis}" aria-label="Decrease ${axis==='fore'?'fore / aft':'sideways'} lean">-</button><input type="range" data-staff-lean="${axis}" min="-50" max="50" step="1" aria-label="${axis==='fore'?'Fore / aft':'Sideways'} staff lean"/><button type="button" data-staff-more="${axis}" aria-label="Increase ${axis==='fore'?'fore / aft':'sideways'} lean">+</button></div></label>`).join('')}</div><div class="survey-staff-check"><span data-staff-status role="status" aria-live="polite"></span><button type="button" data-staff-check>Check staff</button></div></section>`:'';
  root.innerHTML = `<header><strong class="survey-scope-target"></strong><span class="survey-scope-kind"></span></header><div class="survey-scope-optics" tabindex="0" aria-label="Level eyepiece. Plus and minus adjust zoom."></div><div class="survey-scope-controls"><label>Focus<input class="survey-scope-focus" type="range" min="0" max="100" step="1" value="42"/></label><label>Zoom<input class="survey-scope-zoom" type="range" min="1" max="3" step="0.1" value="2"/></label></div>${staffControls}<form class="survey-scope-record"><label for="${id}-reading">Staff reading (m)</label><div><input id="${id}-reading" name="reading" inputmode="decimal" type="text" autocomplete="off" spellcheck="false" aria-describedby="${id}-feedback"/><button type="submit">Record sight</button></div><p id="${id}-feedback" role="status" aria-live="polite"></p></form>`;
  host.append(root);
  const distanceForm=document.createElement('form');
  distanceForm.className='survey-scope-record survey-scope-distance';
  distanceForm.innerHTML=`<div class="survey-stadia-fields"><label for="${id}-upper">Upper hair (m)<input id="${id}-upper" name="upper" inputmode="decimal" type="text" autocomplete="off" spellcheck="false" aria-describedby="${id}-distance-feedback"/></label><label for="${id}-lower">Lower hair (m)<input id="${id}-lower" name="lower" inputmode="decimal" type="text" autocomplete="off" spellcheck="false" aria-describedby="${id}-distance-feedback"/></label><button type="submit">Record distance</button></div><p id="${id}-distance-feedback" role="status" aria-live="polite"></p>`;
  root.append(distanceForm);
  const upperReading=distanceForm.querySelector<HTMLInputElement>('[name="upper"]')!;
  const lowerReading=distanceForm.querySelector<HTMLInputElement>('[name="lower"]')!;
  const distanceFeedback=distanceForm.querySelector<HTMLElement>('[role="status"]')!;
  const clearDistanceEntry=()=>{
    for(const input of [upperReading,lowerReading]){input.value='';input.removeAttribute('aria-invalid');}
    distanceFeedback.textContent='';
  };
  const optics = root.querySelector<HTMLElement>('.survey-scope-optics')!;
  const focusInput = root.querySelector<HTMLInputElement>('.survey-scope-focus')!;
  const zoomInput = root.querySelector<HTMLInputElement>('.survey-scope-zoom')!;
  zoomInput.value=String(zoom);
  const reading = root.querySelector<HTMLInputElement>('[name="reading"]')!;
  const feedback = root.querySelector<HTMLElement>('.survey-scope-record [role="status"]')!;
  const render = () => { optics.innerHTML = buildSurveyScopeSvg(sight.readingMm, zoom, focus, id,sight.staffPlumb?{staff:sight.staffPlumb,liftM:sight.staffContactLiftM}:undefined,sight.distanceM); };
  const updateStaffControls=()=>{
    const state=sight.staffPlumb;if(!state)return;
    for(const axis of ['fore','side'] as const){
      const input=root.querySelector<HTMLInputElement>(`[data-staff-lean="${axis}"]`)!;
      input.value=String(state[axis]);input.setAttribute('aria-valuetext',`${(state[axis]/10).toFixed(1)} degrees`);
      root.querySelector<HTMLOutputElement>(`[data-staff-angle="${axis}"]`)!.textContent=`${(state[axis]/10).toFixed(1)} deg`;
      root.querySelector<HTMLButtonElement>(`[data-staff-less="${axis}"]`)!.disabled=state[axis]===-50;
      root.querySelector<HTMLButtonElement>(`[data-staff-more="${axis}"]`)!.disabled=state[axis]===50;
    }
    const checked=staffIsPlumb(state)&&state.checkedRevision===state.revision;
    root.querySelector<HTMLElement>('[data-staff-status]')!.textContent=checked?'Staff checked.':staffIsPlumb(state)?'Staff upright.':'Staff off plumb.';
    root.querySelector<HTMLButtonElement>('[data-staff-check]')!.disabled=!staffIsPlumb(state);
    root.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled=!checked;
    distanceForm.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled=!checked;
    const bubble=root.querySelector<SVGCircleElement>('[data-staff-bubble]')!,length=Math.hypot(state.fore,state.side),scale=length>44?44/length:1;
    bubble.setAttribute('cx',String(32+state.side*.5*scale));bubble.setAttribute('cy',String(32+state.fore*.5*scale));
  };
  const setStaffPlumb=(state:StaffPlumbState,liftM?:number)=>{
    if(disposed||!sight.staffPlumb)return;
    const changed=state.revision!==sight.staffPlumb.revision;
    sight={...sight,staffPlumb:state,staffContactLiftM:liftM};
    if(changed){reading.value='';reading.removeAttribute('aria-invalid');feedback.textContent='';clearDistanceEntry();}
    updateStaffControls();render();
  };
  const setSight = (next: SurveySight) => {
    if (disposed) return;
    checkReading(next.readingMm);distanceScale(next.distanceM);
    if((sight.distanceM===undefined)!==(next.distanceM===undefined)){
      zoom=next.distanceM===undefined?2:1;zoomInput.value=String(zoom);
    }
    sight = next;
    root.querySelector<HTMLElement>('.survey-scope-target')!.textContent = sight.targetLabel;
    root.querySelector<HTMLElement>('.survey-scope-kind')!.textContent = sight.observationKind ?? '';
    reading.value = ''; reading.removeAttribute('aria-invalid'); feedback.textContent = '';clearDistanceEntry();
    distanceForm.hidden=sight.distanceM===undefined||!sight.onRecordDistance;
    updateStaffControls();render();
  };
  focusInput.addEventListener('input', () => { focus = Number(focusInput.value); render(); }, {signal: abort.signal});
  zoomInput.addEventListener('input', () => { zoom = Number(zoomInput.value); render(); }, {signal: abort.signal});
  optics.addEventListener('keydown', event => {
    if (!['+', '=', '-', '_'].includes(event.key)) return;
    event.preventDefault(); zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom + (['+', '='].includes(event.key) ? .1 : -.1)));
    zoomInput.value = String(zoom); render();
  }, {signal: abort.signal});
  const turn=(axis:StaffLeanAxis,value:number)=>{if(!disposed)sight.onStaffTurn?.(axis,Math.max(-50,Math.min(50,value)));};
  if(initial.staffPlumb){
    root.classList.add('survey-scope-with-plumb');
    for(const axis of ['fore','side'] as const){
      root.querySelector<HTMLInputElement>(`[data-staff-lean="${axis}"]`)!.addEventListener('input',event=>turn(axis,Number((event.target as HTMLInputElement).value)),{signal:abort.signal});
      root.querySelector(`[data-staff-less="${axis}"]`)!.addEventListener('click',()=>turn(axis,sight.staffPlumb![axis]-1),{signal:abort.signal});
      root.querySelector(`[data-staff-more="${axis}"]`)!.addEventListener('click',()=>turn(axis,sight.staffPlumb![axis]+1),{signal:abort.signal});
    }
    root.querySelector('[data-staff-check]')!.addEventListener('click',()=>{if(!disposed)sight.onStaffCheck?.();},{signal:abort.signal});
    let drag:{id:number;x:number;y:number;fore:number;side:number}|null=null;
    optics.addEventListener('pointerdown',event=>{
      if(event.button!==0||!(event.target as Element).closest('[data-staff-pose]'))return;
      event.preventDefault();drag={id:event.pointerId,x:event.clientX,y:event.clientY,fore:sight.staffPlumb!.fore,side:sight.staffPlumb!.side};
      optics.setPointerCapture(event.pointerId);
    },{signal:abort.signal});
    optics.addEventListener('pointermove',event=>{
      if(!drag||drag.id!==event.pointerId)return;
      const side=Math.max(-50,Math.min(50,drag.side-Math.round((event.clientX-drag.x)/5)));
      const fore=Math.max(-50,Math.min(50,drag.fore+Math.round((event.clientY-drag.y)/5)));
      if(side!==sight.staffPlumb!.side)turn('side',side);
      if(fore!==sight.staffPlumb!.fore)turn('fore',fore);
    },{signal:abort.signal});
    const end=(event:PointerEvent)=>{if(drag?.id!==event.pointerId)return;drag=null;if(optics.hasPointerCapture(event.pointerId))optics.releasePointerCapture(event.pointerId);};
    optics.addEventListener('pointerup',end,{signal:abort.signal});optics.addEventListener('pointercancel',end,{signal:abort.signal});
  }
  root.querySelector('form')!.addEventListener('submit', event => {
    event.preventDefault();
    const entered = parseSurveyObservation(reading.value);
    if (entered === null) { feedback.textContent = 'Enter metres to the nearest millimetre.'; reading.setAttribute('aria-invalid', 'true'); reading.focus(); return; }
    reading.removeAttribute('aria-invalid'); feedback.textContent = ''; sight.onRecord(entered);
  }, {signal: abort.signal});
  distanceForm.addEventListener('submit',event=>{
    event.preventDefault();
    if(disposed||distanceForm.hidden||!sight.onRecordDistance)return;
    if(sight.staffPlumb&&(!staffIsPlumb(sight.staffPlumb)||sight.staffPlumb.checkedRevision!==sight.staffPlumb.revision))return;
    const entered=parseSurveyStadiaObservations(upperReading.value,lowerReading.value);
    if(!entered){
      distanceFeedback.textContent='Enter both hairs in metres. The upper reading must exceed the lower reading.';
      upperReading.setAttribute('aria-invalid','true');lowerReading.setAttribute('aria-invalid','true');upperReading.focus();return;
    }
    upperReading.removeAttribute('aria-invalid');lowerReading.removeAttribute('aria-invalid');distanceFeedback.textContent='';
    sight.onRecordDistance(entered.upperMm,entered.lowerMm);
  },{signal:abort.signal});
  setSight(initial);
  return {setSight,setStaffPlumb, dispose: () => { if (disposed) return; disposed = true; abort.abort(); root.remove(); }};
}

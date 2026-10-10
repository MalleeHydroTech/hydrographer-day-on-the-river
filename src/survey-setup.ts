import {surveyBubble, type LevelSetup, type SurveyScrewIndex} from './survey-levelling';
import {createSurveySetupView} from './survey-setup-view';
import './survey-setup.css';

export interface SurveySetupObservation {
  setup: LevelSetup;
  onTurn: (screw: SurveyScrewIndex, absoluteStep: number) => void;
  onCheck: () => void;
}
export interface SurveySetupHandle {
  setSetup: (next: LevelSetup) => void;
  dispose: () => void;
}

/** Native controls remain stable while the actual instrument view updates. */
export function createSurveySetup(host: HTMLElement, initial: SurveySetupObservation): SurveySetupHandle {
  let setup = initial.setup, disposed = false;
  const abort = new AbortController();
  const root = document.createElement('section');
  root.className = 'survey-setup';
  root.innerHTML = `<div class="survey-setup-viewport"></div><div class="survey-setup-screws">${['A','B','C'].map((label,index) => `<label>Screw ${label}<div><button type="button" data-screw-less="${index}" aria-label="Decrease screw ${label}">-</button><input type="range" data-screw="${index}" min="-12" max="12" step="1" aria-label="Screw ${label}"/><button type="button" data-screw-more="${index}" aria-label="Increase screw ${label}">+</button></div></label>`).join('')}</div><p class="survey-setup-status" role="status" aria-live="polite"></p><div class="actions"><button type="button" data-check-bubble>Check bubble</button></div>`;
  host.append(root);
  const inputs = [...root.querySelectorAll<HTMLInputElement>('[data-screw]')];
  const status = root.querySelector<HTMLElement>('[role="status"]')!;
  const turn = (index: SurveyScrewIndex, step: number) => {
    if (!disposed) initial.onTurn(index, Math.min(12, Math.max(-12, step)));
  };
  const view = createSurveySetupView(root.querySelector<HTMLElement>('.survey-setup-viewport')!, {setup, onTurn: turn});
  const setSetup = (next: LevelSetup) => {
    if (disposed) return;
    setup = next;
    view.setSetup(next);
    inputs.forEach((input,index) => {
      input.value = String(next.screws[index]);
      root.querySelector<HTMLButtonElement>(`[data-screw-less="${index}"]`)!.disabled = next.screws[index] === -12;
      root.querySelector<HTMLButtonElement>(`[data-screw-more="${index}"]`)!.disabled = next.screws[index] === 12;
    });
    status.textContent = surveyBubble(next).centred ? 'Bubble centred.' : 'Bubble off centre.';
  };
  inputs.forEach((input,index) => {
    const screw = index as SurveyScrewIndex;
    input.addEventListener('input', () => turn(screw, Number(input.value)), {signal:abort.signal});
    root.querySelector(`[data-screw-less="${index}"]`)!.addEventListener('click', () => turn(screw, setup.screws[index]-1), {signal:abort.signal});
    root.querySelector(`[data-screw-more="${index}"]`)!.addEventListener('click', () => turn(screw, setup.screws[index]+1), {signal:abort.signal});
  });
  root.querySelector('[data-check-bubble]')!.addEventListener('click', () => {if (!disposed) initial.onCheck();}, {signal:abort.signal});
  setSetup(setup);
  return {setSetup, dispose:() => {if(disposed)return;disposed=true;abort.abort();view.dispose();root.remove();}};
}

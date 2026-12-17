import type { RiverWorld } from './world3d';
import type { PhotoRecord, VisitState } from './domain/types';
import { createInitialVisitState, formatMetres, formatTime, markScoreSubmitted, parseGaugeReading } from './domain/state';
import { calculateScore } from './domain/score';
import { calculateSurveyChecks, createLevelBookRows, SURVEY_BOOK_FIXTURE } from './domain/survey';
import { SITE, SURVEY_MARKS, isFieldSite, type SitePoint, type SiteId } from './site';
import { applyVisitAction, currentSectionDepthMetres, readingRows, photoViews, type ReadingRow, type VisitAction } from './visit';
import { loggerDisplayStrings } from './logger-display';
import { capturePhoto } from './photography';
import { fishingResult, meterQuip, recorderFinding } from './discoveries';
import { FieldMinimap } from './minimap';
import type { CurrentMeterViewer } from './current-meter-viewer';
import { RULES_VERSION, RULES_UPDATE_MESSAGE, RUN_ID_PREFIX } from './rules-version';
import { initialHs40State, operateHs40, type Hs40Action, type Hs40State } from './hs40-operations';
import { hs40LiveView, renderHs40Panel } from './hs40-interface';
import { rawHeadScaleSvg, waterAboveGcoTopMm, RAW_HEAD_REFERENCE } from './raw-head';
import { createSurveyScope, type SurveyScopeHandle } from './survey-scope';
import { createSurveyWaterDepth, type SurveyWaterDepthHandle } from './survey-water-depth';
import { createSurveySetup, type SurveySetupHandle } from './survey-setup';
import { expectedLevelReading, expectedLevelWaterDepth, fieldLevelDistances, fieldSightTarget, fieldLevelResults, fieldLevelRows, fieldSetupComplete, isWaterLevelSight, levelSightChecked, levellingForSight, staffPlumbForSight, staffSightChecked, levelSightComplete, levelSightLabel, LEVEL_SIGHTS, type LevelSightId } from './field-survey';
import {surveyDistanceBook} from './survey-distance-book';
import {horizontalSightDistance} from './survey-occupation';
import { adjacentPhotoId, photoSwipeDirection } from './photo-gallery';

type Page = 'records' | 'levels' | 'gauging' | 'photos';
type ReadingKind = 'staff' | 'logger';
type StationPart = 'logger' | 'hs40' | 'sensor' | 'solar';
type ScoreRow = { name: string; alias?: string; score: number; createdAt: string };
type Run = { runId: string; token: string; startedAt: string; rulesVersion: string };
type SitePhoto = PhotoRecord & { image?: string };
const esc = (text: unknown) => String(text ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const number = (mm: number | null) => mm === null ? '' : (mm / 1000).toFixed(3);
const icons: Record<string, string> = {
  book: '<path d="M4 4h6a3 3 0 0 1 3 3v14a4 4 0 0 0-3-2H4zM20 4h-4a3 3 0 0 0-3 3m7-3v15h-4a4 4 0 0 0-3 2"/>',
  scores: '<path d="M5 9H2V4h4m12 5h4V4h-4M6 3h12v5c0 4-3 6-6 6S6 12 6 8zM12 14v5m-5 2h10"/>',

  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
};
const icon = (name: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] ?? ''}</svg>`;
const button = (action: string, label: string, disabled = false, style = 'secondary', value?: string) => `<button type="button" class="${style}" data-action="${esc(action)}"${value === undefined ? '' : ` data-value="${esc(value)}"`}${disabled ? ' disabled' : ''}>${esc(label)}</button>`;
const photoButton = (state: VisitState, id: string, label = 'Photograph') => {
  const retained = state.photos.some(photo => photo.id === id);
  return button('photo', label, retained, 'quiet small', id);
};

/** Directory entry URLs are canonicalised with a trailing slash by the host. */
export function resolveApiUrl(path: string, documentUrl: string, appBase = './'): string {
  return new URL(path.replace(/^\/+/, ''), new URL(appBase, documentUrl)).href;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(resolveApiUrl(path, document.baseURI, import.meta.env.BASE_URL), { ...options, headers: { 'Content-Type': 'application/json', ...options.headers }, signal: AbortSignal.timeout(5500) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : 'The score service is unavailable.');
  return data as T;
}

export class FieldInterface {
  private root = document.querySelector<HTMLElement>('#interface')!;
  private panel: HTMLElement;
  private bubble: HTMLButtonElement;
  private bubbleHalf = 120;
  private dialog: HTMLDialogElement;
  private toastElement: HTMLElement;
  private state: VisitState = createInitialVisitState();
  private actions: VisitAction[] = [];
  private run: Run | null = null;
  private active = false;
  private nearby: SitePoint | null = null;
  private openSite: SitePoint | null = null;
  private gaugeView = false;
  private stationPart: StationPart = 'logger';
  private panelSections = new Map<string, boolean>();
  private panelLayoutKey = '';
  private panelResizeObserver = new ResizeObserver(() => { this.panelLayoutKey = ''; });
  private page: Page = 'records';
  private bookScroll: Record<Page, number> = { records: 0, levels: 0, gauging: 0, photos: 0 };
  private bookSections = new Map<string, boolean>();
  private snapshotIndex = -1;
  private surveyScope: SurveyScopeHandle | null = null;
  private surveyWaterDepth: SurveyWaterDepthHandle | null = null;
  private surveySetup: SurveySetupHandle | null = null;
  private surveyViewRevision = 0;
  private surveyInspectionActive = false;
  private placingSurveySetup:1|2|null=null;
  private entryDrafts: Record<string, string | undefined> = {};
  private photoPending = false;
  private visitGeneration = 0;
  private viewedPhotoId = '';
  private photoImmersive = false;
  private photoTouchStart: { x: number; y: number } | null = null;
  private photoIgnoreClickUntil = 0;
  private reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private soundEnabled = true;
  private soundVolume = .65;
  private toastTimer = 0;
  private meterQuipCount = 0;
  private scoreRows: ScoreRow[] = [];
  private scope: 'local' | 'global' = 'local';

  private scoresAvailable = false;
  private scoreError = '';

  private returnFocus: HTMLElement | null = null;
  private returnFocusControl: { ui?: string; action?: string; value?: string } | null = null;
  private dialogKind = '';
  private minimap = new FieldMinimap();
  private currentMeterViewer: CurrentMeterViewer | null = null;
  private meterViewerRequest = 0;
  private hs40: Hs40State = initialHs40State();
  private hs40Feedback = '';
  private hs40Expanded = false;
  private spotDisplaySection: 'shallow' | 'deep' | '' = '';
  private spotDisplayUntil = 0;
  private spotDisplayTimer = 0;

  constructor(private world: RiverWorld) {
    this.root.innerHTML = `<header class="hud" hidden><div class="wordmark">Hydrographer<span class="site-label">000902 · Tavi Creek at Noli</span></div><nav class="hud-actions" aria-label="Field tools"><button data-ui="notebook" title="Field book (N)" aria-label="Field book">${icon('book')}<span class="button-label">Field book</span></button><button data-ui="scores" title="High scores" aria-label="Scores">${icon('scores')}<span class="button-label">Scores</span></button><button data-ui="help" class="icon help-button" title="Help" aria-label="Help"><span aria-hidden="true">?</span></button></nav></header><button class="bubble" hidden></button><section class="context-panel" role="dialog" aria-modal="true" aria-labelledby="panel-title" hidden></section><dialog aria-labelledby="dialog-title"></dialog><div class="toast" role="status" aria-live="polite" hidden></div>`;
    this.panel = this.root.querySelector('.context-panel')!;
    this.bubble = this.root.querySelector('.bubble')!;
    this.dialog = this.root.querySelector('dialog')!;
    this.toastElement = this.root.querySelector('.toast')!;
    this.world.setAnchoredInspectionTools(true);
    this.root.append(this.minimap.element);
    this.bubble.addEventListener('click', () => this.placingSurveySetup?this.showSurveyPlacement(this.placingSurveySetup):this.openContext());
    this.root.addEventListener('click', event => this.handleClick(event));
    this.root.addEventListener('submit', event => this.handleSubmit(event));
    this.root.addEventListener('change', event => this.handleChange(event));
    this.root.addEventListener('input', event => {
      const input = event.target as HTMLInputElement;
      const form = input.closest<HTMLFormElement>('form[data-field]');
      if (input.name === 'reading' && form?.dataset.field) this.entryDrafts[form.dataset.field] = input.value;
      if (input.name === 'rawHead' && input.closest('form[data-raw-head]')) this.entryDrafts.rawHead = input.value;
      const instrumentForm=input.closest<HTMLFormElement>('form[data-instrument-observation]');
      if(instrumentForm)this.entryDrafts[instrumentForm.dataset.instrumentObservation!]=input.value;
      const spotForm = input.closest<HTMLFormElement>('form[data-spot-section]');
      if (spotForm?.dataset.spotSection && input.name) this.entryDrafts[`spot-${spotForm.dataset.spotSection}-${input.name}`] = input.value;
      if (input.dataset.setting === 'volume') { this.soundVolume = Number(input.value) / 100; this.world.setAudioVolume(this.soundVolume); }
    });
    this.root.addEventListener('keydown', event => {
      if (this.dialogKind === 'photo' && !event.ctrlKey && !event.metaKey && !event.altKey && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
        event.preventDefault(); event.stopPropagation();
        this.stepPhoto(event.key === 'ArrowRight' ? 1 : -1);
        return;
      }
      const tab = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-tab]');
      if (tab && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
        const pages: Page[] = ['records', 'levels', 'gauging', 'photos'];
        const index = pages.indexOf(tab.dataset.tab as Page);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? pages.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + pages.length) % pages.length;
        event.preventDefault(); event.stopPropagation(); this.showNotebook(pages[next]); return;
      }
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); this.closeOverlay(); return; }
      if (this.openSite || this.dialog.open || (event.target as HTMLElement).closest('input, select, button')) event.stopPropagation();
      if (event.key === 'Tab' && this.openSite && !this.dialog.open) this.trapPanelFocus(event);
    });
    this.dialog.addEventListener('cancel', event => { event.preventDefault(); this.closeDialog(); });
    this.dialog.addEventListener('touchstart', event => {
      this.photoTouchStart = this.dialogKind === 'photo' && event.touches.length === 1 && (event.target as HTMLElement).closest('.photo-stage')
        ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null;
    }, { passive: true });
    this.dialog.addEventListener('touchcancel', () => { this.photoTouchStart = null; });
    this.dialog.addEventListener('touchend', event => {
      const start = this.photoTouchStart; this.photoTouchStart = null;
      if (!start || this.dialogKind !== 'photo' || event.touches.length || !event.changedTouches.length) return;
      const direction = photoSwipeDirection(event.changedTouches[0].clientX - start.x, event.changedTouches[0].clientY - start.y);
      if (direction) {
        event.preventDefault();
        this.photoIgnoreClickUntil = performance.now() + 400;
        this.stepPhoto(direction);
      }
    }, { passive: false });
    window.addEventListener('keydown', event => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === 'Escape') { this.closeOverlay(); return; }
      if (this.dialog.open || this.openSite || !this.active || (event.target as HTMLElement).closest('input, textarea, select')) return;
      if (event.key.toLowerCase() === 'n') { event.preventDefault(); this.showNotebook(); }
      if (event.key.toLowerCase() === 'c') { event.preventDefault(); void this.captureNearby(); }
    });
    window.addEventListener('resize', () => { this.panelLayoutKey='';this.positionPanel(); });
    this.world.onContext = (site,screen) => {
      this.minimap.update(this.world.getMinimapState());
      this.nearby = site;
      if(this.placingSurveySetup&&!this.state.activeLevelRun)this.placingSurveySetup=null;
      if(this.placingSurveySetup&&this.active&&!this.dialog.open&&!this.openSite&&!this.state.finished){
        this.bubble.hidden=false;
        const label=`Place setup ${this.placingSurveySetup}`;
        if(this.bubble.dataset.contextName!==label){this.bubble.dataset.contextName=label;this.bubble.innerHTML=`${label} <kbd>E</kbd>`;this.bubble.setAttribute('aria-label',label);this.bubbleHalf=this.bubble.offsetWidth/2+12;}
        this.bubble.style.left=`${Math.round(Math.max(this.bubbleHalf,Math.min(innerWidth-this.bubbleHalf,screen.x)))}px`;
        this.bubble.style.top=`${Math.round(Math.max(90,Math.min(innerHeight-60,screen.y)))}px`;
        return;
      }
      this.bubble.hidden = !site || !this.active || !!this.openSite || this.dialog.open || this.state.finished || this.photoPending;
      if (!this.bubble.hidden && site) {
        if (this.bubble.dataset.site !== site.id||this.bubble.dataset.contextName!==site.name) {
          this.bubble.dataset.site = site.id;
          this.bubble.dataset.contextName=site.name;
          this.bubble.innerHTML = `${esc(site.name)} <kbd>E</kbd>`;
          this.bubble.setAttribute('aria-label', `Inspect ${site.name}`);
          this.bubbleHalf = this.bubble.offsetWidth / 2 + 12;
        }
        const anchor = this.world.inspectionAnchor(site);
        const x=`${Math.round(Math.max(this.bubbleHalf,Math.min(innerWidth-this.bubbleHalf,anchor.x)))}px`,y=`${Math.round(Math.max(90,Math.min(innerHeight-60,anchor.top-18)))}px`;
        if(this.bubble.style.left!==x)this.bubble.style.left=x;
        if(this.bubble.style.top!==y)this.bubble.style.top=y;
      }
      if (this.openSite && !this.dialog.open) this.positionPanel();
    };
    this.world.onInteract = () => { if (!this.openSite && !this.dialog.open) {if(this.placingSurveySetup)this.showSurveyPlacement(this.placingSurveySetup);else this.openContext();} };
    this.world.onYowie = () => this.yowieEncounter();
    this.world.onSnake = () => this.snakeEncounter();
    this.world.onDropBear = () => this.dropBearEncounter();
    this.world.onFishingResult = message => { if(this.active&&!this.state.finished)this.toast(message); };
    this.world.onHs40Action = action => this.performHs40(action);
    this.world.onHs40ZoomChange = () => {
      if (this.openSite?.id === 'shelter') { this.stationPart = this.world.stationFocus() ?? 'logger'; this.renderPanel(); }
    };
    this.world.onSiteHistory=()=>this.showSiteHistory();
    this.world.setVisit(this.state);
    this.world.setHs40State(this.hs40);
    this.world.setReducedMotion(this.reducedMotion);
    window.setInterval(() => this.refreshHs40Live(), 350);
  }

  showWelcome(): void {
this.showDialog('welcome', 'Hydrographer', `<h1>A Day on the River</h1><p>Routine site visits rarely turn out routine. Can you pick up all the problems?</p><button class="start" data-ui="start">Begin visit</button><dl class="instructions"><dt>Walk</dt><dd>Click or tap the ground. WASD or arrows.</dd><dt>Look around</dt><dd>Hold the mouse wheel and drag to rotate or tilt.</dd><dt>Zoom</dt><dd>Scroll the wheel or pinch with two fingers.</dd><dt>Field book</dt><dd>Press N to record observations. C takes a photo.</dd></dl>`, true);
  }

  private async beginVisit(): Promise<void> {
    const generation = this.invalidatePendingVisit();
    this.active = false; this.openSite = null; this.panel.hidden = true;
    this.gaugeView = false; this.world.inspectGauge(false); this.updateHud();
    void this.world.unlockAudio();
    this.world.setAudioEnabled(this.soundEnabled); this.world.setAudioVolume(this.soundVolume);
    const start = this.dialog.querySelector<HTMLButtonElement>('[data-ui="start"]');
    if (start) { start.disabled = true; start.textContent = 'Opening field record...'; }
    this.run = null;
    let run: Run | null = null;
    try {
      run = await request<Run>('/api/runs', { method: 'POST', body: JSON.stringify({ rulesVersion: RULES_VERSION }) });
      if (run.rulesVersion !== RULES_VERSION) throw new Error(RULES_UPDATE_MESSAGE);
    } catch (error) {
      if (generation !== this.visitGeneration) return;
      if (error instanceof Error && error.message === RULES_UPDATE_MESSAGE) {
        this.showDialog('updated', 'Game updated', `<p class="notice">${esc(RULES_UPDATE_MESSAGE)}</p>`, true);
        return;
      }
      // Network outages still permit an unscored local visit.
      run = null;
    }
    if (generation !== this.visitGeneration) return;
    this.run = run;
    this.state = createInitialVisitState(this.run ? { now: new Date(this.run.startedAt), runId: this.run.runId }
      : { runId: `${RUN_ID_PREFIX}${crypto.randomUUID()}` });
    this.actions = []; this.entryDrafts = {}; this.active = true;
    this.placingSurveySetup=null;
    this.hs40 = initialHs40State(); this.hs40Feedback = ''; this.hs40Expanded = false;
    this.snapshotIndex = -1; this.page = 'records'; this.viewedPhotoId = '';
    this.openSite = null; this.panel.hidden = true; this.gaugeView = false;
    this.world.inspectGauge(false); this.world.setVisit(this.state); this.world.setHs40State(this.hs40);
    this.closeDialog(); this.updateHud();
    if (!this.run) this.toast('Shared scores are unavailable. You can still play.');
  }

  private updateHud(): void {
    this.root.querySelector<HTMLElement>('.hud')!.hidden = !this.active;
    this.syncPause();
  }

  private invalidatePendingVisit(): number {
    this.disposeSurveyScope();
    this.disposeMeterViewer();
    this.visitGeneration++; this.photoPending = false;
    clearTimeout(this.toastTimer); this.toastElement.hidden = true;
    clearTimeout(this.spotDisplayTimer); this.spotDisplaySection = ''; this.spotDisplayUntil = 0;
    return this.visitGeneration;
  }

  private yowieEncounter(): void {
    this.endVisitOnEncounter('yowie', 'Yowie!', 'You wandered into yowie country. This visit is over.');
  }

  private snakeEncounter(): void {
    this.endVisitOnEncounter('snake', 'Snake!', 'You stepped on a snake. This visit is over.');
  }

  private dropBearEncounter(): void {
    this.endVisitOnEncounter('drop-bear', 'Drop bear!', 'The mythical drop bear found you. This visit is over.');
  }

  private endVisitOnEncounter(kind: string, title: string, message: string): void {
    if (!this.active || this.state.finished) return;
    this.invalidatePendingVisit();
    this.run = null; this.actions = []; this.entryDrafts = {};
    this.active = false; this.openSite = null; this.panel.hidden = true; this.gaugeView = false;
    this.world.inspectGauge(false); this.updateHud();
    this.showDialog(kind, title, `<p>${esc(message)}</p><button class="start" data-ui="start">Try again</button>`);
  }

  private syncPause(): void {
    const paused = !this.active || this.dialog.open || !!this.openSite || this.state.finished || this.photoPending;
    this.world.setPaused(paused);
    this.minimap.setVisible(!paused);
  }

  private openContext(): void {
    if (!this.active || !this.nearby || this.dialog.open || this.state.finished) return;
    this.openSite = this.nearby;
    this.stationPart = 'logger';
    const occupationContext=this.nearbyLevelSetup()!==null&&['benchmark','benchmark-2'].includes(this.openSite.id);
    if (!occupationContext&&isFieldSite(this.openSite.id) && !this.state.inspected[this.openSite.id]) this.act('inspect', undefined, false);
    this.gaugeView = this.openSite.id === 'gauge';
    if(this.openSite.id==='shelter')this.world.inspectStation();
    else if(!occupationContext&&(this.openSite.id==='benchmark'||this.openSite.id==='benchmark-2'))this.world.inspectSurveyMark(this.openSite.id);
    else if(this.openSite.id==='gco')this.world.inspectOrifice(this.state.rawHeadTool);
    else if(this.openSite.id==='lost-meter'||this.openSite.id==='flood-boot'||this.openSite.id==='field-diary'||this.openSite.id==='chart-recorder'||this.openSite.id==='signpost'||this.openSite.id==='old-cableway')this.world.inspectDiscovery(this.openSite.id);
    else this.world.inspectGauge(this.gaugeView);
    this.renderPanel(); this.panel.hidden = false; this.bubble.hidden = true;
    this.syncPause(); this.positionPanel();
    this.panel.querySelector<HTMLButtonElement>('.close')?.focus();
  }

  private closePanel(): void {
    this.openSite = null; this.panel.hidden = true; this.gaugeView = false;
    this.world.inspectGauge(false); this.syncPause();
    document.querySelector<HTMLCanvasElement>('#world')?.focus();
  }

  private positionPanel(): void {
    if (!this.openSite || this.panel.hidden) return;
    const margin = 12, top = 82, bottom = innerHeight - 18, gap = 12;
    const occupied: { x: number; y: number; width: number; height: number }[] = [];
    const clusters = Array.from(this.panel.querySelectorAll<HTMLElement>('[data-inspection-anchor]'));
    const anchors = clusters.map(cluster => this.world.inspectionAnchor(this.openSite!, cluster.dataset.inspectionAnchor as StationPart | 'object' | 'mount'));
    const gaugeAnchor=this.openSite.id==='gauge'&&this.gaugeView?anchors[0]:null;
    const sideRoom=gaugeAnchor?Math.max(gaugeAnchor.left-margin-gap,innerWidth-gaugeAnchor.right-margin-gap):Infinity;
    const compactGauge=sideRoom>=144&&sideRoom<272;
    this.panel.classList.toggle('gauge-compact',compactGauge);
    const gaugeWidth=`${Math.min(148,Math.floor(sideRoom))}px`;
    if(compactGauge&&this.panel.style.getPropertyValue('--gauge-tool-width')!==gaugeWidth)this.panel.style.setProperty('--gauge-tool-width',gaugeWidth);
    const layoutKey=`${innerWidth},${innerHeight}|${anchors.map(a=>[a.left,a.right,a.top,a.bottom].map(Math.round).join(',')).join('|')}`;
    if(this.panelLayoutKey===layoutKey)return;
    this.panelLayoutKey=layoutKey;
    const overlap = (a: {x:number;y:number;width:number;height:number}, b: {x:number;y:number;width:number;height:number}) =>
      Math.max(0, Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x)) * Math.max(0, Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y));
    clusters.forEach((cluster, index) => {
      const anchor = anchors[index], width = cluster.offsetWidth, height = cluster.offsetHeight;
      const candidates = [
        {x:anchor.right+gap,y:anchor.y-height/2},
        {x:anchor.left-width-gap,y:anchor.y-height/2},
        {x:anchor.x-width/2,y:anchor.bottom+gap},
        {x:anchor.x-width/2,y:anchor.top-height-gap},
      ];
      if(cluster.classList.contains('inspection-title'))candidates.unshift(candidates.pop()!);
      const ranked = candidates.map((point, preference) => {
        const x=Math.max(margin,Math.min(innerWidth-width-margin,point.x)),y=Math.max(top,Math.min(bottom-height,point.y));
        const rect={x,y,width,height};
        const equipmentOverlap=anchors.reduce((sum,a)=>sum+overlap(rect,{x:a.left,y:a.top,width:a.right-a.left,height:a.bottom-a.top}),0);
        return {rect,score:equipmentOverlap*8+occupied.reduce((sum,r)=>sum+overlap(rect,r)*20,0)+Math.hypot(x-point.x,y-point.y)*4+preference};
      }).sort((a,b)=>a.score-b.score);
      const rect=ranked[0].rect;
      cluster.style.left=`${Math.round(rect.x)}px`;cluster.style.top=`${Math.round(rect.y)}px`;
      occupied.push(rect);
    });
  }

  private renderPanel(): void {
    if (!this.openSite) return;
    if (this.openSite.id === 'shelter') this.hs40Expanded = this.panel.querySelector<HTMLDetailsElement>('details[data-hs40]')?.open ?? this.hs40Expanded;
    this.panel.querySelectorAll<HTMLDetailsElement>('details[data-tool]').forEach(details=>this.panelSections.set(`${this.openSite!.id}/${details.dataset.tool}`,details.open));
    const scroll = this.panel.querySelector<HTMLElement>('.inspection-tools')?.scrollTop ?? 0;
    const active = document.activeElement instanceof HTMLElement && this.panel.contains(document.activeElement) ? document.activeElement : null;
    const action = active?.dataset.action;
    const ui = active?.dataset.ui;
    const value = active?.dataset.value;
    const content=this.panelContent(this.openSite.id);
    const heading=`<header class="panel-head"><h2 id="panel-title" tabindex="-1">${esc(this.openSite.name)}</h2><button class="close" data-ui="close-panel" aria-label="Close ${esc(this.openSite.name)}">×</button></header>`;
    this.panel.dataset.site=this.openSite.id;
    this.panel.innerHTML = this.openSite.id==='shelter'
      ? `${content}<div class="inspection-cluster inspection-title" data-inspection-anchor="object">${heading}${this.world.isHs40Zoomed()?'<button class="quiet small" data-ui="hs40-back">Back to cabinet</button>':''}</div>`
      : `<div class="inspection-cluster inspection-tools" data-inspection-anchor="object">${heading}${content?`<div class="panel-body">${content}</div>`:''}</div>`;
    if(this.openSite.id==='vehicle')this.panel.querySelectorAll<HTMLElement>('.panel-body>section').forEach((section,index)=>{
      const title=section.querySelector('h3');if(!title)return;
      const details=document.createElement('details'),summary=document.createElement('summary');
      details.className='tool-disclosure';details.dataset.tool=`kit-${index}`;
      summary.textContent=title.textContent;title.remove();details.append(summary,...Array.from(section.childNodes));section.replaceWith(details);
    });
    this.panel.querySelectorAll<HTMLDetailsElement>('details[data-tool]').forEach(details=>{details.open=this.panelSections.get(`${this.openSite!.id}/${details.dataset.tool}`)??false;});
    this.panelLayoutKey='';this.panelResizeObserver.disconnect();
    this.panel.querySelectorAll<HTMLElement>('.inspection-cluster').forEach(cluster=>this.panelResizeObserver.observe(cluster));
    if (active && !this.dialog.open) {
      const replacement = action
        ? this.panel.querySelector<HTMLElement>(`[data-action="${CSS.escape(action)}"]${value ? `[data-value="${CSS.escape(value)}"]` : ''}:not(:disabled)`)
        : ui ? this.panel.querySelector<HTMLElement>(`[data-ui="${CSS.escape(ui)}"]${value?`[data-value="${CSS.escape(value)}"]`:''}:not(:disabled)`) : null;
      (replacement ?? this.panel.querySelector<HTMLElement>('#panel-title'))?.focus({ preventScroll: true });
    }
    const toolScroll=this.panel.querySelector<HTMLElement>('.inspection-tools');if(toolScroll)toolScroll.scrollTop=scroll;
    this.positionPanel();
  }

  private panelContent(site: SiteId): string {
    const s = this.state;
    const equipment = s.carriedGaugingMethod === 'adv' ? 'ADV / FlowTracker' : s.carriedGaugingMethod === 'adcp' ? 'ADCP / Surfbee' : 'None';
    const noteButton = '<button data-ui="note-reading">Record level</button>';
    const photos = (ids: [string, string][]) => `<section><div class="actions">${ids.map(([id, label]) => photoButton(s, id, label)).join('')}</div></section>`;
    switch (site) {
      case 'vehicle': return `
        <section><h3>Gauging kit</h3><dl class="data-list"><dt>Carried</dt><dd>${equipment}</dd><dt>Field meter</dt><dd>${s.gauging.fieldMeterCarried ? 'Carried' : 'In vehicle'}</dd></dl>
          <div class="actions">${button('select-adv', 'Take ADV / FlowTracker', s.carriedGaugingMethod === 'adv')}${button('select-adcp', 'Take ADCP / Surfbee', s.carriedGaugingMethod === 'adcp')}${button('take-field-meter', 'Take temperature / conductivity meter', s.gauging.fieldMeterCarried)}${button('return-equipment', 'Return kit', !s.carriedGaugingMethod, 'quiet')}</div></section>
        <section><h3>Level kit</h3><dl class="data-list"><dt>Carried</dt><dd>${s.surveyKitCarried ? 'Optical level, tripod and staff' : 'None'}</dd></dl><div class="actions">${button('take-level-kit', 'Take level kit', s.surveyKitCarried)}${button('return-level-kit', 'Return level kit', !s.surveyKitCarried || !!s.activeLevelRun, 'quiet')}</div></section>
        <section><h3>Raw-head kit</h3><dl class="data-list"><dt>Carried</dt><dd>${s.rawHeadTool === 'staff' ? 'Survey staff' : s.rawHeadTool === 'tape' ? 'Metric tape' : 'None'}</dd></dl><div class="actions">${button('take-raw-tape', 'Take metric tape', s.rawHeadTool === 'tape')}${button('take-survey-staff', 'Take survey staff', s.rawHeadTool === 'staff')}${button('return-raw-tool', 'Return measuring tool', s.rawHeadTool === null, 'quiet')}</div></section>
        <section><h3>Sensor inventory</h3><dl class="data-list">
          <dt>RV-204</dt><dd>${esc(s.instrument.records['RV-204'].location)}</dd>
          <dt>RV-101</dt><dd>${s.instrument.removedInstrumentReturned ? 'Out of service, in vehicle' : esc(s.instrument.records['RV-101'].location)}</dd></dl>
          <div class="actions">${button('select-spare', 'Take spare sensor', !!s.instrument.selectedSpareId || s.instrument.exchangeComplete)}${button('return-instrument', 'Return removed sensor', !s.instrument.exchangeComplete || s.instrument.removedInstrumentReturned)}</div></section>
        <section><div class="actions">${photoButton(s, 'surroundings', 'Photograph site')}<button class="secondary" data-ui="notebook">Field book</button><button data-ui="close-visit">Close visit</button></div></section>`;
      case 'shelter': {
        const labels:Record<StationPart,string>={logger:'iRIS 270',hs40:'HS40',sensor:'WL3100',solar:'Victron'};
        const content:Record<StationPart,string>={
          logger:`<div class="actions">${noteButton}<button class="quiet" data-ui="notebook">Field book</button></div><details class="tool-disclosure"><summary>Keypad</summary><div class="actions">${(['up','down','left','right','enter'] as const).map(key=>`<button data-ui="iris-key" data-value="${key}" aria-label="iRIS ${key}">${{up:'Up',down:'Down',left:'Back',right:'Open',enter:'Enter'}[key]}</button>`).join('')}</div></details><details class="tool-disclosure"><summary>Photograph</summary><div class="actions">${photoButton(s,`cabinet-${s.instrument.installedId}`,'Cabinet')}${photoButton(s,'shelter','Shelter')}</div></details>`,
          solar:'',
          hs40:renderHs40Panel(this.hs40,performance.now(),this.hs40Expanded,this.hs40Feedback).replace('<summary>Keyboard controls</summary>','<summary>Valves and test port</summary>'),
          sensor:`<dl class="data-list"><dt>Sensor</dt><dd>${esc(s.instrument.installedId)}</dd><dt>Certificate due</dt><dd>${esc(s.instrument.records[s.instrument.installedId].certificateDue)}</dd></dl><div class="actions">${button('inspect-instrument','Check identity / certificate',s.instrument.inspectionComplete)}${button('exchange-instrument','Exchange sensor',!s.instrument.selectedSpareId||s.instrument.exchangeComplete)}${button('verify-instrument','Check installed sensor',!s.instrument.exchangeComplete||s.instrument.postCheckComplete)}</div>`,
        };
        const focus=this.world.stationFocus(),parts:StationPart[]=focus?[focus]:['logger','hs40','sensor','solar'];
        return parts.map(part=>`<section class="inspection-cluster ${focus===part?'inspection-tools instrument-tools':'instrument-target'}" data-inspection-anchor="${part}"><button class="instrument-label" data-ui="station-part" data-value="${part}" aria-expanded="${focus===part}">${labels[part]}</button>${focus===part?content[part]+'<div class="actions"><button class="quiet" data-ui="cabinet-overview">Cabinet</button></div>':''}</section>`).join('')+(focus?'':'<section class="inspection-cluster instrument-target" data-inspection-anchor="history"><button data-ui="site-history">Site record</button></section>');
      }
      case 'benchmark': case 'benchmark-2': {
        const first = site === 'benchmark';
        const occupationSetup=this.nearbyLevelSetup();
        if(s.activeLevelRun?.occupations&&occupationSetup!==null)return `<div class="actions"><button class="secondary" data-ui="survey-scope">Use level</button><button class="quiet" data-ui="level-book">Level book</button></div>`;
        const surveyReason = !s.surveyKitCarried ? 'Level kit is in the vehicle.'
          : !s.activeLevelRun && !first ? 'No level run started at BMGS000902.'
          : s.activeLevelRun?.occupations?.[1]&&!fieldSetupComplete(s.activeLevelRun,1) ? 'Return to setup 1 to finish its sights.' : '';
        const markMm=first?Math.round(SURVEY_MARKS.benchmark.contactElevation*1000):2500;
        const moveSecond=!!s.activeLevelRun?.occupations&&fieldSetupComplete(s.activeLevelRun,1)&&!s.activeLevelRun.occupations[2];
        return `<dl class="data-list"><dt>Survey point</dt><dd>${first ? 'Recessed pin beneath cover' : 'Bolt head in bedrock'}</dd><dt>RL, gauge</dt><dd>${formatMetres(markMm)}</dd><dt>RL, AHD</dt><dd>${formatMetres(SURVEY_BOOK_FIXTURE.gaugeZeroAhdMm+markMm)}</dd></dl>
          <div class="actions"><button class="secondary" data-ui="survey-scope"${surveyReason ? ' disabled aria-describedby="survey-availability"' : ''}>${s.activeLevelRun ? 'Continue level run' : 'Set up level'}</button><button class="quiet" data-ui="level-book">Level book</button></div>
          ${moveSecond?'<div class="actions"><button data-ui="survey-move" data-setup="2">Move level to setup 2</button></div>':''}${surveyReason ? `<p id="survey-availability" class="small-text muted">${surveyReason}</p>` : ''}
          ${photos([[site, 'Photograph mark']])}`;
      }
      case 'gauge': {
        const id = this.gaugePhotoId();
        return `<div class="actions">${noteButton}${photoButton(s,id,'Photograph')}</div><div class="actions"><button class="quiet small" data-ui="gauge-view">${this.gaugeView?'Site view':'Inspect waterline'}</button><button class="quiet small" data-ui="level-book">Level book</button></div>
          <details class="tool-disclosure" data-tool="plate"><summary>Plate mounting <span>${s.adjustmentMm>0?'+':''}${s.adjustmentMm} mm</span></summary><div class="actions">${button('adjust-up','Raise 8 mm',s.adjustmentAttempts>=8)}${button('adjust-down','Lower 8 mm',s.adjustmentAttempts>=8)}${button('undo-adjustment','Undo movement',s.previousAdjustmentMm===null,'quiet')}</div></details>`;
      }
      case 'gco': {
        const latest = s.rawHeadObservations.at(-1);
        return `<p class="small-text muted">${RAW_HEAD_REFERENCE}.</p>
          ${s.rawHeadTool ? `<div class="actions"><button class="quiet" data-ui="note-raw-head">Record height</button></div><div class="raw-head-view">${rawHeadScaleSvg(waterAboveGcoTopMm(s), s.rawHeadTool)}</div>` : '<p>Metric tape or survey staff required.</p>'}
          ${latest ? `<dl class="data-list"><dt>Last recorded</dt><dd>${formatMetres(latest.valueMm)} · ${formatTime(latest.timeMinutes)}</dd></dl>` : ''}`;
      }
      case 'shallow-section': case 'deep-section': {
        const deep = site === 'deep-section';
        const sectionId = deep ? 'deep' : 'shallow';
        const last = s.gauging.attempts.filter(a => a.sectionId === sectionId).at(-1);
        const spot = s.gauging.spotChecks[sectionId];
        const measuring = !!spot && this.spotDisplaySection === sectionId && performance.now() < this.spotDisplayUntil;
        const meterReady = s.gauging.fieldMeterCarried && s.carriedGaugingMethod === (deep ? 'adcp' : 'adv');
        return `<dl class="data-list"><dt>Maximum depth</dt><dd>${currentSectionDepthMetres(s, deep ? 'deep' : 'shallow').toFixed(2)} m</dd>${deep ? '' : '<dt>Reference velocity</dt><dd>0.40 m/s</dd>'}<dt>Carried instrument</dt><dd>${equipment}</dd></dl>
          <section><h3>Field meter</h3><div class="actions">${button('observe-spot-check', 'Immerse probe', !meterReady || !!spot)}</div>
            ${measuring ? '<p class="small-text muted" role="status">Probe in water. Reading settling...</p>' : spot ? `<div class="spot-meter" role="group" aria-label="Stable field-meter readings"><span class="spot-meter-head">FIELD METER · STABLE</span><div><strong>${spot.conductivityMicroSPerCm.toFixed(0)}</strong><span>µS/cm</span></div><div><strong>${spot.referenceTemperatureC.toFixed(1)}</strong><span>°C water</span></div></div><dl class="data-list"><dt>${deep ? 'ADCP' : 'FlowTracker2'} temperature</dt><dd>${spot.instrumentTemperatureC.toFixed(1)} °C</dd></dl><button class="quiet small" data-ui="note-spot">Field book</button>` : ''}</section>
          <section><h3>Gauging</h3><div class="actions">${deep ? button('check-adcp', 'Configuration / moving-bed check', s.gauging.adcpConfigurationChecked || s.carriedGaugingMethod !== 'adcp') : ''}${button('measure', `Deploy ${equipment === 'None' ? 'instrument' : equipment}`, !s.carriedGaugingMethod, 'primary')}</div>
            ${last ? `<dl class="data-list"><dt>Discharge</dt><dd>${last.numericalQm3s.toFixed(2)} m³/s</dd>${last.enteredLoggerMm === null || last.enteredLoggerMm === undefined ? '' : `<dt>Recorded logger</dt><dd>${formatMetres(last.enteredLoggerMm)}</dd>`}</dl>` : ''}</section>
          <section><div class="actions"><button class="quiet" data-ui="gauging-book">Result sheets</button>${button('compare-gauging', 'Compare measurements', s.gauging.independentCheckComplete || s.gauging.attempts.length < 2)}${button('review-gauging', 'Record review', s.gauging.reviewComplete || !s.gauging.attempts.length)}</div></section>
          ${photos([[site, 'Photograph section']])}`;
      }
      case 'control': return `<dl class="data-list"><dt>Bedrock control</dt><dd>${s.control.condition === 'original' ? 'Log present' : s.control.condition === 'cleared' ? 'Log removed' : 'Log retained and reported'}</dd>${s.control.condition === 'cleared' ? `<dt>Pool</dt><dd>${s.control.settled ? 'Lowered' : 'Draining'}</dd>` : ''}</dl>
        <section><div class="actions">${button('clear-control', 'Remove loose log', !!s.control.disposition)}${button('report-control', 'Leave and report', !!s.control.disposition)}${s.control.condition === 'cleared' ? button('settle-control', 'Wait for pool to drain', s.control.settled) : ''}${button('verify-control', 'Record post-check', !s.control.disposition || s.control.postCheckComplete)}</div></section>
        ${photos([[s.control.disposition ? 'control-after' : 'control-before', 'Photograph control']])}`;
      case 'fishing': return `<div class="actions">${button('fish', s.fishingCasts ? 'Cast again' : 'Cast a line')}</div>${s.fishingCasts ? `<p>${esc(fishingResult(s.fishingCasts))}</p>` : ''}`;
      case 'lost-meter': return `<div class="actions"><button data-ui="pick-up-meter">Pick up meter</button><button class="secondary" data-ui="spin-meter">Spin rotor</button></div>`;
      case 'flood-boot': return `<div class="actions"><button data-ui="tip-boot">Tip out boot</button></div>`;
      case 'field-diary': {
        const open=this.world.isDiscoveryOpen('diary'),page=this.world.diaryPage();
        return `<div class="actions"><button data-ui="open-diary">${open?'Close diary':'Open diary'}</button></div>${open?`<p class="small-text">Page ${page.index+1} of ${page.count}</p><div class="actions"><button class="secondary" data-ui="diary-prev"${page.index===0?' disabled':''}>Previous page</button><button class="secondary" data-ui="diary-next"${page.index===page.count-1?' disabled':''}>Next page</button></div>`:''}`;
      }
      case 'chart-recorder': {
        const open=this.world.isDiscoveryOpen('recorder'),step=this.world.recorderStep();
        return `${open?`<p>${esc(recorderFinding(step))}</p>`:''}<div class="actions"><button data-ui="open-recorder">${open?'Close recorder':'Open recorder'}</button>${open?`<button class="secondary" data-ui="advance-recorder"${step>=3?' disabled':''}>Wind chart</button>`:''}</div>`;
      }
      case 'signpost': return '';
      case 'old-cableway': return '';
    }
  }

  private gaugePhotoId(): string {
    return this.state.control.condition === 'cleared' ? 'gauge-post-control' : this.state.adjustmentMm !== 0 ? 'gauge-corrected' : 'gauge-range';
  }

  private act(type: string, value?: string | number, notify = true, fields: Partial<VisitAction> = {}): boolean {
    if (this.photoPending) { this.toast('The photo is still being prepared.'); return false; }
    const site = this.openSite ?? this.nearby;
    if (!site && !fields.site && type !== 'add-reading-row') { this.toast('Move near the relevant site asset.', true); return false; }
    const position = this.world.getPosition();
    const action: VisitAction = { ...fields, type, site: fields.site??site?.id ?? 'vehicle', ...position, ...(value === undefined ? {} : { value }) };
    try {
      const next = applyVisitAction(this.state, action);
      if (next === this.state) return true;
      this.state = next; this.actions.push(action); this.world.setVisit(this.state);
      if (next.finished || !next.activeLevelRun || next.activeLevelRun.revision !== next.observationRevision) this.disposeSurveyScope();
      if (type === 'observe-spot-check' && (site?.id === 'shallow-section' || site?.id === 'deep-section')) {
        this.spotDisplaySection = site.id === 'shallow-section' ? 'shallow' : 'deep';
        this.spotDisplayUntil = performance.now() + 2550;
        const generation = this.visitGeneration, runId = this.state.runId, section = site.id;
        clearTimeout(this.spotDisplayTimer);
        this.spotDisplayTimer = window.setTimeout(() => {
          if (this.visitGeneration === generation && this.state.runId === runId && this.openSite?.id === section && !this.panel.hidden) this.renderPanel();
        }, 2550);
      }
      this.updateHud(); this.renderPanel();
      if (notify && type !== 'observe-spot-check') this.toast('Recorded.');
      return true;
    } catch (error) { this.toast(error instanceof Error ? error.message : 'This action could not be recorded.', true); return false; }
  }

  private async captureNearby(explicitId?: string): Promise<void> {
    if (this.photoPending) return;
    if (this.state.finished) { this.showNotebook('photos'); return; }
    const site = this.openSite ?? this.nearby;
    if (!site || !isFieldSite(site.id)) { this.toast('Move near a site asset to frame an evidence view.'); return; }
    if (!this.state.inspected[site.id] && !this.act('inspect', undefined, false)) return;
    const id = explicitId ?? (site.id === 'vehicle' ? 'surroundings' : site.id === 'shelter' ? `cabinet-${this.state.instrument.installedId}` : site.id === 'gauge' ? this.gaugePhotoId() : site.id === 'control' ? this.state.control.disposition ? 'control-after' : 'control-before' : site.id);
    if (!photoViews[id]) { this.toast('The reference mark is recorded in the level book.'); return; }
    // The state, position and capture time belong to the shutter action. Loading
    // an illustration must not attach an earlier view to later field conditions.
    const snapshot = this.state;
    const generation = this.visitGeneration;
    const action: VisitAction = { type: 'photo', site: site.id, value: id, ...this.world.getPosition() };
    let captured: VisitState;
    try { captured = applyVisitAction(snapshot, action); }
    catch (error) { this.toast(error instanceof Error ? error.message : 'The photo could not be retained.', true); return; }
    this.photoPending = true; this.syncPause(); this.toast('Preparing photo...');
    try {
      const image = await capturePhoto(id, snapshot, () => this.world.capture());
      if (generation !== this.visitGeneration) return;
      if (!image?.startsWith('data:image/')) throw new Error('The photo could not be prepared. Try again.');
      const thumbnail = await this.thumbnail(image);
      if (generation !== this.visitGeneration) return;
      if (snapshot !== this.state) { this.toast('The visit changed before the photo was ready. Take it again.', true); return; }
      this.state = { ...captured, photos: captured.photos.map(photo => photo.id === id ? { ...photo, thumbnail, image } as SitePhoto : photo) };
      this.actions.push(action); this.world.setVisit(this.state);
      if (this.dialogKind === 'notebook' && this.page === 'photos') this.showNotebook('photos');
      this.toast('Photo retained in the field book.');
    } catch { if (generation === this.visitGeneration) this.toast('The photo could not be prepared. Try again.', true); }
    finally { if (generation === this.visitGeneration) { this.photoPending = false; this.syncPause(); this.updateHud(); this.renderPanel(); } }
  }

  private thumbnail(source: string): Promise<string> {
    return new Promise(resolve => {
      const image = new Image();
      image.onload = () => {
        const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = Math.round(640 * image.height / image.width);
        const context = canvas.getContext('2d');
        if (!context) { resolve(source); return; }
        context.drawImage(image, 0, 0, canvas.width, canvas.height); resolve(canvas.toDataURL('image/jpeg', .8));
      };
      image.onerror = () => resolve(source); image.src = source;
    });
  }

  private showNotebook(page: Page = this.page): void {
    const keepTabFocus = this.dialog.open && this.dialogKind === 'notebook';
    const changingPage = keepTabFocus && page !== this.page;
    const focusedTab = keepTabFocus && document.activeElement?.hasAttribute('data-tab');
    if(keepTabFocus)this.bookScroll[this.page]=this.dialog.querySelector<HTMLElement>('.book-page')?.scrollTop??0;
    this.page = page;
    const tabs = `<nav class="tabs book-tabs" role="tablist" aria-label="Field book pages">${(['records', 'levels', 'gauging', 'photos'] as Page[]).map(tab => `<button id="book-tab-${tab}" role="tab" data-tab="${tab}" aria-controls="book-page" aria-selected="${tab === page}" tabindex="${tab===page?0:-1}">${{ records: 'Visit sheet', levels: 'Level book', gauging: 'Gaugings', photos: 'Photos' }[tab]}</button>`).join('')}</nav>`;
    const content = page === 'records' ? this.recordPage() : page === 'levels' ? this.levelPage() : page === 'gauging' ? this.gaugingPage() : this.photoPage();
    this.showDialog('notebook', 'Field book', `${tabs}<section id="book-page" class="book-page" role="tabpanel" aria-labelledby="book-tab-${page}" tabindex="0">${content}</section>`);
    const sheet=this.dialog.querySelector<HTMLElement>('.book-page');if(sheet)sheet.scrollTop=this.bookScroll[page];
    this.dialog.querySelectorAll<HTMLDetailsElement>('details[data-book-section]').forEach(section => {
      section.addEventListener('toggle', () => this.bookSections.set(section.dataset.bookSection!, section.open));
    });
    sheet?.addEventListener('input', event => {
      const input = event.target as HTMLInputElement;
      const form = input.closest<HTMLFormElement>('form[data-entry-key]');
      if (!form) return;
      const inputs = Array.from(form.querySelectorAll<HTMLInputElement>('input'));
      const dirty = inputs.some(field => field.value !== field.dataset.savedValue);
      const status = form.querySelector<HTMLElement>('.entry-state');
      if (status) status.textContent = dirty ? 'Unsaved changes' : form.dataset.savedStatus ?? '';
      form.dataset.entryState = dirty ? 'draft' : 'saved';
      input.removeAttribute('aria-invalid');
      const error = form.querySelector<HTMLElement>('.entry-error');
      if (error) { error.textContent = ''; error.hidden = true; }
    });
    this.dialog.querySelectorAll<HTMLElement>('.table-wrap').forEach((table,index)=>{table.tabIndex=0;table.setAttribute('role','region');table.setAttribute('aria-label',`${page==='levels'?'Level book':'Gauging'} table${index?` ${index+1}`:''}`);});
    if (changingPage || focusedTab) this.dialog.querySelector<HTMLButtonElement>(`[data-tab="${page}"]`)?.focus({ preventScroll: true });
  }

  private focusBookEntry(kind: 'reading' | 'rawHead' | 'spot'): void {
    this.showNotebook('records');
    const section=(this.openSite??this.nearby)?.id==='deep-section'?'deep':'shallow';
    const selector=kind==='reading'?'form[data-field] input[name="reading"]:not(:disabled)':kind==='rawHead'?'input[name="rawHead"]:not(:disabled)':`form[data-spot-section="${section}"] input:not(:disabled)`;
    const inputs=Array.from(this.dialog.querySelectorAll<HTMLInputElement>(selector));
    const input=inputs.find(item=>item.value==='')??inputs[0];
    if (input) { const group=input.closest<HTMLDetailsElement>('details'); if(group)group.open=true; input.focus({preventScroll:true});input.select();input.scrollIntoView({block:'center'}); }
  }

  private bookSection(id: string, title: string, content: string, open = false, detail = ''): string {
    return `<details class="book-section" data-book-section="${id}"${(this.bookSections?.get(id) ?? open) ? ' open' : ''}><summary><span>${title}</span>${detail ? `<small>${esc(detail)}</small>` : ''}</summary><div class="book-section-body">${content}</div></details>`;
  }

  private entryError(input: HTMLInputElement, message: string): void {
    const form = input.closest('form');
    const error = form?.querySelector<HTMLElement>('.entry-error');
    if (error) { error.textContent = message; error.hidden = false; }
    else this.toast(message, true);
    input.setAttribute('aria-invalid', 'true'); input.focus();
  }

  private readingCell(row: ReadingRow, kind: ReadingKind): string {
    const observation = row[kind];
    const field = `${row.id}-${kind}`;
    const site = this.openSite ?? this.nearby;
    const required = kind === 'logger' ? 'shelter' : 'gauge';
    const writable = !this.state.finished && site?.id === required && this.state.inspected[required];
    const value = this.entryDrafts[field] ?? (observation ? number(observation.valueMm) : '');
    const savedValue = observation ? number(observation.valueMm) : '';
    const label = kind === 'staff' ? 'Staff gauge' : 'Logger gauge height';
    const savedStatus = observation ? `Saved ${formatTime(observation.timeMinutes)}` : writable ? '' : this.state.finished ? 'Not recorded' : kind === 'staff' ? 'Read at the staff gauge' : 'Read at the cabinet';
    const dirty = value !== savedValue;
    const phase = row.phase === 'intermediate' ? `Intermediate ${row.id.split('-').at(-1)}` : row.phase;
    return `<form class="sheet-cell reading-form" data-reading-row="${esc(row.id)}" data-kind="${kind}" data-field="${esc(field)}" data-entry-key="${esc(field)}" data-entry-state="${dirty?'draft':'saved'}" data-saved-status="${esc(savedStatus)}" novalidate>
      <label for="reading-${esc(field)}">${label}</label>
      <div class="sheet-value-row"><div class="input-wrap"><input id="reading-${esc(field)}" name="reading" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" maxlength="7" placeholder="0.000" value="${esc(value)}" data-saved-value="${esc(savedValue)}" aria-label="${esc(phase)} ${label.toLowerCase()}, metres" aria-describedby="state-${esc(field)} error-${esc(field)}"${writable ? '' : ' disabled'} required><span aria-hidden="true">m</span></div>
        ${!this.state.finished ? `<button class="small" type="submit" aria-label="Save ${esc(phase)} ${label.toLowerCase()}"${writable ? '' : ' disabled'}>Save</button>` : ''}
      </div><div class="entry-meta"><small class="entry-state" id="state-${esc(field)}">${esc(dirty?'Unsaved changes':savedStatus)}</small>${kind === 'logger' && observation?.ratingQm3s !== null && observation?.ratingQm3s !== undefined ? `<span class="rated-flow-inline">Rated flow <output>${observation.ratingQm3s.toFixed(2)}</output> m³/s</span>` : ''}</div><small class="entry-error" id="error-${esc(field)}" role="alert" hidden></small>
    </form>`;
  }

  private readingPair(row: ReadingRow, numbered = false): string {
    return `<div class="reading-pair"${numbered ? ` aria-label="Intermediate reading ${esc(row.id.split('-').at(-1))}"` : ''}>
      ${numbered ? `<h4>Reading ${esc(row.id.split('-').at(-1))}</h4>` : ''}
      <div class="sheet-fields">${this.readingCell(row, 'staff')}${this.readingCell(row, 'logger')}</div>
    </div>`;
  }

  private showSiteHistory():void {
    const s=this.state;
    this.showDialog('site-history','000902 - Site record',`<article class="visit-sheet"><h3>Tavi Creek at Noli</h3><dl class="data-list"><dt>Level system</dt><dd>HS40 / WL3100, iRIS 270</dd><dt>Reference</dt><dd>Fixed GCO lower interface</dd><dt>Orifice datum</dt><dd>-0.250 m, gauge datum</dd><dt>GCO height</dt><dd>0.110 m</dd><dt>Manual check</dt><dd>Height above GCO top + 0.110 m = raw head</dd></dl><h3>Site history</h3><p>Permanent survey mark BMGS000902. Bedrock reference TBM 01. GCO supported on driven galvanised posts.</p><h3>This visit</h3>${s.evidenceEvents.length?`<ul>${s.evidenceEvents.map(item=>`<li>${esc(item.time)}: ${esc(item.label)}. ${esc(item.detail)}</li>`).join('')}</ul>`:'<p>No site work recorded.</p>'}</article>`);
  }

  private instrumentEntry(action:string,label:string,unit:string,value:string,enabled:boolean,timeMinutes?:number):string {
    const draft=this.entryDrafts[action]??value;
    const status=timeMinutes!==undefined?`Saved ${formatTime(timeMinutes)}`:enabled?'':this.state.finished?'Not recorded':action==='record-corrected-head'?'Current GCO measurement required':'Read at the cabinet';
    return `<form class="instrument-entry" data-instrument-observation="${action}" data-entry-key="${action}" data-entry-state="${draft!==value?'draft':'saved'}" data-saved-status="${esc(status)}" novalidate><label for="${action}">${label}</label><div class="sheet-value-row"><div class="input-wrap"><input id="${action}" name="value" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" maxlength="7" placeholder="${unit==='m'?'0.000':'0.0'}" value="${esc(draft)}" data-saved-value="${esc(value)}" aria-label="${label}, ${unit==='m'?'metres':'volts'}" aria-describedby="state-${action} error-${action}"${enabled?'':' disabled'} required><span aria-hidden="true">${unit}</span></div><button class="small" type="submit" aria-label="Save ${label.toLowerCase()}"${enabled?'':' disabled'}>Save</button></div><small class="entry-state" id="state-${action}">${esc(draft!==value?'Unsaved changes':status)}</small><small class="entry-error" id="error-${action}" role="alert" hidden></small></form>`;
  }

  private recordPage(): string {
    const s = this.state, rows = readingRows(s);
    const arrival = rows.find(row => row.phase === 'arrival')!;
    const departure = rows.find(row => row.phase === 'departure')!;
    const intermediate = rows.filter(row => row.phase === 'intermediate');
    const canReview = ['vehicle', 'shallow-section', 'deep-section'].includes((this.openSite ?? this.nearby)?.id ?? '');
    const site = (this.openSite ?? this.nearby)?.id;
    const battery = (s.instrumentChecks??[]).filter(item=>item.kind==='battery').at(-1);
    const raw = (s.instrumentChecks??[]).filter(item=>item.kind==='raw').at(-1);
    const lastManual = s.rawHeadObservations.at(-1);
    const currentManual = lastManual?.revision === s.observationRevision;
    const canMeasure = !s.finished && site === 'gco' && !!s.rawHeadTool;
    const manualStatus = canMeasure ? '' : s.finished ? 'Not recorded' : 'Tape or staff required at the GCO';
    const item = (label: string, value: string | number) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`;
    return `<div class="visit-sheet">
      <section class="sheet-section"><header><h3>Arrival</h3></header>${this.readingPair(arrival)}</section>
      <section class="sheet-section"><header><h3>Intermediate</h3></header>${intermediate.map(row => this.readingPair(row, intermediate.length > 1)).join('')}
        ${!s.finished ? '<div class="add-reading"><button class="quiet small" data-ui="add-reading-row">Add reading</button></div>' : ''}</section>
      <section class="sheet-section"><header><h3>Departure</h3></header>${this.readingPair(departure)}</section>
      </div>
      ${this.bookSection('instruments','Instrument checks',`<div class="book-entry-grid">${this.instrumentEntry('record-battery','Battery voltage','V',battery?(battery.value/1000).toFixed(1):'',!s.finished&&site==='shelter',battery?.timeMinutes)}${this.instrumentEntry('record-instrument-raw','Instrument raw level','m',raw?(raw.value/1000).toFixed(3):'',!s.finished&&site==='shelter',raw?.timeMinutes)}</div>`,site==='shelter',battery||raw?'Readings saved':'')}
      ${this.bookSection('manual','Manual water height',`<div class="book-entry-grid">
        <form class="instrument-entry" data-raw-head data-entry-key="rawHead" data-saved-status="${manualStatus}" novalidate><label for="raw-head-input">Water above GCO top</label><div class="sheet-value-row"><div class="input-wrap"><input id="raw-head-input" name="rawHead" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" maxlength="7" placeholder="0.000" value="${esc(this.entryDrafts.rawHead ?? '')}" data-saved-value="" aria-label="Manual water height above fixed GCO top in metres" aria-describedby="state-raw-head error-raw-head"${canMeasure?'':' disabled'} required><span aria-hidden="true">m</span></div><button class="small" type="submit" aria-label="Save manual water height"${canMeasure?'':' disabled'}>Save</button></div><small class="entry-state" id="state-raw-head">${this.entryDrafts.rawHead?'Unsaved changes':manualStatus}</small><small class="entry-error" id="error-raw-head" role="alert" hidden></small></form>
        ${this.instrumentEntry('record-corrected-head','Corrected raw head','m',lastManual?.correctedHeadMm===undefined?'':(lastManual.correctedHeadMm/1000).toFixed(3),!s.finished&&site==='gco'&&currentManual,lastManual?.correctedHeadMm===undefined?undefined:lastManual.timeMinutes)}</div>
        ${s.rawHeadObservations.length?`<ol class="manual-observations">${s.rawHeadObservations.map(item=>`<li><span>${esc(item.method==='tape'?'Metric tape':'Survey staff')} <time>${formatTime(item.timeMinutes)}</time></span><strong>${formatMetres(item.valueMm)}</strong>${item.correctedHeadMm===undefined?'':`<small>Corrected ${formatMetres(item.correctedHeadMm)}</small>`}</li>`).join('')}</ol>`:''}`,site==='gco',lastManual?`${s.rawHeadObservations.length} saved`:'')}
      ${this.bookSection('spot-checks','Gauging spot checks',`<div class="spot-sheet-grid">${this.spotCheckRow('shallow')}${this.spotCheckRow('deep')}</div>`,site==='shallow-section'||site==='deep-section')}
      ${this.bookSection('site-work','Site work',`<dl class="site-work-grid">
        ${item('Level runs', s.surveySnapshots.length)}${item('Gaugings', s.gauging.attempts.length)}
        ${item('Independent comparison', s.gauging.independentCheckComplete ? 'Recorded' : '')}${item('Gauging review', s.gauging.reviewComplete ? 'Recorded' : '')}
        ${item('Control', !s.control.inspected ? '' : s.control.condition === 'original' ? 'Log present' : s.control.condition === 'cleared' ? 'Log removed' : 'Log reported')}${item('Control post-check', s.control.postCheckComplete ? 'Recorded' : '')}
        ${item('Installed sensor', s.inspected.shelter ? s.instrument.installedId : '')}${item('Removed sensor', s.instrument.removedInstrumentReturned ? 'In vehicle' : s.instrument.exchangeComplete ? 'Carried' : '')}
        ${item('Plate movement', `${s.adjustmentMm > 0 ? '+' : ''}${s.adjustmentMm} mm`)}${item('Photos', s.photos.length)}
      </dl><div class="actions"><button class="quiet" data-ui="level-book">Level book</button><button class="quiet" data-ui="gauging-book">Result sheets</button>
        ${button('compare-gauging', 'Compare gaugings', s.finished || !canReview || s.gauging.independentCheckComplete || s.gauging.attempts.length < 2)}${button('review-gauging', 'Record review', s.finished || !canReview || s.gauging.reviewComplete || !s.gauging.attempts.length)}</div>
      `)}`;
  }

  private spotCheckRow(sectionId: 'shallow' | 'deep'): string {
    const observation = this.state.gauging.spotChecks[sectionId];
    const entry = observation?.records.at(-1);
    const site = sectionId === 'deep' ? 'deep-section' : 'shallow-section';
    const writable = !this.state.finished && !!observation && (this.openSite ?? this.nearby)?.id === site;
    const field = (name: 'referenceTemperatureC' | 'conductivityMicroSPerCm' | 'instrumentTemperatureC' | 'differenceC', label: string, unit: string) => {
      const value = this.entryDrafts[`spot-${sectionId}-${name}`] ?? entry?.[name]?.toString() ?? '';
      return `<label for="spot-${sectionId}-${name}">${label}<span class="input-wrap"><input id="spot-${sectionId}-${name}" name="${name}" type="number" inputmode="decimal" min="0" max="${name === 'conductivityMicroSPerCm' ? 2000 : 40}" step="any" value="${esc(value)}" data-saved-value="${esc(entry?.[name]?.toString()??'')}" aria-label="${label}, ${unit}" aria-describedby="state-spot-${sectionId} error-spot-${sectionId}"${writable ? '' : ' disabled'} required><span aria-hidden="true">${unit}</span></span></label>`;
    };
    const status=entry?`Saved ${formatTime(entry.timeMinutes)}`:writable?'':this.state.finished?'Not recorded':'Read at this section';
    const dirty=['referenceTemperatureC','conductivityMicroSPerCm','instrumentTemperatureC','differenceC'].some(name=>this.entryDrafts[`spot-${sectionId}-${name}`]!==undefined);
    return `<form class="spot-check-form" data-spot-section="${sectionId}" data-entry-key="spot-${sectionId}" data-saved-status="${esc(status)}"><h4>${sectionId === 'deep' ? 'Gauging section' : 'Wading section'}</h4>
      <div class="spot-fields">${field('referenceTemperatureC', 'Field water', '°C')}${field('conductivityMicroSPerCm', 'Conductivity', 'µS/cm')}${field('instrumentTemperatureC', sectionId === 'deep' ? 'ADCP' : 'FlowTracker2', '°C')}${field('differenceC', 'Temperature difference', '°C')}</div>
      <div class="spot-entry-foot"><small class="entry-state" id="state-spot-${sectionId}">${esc(dirty?'Unsaved changes':status)}</small><button class="small" type="submit" aria-label="Save ${sectionId==='deep'?'gauging':'wading'} section spot check"${writable ? '' : ' disabled'}>Save</button></div><small class="entry-error" id="error-spot-${sectionId}" role="alert" hidden></small></form>`;
  }

  private fieldLevelTable(run: NonNullable<VisitState['activeLevelRun']>): string {
    const result = fieldLevelResults(run);
    const rows = fieldLevelRows(run);
    const bedDepth = run.waterMethod === 'bed-depth';
    const columns=6+Number(bedDepth)+Number(!!run.levelling)+Number(!!run.staffPlumb);
    return `<div class="table-wrap field-level-wrap"><table class="level-book field-level-book"><caption class="visually-hidden">Level observations in metres</caption><thead><tr><th scope="col">Point</th><th scope="col">Setup</th><th scope="col" class="num"><abbr title="Backsight">BS</abbr> <span>m</span></th><th scope="col" class="num"><abbr title="Intermediate sight">IS</abbr> <span>m</span></th><th scope="col" class="num"><abbr title="Foresight">FS</abbr> <span>m</span></th>${bedDepth ? '<th scope="col" class="num">Depth <span>m</span></th>' : ''}<th scope="col" class="num">RL gauge <span>m</span></th>${run.levelling ? '<th scope="col">Level</th>' : ''}${run.staffPlumb ? '<th scope="col">Staff</th>' : ''}</tr></thead><tbody>${LEVEL_SIGHTS.map((sight,index) => {
      const entered = run.readings[sight.id]?.valueMm;
      const point = levelSightLabel(run, sight.id);
      const reduced = rows.find(row => row.setup === String(sight.setup) && row.point === point);
      const levelling = levellingForSight(run,sight.id);
      const level = levelling ? `<td>${!levelSightChecked(run,sight.id) ? 'Unchecked' : entered !== undefined && run.readings[sight.id]!.levelCheckRevision !== levelling.revision ? 'Resight' : 'Checked'}</td>` : '';
      const plumb = staffPlumbForSight(run,sight.id);
      const staff = plumb ? `<td>${!staffSightChecked(run,sight.id) ? 'Unchecked' : entered !== undefined && run.readings[sight.id]!.staffCheckRevision !== plumb.revision ? 'Resight' : 'Checked'}</td>` : '';
      const setupHeading=index===0||sight.setup!==LEVEL_SIGHTS[index-1].setup?`<tr class="level-setup-row"><th scope="rowgroup" colspan="${columns}">Setup ${sight.setup}</th></tr>`:'';
      const sightRow = `${setupHeading}<tr${entered!==undefined?' class="level-recorded"':''}><th scope="row">${esc(point)}</th><td>${sight.setup}</td><td class="num">${sight.field === 'bsMm' && entered !== undefined ? number(entered) : ''}</td><td class="num">${sight.field === 'isMm' && entered !== undefined ? number(entered) : ''}</td><td class="num">${sight.field === 'fsMm' && entered !== undefined ? number(entered) : ''}</td>${bedDepth ? '<td></td>' : ''}<td class="num">${reduced ? number(reduced.rlGaugeMm) : ''}</td>${level}${staff}</tr>`;
      if (!bedDepth || !isWaterLevelSight(sight.id)) return sightRow;
      const depth = run.waterDepths?.[sight.id]?.valueMm;
      const surface = rows.find(row => row.setup === String(sight.setup) && row.point === 'Water surface');
      return `${sightRow}<tr><th scope="row">Water surface</th><td>${sight.setup}</td><td></td><td></td><td></td><td class="num">${depth === undefined ? '' : number(depth)}</td><td class="num">${surface ? number(surface.rlGaugeMm) : ''}</td>${run.levelling ? '<td></td>' : ''}${run.staffPlumb ? '<td></td>' : ''}</tr>`;
    }).join('')}</tbody></table></div>${surveyDistanceBook(run)}${result.closureMm === null ? '' : `<dl class="data-list"><dt>Closure</dt><dd>${number(result.closureMm)} m</dd><dt>SG1, 1.000 m graduation</dt><dd>${number(result.plateMm)} m gauge</dd><dt>Water surface</dt><dd>${number(result.stageMm)} m gauge</dd></dl>`}`;
  }

  private nearbyLevelSetup():1|2|null {
    return this.state.activeLevelRun?.occupations ? this.world.nearbySurveyOccupation?.()??null : null;
  }

  private showSurveyPlacement(setup:1|2):void {
    const run=this.state.activeLevelRun;
    if(this.state.finished||!run?.occupations)return;
    if(!this.state.surveyKitCarried){this.toast('Take the level kit from the vehicle.',true);return;}
    if(run.revision!==this.state.observationRevision){this.toast('The site changed during this run. Abandon this run first.',true);return;}
    if(setup===2&&!fieldSetupComplete(run,1)){this.toast('The first setup is incomplete.',true);return;}
    if(setup===2&&run.benchmarkMm===undefined&&!this.state.inspected['benchmark-2']){this.toast('Inspect TBM 01 before placing setup 2.',true);return;}
    const previous=run.occupations[setup],height=(previous?.instrumentHeightMm??1400)/1000;
    const context=this.openSite??this.nearby;
    const canAbandon=this.nearbyLevelSetup()!==null||context?.id==='benchmark'||context?.id==='benchmark-2';
    this.placingSurveySetup=setup;
    this.showDialog('survey-placement',`Place level setup ${setup}`,`<form data-survey-placement="${setup}" data-run="${esc(run.id)}"><label for="survey-instrument-height">Telescope height above ground (m)</label><div class="sheet-value-row"><div class="input-wrap"><input id="survey-instrument-height" name="instrumentHeight" type="number" inputmode="decimal" min="1.2" max="1.8" step="0.001" value="${height.toFixed(3)}" required></div><button class="secondary" type="submit">Place here</button></div>${previous?'<p class="small-text muted">Moving this setup archives its observations. Moving setup 1 also resets setup 2.</p>':''}</form><div class="actions"><button class="quiet" data-ui="survey-walk">Choose another position</button><button class="quiet" data-ui="survey-cancel-placement">Cancel placement</button>${button('abandon-level-run','Abandon run',!canAbandon,'quiet')}</div>`);
  }

  private chooseSurveyPosition(setup:1|2):void {
    const run=this.state.activeLevelRun;
    if(!run?.occupations||!this.state.surveyKitCarried||this.state.finished)return;
    if(setup===2&&!fieldSetupComplete(run,1)){this.toast('Finish the setup 1 sights first.',true);return;}
    this.placingSurveySetup=setup;this.closeDialog();this.closePanel();
    this.toast(setup===2?'Keep the staff on TBM 01. Walk to a new level position.':'Walk to firm ground with clear sights.');
  }

  private showLevelScope(selected?: LevelSightId, phase?: 'bed' | 'depth', forceSetup = false): void {
    if (this.state.finished) { this.showNotebook('levels'); return; }
    const site = this.openSite ?? this.nearby;
    if (!this.state.activeLevelRun) {
      if (!site || !['benchmark', 'benchmark-2'].includes(site.id)) { this.toast('Start the level run at BMGS000902.', true); return; }
      if (!this.act('start-level-run', undefined, false)) return;
    }
    const run = this.state.activeLevelRun!;
    if(!run.occupations&&(!site||!['benchmark','benchmark-2'].includes(site.id))){this.toast('Set up at a reference mark.',true);return;}
    if (run.revision !== this.state.observationRevision) {
      this.showDialog('survey', 'Level run', '<p>The site changed during this run.</p><div class="actions"><button data-action="abandon-level-run">Abandon run</button><button class="quiet" data-ui="level-book">Level book</button></div>');
      return;
    }
    if(run.occupations&&!run.occupations[1]){this.chooseSurveyPosition(1);return;}
    const setup = run.occupations?this.nearbyLevelSetup():site!.id === 'benchmark' ? 1 : 2;
    if(setup===null){this.toast('Return to the placed tripod. Use the level book to move it.',true);return;}
    if (setup === 2 && !fieldSetupComplete(run, 1)) { this.toast('The first setup is incomplete.', true); return; }
    const targets = LEVEL_SIGHTS.filter(sight => sight.setup === setup);
    const sight = targets.find(s => s.id === selected) ?? targets.find(s => !levelSightComplete(run, s.id)) ?? targets.at(-1)!;
    const levelling = levellingForSight(run,sight.id);
    const staffPlumb = staffPlumbForSight(run,sight.id);
    const expectedDepth = expectedLevelWaterDepth(run, sight.id);
    const hasBed = !!run.readings[sight.id] && (!levelling || run.readings[sight.id]!.levelCheckRevision === levelling.revision)
      && (!staffPlumb || (staffSightChecked(run,sight.id) && run.readings[sight.id]!.staffCheckRevision === staffPlumb.revision));
    const hasDistance=!run.occupations||fieldLevelDistances(run).some(row=>row.id===sight.id);
    const depthView = expectedDepth !== null && hasBed && hasDistance && (phase === 'depth' || (!selected && !levelSightComplete(run, sight.id)));
    const complete = fieldLevelResults(run).complete;
    const handover=setup===1&&run.occupations&&fieldSetupComplete(run,1)?'<div class="survey-handover"><p>TBM 01 is the change point. Keep the staff on the same bolt.</p><button data-ui="survey-move" data-setup="2">Move level to setup 2</button></div>':'';
    this.showDialog('survey', `Level setup ${setup}`, `${handover}<div class="actions survey-targets">${targets.map(s => `<button class="quiet" data-ui="survey-target" data-id="${s.id}" aria-pressed="${s.id === sight.id}">${esc(levelSightLabel(run, s.id))} <small>${s.kind}</small>${run.readings[s.id] ? `: ${number(run.readings[s.id]!.valueMm)} m` : ''}</button>`).join('')}</div>${levelling ? `<div class="actions"><button class="quiet" data-ui="survey-levelling" data-id="${sight.id}" data-phase="${depthView ? 'depth' : 'bed'}">Level bubble</button></div>` : ''}${expectedDepth !== null && hasBed ? `<div class="actions"><button class="quiet" data-ui="${depthView ? 'survey-bed' : 'survey-depth'}" data-id="${sight.id}">${depthView ? 'Resight bed' : 'Read water depth'}</button></div>` : ''}<div id="survey-eyepiece"></div><details><summary>Level book</summary>${this.fieldLevelTable(run)}</details><div class="actions">${setup === 2 ? button('complete-level-run', 'Close level run', !complete) : ''}<button class="quiet" data-ui="close-dialog">Return to site</button><button class="quiet" data-action="abandon-level-run">Abandon run</button></div>`);
    this.world.inspectSurvey(sight.id);
    this.surveyInspectionActive = true;
    const host = this.dialog.querySelector<HTMLElement>('#survey-eyepiece')!;
    const generation = this.visitGeneration;
    const viewRevision = this.surveyViewRevision;
    const current = () => viewRevision === this.surveyViewRevision && generation === this.visitGeneration && !this.state.finished
      && this.state.activeLevelRun?.id === run.id && this.state.observationRevision === run.revision
      && (!run.occupations||this.state.activeLevelRun.occupations?.[setup]?.revision===run.occupations[setup]?.revision);
    const validateCurrent = () => {
      if(current())return true;
      if(viewRevision===this.surveyViewRevision)this.disposeSurveyScope();
      return false;
    };
    if (levelling && (forceSetup || !levelSightChecked(run,sight.id))) {
      this.world.setRenderingSuspended(true);
      this.surveySetup = createSurveySetup(host, {setup:levelling,
        onTurn:(index,step) => {
          if (!validateCurrent() || !this.surveySetup) return;
          if (this.act('adjust-level-screw',step,false,{rowId:`screw-${index}`,site:sight.site})) {
            const next = levellingForSight(this.state.activeLevelRun!,sight.id);
            if(next)this.surveySetup.setSetup(next);
            const book=this.dialog.querySelector('details');
            if(book)book.innerHTML=`<summary>Level book</summary>${this.fieldLevelTable(this.state.activeLevelRun!)}`;
          }
        },
        onCheck:() => {
          if (!validateCurrent() || !this.surveySetup) return;
          if(this.act('check-level-bubble',undefined,false,{rowId:sight.id,site:sight.site}))this.showLevelScope(sight.id,phase);
        },
      });
      return;
    }
    if (depthView && expectedDepth !== null) {
      this.surveyWaterDepth = createSurveyWaterDepth(host, {expectedDepthMm: expectedDepth, targetLabel: 'Water surface', onRecord: enteredMm => {
        if (!validateCurrent()) return;
        if (this.act('record-level-water-depth', enteredMm, false, {rowId: sight.id,site:sight.site})) this.showLevelScope();
      }});
      return;
    }
    const updateStaff = () => {
      const next = staffPlumbForSight(this.state.activeLevelRun!,sight.id);
      this.world.setSurveySight(sight.id);
      if(next)this.surveyScope?.setStaffPlumb?.(next,this.world.surveyStaffLiftM?.());
      const book=this.dialog.querySelector('details');
      if(book)book.innerHTML=`<summary>Level book</summary>${this.fieldLevelTable(this.state.activeLevelRun!)}`;
    };
    this.surveyScope = createSurveyScope(host, { readingMm: expectedLevelReading(run, sight.id), targetLabel: levelSightLabel(run, sight.id),
      ...(run.occupations?.[setup]?{distanceM:horizontalSightDistance(run.occupations[setup]!,fieldSightTarget(run,sight.id)),
        onRecordDistance:(upperMm:number,lowerMm:number)=>{
          if(!validateCurrent())return;
          if(this.act('record-level-distance',undefined,false,{rowId:sight.id,site:sight.site,upperMm,lowerMm}))this.showLevelScope(expectedDepth===null?undefined:sight.id,expectedDepth===null?undefined:'depth');
        }}:{}),
      ...(staffPlumb ? {staffPlumb,staffContactLiftM:this.world.surveyStaffLiftM?.(),
        onStaffTurn:(axis:'fore'|'side',step:number) => {
          if(!validateCurrent() || !this.surveyScope || !levelSightChecked(this.state.activeLevelRun!,sight.id))return;
          if(this.act(axis==='fore'?'adjust-staff-fore':'adjust-staff-side',step,false,{rowId:sight.id,site:sight.site}))updateStaff();
        },
        onStaffCheck:() => {
          if(!validateCurrent() || !this.surveyScope || !levelSightChecked(this.state.activeLevelRun!,sight.id))return;
          if(this.act('check-staff-plumb',undefined,false,{rowId:sight.id,site:sight.site}))updateStaff();
        },
      } : {}),
      observationKind: sight.kind, onRecord: enteredMm => {
        if (!validateCurrent()) return;
        if (this.act('record-level-sight', enteredMm, false, { rowId: sight.id,site:sight.site })) this.showLevelScope(expectedDepth === null ? undefined : sight.id, expectedDepth === null ? undefined : 'depth');
      } });
  }

  private disposeSurveyScope(): void {
    this.surveyViewRevision=(this.surveyViewRevision??0)+1;
    if(this.surveySetup){this.surveySetup.dispose();this.surveySetup=null;this.world.setRenderingSuspended(false);}
    this.surveyScope?.dispose(); this.surveyScope = null;
    this.surveyWaterDepth?.dispose(); this.surveyWaterDepth = null;
    if(this.surveyInspectionActive){this.world.inspectSurvey(null);this.surveyInspectionActive=false;}
  }

  private levelPage(): string {
    const snapshots = this.state.surveySnapshots;
    const active = this.state.activeLevelRun;
    const setup2Reason=active?.occupations&&!fieldSetupComplete(active,1)?'Finish the setup 1 sights first.':active?.occupations&&active.benchmarkMm===undefined&&!this.state.inspected['benchmark-2']?'Inspect TBM 01 before placing setup 2.':'';
    const tools=active?.occupations&&!this.state.finished?`<div class="actions"><button class="secondary" data-ui="survey-place" data-setup="1">${active.occupations[1]?'Move setup 1 here':'Place setup 1 here'}</button><button class="quiet" data-ui="survey-place" data-setup="2"${setup2Reason?' disabled aria-describedby="setup-2-availability"':''}>${active.occupations[2]?'Move setup 2 here':'Place setup 2 here'}</button></div>${setup2Reason?`<p class="small-text muted" id="setup-2-availability">${setup2Reason}</p>`:''}`:'';
    const returnReason=active?.occupations&&this.nearbyLevelSetup()===null?'Return to the placed tripod to observe.':'';
    const activeBook = active ? `<section><h3>${this.state.finished ? 'Incomplete level run' : 'Open level run'}</h3>${tools}${this.fieldLevelTable(active)}${this.state.finished ? '' : `<div class="actions"><button class="secondary" data-ui="survey-scope"${returnReason?' disabled aria-describedby="level-return-reason"':''}>Return to level</button></div>${returnReason?`<p class="small-text muted" id="level-return-reason">${returnReason}</p>`:''}`}</section>` : '';
    if (!snapshots.length) return activeBook || '<p class="empty">No level runs.</p>';
    const index = this.snapshotIndex < 0 ? snapshots.length - 1 : Math.min(this.snapshotIndex, snapshots.length - 1);
    const snapshot = snapshots[index];
    const rows = snapshot.fieldRun ? fieldLevelRows(snapshot.fieldRun) : createLevelBookRows(snapshot.waterGaugeReadingMm, snapshot.plateGraduationMm, snapshot.origin);
    const bedDepth = snapshot.fieldRun?.waterMethod === 'bed-depth';
    const checks = calculateSurveyChecks(rows);
    return `${activeBook}<div class="record-summary"><label class="small-text" for="survey-snapshot">Level run <select id="survey-snapshot" data-setting="snapshot">${snapshots.map((item, i) => `<option value="${i}"${i === index ? ' selected' : ''}>${esc(item.origin ?? 'BMGS000902')} · ${item.time}</option>`).join('')}</select></label></div>
      <p class="small-text muted">000902 · Gauge zero ${formatMetres(SURVEY_BOOK_FIXTURE.gaugeZeroAhdMm)} AHD. Levels and staff readings in metres.</p>
      <div class="table-wrap"><table class="level-book"><thead><tr><th>Point</th><th>Set</th><th class="num">BS</th><th class="num">IS</th><th class="num">FS</th>${bedDepth ? '<th class="num">Depth</th>' : ''}<th class="num">Rise</th><th class="num">Fall</th><th class="num">RL gauge</th><th class="num">RL AHD</th><th>Remarks</th></tr></thead><tbody>${rows.map(row => {
        const depth = bedDepth && row.point === 'Water surface' ? snapshot.fieldRun?.waterDepths?.[row.setup === '1' ? 'water-a' : 'water-b']?.valueMm ?? null : null;
        return `<tr><td>${esc(row.point)}</td><td>${esc(row.setup)}</td>${[row.bsMm, row.isMm, row.fsMm, ...(bedDepth ? [depth] : []), row.riseMm, row.fallMm, row.rlGaugeMm, row.rlAhdMm].map(value => `<td class="num">${number(value)}</td>`).join('')}<td class="remarks">${esc(row.remarks)}</td></tr>`;
      }).join('')}</tbody></table></div>
      ${snapshot.fieldRun?surveyDistanceBook(snapshot.fieldRun):''}<dl class="data-list"><dt>Sum BS / sum FS</dt><dd>${number(checks.sumBsMm)} / ${number(checks.sumFsMm)} m</dd><dt>Sum rise / sum fall</dt><dd>${number(checks.sumRiseMm)} / ${number(checks.sumFallMm)} m</dd><dt>Closure</dt><dd>${formatMetres(checks.closureMm)}</dd></dl>`;
  }

  private gaugingPage(): string {
    const s = this.state;
    if (!s.gauging.attempts.length) return '<p class="empty">No gaugings.</p>';
    return `<div class="table-wrap"><table><thead><tr><th scope="col">Time / section</th><th scope="col">Method</th><th scope="col" class="num">Q m³/s</th><th scope="col" class="num">Logger m</th><th scope="col" class="num">Rating m³/s</th><th scope="col" class="num">Difference</th><th scope="col">Conditions</th></tr></thead><tbody>${s.gauging.attempts.map(a => {
      const rating = a.enteredRatingQm3s;
      const deviation = rating === null || rating === undefined || rating === 0 ? null : (a.numericalQm3s - rating) / rating * 100;
      return `<tr><td>${esc(a.time)}<br>${a.sectionId==='deep'?'Gauging section':'Wading section'}</td><td>${a.methodId.toUpperCase()}</td><td class="num">${a.numericalQm3s.toFixed(2)}</td><td class="num">${a.enteredLoggerMm === null || a.enteredLoggerMm === undefined ? '-' : number(a.enteredLoggerMm)}</td><td class="num">${rating === null || rating === undefined ? '-' : rating.toFixed(2)}</td><td class="num">${deviation === null ? '-' : `${deviation > 0 ? '+' : ''}${deviation.toFixed(1)}%`}</td><td>${a.controlState === 'cleared' ? 'Control cleared' : a.controlState === 'reported' ? 'Log retained' : 'Before control work'}${!a.controlSettled ? '<br><small>Draining</small>' : ''}</td></tr>`;
    }).join('')}</tbody></table></div>${s.gauging.independentCheckComplete || s.gauging.reviewComplete ? `<dl class="data-list">${s.gauging.independentCheckComplete ? '<dt>Independent comparison</dt><dd>Recorded</dd>' : ''}${s.gauging.reviewComplete ? '<dt>Gauging review</dt><dd>Recorded</dd>' : ''}</dl>` : ''}`;
  }

  private photoPage(): string {
    const s = this.state, site = this.openSite ?? this.nearby;
    let views: [string, string][] = [];
    if (!s.finished && site && isFieldSite(site.id)) {
      if (site.id === 'shelter') views = [[`cabinet-${s.instrument.installedId}`, 'Photograph cabinet'], ['shelter', 'Photograph shelter']];
      else {
        const id = site.id === 'vehicle' ? 'surroundings' : site.id === 'gauge' ? this.gaugePhotoId() : site.id === 'control' ? s.control.disposition ? 'control-after' : 'control-before' : site.id;
        views = [[id, 'Photograph']];
      }
    }
    return `${views.length ? `<div class="capture-actions actions">${views.map(([id, label]) => photoButton(s, id, label)).join('')}</div>` : ''}<p class="small-text muted">Illustrated site photos</p>${!s.photos.length ? '<p class="empty">No photos yet.</p>' : `<div class="photos">${s.photos.map(photo => `<figure>${photo.thumbnail ? `<button class="photo-open" data-ui="view-photo" data-id="${esc(photo.id)}" aria-label="Open photo: ${esc(photo.location)}"><img src="${esc(photo.thumbnail)}" alt="${esc(photo.location)}" loading="lazy"></button>` : '<p class="notice">Photo is being prepared.</p>'}<figcaption><strong>${esc(photo.location)}</strong><small>${esc(photo.time)} · ${esc(photo.visitDate)}</small></figcaption></figure>`).join('')}</div>`}`;
  }

  private stepPhoto(direction: -1 | 1): void {
    const ids = this.state.photos.filter(photo => (photo as SitePhoto).image || photo.thumbnail).map(photo => photo.id);
    const id = adjacentPhotoId(ids, this.viewedPhotoId, direction);
    if (id && id !== this.viewedPhotoId) this.showPhoto(id);
  }

  private showPhoto(id: string): void {
    const photo = this.state.photos.find(item => item.id === id) as SitePhoto | undefined;
    const source = photo?.image || photo?.thumbnail;
    if (!photo || !source) return;
    const opening = this.dialogKind !== 'photo';
    if (opening) {
      if (this.dialogKind === 'notebook') this.bookScroll[this.page] = this.dialog.querySelector<HTMLElement>('.book-page')?.scrollTop ?? 0;
      this.photoImmersive = false;
    }
    this.viewedPhotoId = id;
    const photos = this.state.photos.filter(item => (item as SitePhoto).image || item.thumbnail);
    const index = photos.findIndex(item => item.id === id), canCycle = photos.length > 1;
    const extension = source.startsWith('data:image/png') ? 'png' : 'jpg';
    this.showDialog('photo', photo.location, `<div class="photo-stage">${canCycle ? `<button class="photo-nav photo-prev" data-ui="photo-prev" aria-label="Previous photo" title="Previous photo">${icon('arrow')}</button>` : ''}<button class="photo-image" data-ui="photo-cycle" aria-label="${canCycle ? 'Next photo' : esc(photo.location)}"${canCycle ? '' : ' disabled'}><img src="${esc(source)}" alt="${esc(photo.location)}" draggable="false"></button>${canCycle ? `<button class="photo-nav photo-next" data-ui="photo-next" aria-label="Next photo" title="Next photo">${icon('arrow')}</button>` : ''}</div><footer class="photo-bar"><div class="photo-metadata" aria-live="polite" aria-atomic="true"><strong>${index + 1} / ${photos.length}<span>${esc(photo.location)}</span></strong><small>${esc(photo.time)} · ${esc(photo.visitDate)} · Illustrated site photo</small></div><div class="photo-tools"><button data-ui="photo-zoom" aria-pressed="${this.photoImmersive}">${this.photoImmersive ? 'Fit window' : 'Original size'}</button><a id="photo-download" class="photo-download" href="${esc(source)}" download="hydrographer-${esc(photo.visitDate ?? this.state.visitDate)}-${esc(id)}.${extension}">Download</a><button data-ui="photos">All photos</button></div></footer>`);
    this.dialog.classList.add('photo-dialog');
    this.dialog.classList.toggle('photo-immersive', this.photoImmersive);
    this.dialog.querySelector('.close')?.setAttribute('aria-label', 'Back to photos');
    if (opening) this.dialog.querySelector<HTMLButtonElement>('.photo-image:not(:disabled), [data-ui="photo-zoom"]')?.focus({ preventScroll: true });
    const link = this.dialog.querySelector<HTMLAnchorElement>('.photo-download')!;
    let downloadUrl = '';
    let cleanupTimer = 0;
    link.addEventListener('click', () => {
      // Allocate the download only when requested, rather than copying every large image while browsing.
      if (!downloadUrl && source.startsWith('data:image/')) {
        const bytes = Uint8Array.from(atob(source.slice(source.indexOf(',') + 1)), character => character.charCodeAt(0));
        downloadUrl = URL.createObjectURL(new Blob([bytes], { type: extension === 'png' ? 'image/png' : 'image/jpeg' }));
        link.href = downloadUrl;
      }
      clearTimeout(cleanupTimer);
      cleanupTimer = window.setTimeout(() => { URL.revokeObjectURL(downloadUrl); downloadUrl = ''; }, 60_000);
    });
  }

  private showCloseVisit(): void {
    this.showDialog('close-visit', 'Close this visit?', '<p>The record cannot be changed after closing.</p><div class="actions"><button class="secondary" data-ui="close-dialog">Keep working</button><button data-ui="finish">Close and review</button></div>');
  }

  private showReview(): void {
    const score = calculateScore(this.state), submitted = this.state.scoreSubmitted;
    const categories = score.categories.map(category => {
      const lost = score.items.filter(item => item.category === category.id && item.earned < item.maximum);
      return `<section class="review-category"><header><h3>${esc(category.label)}</h3><strong>${category.earned} / ${category.maximum}</strong></header>
        ${lost.length ? `<ul class="review-losses">${lost.map(item => `<li><div><strong>${esc(item.label)}</strong><span>${item.maximum - item.earned} mark${item.maximum - item.earned === 1 ? '' : 's'} lost</span></div><p>${esc(item.feedback)}</p></li>`).join('')}</ul>` : '<p class="review-complete">Full marks.</p>'}</section>`;
    }).join('');
    this.showDialog('review', 'Visit review', `<div class="record-summary"><p class="score-total">${score.total}<small> / ${score.maximum}</small></p><span>000902</span></div>${categories}
      <div class="score-submit"><h3>High scores</h3>${submitted ? `<p class="notice">Score saved for <strong>${esc(this.state.scoreAlias)}</strong>.</p><button class="secondary" data-ui="scores">View score board</button>` : this.run ? `<form data-score><label for="score-name">Name</label><input id="score-name" name="name" type="text" maxlength="80" autocomplete="off" autocapitalize="words" spellcheck="false" required><div class="actions"><button type="submit">Submit score</button></div></form>` : '<p class="notice">Shared scores are unavailable for this run.</p>'}</div>
      <footer class="dialog-foot"><button class="secondary small" data-ui="notebook">Field book</button><button data-ui="restart">New visit</button></footer>`);

  }



  private async showScores(): Promise<void> {
    this.showDialog('scores', 'High scores', '<p class="empty">Loading scores...</p>');
    try {
      const response = await request<{ scores: ScoreRow[]; scope: 'local' | 'global' }>('/api/scores');
      this.scoreRows = response.scores; this.scope = response.scope; this.scoresAvailable = true; this.scoreError = '';
    } catch (error) { this.scoresAvailable = false; this.scoreError = error instanceof Error ? error.message : 'Shared scores are unavailable.'; }
    if (this.dialogKind !== 'scores') return;
    this.showDialog('scores', this.scope === 'global' ? 'Shared high scores' : 'Preview high scores', `${this.scoresAvailable ? `${this.scope === 'local' ? '<p class="notice">This is the local preview score service. These scores are not yet a public global board.</p>' : '<p class="small-text muted">Shared scores from completed visits.</p>'}${this.scoreRows.length ? `<div class="table-wrap"><table class="scoreboard"><thead><tr><th scope="col" class="score-rank">#</th><th scope="col" class="score-name">Name</th><th scope="col" class="score-date">Date</th><th scope="col" class="score-value">Score</th></tr></thead><tbody>${this.scoreRows.map((row, i) => `<tr><td class="score-rank">${i + 1}</td><td class="score-name">${esc(row.name ?? row.alias)}</td><td class="score-date"><time datetime="${esc(row.createdAt)}">${esc(new Date(row.createdAt).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Australia/Melbourne' }))}</time></td><td class="score-value">${row.score}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">No completed visits on the board yet.</p>'}` : `<p class="notice">Shared scores are unavailable.</p><p class="small-text muted">${esc(this.scoreError)} You can still play.</p>`}<footer class="dialog-foot"><button class="secondary" data-ui="scores">Refresh</button>${this.state.finished ? '<button data-ui="review">Your visit review</button>' : '<button data-ui="close-dialog">Return to river</button>'}</footer>`);
  }

  private async submitScore(form: HTMLFormElement): Promise<void> {
    if (!this.run || !this.state.finished || this.state.scoreSubmitted) return;
    const generation = this.visitGeneration, run = this.run, visit = this.state;
    const isCurrent = () => generation === this.visitGeneration && this.run === run && this.state === visit;
    const fields = new FormData(form);
    const name = String(fields.get('name') ?? '').normalize('NFKC').replace(/\s+/gu, ' ').trim();
    if ([...name].length < 1 || [...name].length > 40) { this.toast('Enter a name of 1 to 40 characters.', true); return; }
    form.classList.add('busy');
    const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (submit) submit.disabled = true;
    try {
      const response = await request<{ score: number; name: string; moderation: 'approved' }>('/api/scores', {
        method: 'POST', body: JSON.stringify({ runId: run.runId, token: run.token, rulesVersion: RULES_VERSION, name, actions: this.actions }),
      });
      if (!isCurrent()) return;
      this.state = markScoreSubmitted(this.state, response.name, response.score);
      if (this.dialogKind === 'review') this.showReview();
    } catch (error) {
      if (!isCurrent()) return;
      form.classList.remove('busy'); if (submit) submit.disabled = false;
      this.toast(error instanceof Error ? error.message : 'The score could not be submitted.', true);
    }
  }

  private showHelp(): void {
this.showDialog('help', 'Help', `<label class="settings-row"><span><strong>Sound</strong></span><input type="checkbox" data-setting="sound"${this.soundEnabled ? ' checked' : ''}></label><label class="sound-volume" for="sound-volume"><span>Volume</span><input id="sound-volume" type="range" min="0" max="100" step="1" value="${Math.round(this.soundVolume * 100)}" data-setting="volume"${this.soundEnabled ? '' : ' disabled'}></label><label class="settings-row"><span><strong>Reduced motion</strong><p>Reduce ambient movement and camera motion.</p></span><input type="checkbox" data-setting="motion"${this.reducedMotion ? ' checked' : ''}></label><dl class="data-list"><dt>Walk</dt><dd>Click / tap, WASD, arrows</dd><dt>Nearby action</dt><dd>E or interaction bubble</dd><dt>Field book</dt><dd>N</dd><dt>Camera</dt><dd>C. Middle-drag to rotate and tilt. Wheel to zoom. [ / ] turns; Page Up / Down tilts.</dd><dt>Close panel</dt><dd>Escape</dd></dl><p class="small-text muted">The river pauses while a panel is open. Measurements and site conditions are authored training fixtures.</p><div class="actions"><button class="secondary" data-ui="close-dialog">Return to river</button><button class="quiet" data-ui="restart-confirm">Start another visit</button></div>`);
  }

  private async showMeterViewer(): Promise<void> {
    if(this.openSite?.id!=='lost-meter')return;
    this.showDialog('meter','Mick’s long-lost current meter','<div class="current-meter-viewer"><p role="status">Picking up the meter...</p></div>');
    this.world.setRenderingSuspended(true);
    const request=++this.meterViewerRequest;
    try {
      const {CurrentMeterViewer}=await import('./current-meter-viewer');
      if(request!==this.meterViewerRequest||this.dialogKind!=='meter'||!this.dialog.open)return;
      const host=this.dialog.querySelector<HTMLElement>('.current-meter-viewer')!;
      this.currentMeterViewer=new CurrentMeterViewer(host,this.world.scene.environment,this.reducedMotion);
    } catch {
      if(request===this.meterViewerRequest&&this.dialogKind==='meter')this.dialog.querySelector('.current-meter-viewer')!.textContent='The meter could not be loaded. Close this view and try again.';
    }
  }

  private disposeMeterViewer(): void {
    this.meterViewerRequest++;
    this.world.setRenderingSuspended(false);
    this.currentMeterViewer?.dispose();this.currentMeterViewer=null;
  }

  private showDialog(kind: string, title: string, body: string, welcome = false): void {
    this.disposeSurveyScope();
    this.disposeMeterViewer();
    const wasOpen = this.dialog.open;
    const active = document.activeElement instanceof HTMLElement && this.dialog.contains(document.activeElement) ? document.activeElement : null;
    const focusedId = active?.id;
    const focusedUi = active?.dataset.ui;
    if (!wasOpen) {
      this.returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      this.returnFocusControl=this.returnFocus&&this.panel.contains(this.returnFocus)?{ui:this.returnFocus.dataset.ui,action:this.returnFocus.dataset.action,value:this.returnFocus.dataset.value}:null;
    }
    this.dialogKind = kind;
    this.dialog.className = welcome ? 'welcome' : ['help', 'yowie', 'snake', 'drop-bear'].includes(kind) ? 'compact-dialog' : kind==='meter' ? 'meter-dialog' : kind==='notebook'?'notebook-dialog':'';
    this.dialog.innerHTML = `<header class="dialog-head"><div><h2 id="dialog-title" tabindex="-1">${esc(title)}</h2>${kind==='notebook'?'<p class="book-site">000902 · Tavi Creek at Noli</p>':''}</div>${welcome || ['yowie', 'snake', 'drop-bear'].includes(kind) ? '' : `<button class="close" data-ui="close-dialog" aria-label="Close ${kind==='notebook'?'field book':'dialog'}">×</button>`}</header><div class="dialog-body">${body}</div>`;
    if (!wasOpen) this.dialog.showModal();
    else {
      const replacement = focusedId ? this.dialog.querySelector<HTMLElement>(`#${CSS.escape(focusedId)}`)
        : focusedUi ? this.dialog.querySelector<HTMLElement>(`[data-ui="${CSS.escape(focusedUi)}"]:not(:disabled)`) : null;
      (replacement ?? this.dialog.querySelector<HTMLElement>('#dialog-title'))?.focus();
    }
    this.bubble.hidden = true; this.syncPause();
  }

  private closeDialog(): void {
    if (!this.active && ['welcome', 'yowie', 'snake', 'drop-bear'].includes(this.dialogKind)) return;
    if (this.dialogKind === 'photo') {
      this.showNotebook('photos');
      this.dialog.querySelector<HTMLElement>(`[data-ui="view-photo"][data-id="${CSS.escape(this.viewedPhotoId)}"]`)?.focus({ preventScroll: true });
      return;
    }
    this.disposeSurveyScope();
    this.disposeMeterViewer();
    if(this.dialogKind==='notebook')this.bookScroll[this.page]=this.dialog.querySelector<HTMLElement>('.book-page')?.scrollTop??0;
    this.dialog.close(); this.dialogKind = ''; this.syncPause();
    if (this.returnFocus?.isConnected) this.returnFocus.focus();
    else if (this.openSite) {
      const control=this.returnFocusControl;
      const selector=control?.ui?`[data-ui="${CSS.escape(control.ui)}"]`:control?.action?`[data-action="${CSS.escape(control.action)}"]`:'';
      const replacement=selector?this.panel.querySelector<HTMLButtonElement>(`${selector}${control?.value?`[data-value="${CSS.escape(control.value)}"]`:''}:not(:disabled)`):null;
      (replacement??this.panel.querySelector<HTMLButtonElement>('.close'))?.focus();
    }
    else document.querySelector<HTMLCanvasElement>('#world')?.focus();
  }

  private closeOverlay(): void {
    if(this.placingSurveySetup){this.placingSurveySetup=null;this.toast('Level placement cancelled.');}
    if (this.dialog.open) this.closeDialog();
    else if (this.openSite?.id === 'shelter' && this.world.isHs40Zoomed()) this.world.setHs40Zoomed(false);
    else if (this.openSite) this.closePanel();
  }

  private refreshHs40Live(): void {
    if (this.openSite?.id !== 'shelter' || this.panel.hidden) return;
    const live = hs40LiveView(this.hs40, performance.now());
    const pressure = this.panel.querySelector<HTMLOutputElement>('[data-hs40-pressure]');
    const compressor = this.panel.querySelector<HTMLOutputElement>('[data-hs40-compressor]');
    const timing = this.panel.querySelector<HTMLElement>('[data-hs40-timing]');
    if (pressure && pressure.textContent !== live.pressure) pressure.textContent = live.pressure;
    if (compressor && compressor.textContent !== live.compressor) compressor.textContent = live.compressor;
    if (timing && timing.textContent !== live.timing) timing.textContent = live.timing;
  }

  private performHs40(action: Hs40Action): boolean {
    if (!this.active || this.state.finished || this.openSite?.id !== 'shelter') return false;
    const outcome = operateHs40(this.hs40, action, performance.now());
    this.hs40 = outcome.state;
    this.hs40Feedback = outcome.message;
    if (outcome.accepted) this.world.setHs40State(this.hs40);
    this.renderPanel();
    if (!outcome.accepted || outcome.code === 'purge_below_400') this.toast(outcome.message, true);
    return outcome.accepted;
  }


  private handleClick(event: MouseEvent): void {
    const target = (event.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (!target || target.disabled) return;
    if (target.dataset.tab) { this.showNotebook(target.dataset.tab as Page); return; }
    if (target.dataset.action) {
      if (target.dataset.action === 'photo') { void this.captureNearby(target.dataset.value); return; }
      const setup=this.nearbyLevelSetup();
      const surveySite=setup===1?'benchmark':setup===2?'benchmark-2':undefined;
      const done = this.act(target.dataset.action, target.dataset.value, target.dataset.action!=='fish',
        surveySite&&['complete-level-run','abandon-level-run'].includes(target.dataset.action)?{site:surveySite}:{});
      if(done&&target.dataset.action==='fish'){this.closePanel();this.world.castLine(this.state.fishingCasts);}
      if (done && ['survey', 'repeat-survey'].includes(target.dataset.action)) this.showNotebook('levels');
      if (done && ['complete-level-run', 'abandon-level-run'].includes(target.dataset.action)) this.showNotebook('levels');
      if (done && ['compare-gauging', 'review-gauging'].includes(target.dataset.action)) this.showNotebook('gauging');
      return;
    }
    switch (target.dataset.ui) {
      case 'cabinet-overview': this.world.focusStationPart(null);break;
      case 'site-history': this.showSiteHistory();break;
      case 'iris-key': {const key=target.dataset.value;if(key==='up'||key==='down'||key==='left'||key==='right'||key==='enter')this.world.pressLoggerKey(key);break;}
      case 'rotate-world': this.world.rotateWorldCamera(event.shiftKey?-1:1); break;
      case 'station-part': {
        const part=target.dataset.value;
        if(part!=='logger'&&part!=='hs40'&&part!=='sensor'&&part!=='solar')break;
        this.stationPart=part;
        this.world.focusStationPart(part);
        this.renderPanel();
        this.panel.querySelector<HTMLButtonElement>(`[data-ui="station-part"][data-value="${part}"]`)?.focus({preventScroll:true});
        break;
      }
      case 'survey-place': if(target.dataset.setup==='1'||target.dataset.setup==='2')this.showSurveyPlacement(Number(target.dataset.setup) as 1|2);break;
      case 'survey-walk': if(this.placingSurveySetup)this.chooseSurveyPosition(this.placingSurveySetup);break;
      case 'survey-move': if(target.dataset.setup==='1'||target.dataset.setup==='2')this.chooseSurveyPosition(Number(target.dataset.setup) as 1|2);break;
      case 'survey-cancel-placement': this.placingSurveySetup=null;this.closeDialog();this.closePanel();break;
      case 'survey-scope': this.showLevelScope(); break;
      case 'survey-target': this.showLevelScope(target.dataset.id as LevelSightId); break;
      case 'survey-bed': this.showLevelScope(target.dataset.id as LevelSightId, 'bed'); break;
      case 'survey-depth': this.showLevelScope(target.dataset.id as LevelSightId, 'depth'); break;
      case 'survey-levelling': this.showLevelScope(target.dataset.id as LevelSightId, target.dataset.phase === 'depth' ? 'depth' : 'bed', true); break;
      case 'hs40-back': this.world.setHs40Zoomed(false); break;
      case 'hs40-river':
        if (['open', 'close', 'purge'].includes(target.dataset.value ?? ''))
          this.performHs40({ type: 'river-valve', position: target.dataset.value as Hs40State['riverValve'] });
        break;
      case 'hs40-calibrate':
        if (['open', 'calibrate'].includes(target.dataset.value ?? ''))
          this.performHs40({ type: 'calibrate-valve', position: target.dataset.value as Hs40State['calibrateValve'] });
        break;
      case 'hs40-connect': this.performHs40({ type: 'connect-test-port' }); break;
      case 'hs40-immerse': this.performHs40({ type: 'immerse-test-orifice', immersed: !this.hs40.testOrificeImmersed }); break;
      case 'hs40-count': this.performHs40({ type: 'count-bubbles' }); break;
      case 'hs40-lock': this.performHs40({ type: 'rate-lock', loose: !this.hs40.rateLockLoose }); break;
      case 'hs40-disconnect': this.performHs40({ type: 'disconnect-test-port' }); break;
      case 'pick-up-meter': void this.showMeterViewer(); break;
      case 'spin-meter': if(this.openSite?.id==='lost-meter'){this.world.playDiscovery('meter');this.toast(meterQuip(++this.meterQuipCount));} break;
      case 'tip-boot': if(this.openSite?.id==='flood-boot'){this.world.playDiscovery('boot');this.toast('Three pebbles. One yabby. No matching gum boot.');} break;
      case 'open-diary': if(this.openSite?.id==='field-diary'){this.world.playDiscovery('diary');this.renderPanel();} break;
      case 'diary-prev': if(this.openSite?.id==='field-diary'){this.world.turnDiaryPage(-1);this.renderPanel();} break;
      case 'diary-next': if(this.openSite?.id==='field-diary'){this.world.turnDiaryPage(1);this.renderPanel();} break;
      case 'open-recorder': if(this.openSite?.id==='chart-recorder'){this.world.playDiscovery('recorder');this.renderPanel();} break;
      case 'advance-recorder': if(this.openSite?.id==='chart-recorder'){this.world.advanceRecorderChart();this.renderPanel();} break;
      case 'start': void this.beginVisit(); break;
      case 'restart': this.showWelcome(); break;
      case 'restart-confirm': this.showDialog('restart', 'Start another visit?', '<p>This replaces the current visit.</p><div class="actions"><button class="secondary" data-ui="close-dialog">Keep working</button><button data-ui="restart">New visit</button></div>'); break;
      case 'notebook': this.showNotebook(); break;
      case 'note-raw-head': this.focusBookEntry('rawHead'); break;
      case 'note-reading': this.focusBookEntry('reading'); break;
      case 'note-spot': this.focusBookEntry('spot'); break;
      case 'add-reading-row': {
        const index = readingRows(this.state).filter(row => row.phase === 'intermediate').length + 1;
        if (!this.act('add-reading-row', undefined, false, { rowId: `intermediate-${index}` })) break;
        this.showNotebook('records');
        const kind = (this.openSite ?? this.nearby)?.id === 'shelter' ? 'logger' : 'staff';
        const input = this.dialog.querySelector<HTMLInputElement>(`#reading-intermediate-${index}-${kind}`);
        input?.scrollIntoView({ block: 'center' }); if (input && !input.disabled) input.focus();
        break;
      }
      case 'level-book': this.showNotebook('levels'); break;
      case 'gauging-book': this.showNotebook('gauging'); break;
      case 'photos': this.closeDialog(); break;
      case 'view-photo': this.showPhoto(target.dataset.id ?? ''); break;
      case 'photo-prev': if (performance.now() >= this.photoIgnoreClickUntil) this.stepPhoto(-1); break;
      case 'photo-cycle':
      case 'photo-next': if (performance.now() >= this.photoIgnoreClickUntil) this.stepPhoto(1); break;
      case 'photo-zoom': {
        this.photoImmersive = !this.photoImmersive;
        this.dialog.classList.toggle('photo-immersive', this.photoImmersive);
        target.setAttribute('aria-pressed', String(this.photoImmersive));
        target.textContent = this.photoImmersive ? 'Fit window' : 'Original size';
        break;
      }
      case 'scores': void this.showScores(); break;
      case 'camera': void this.captureNearby(); break;
      case 'help': this.showHelp(); break;
      case 'close-panel': this.closePanel(); break;
      case 'close-dialog': this.closeDialog(); break;
      case 'gauge-view': this.gaugeView = !this.gaugeView; this.world.inspectGauge(this.gaugeView); this.renderPanel(); break;
      case 'close-visit': this.showCloseVisit(); break;
      case 'finish':
        if (this.act('finish', undefined, false)) { this.closePanel(); this.showReview(); }
        break;
      case 'review': this.showReview(); break;
    }
  }

  private handleSubmit(event: SubmitEvent): void {
    event.preventDefault();
    const form = event.target as HTMLFormElement;
    if (form.hasAttribute('data-score')) { void this.submitScore(form); return; }
    if(form.hasAttribute('data-survey-placement')){
      const run=this.state.activeLevelRun,setup=Number(form.dataset.surveyPlacement);
      if(!run?.occupations||run.id!==form.dataset.run||(setup!==1&&setup!==2)||this.state.finished)return;
      const input=form.elements.namedItem('instrumentHeight') as HTMLInputElement;
      const parsed=parseGaugeReading(input.value);
      if(!parsed.ok){this.toast(parsed.error,true);input.focus();return;}
      if(parsed.valueMm<1200||parsed.valueMm>1800){this.toast('Instrument height must be 1.200 to 1.800 m.',true);input.focus();return;}
      if(this.act('place-survey-occupation',undefined,false,{setup,instrumentHeightMm:parsed.valueMm,site:setup===1?'benchmark':'benchmark-2'})){
        this.placingSurveySetup=null;
        this.closeDialog();this.closePanel();this.showLevelScope();
      }
      return;
    }
    if (form.hasAttribute('data-hs40-rate')) {
      const input = form.elements.namedItem('rate') as HTMLInputElement;
      this.performHs40({ type: 'set-bubble-rate', bpm: Number(input.value) });
      return;
    }
    if (form.hasAttribute('data-raw-head')) {
      const input = form.elements.namedItem('rawHead') as HTMLInputElement;
      const parsed = parseGaugeReading(input.value);
      if (!parsed.ok) { this.entryError(input, parsed.error); return; }
      if (this.act('record-raw-head', parsed.valueMm, false)) {
        delete this.entryDrafts.rawHead;
        this.showNotebook('records');
        this.dialog.querySelector<HTMLInputElement>('#record-corrected-head')?.focus({preventScroll:true});
        this.toast('Manual water height saved.');
      }
      return;
    }
    if(form.dataset.instrumentObservation){
      const action=form.dataset.instrumentObservation,input=form.elements.namedItem('value') as HTMLInputElement;
      if(!['record-battery','record-instrument-raw','record-corrected-head'].includes(action))return;
      if(action==='record-battery'&&(!/^\d{1,2}(\.\d{1,3})?$/.test(input.value.trim())||Number(input.value)>30)){
        this.entryError(input,'Enter a battery voltage from 0 to 30 V.');return;
      }
      const parsed=action==='record-battery'?{ok:true as const,valueMm:Math.round(Number(input.value)*1000)}:parseGaugeReading(input.value);
      if(!parsed.ok){this.entryError(input,parsed.error);return;}
      if(this.act(action,parsed.valueMm,false)){
        delete this.entryDrafts[action];this.showNotebook('records');
        const next=action==='record-battery'?'record-instrument-raw':action;
        this.dialog.querySelector<HTMLInputElement>(`#${next}`)?.focus({preventScroll:true});
        this.toast('Observation saved.');
      }return;
    }
    if (form.dataset.spotSection) {
      const sectionId = form.dataset.spotSection;
      if (sectionId !== 'shallow' && sectionId !== 'deep') return;
      const fields = ['referenceTemperatureC', 'conductivityMicroSPerCm', 'instrumentTemperatureC', 'differenceC'] as const;
      const values = Object.fromEntries(fields.map(field => [field, Number((form.elements.namedItem(field) as HTMLInputElement).value)]));
      if (fields.some(field => !(form.elements.namedItem(field) as HTMLInputElement).value.trim() || !Number.isFinite(values[field]))) {
        const missing=fields.find(field=>!(form.elements.namedItem(field) as HTMLInputElement).value.trim()||!Number.isFinite(values[field]))!;
        this.entryError(form.elements.namedItem(missing) as HTMLInputElement,'Enter all four readings.'); return;
      }
      if (this.act('record-spot-check', undefined, false, values)) {
        for (const field of fields) delete this.entryDrafts[`spot-${sectionId}-${field}`];
        this.showNotebook('records');
        this.dialog.querySelector<HTMLInputElement>(`form[data-spot-section="${sectionId}"] input`)?.focus({preventScroll:true});
        this.toast('Spot check saved.');
      }
      return;
    }
    if (!form.dataset.readingRow || !form.dataset.kind || !form.dataset.field) return;
    const input = form.elements.namedItem('reading') as HTMLInputElement;
    const parsed = parseGaugeReading(input.value);
    if (!parsed.ok) { this.entryError(input,parsed.error); return; }
    const kind = form.dataset.kind as ReadingKind;
    const field = form.dataset.field;
    if (this.act('record-reading', parsed.valueMm, false, { rowId: form.dataset.readingRow, kind })) {
      delete this.entryDrafts[field];
      this.showNotebook('records');
      this.dialog.querySelector<HTMLInputElement>(`#reading-${field}`)?.focus({preventScroll:true});
      this.toast('Entry saved.');
    }
  }

  private handleChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.dataset.setting === 'motion') { this.reducedMotion = input.checked; this.world.setReducedMotion(input.checked); }
    if (input.dataset.setting === 'sound') {
      this.soundEnabled = input.checked; void this.world.unlockAudio(); this.world.setAudioEnabled(input.checked);
      const volume = this.dialog.querySelector<HTMLInputElement>('#sound-volume'); if (volume) volume.disabled = !input.checked;
    }
    if (input.dataset.setting === 'volume') { this.soundVolume = Number(input.value) / 100; this.world.setAudioVolume(this.soundVolume); }
    if (input.dataset.setting === 'snapshot') { this.snapshotIndex = Number(input.value); this.showNotebook('levels'); }

  }

  private trapPanelFocus(event: KeyboardEvent): void {
    const items = [...this.panel.querySelectorAll<HTMLElement>('button:not(:disabled),input,select,summary,[tabindex="0"]')].filter(element => element.offsetParent !== null);
    const first = items[0], last = items.at(-1);
    if (event.shiftKey && (document.activeElement === first || document.activeElement?.id === 'panel-title')) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }

  private toast(message: string, error = false): void {
    clearTimeout(this.toastTimer); this.toastElement.textContent = message; this.toastElement.classList.toggle('error', error); this.toastElement.hidden = false;
    this.toastTimer = window.setTimeout(() => { this.toastElement.hidden = true; }, error ? 5500 : 3600);
  }
}

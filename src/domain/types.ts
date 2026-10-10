import type { FieldLevelRun } from '../field-survey';

export const WORLD_WIDTH = 3840;
export const WORLD_HEIGHT = 2160;

export type LandmarkId =
  | "vehicle"
  | "shelter"
  | "benchmark"
  | "benchmark-2"
  | "gauge"
  | "shallow-section"
  | "deep-section"
  | "control";
export type AdjustmentDirection = "up" | "down";
export type AdjustmentResult = "unresolved" | "correct" | "wrong";
export type AdjustmentEffect = "increased" | "decreased" | "unchanged";
export type EncounterId = "snake" | "drop-bear" | "yowie";
export type OptionalDiscoveryId = "field-mug" | "kookaburra" | "yowie-clue";
export type GaugingSectionId = "shallow" | "deep";
export type GaugingMethodId = "adv" | "adcp";
export type ControlDisposition = "clear" | "report";
export type InstrumentId = "RV-101" | "RV-204";
export type EvidenceCategory = "arrival" | "datum" | "gauging" | "control" | "instrument" | "photo" | "departure";

export type ReadingKind = "staff" | "logger";
export type RawHeadTool = 'tape' | 'staff';
export interface RawHeadObservation {
  valueMm: number;
  correctedHeadMm?: number;
  reference: 'Top of fixed GCO chamber';
  method: RawHeadTool;
  timeMinutes: number;
  stageMm: number;
  revision: number;
}
export type ReadingPhase = "arrival" | "intermediate" | "departure";
export type SurveyOrigin = "BMGS425010" | "TBM 01";
export interface ReadingObservation {
  id: string;
  rowId: string;
  kind: ReadingKind;
  phase: ReadingPhase;
  field: string;
  valueMm: number;
  timeMinutes: number;
  revision: number;
  corrects: string | null;
  actualStageMm: number;
  actualReadingMm: number;
  ratingQm3s: number | null;
  adjustmentMm: number;
  controlState: ControlState["condition"];
  controlSettled: boolean;
  installedId: InstrumentId;
}
export interface ReadingRow {
  id: string;
  phase: ReadingPhase;
  staff: ReadingObservation | null;
  logger: ReadingObservation | null;
}
export interface MaterialChange {
  kind: "plate" | "instrument" | "control";
  timeMinutes: number;
  revision: number;
}

export interface PhotoRecord {
  id: string;
  location: string;
  visitDate?: string;
  time: string;
  state: string;
  thumbnail: string;
  observation?: {
    timeMinutes: number;
    revision: number;
    adjustmentMm: number;
    controlState: ControlState["condition"];
    controlSettled: boolean;
    installedId: InstrumentId;
  };
}

export interface EvidenceNote {
  id: string;
  time: string;
  label: string;
  detail: string;
}

export interface EvidenceEvent {
  id: string;
  category: EvidenceCategory;
  time: string;
  label: string;
  detail: string;
}

export interface InstrumentRecord {
  id: InstrumentId;
  description: string;
  certificateStatus: "current" | "expired";
  certificateDue: string;
  location: "installed" | "vehicle" | "carried" | "out-of-service";
  operationalStatus: "in-service" | "out-of-service";
}

export interface InstrumentEvent {
  id: string;
  time: string;
  action: "identified" | "selected" | "exchanged" | "post-check";
  detail: string;
}

export interface InstrumentState {
  records: Record<InstrumentId, InstrumentRecord>;
  installedId: InstrumentId;
  selectedSpareId: InstrumentId | null;
  inspectionComplete: boolean;
  identifiedInstalledId: InstrumentId | null;
  exchangeComplete: boolean;
  postCheckComplete: boolean;
  removedInstrumentReturned: boolean;
  history: InstrumentEvent[];
}

export interface SurveySnapshot {
  fieldRun?: FieldLevelRun;
  id: string;
  kind: "initial" | "repeat";
  time: string;
  visitDate: string;
  waterGaugeReadingMm: number;
  plateGraduationMm: number;
  origin: SurveyOrigin;
  timeMinutes: number;
  revision: number;
}

export interface GaugingAttempt {
  id: string;
  sectionId: GaugingSectionId;
  methodId: GaugingMethodId;
  suitable: boolean;
  stageGaugeMm: number;
  stageAhdMm: number;
  numericalQm3s: number;
  ratingQm3s: number;
  deviationPercent: number;
  uncertaintyPercent: number;
  configurationChecked: boolean;
  controlState: ControlState["condition"];
  controlSettled: boolean;
  outcome: string;
  time: string;
  timeMinutes: number;
  revision: number;
  enteredLoggerMm: number | null;
  enteredRatingQm3s: number | null;
  loggerObservationId: string | null;
  plateAdjustmentMm: number;
}

export interface SpotCheckRecord {
  referenceTemperatureC: number;
  conductivityMicroSPerCm: number;
  instrumentTemperatureC: number;
  differenceC: number;
  timeMinutes: number;
}

export interface SpotCheckObservation {
  sectionId: GaugingSectionId;
  observedTimeMinutes: number;
  referenceTemperatureC: number;
  conductivityMicroSPerCm: number;
  instrumentTemperatureC: number;
  records: SpotCheckRecord[];
}

export interface GaugingState {
  attempts: GaugingAttempt[];
  fieldMeterCarried: boolean;
  spotChecks: Partial<Record<GaugingSectionId, SpotCheckObservation>>;
  adcpConfigurationChecked: boolean;
  independentCheckComplete: boolean;
  reviewComplete: boolean;
}

export interface ControlState {
  inspected: boolean;
  accessChecked: boolean;
  disposition: ControlDisposition | null;
  beforePhotoTaken: boolean;
  afterPhotoTaken: boolean;
  postCheckComplete: boolean;
  settled: boolean;
  condition: "original" | "cleared" | "reported";
}

export interface VisitState {
  surveyKitCarried: boolean;
  activeLevelRun: FieldLevelRun | null;
  rawHeadTool: RawHeadTool | null;
  rawHeadObservations: RawHeadObservation[];
  instrumentChecks?: {kind:'raw'|'battery';value:number;timeMinutes:number;revision:number}[];
  readingRows: ReadingRow[];
  fieldObservations: ReadingObservation[];
  observationRevision: number;
  materialChanges: MaterialChange[];
  wrongDirectionAdjustments: number;
  discovered: Record<LandmarkId, boolean>;
  inspected: Record<LandmarkId, boolean>;
  arrivalReadingMm: number | null;
  arrivalReadingTimeMinutes: number | null;
  loggerReadingSnapshotMm: number | null;
  loggerReadingTimeMinutes: number | null;
  loggerCurrentReadingMm: number | null;
  loggerCurrentReadingTimeMinutes: number | null;
  firstMaterialChangeTimeMinutes: number | null;
  surveyPerformed: boolean;
  surveyWaterGaugeReadingMm: number | null;
  surveySnapshots: SurveySnapshot[];
  gaugeCheckViewed: boolean;
  gaugeCheckReadingMm: number | null;
  gaugeCheckReadingTimeMinutes: number | null;
  gaugeCheckVerified: boolean;
  adjustmentMm: number;
  adjustmentAttempts: number;
  previousAdjustmentMm: number | null;
  lastAdjustmentDirection: AdjustmentDirection | null;
  lastAdjustmentEffect: AdjustmentEffect | null;
  adjustmentResult: AdjustmentResult;
  departureReadingMm: number | null;
  departureReadingTimeMinutes: number | null;
  departureReadingFresh: boolean;
  departureReadingAccurate: boolean;
  departureLoggerReadingMm: number | null;
  departureLoggerReadingTimeMinutes: number | null;
  photos: PhotoRecord[];
  notes: EvidenceNote[];
  evidenceEvents: EvidenceEvent[];
  instrument: InstrumentState;
  carriedGaugingMethod: GaugingMethodId | null;
  gauging: GaugingState;
  control: ControlState;
  encountered: Record<EncounterId, boolean>;
  optionalDiscoveries: Record<OptionalDiscoveryId, boolean>;
  activeEncounter: EncounterId | null;
  fishingActive: boolean;
  fishingCasts: number;
  timeMinutes: number;
  visitDate: string;
  runId: string;
  finished: boolean;
  scoreSubmitted: boolean;
  scoreAlias: string | null;
  scoreSubmittedTotal: number | null;
}

export interface ContextAction {
  id: string;
  label: string;
  variant?: "primary" | "secondary" | "quiet";
  disabled?: boolean;
}

export interface ContextRow {
  label: string;
  value: string;
}

export interface ContextModel {
  landmarkId: LandmarkId | OptionalDiscoveryId;
  title: string;
  description: string;
  actions: ContextAction[];
  rows?: ContextRow[];
  detailOpen?: boolean;
  outcome?: { tone: "neutral" | "success" | "warning"; text: string };
}

export interface SceneController {
  handleUiAction(action: string, payload?: { reading?: string; alias?: string; score?: number; method?: GaugingMethodId }): void;
  setUiLocked(locked: boolean): void;
  togglePaused(): void;
  resetVisit(): void;
  startVisit(): void;
  returnToLaunch(): void;
  armCamera(): void;
  syncUi(): void;
}

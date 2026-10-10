/** Bump when replay coordinates or scoring rules change incompatibly. */
export const RULES_VERSION = '20261005';
export const RUN_ID_PREFIX = `rd${RULES_VERSION}-`;
/** Preserve prior observed-survey replays without reopening automatic shortcuts. */
export const OBSERVED_SURVEY_RUN_PREFIXES = ['rd20260930-', 'rd20261001-', 'rd20261001b-', 'rd20261001c-', 'rd20261001d-', 'rd20261003-', RUN_ID_PREFIX] as const;
export const BED_DEPTH_RUN_PREFIXES = ['rd20261001-', 'rd20261001b-', 'rd20261001c-', 'rd20261001d-', 'rd20261003-', RUN_ID_PREFIX] as const;
export const LEVELLING_RUN_PREFIXES = ['rd20261001b-', 'rd20261001c-', 'rd20261001d-', 'rd20261003-', RUN_ID_PREFIX] as const;
export const STAFF_PLUMB_RUN_PREFIXES = ['rd20261001c-', 'rd20261001d-', 'rd20261003-', RUN_ID_PREFIX] as const;
export const isPhysicalSurveyRun = (runId:string) => runId.startsWith(RUN_ID_PREFIX)||runId.startsWith('rd20261003-')||runId.startsWith('rd20261001d-');
export const usesGroundLevelBenchmark=(runId:string)=>runId.startsWith(RUN_ID_PREFIX)||runId.startsWith('rd20261003-');
/** Earlier visits retain their instrument allocation when replayed. */
export const usesInstrumentObservationScoring = (runId: string) => runId.startsWith('rd20261005-') || runId.startsWith(RUN_ID_PREFIX);
export const isObservedSurveyRun = (runId: string) => OBSERVED_SURVEY_RUN_PREFIXES.some(prefix => runId.startsWith(prefix));
export const RULES_UPDATE_MESSAGE = 'Hydrographer has been updated. Reload the page and start a new visit.';

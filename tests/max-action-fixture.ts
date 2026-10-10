import { MAX_ACTIONS } from '../server/api';
import { SITE, type SiteId } from '../src/site';
import type { VisitAction } from '../src/visit';
import { SPOT_CHECK_FIXTURE } from '../src/domain/spot-check';
import { appendPhysicalSurveyRoute } from './fixtures/physical-survey-route';
import { LOGGER_FACE_FIXTURE } from '../src/instrument-fixture';
import { GCO_TOP_GAUGE_MM, GCO_TOP_ABOVE_ORIFICE_MM } from '../src/raw-head';
import { SURVEY_BOOK_FIXTURE } from '../src/domain/survey';

/** Synthetic release QA only. Add a freshly issued runId/token before submission.
 * Repeated valid ADV measurements exercise growing replay state, rather than
 * padding the request with no-op inspections or actions that fail validation.
 */
export function createMaxActionVisit(manualSurvey = false): { name: string; actions: VisitAction[] } {
  const actions: VisitAction[] = [];
  const take = (type: string, site: SiteId, value?: number | string, extra: Partial<VisitAction> = {}) => {
    actions.push({ type, site, x: SITE[site].x, z: SITE[site].z,
      ...(value === undefined ? {} : { value }), ...extra });
  };
  const read = (rowId: string, kind: 'staff' | 'logger', value: number) =>
    take('record-reading', kind === 'staff' ? 'gauge' : 'shelter', value, { rowId, kind });
  take('inspect', 'vehicle');
  take('take-field-meter', 'vehicle');
  take('inspect', 'gauge'); read('arrival', 'staff', 464);
  take('inspect', 'shelter'); read('arrival', 'logger', 456);
  take('photo', 'gauge', 'gauge-range');
  take('photo', 'shelter', 'cabinet-RV-101'); take('photo', 'shelter', 'shelter');
  take('inspect-instrument', 'shelter');
  if (manualSurvey) {
    take('take-level-kit', 'vehicle');
    take('inspect', 'benchmark');appendPhysicalSurveyRoute(take);
  } else {
    take('inspect', 'benchmark'); take('survey', 'benchmark');
  }
  take('adjust-up', 'gauge');
  read('intermediate-1', 'staff', 456); read('intermediate-1', 'logger', 456);
  take('photo', 'gauge', 'gauge-corrected');
  take('select-adv', 'vehicle'); take('inspect', 'shallow-section');
  take('observe-spot-check', 'shallow-section');
  const spot = SPOT_CHECK_FIXTURE.shallow;
  take('record-spot-check', 'shallow-section', undefined, {
    referenceTemperatureC: spot.referenceTemperatureC,
    conductivityMicroSPerCm: spot.conductivityMicroSPerCm,
    instrumentTemperatureC: spot.instrumentTemperatureC,
    differenceC: Number(Math.abs(spot.instrumentTemperatureC - spot.referenceTemperatureC).toFixed(1)),
  });
  take('measure', 'shallow-section'); take('photo', 'shallow-section', 'shallow-section');
  take('review-gauging', 'shallow-section');
  const measurementInsertion = actions.length;
  take('measure', 'shallow-section'); take('compare-gauging', 'shallow-section');
  take('inspect', 'control'); take('photo', 'control', 'control-before');
  take('clear-control', 'control'); take('settle-control', 'control');
  take('photo', 'control', 'control-after'); take('verify-control', 'control');
  take('photo', 'gauge', 'gauge-post-control');
  take('add-reading-row', 'gauge', undefined, { rowId: 'intermediate-2' });
  read('intermediate-2', 'staff', 406); read('intermediate-2', 'logger', 406);
  take('select-spare', 'vehicle'); take('exchange-instrument', 'shelter');
  take('photo', 'shelter', 'cabinet-RV-204'); take('verify-instrument', 'shelter');
  take('return-instrument', 'vehicle');
  if (manualSurvey) {
    const topMm = SURVEY_BOOK_FIXTURE.settledWaterGaugeReadingMm - GCO_TOP_GAUGE_MM;
    take('take-raw-tape', 'vehicle');
    take('record-raw-head', 'gco', topMm);
    take('record-corrected-head', 'gco', topMm + GCO_TOP_ABOVE_ORIFICE_MM);
    take('record-instrument-raw', 'shelter', SURVEY_BOOK_FIXTURE.settledWaterGaugeReadingMm - LOGGER_FACE_FIXTURE.orificeDatumMm);
    take('record-battery', 'shelter', LOGGER_FACE_FIXTURE.batteryVolts * 1000);
  }
  read('departure', 'staff', 406); read('departure', 'logger', 406);
  take('finish', 'vehicle');
  const extraMeasurements = Array.from({ length: MAX_ACTIONS - actions.length }, (): VisitAction => ({
    type: 'measure', site: 'shallow-section', x: SITE['shallow-section'].x, z: SITE['shallow-section'].z,
  }));
  actions.splice(measurementInsertion, 0, ...extraMeasurements);
  return { name: 'Backend QA Six Hundred', actions };
}

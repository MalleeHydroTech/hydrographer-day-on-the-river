import type { GaugingSectionId, SpotCheckObservation, SpotCheckRecord } from './types';

/** Authored freshwater training readings, shared by the meter, field book and review. */
export const SPOT_CHECK_FIXTURE: Record<GaugingSectionId, {
  referenceTemperatureC: number;
  conductivityMicroSPerCm: number;
  instrumentTemperatureC: number;
  instrumentLabel: string;
}> = {
  shallow: { referenceTemperatureC: 19.9, conductivityMicroSPerCm: 371, instrumentTemperatureC: 20.2, instrumentLabel: 'FlowTracker2' },
  deep: { referenceTemperatureC: 20.1, conductivityMicroSPerCm: 365, instrumentTemperatureC: 20.4, instrumentLabel: 'ADCP' },
};

export function spotCheckRecordAccurate(observation: SpotCheckObservation | undefined, record: SpotCheckRecord): boolean {
  if (!observation || record.timeMinutes < observation.observedTimeMinutes) return false;
  const measuredDifference = Math.abs(record.instrumentTemperatureC - record.referenceTemperatureC);
  return Math.abs(record.referenceTemperatureC - observation.referenceTemperatureC) <= 0.1
    && Math.abs(record.conductivityMicroSPerCm - observation.conductivityMicroSPerCm) <= 1
    && Math.abs(record.instrumentTemperatureC - observation.instrumentTemperatureC) <= 0.1
    && Math.abs(record.differenceC - measuredDifference) <= 0.1
    && measuredDifference <= 2;
}

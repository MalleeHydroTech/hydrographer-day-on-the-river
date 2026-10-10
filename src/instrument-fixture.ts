/** Authored electronic readings, not telemetry or real instrument data.
 * The fixed orifice is 0.250 m below gauge zero. Sensor exchange leaves that
 * river datum unchanged. Supply voltages are healthy scenario values.
 */
export const LOGGER_FACE_FIXTURE = { batteryVolts: 13.2, solarVolts: 18.4, orificeDatumMm: -250 } as const;

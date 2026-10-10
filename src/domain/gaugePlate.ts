export const AUSTRALIAN_FLAT_STAFF_GAUGE = {
  plateHeightMm: 1000,
  plateWidthMm: 130,
  minorDivisionMm: 10,
  majorDivisionMm: 100,
} as const;

export function gaugeValueY(
  valueMm: number,
  indicatedMm: number,
  waterlineY: number,
  pixelsPerMm: number,
): number {
  return waterlineY + (indicatedMm - valueMm) * pixelsPerMm;
}

export function calibratedPlateTopY(
  sourceDatumY: number,
  sourcePixelsPerMm: number,
  datumValueMm: number,
  indicatedMm: number,
  waterlineY: number,
  outputPixelsPerMm: number,
): number {
  return gaugeValueY(datumValueMm, indicatedMm, waterlineY, outputPixelsPerMm)
    - sourceDatumY * (outputPixelsPerMm / sourcePixelsPerMm);
}

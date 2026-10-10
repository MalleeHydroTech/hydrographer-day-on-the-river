// The labelled graduation is the leading (upper) edge of the broad black band.
// The nine labelled edges give a uniform fitted pitch of 4.008333 px/mm.
// Anchor the blurred .500 m edge at row 2012: a constrained fit to the
// measured .400/.500 top edges (2414/2011), within 0.30 mm for both.
// Row 2030 was the band's centre, making the visible reading about 4.5 mm low.
export const PLATE = { labelledDatumTopRow: 2012, pixelsPerMm: 4.008333333333334, datumMm: 500, widthM: .13 } as const;
export const GAUGE_CONTACT = { halfWidthM: .0004, submergedTint: .35 } as const;
export const rowForReading = (readingMm:number) => PLATE.labelledDatumTopRow + (PLATE.datumMm-readingMm)*PLATE.pixelsPerMm;
export const graduationForRow = (row:number) => PLATE.datumMm + (PLATE.labelledDatumTopRow-row)/PLATE.pixelsPerMm;
export const plateZeroM = (adjustmentMm:number) => (-8+adjustmentMm)/1000;
export const worldHeightForRow = (row:number,adjustmentMm:number) => plateZeroM(adjustmentMm)+graduationForRow(row)/1000;
export const indicatedMm = (waterStageMm:number,adjustmentMm:number) => waterStageMm+8-adjustmentMm;

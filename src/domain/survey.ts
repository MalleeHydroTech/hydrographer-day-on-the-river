import type { SurveyOrigin } from "./types";

export interface LevelBookRow {
  point: string;
  setup: string;
  bsMm: number | null;
  isMm: number | null;
  fsMm: number | null;
  riseMm: number | null;
  fallMm: number | null;
  rlGaugeMm: number;
  rlAhdMm: number;
  remarks: string;
}

export const SURVEY_BOOK_FIXTURE = {
  gaugeZeroGaugeMm: 0,
  gaugeZeroAhdMm: 100_000,
  benchmarkPointId: "BMGS000902",
  referencePointId: "TBM 01",
  gaugePointId: "GP1",
  staffGaugePointId: "SG1",
  waterPointId: "WL1",
  bm1GaugeRlMm: 3_000,
  bm1AhdRlMm: 103_000,
  bm2GaugeRlMm: 2_500,
  bm2AhdRlMm: 102_500,
  gaugePointGaugeRlMm: 1_050,
  gaugePointAhdRlMm: 101_050,
  nominalPlateGraduationMm: 1_000,
  measuredPlateGraduationMm: 992,
  initialWaterGaugeReadingMm: 456,
  settledWaterGaugeReadingMm: 406,
  initialStaffReadingMm: 464,
  firstHeightOfInstrumentGaugeMm: 4_500,
  secondHeightOfInstrumentGaugeMm: 4_000,
  cleanRatingStageMm: 406,
  obstructionStageMm: 456,
  shallowAdvFlowM3s: 1.68,
  deepAdcpFlowM3s: 1.70,
  illustrativeExpandedUncertaintyPercent: 5,
  surveyBookAssetFile: null,
  sourceNote: "Fictional closed level-book fixture supplied for this prototype.",
} as const;

export function createLevelBookRows(
  waterGaugeReadingMm: number = SURVEY_BOOK_FIXTURE.initialWaterGaugeReadingMm,
  plateGraduationMm: number = SURVEY_BOOK_FIXTURE.measuredPlateGraduationMm,
  origin: SurveyOrigin = "BMGS000902",
): readonly LevelBookRow[] {
  const waterDeltaMm = SURVEY_BOOK_FIXTURE.initialWaterGaugeReadingMm - waterGaugeReadingMm;
  const authoredRows: LevelBookRow[] = [
    {
      point: SURVEY_BOOK_FIXTURE.benchmarkPointId,
      setup: "1",
      bsMm: 1_500,
      isMm: null,
      fsMm: null,
      riseMm: null,
      fallMm: null,
      rlGaugeMm: 3_000,
      rlAhdMm: 103_000,
      remarks: "Recessed survey pin beneath hinged cover, 14 m NW of shelter.",
    },
    {
      point: SURVEY_BOOK_FIXTURE.referencePointId,
      setup: "1",
      bsMm: null,
      isMm: 2_000,
      fsMm: null,
      riseMm: null,
      fallMm: 500,
      rlGaugeMm: 2_500,
      rlAhdMm: 102_500,
      remarks: "Top centre of bolt in exposed bedrock, 12 m SE of shelter.",
    },
    {
      point: SURVEY_BOOK_FIXTURE.staffGaugePointId,
      setup: "1",
      bsMm: null,
      isMm: 4_500 - plateGraduationMm,
      fsMm: null,
      riseMm: null,
      fallMm: 2_500 - plateGraduationMm,
      rlGaugeMm: plateGraduationMm,
      rlAhdMm: gaugeToAhdMm(plateGraduationMm),
      remarks: "1.000 m graduation on 0-1 m staff-gauge plate mounted on GP1, western bank.",
    },
    {
      point: SURVEY_BOOK_FIXTURE.waterPointId,
      setup: "1",
      bsMm: null,
      isMm: 4_044 + waterDeltaMm,
      fsMm: null,
      riseMm: null,
      fallMm: plateGraduationMm - waterGaugeReadingMm,
      rlGaugeMm: waterGaugeReadingMm,
      rlAhdMm: gaugeToAhdMm(waterGaugeReadingMm),
      remarks: "Water surface beside staff gauge on western bank, at observation time.",
    },
    {
      point: SURVEY_BOOK_FIXTURE.gaugePointId,
      setup: "1/2",
      bsMm: 2_950,
      isMm: null,
      fsMm: 3_450,
      riseMm: SURVEY_BOOK_FIXTURE.gaugePointGaugeRlMm - waterGaugeReadingMm,
      fallMm: null,
      rlGaugeMm: SURVEY_BOOK_FIXTURE.gaugePointGaugeRlMm,
      rlAhdMm: SURVEY_BOOK_FIXTURE.gaugePointAhdRlMm,
      remarks: "CP: top of fixed 0-1 m staff-gauge post, western bank. FS set 1; BS set 2.",
    },
    {
      point: SURVEY_BOOK_FIXTURE.referencePointId,
      setup: "2",
      bsMm: null,
      isMm: 1_500,
      fsMm: null,
      riseMm: SURVEY_BOOK_FIXTURE.bm2GaugeRlMm - SURVEY_BOOK_FIXTURE.gaugePointGaugeRlMm,
      fallMm: null,
      rlGaugeMm: 2_500,
      rlAhdMm: 102_500,
      remarks: "Top centre of same bolt in exposed bedrock, 12 m SE of shelter.",
    },
    {
      point: SURVEY_BOOK_FIXTURE.staffGaugePointId,
      setup: "2",
      bsMm: null,
      isMm: 4_000 - plateGraduationMm,
      fsMm: null,
      riseMm: null,
      fallMm: 2_500 - plateGraduationMm,
      rlGaugeMm: plateGraduationMm,
      rlAhdMm: gaugeToAhdMm(plateGraduationMm),
      remarks: "Same 1.000 m graduation on 0-1 m staff-gauge plate mounted on GP1.",
    },
    {
      point: SURVEY_BOOK_FIXTURE.waterPointId,
      setup: "2",
      bsMm: null,
      isMm: 3_544 + waterDeltaMm,
      fsMm: null,
      riseMm: null,
      fallMm: plateGraduationMm - waterGaugeReadingMm,
      rlGaugeMm: waterGaugeReadingMm,
      rlAhdMm: gaugeToAhdMm(waterGaugeReadingMm),
      remarks: "Water surface beside staff gauge on western bank, at observation time.",
    },
    {
      point: SURVEY_BOOK_FIXTURE.benchmarkPointId,
      setup: "2",
      bsMm: null,
      isMm: null,
      fsMm: 1_000,
      riseMm: 2_544 + waterDeltaMm,
      fallMm: null,
      rlGaugeMm: 3_000,
      rlAhdMm: 103_000,
      remarks: "Close on same recessed survey pin, 14 m NW of shelter.",
    },
  ];
  // Each run closes on the mark actually selected. A TBM run must never
  // imply that the permanent benchmark was occupied or independently checked.
  const rows = authoredRows.filter(row => row.point !== SURVEY_BOOK_FIXTURE.referencePointId);
  if (origin === "TBM 01") {
    rows[0] = { ...rows[0], point: origin, bsMm: 2_000, rlGaugeMm: 2_500, rlAhdMm: 102_500,
      remarks: "Open on TBM 01, top centre of the bedrock bolt. Adopted temporary mark level." };
    rows[rows.length - 1] = { ...rows.at(-1)!, point: origin, fsMm: 1_500, rlGaugeMm: 2_500, rlAhdMm: 102_500,
      remarks: "Close on the same TBM 01 bolt. Permanent benchmark not occupied." };
  }
  return rows.map((row, index) => {
    const difference = index === 0 ? 0 : row.rlGaugeMm - rows[index - 1].rlGaugeMm;
    return { ...row, riseMm: difference > 0 ? difference : null, fallMm: difference < 0 ? -difference : null };
  });
}

export const LEVEL_BOOK_ROWS: readonly LevelBookRow[] = createLevelBookRows();

export function gaugeToAhdMm(gaugeRlMm: number): number {
  return gaugeRlMm + SURVEY_BOOK_FIXTURE.gaugeZeroAhdMm;
}

export function formatSurveyMetres(mm: number): string {
  return `${(mm / 1000).toFixed(3)} m`;
}

export function calculateSurveyChecks(rows: readonly LevelBookRow[] = LEVEL_BOOK_ROWS) {
  const sumBsMm = rows.reduce((sum, row) => sum + (row.bsMm ?? 0), 0);
  const sumFsMm = rows.reduce((sum, row) => sum + (row.fsMm ?? 0), 0);
  const sumRiseMm = rows.reduce((sum, row) => sum + (row.riseMm ?? 0), 0);
  const sumFallMm = rows.reduce((sum, row) => sum + (row.fallMm ?? 0), 0);
  const closureMm = rows.at(-1)!.rlGaugeMm - rows[0].rlGaugeMm;
  return {
    sumBsMm,
    sumFsMm,
    sumRiseMm,
    sumFallMm,
    closureMm,
    closed: sumBsMm === sumFsMm && sumRiseMm === sumFallMm && closureMm === 0,
  };
}

export function plateOffsetMm(): number {
  return SURVEY_BOOK_FIXTURE.measuredPlateGraduationMm - SURVEY_BOOK_FIXTURE.nominalPlateGraduationMm;
}

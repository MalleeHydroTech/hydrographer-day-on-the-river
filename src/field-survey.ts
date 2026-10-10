import type { LevelBookRow } from './domain/survey';
import { SURVEY_BOOK_FIXTURE as F } from './domain/survey';
import { initialSurveyLevelling, surveyBubble, type LevelSetup } from './survey-levelling';
import { initialStaffPlumb, staffIsPlumb, type StaffPlumbState } from './staff-plumb';
import { createSurveyOccupation, horizontalSightDistance, type SurveyOccupation } from './survey-occupation';
import { fieldSurveyTargets } from './survey-contacts';
import { legacyTerrainHeight, terrainHeight } from './site';

/** Authored two-setup loop. The staff foot is the surveyed point, never the mesh centre. */
export const LEVEL_SIGHTS = [
  { id: 'bm-bs', setup: 1, site: 'benchmark', point: 'BMGS425010', kind: 'Backsight', field: 'bsMm' },
  { id: 'plate-a', setup: 1, site: 'benchmark', point: 'SG1, 1.000 m graduation', kind: 'Intermediate sight', field: 'isMm' },
  { id: 'water-a', setup: 1, site: 'benchmark', point: 'Water surface', kind: 'Intermediate sight', field: 'isMm' },
  { id: 'tbm-fs', setup: 1, site: 'benchmark', point: 'TBM 01', kind: 'Foresight', field: 'fsMm' },
  { id: 'tbm-bs', setup: 2, site: 'benchmark-2', point: 'TBM 01', kind: 'Backsight', field: 'bsMm' },
  { id: 'plate-b', setup: 2, site: 'benchmark-2', point: 'SG1, 1.000 m graduation', kind: 'Intermediate sight', field: 'isMm' },
  { id: 'water-b', setup: 2, site: 'benchmark-2', point: 'Water surface', kind: 'Intermediate sight', field: 'isMm' },
  { id: 'bm-fs', setup: 2, site: 'benchmark-2', point: 'BMGS425010', kind: 'Foresight', field: 'fsMm' },
] as const;
export type LevelSightId = typeof LEVEL_SIGHTS[number]['id'];
export type WaterLevelSightId = 'water-a' | 'water-b';
export const LEVEL_WATER_BED_DEPTH_MM = 80;
export const FIELD_STADIA_ACCURACY_MM = 200;
export type FieldLevelReading = { valueMm:number;timeMinutes:number;occupationRevision?:number;levelCheckRevision?:number;staffCheckRevision?:number };
export type FieldLevelDistance = {upperMm:number;lowerMm:number;timeMinutes:number;occupationRevision:number;levelCheckRevision:number;staffCheckRevision:number};
type OccupiedLevelSetup=LevelSetup&{occupationChecks?:Partial<Record<LevelSightId,number>>};
type OccupiedStaff=StaffPlumbState&{checkedOccupationRevision?:number};
export type SupersededFieldObservation={
  kind:'occupation'|'reading'|'water-depth'|'distance'|'level-check'|'staff-check';setup:1|2;id?:LevelSightId;
  reason:'occupation-changed'|'setup-1-changed'|'reading-replaced'|'depth-replaced'|'distance-replaced';
  occupationRevision?:number;supersededByOccupationRevision:number;timeMinutes:number;
  observation:SurveyOccupation|FieldLevelReading|FieldLevelDistance|{levelCheckRevision:number;occupationRevision?:number}|{staffCheckRevision:number;occupationRevision?:number};
};
export interface FieldLevelRun {
  /** Defined only for the ground-level installation introduced in 20261003. */
  benchmarkMm?:number;
  id: string;
  revision: number;
  startedAtMinutes: number;
  stageMm: number;
  plateMm: number;
  /** Undefined retains historical direct-water staff observations. */
  waterMethod?: 'bed-depth';
  /** Fictional shallow-edge geometry snapshot, not an entered observation. */
  waterBedDepthMm?: number;
  waterDepths?: Partial<Record<WaterLevelSightId, FieldLevelReading>>;
  /** Undefined retains historical survey capture and replay semantics. */
  levelling?: Record<1 | 2, OccupiedLevelSetup>;
  staffPlumb?: Record<LevelSightId, OccupiedStaff>;
  /** Undefined preserves the fixed-HI historical contract. Empty means unplaced. */
  occupations?:Partial<Record<1|2,SurveyOccupation>>;
  distances?:Partial<Record<LevelSightId,FieldLevelDistance>>;
  supersededObservations?:readonly SupersededFieldObservation[];
  readings: Partial<Record<LevelSightId, FieldLevelReading>>;
}
export function createFieldLevelRun(id: string, revision: number, timeMinutes: number, stageMm: number, plateMm: number, waterMethod?: 'bed-depth', levellingEnabled = false, staffPlumbEnabled = false, occupationsEnabled=false,benchmarkMm?:number): FieldLevelRun {
  return { id, revision, startedAtMinutes: timeMinutes, stageMm, plateMm, readings: {},...(benchmarkMm===undefined?{}:{benchmarkMm}),
    ...(levellingEnabled ? { levelling: { 1: initialSurveyLevelling(1), 2: initialSurveyLevelling(2) } } : {}),
    ...(staffPlumbEnabled ? { staffPlumb: Object.fromEntries(LEVEL_SIGHTS.map((sight, index) =>
      [sight.id, initialStaffPlumb(index)])) as Record<LevelSightId, StaffPlumbState> } : {}),
    ...(waterMethod === 'bed-depth' ? { waterMethod, waterBedDepthMm: LEVEL_WATER_BED_DEPTH_MM, waterDepths: {} } : {}),
    ...(occupationsEnabled?{occupations:{},distances:{},supersededObservations:[]}: {}) };
}
function sightDefinition(id:LevelSightId){const sight=LEVEL_SIGHTS.find(s=>s.id===id);if(!sight)throw new Error('Choose a survey sight.');return sight;}
function requiredOccupation(run:FieldLevelRun,id:LevelSightId){
  const sight=sightDefinition(id),occupation=run.occupations?.[sight.setup];
  if(run.occupations&&!occupation)throw new Error(`Place the level for setup ${sight.setup} first.`);
  return occupation;
}
function observationTime(run:FieldLevelRun,timeMinutes:number){
  if(run.occupations&&(!Number.isFinite(timeMinutes)||timeMinutes<run.startedAtMinutes))throw new Error('Survey observation time is invalid.');
}
export function fieldSightTarget(run:FieldLevelRun,id:LevelSightId):{x:number;z:number;contactMm:number}{
  const sight=sightDefinition(id),occupation=run.occupations?.[sight.setup];
  const targetId=id.startsWith('bm-')?'benchmark':id.startsWith('tbm-')?'benchmark-2':id.startsWith('plate-')?'plate':'water';
  const target=fieldSurveyTargets(run.stageMm,run.plateMm,run.waterBedDepthMm??LEVEL_WATER_BED_DEPTH_MM,occupation,run.benchmarkMm).find(target=>target.id===targetId);
  if(!target)throw new Error('Survey contact is unavailable.');return {x:target.x,z:target.z,contactMm:targetId==='water'&&run.waterMethod!=='bed-depth'?run.stageMm:target.contactMm};
}
function archiveObservation(run:FieldLevelRun,id:LevelSightId,kind:'reading'|'water-depth'|'distance',observation:FieldLevelReading|FieldLevelDistance,reason:SupersededFieldObservation['reason'],timeMinutes:number){
  const occupation=requiredOccupation(run,id)!;
  return {kind,setup:sightDefinition(id).setup,id,reason,occupationRevision:observation.occupationRevision,
    supersededByOccupationRevision:occupation.revision,timeMinutes,observation:{...observation}} satisfies SupersededFieldObservation;
}
/** Replacing setup one also removes its dependent second occupation. Raw
 * evidence is archived, never relabelled as observations at the new location.
 * Canonical recomputation validates terrain only. Production placement must
 * also validate the shared tree layout before calling this reducer. */
export function placeSurveyOccupation(run:FieldLevelRun,setup:1|2,occupation:SurveyOccupation,timeMinutes:number,access=false):FieldLevelRun{
  if(!run.occupations)throw new Error('This historical run uses fixed survey occupations.');
  if(setup!==1&&setup!==2)throw new Error('Choose a survey setup.');observationTime(run,timeMinutes);
  const targets=fieldSurveyTargets(run.stageMm,run.plateMm,run.waterBedDepthMm??LEVEL_WATER_BED_DEPTH_MM,occupation,run.benchmarkMm)
    .map(target=>target.id==='water'&&run.waterMethod!=='bed-depth'?{...target,contactMm:run.stageMm}:target);
  const canonical=createSurveyOccupation(occupation.x,occupation.z,occupation.instrumentHeightMm,occupation.revision,targets,access,[],run.benchmarkMm===undefined?legacyTerrainHeight:terrainHeight);
  if((['x','z','groundMm','instrumentHeightMm','hiMm','revision'] as const).some(key=>occupation[key]!==canonical[key]))throw new Error('Survey occupation does not match its physical ground and instrument height.');
  if(setup===2&&!fieldSetupComplete(run,1))throw new Error('Record the first setup before moving the level.');
  const previous=run.occupations[setup];
  if(previous&&Object.keys(previous).every(key=>previous[key as keyof SurveyOccupation]===occupation[key as keyof SurveyOccupation]))return run;
  const previousRevision=Math.max(previous?.revision??-1,...(run.supersededObservations??[]).filter(row=>row.kind==='occupation'&&row.setup===setup).map(row=>row.occupationRevision??-1));
  if(occupation.revision<=previousRevision)throw new Error('Use a fresh occupation revision.');
  const occupations={...run.occupations},readings={...run.readings},waterDepths={...run.waterDepths},distances={...run.distances};
  const levelling=run.levelling?{...run.levelling}:undefined,staffPlumb=run.staffPlumb?{...run.staffPlumb}:undefined;
  const supersededObservations=[...(run.supersededObservations??[])];
  for(const affected of (setup===1?[1,2]:[2]) as (1|2)[]){
    const oldOccupation=occupations[affected],reason=affected===setup?'occupation-changed':'setup-1-changed';
    if(oldOccupation)supersededObservations.push({kind:'occupation',setup:affected,reason,occupationRevision:oldOccupation.revision,
      supersededByOccupationRevision:occupation.revision,timeMinutes,observation:{...oldOccupation}});
    delete occupations[affected];
    const oldLevel=run.levelling?.[affected];
    for(const sight of LEVEL_SIGHTS.filter(s=>s.setup===affected)){
      const id=sight.id,base={setup:affected,id,reason,occupationRevision:oldOccupation?.revision,supersededByOccupationRevision:occupation.revision,timeMinutes} as const;
      for(const [kind,observation] of [['reading',readings[id]],['distance',distances[id]],['water-depth',isWaterLevelSight(id)?waterDepths[id]:undefined]] as const){
        if(observation)supersededObservations.push({...base,kind,observation:{...observation}});
      }
      if(oldLevel?.checks[id]!==undefined)supersededObservations.push({...base,kind:'level-check',observation:{levelCheckRevision:oldLevel.checks[id]!,occupationRevision:oldLevel.occupationChecks?.[id]}});
      const staff=run.staffPlumb?.[id];
      if(staff?.checkedRevision!==null&&staff?.checkedRevision!==undefined)supersededObservations.push({...base,kind:'staff-check',observation:{staffCheckRevision:staff.checkedRevision,occupationRevision:staff.checkedOccupationRevision}});
      delete readings[id];delete distances[id];if(isWaterLevelSight(id))delete waterDepths[id];
      if(staffPlumb&&staff){const next={...staff,revision:staff.revision+1,checkedRevision:null};delete next.checkedOccupationRevision;staffPlumb[id]=next;}
    }
    if(levelling&&oldLevel)levelling[affected]={...oldLevel,revision:oldLevel.revision+1,checks:{},occupationChecks:{}};
  }
  occupations[setup]={...occupation};
  return {...run,occupations,readings,distances,supersededObservations,...(run.waterDepths?{waterDepths}:{}),...(levelling?{levelling}:{}),...(staffPlumb?{staffPlumb}:{})};
}
export function staffPlumbForSight(run: FieldLevelRun, id: LevelSightId): StaffPlumbState | null {
  return run.staffPlumb?.[id] ?? null;
}
export function staffSightChecked(run: FieldLevelRun, id: LevelSightId): boolean {
  const staff = staffPlumbForSight(run, id);
  const occupation=run.occupations?.[sightDefinition(id).setup];
  if(run.occupations&&!occupation)return false;
  return !staff || (staffIsPlumb(staff) && staff.checkedRevision === staff.revision
    && (!occupation||run.staffPlumb![id].checkedOccupationRevision===occupation.revision));
}
export function checkStaffPlumb(run: FieldLevelRun, id: LevelSightId): FieldLevelRun {
  const staff = staffPlumbForSight(run, id);
  if (!run.staffPlumb || !staff) throw new Error('This historical run does not use staff plumb checks.');
  const sight = LEVEL_SIGHTS.find(s => s.id === id);
  if (!sight) throw new Error('Choose a survey sight.');
  const occupation=requiredOccupation(run,id);
  if (sight.setup === 2 && !fieldSetupComplete(run, 1)) throw new Error('Record the first setup before moving the level.');
  if (!levelSightChecked(run, id)) throw new Error('Centre and check the level bubble for this sight first.');
  if (!staffIsPlumb(staff)) throw new Error('Hold the staff plumb before checking this sight.');
  return { ...run, staffPlumb: { ...run.staffPlumb, [id]: { ...staff, checkedRevision: staff.revision,
    ...(occupation?{checkedOccupationRevision:occupation.revision}:{}) } } };
}
export function levellingForSight(run: FieldLevelRun, id: LevelSightId): LevelSetup | null {
  return run.levelling?.[LEVEL_SIGHTS.find(s => s.id === id)!.setup] ?? null;
}
export function levelSightChecked(run: FieldLevelRun, id: LevelSightId): boolean {
  const setup = levellingForSight(run, id);
  const occupation=run.occupations?.[sightDefinition(id).setup];
  if(run.occupations&&!occupation)return false;
  return !setup || (surveyBubble(setup).centred && setup.checks[id] === setup.revision
    &&(!occupation||run.levelling![sightDefinition(id).setup].occupationChecks?.[id]===occupation.revision));
}
export function checkSurveyBubble(run: FieldLevelRun, id: LevelSightId): FieldLevelRun {
  if (!run.levelling) throw new Error('This historical run does not use level bubble checks.');
  const sight = LEVEL_SIGHTS.find(s => s.id === id);
  if (!sight) throw new Error('Choose a survey sight.');
  const occupation=requiredOccupation(run,id);
  if (sight.setup === 2 && !fieldSetupComplete(run, 1)) throw new Error('Record the first setup before moving the level.');
  const setup = run.levelling[sight.setup];
  if (!surveyBubble(setup).centred) throw new Error('Centre the level bubble before checking this sight.');
  return { ...run, levelling: { ...run.levelling,
    [sight.setup]: { ...setup, checks: { ...setup.checks, [id]: setup.revision },
      ...(occupation?{occupationChecks:{...run.levelling[sight.setup].occupationChecks,[id]:occupation.revision}}:{}) } } };
}
export function isWaterLevelSight(id: string): id is WaterLevelSightId {
  return id === 'water-a' || id === 'water-b';
}
export function levelSightLabel(run: FieldLevelRun, id: LevelSightId): string {
  return run.waterMethod === 'bed-depth' && isWaterLevelSight(id) ? 'Water bed' : LEVEL_SIGHTS.find(s => s.id === id)!.point;
}
export function expectedLevelWaterDepth(run: FieldLevelRun, id: LevelSightId): number | null {
  return run.waterMethod === 'bed-depth' && isWaterLevelSight(id) ? run.waterBedDepthMm ?? null : null;
}
export function levelSightComplete(run: FieldLevelRun, id: LevelSightId): boolean {
  const setup = levellingForSight(run, id);
  const staff = staffPlumbForSight(run, id);
  const occupation=run.occupations?.[sightDefinition(id).setup],depth=run.waterDepths?.[id as WaterLevelSightId];
  return (!run.occupations||!!occupation)&&!!run.readings[id] && (!occupation||run.readings[id]!.occupationRevision===occupation.revision)
    && (!setup || (levelSightChecked(run, id) && run.readings[id]!.levelCheckRevision === setup.revision))
    && (!staff || (staffSightChecked(run, id) && run.readings[id]!.staffCheckRevision === staff.revision))
    && (run.waterMethod !== 'bed-depth' || !isWaterLevelSight(id) || (!!depth&&(!occupation||observationIsCurrent(run,id,depth))))
    &&(!run.occupations||distanceIsCurrent(run,id));
}
export function expectedLevelReading(run: FieldLevelRun, id: LevelSightId): number {
  if(run.occupations){const occupation=requiredOccupation(run,id)!;return occupation.hiMm-fieldSightTarget(run,id).contactMm;}
  switch (id) {
    case 'bm-bs': case 'tbm-bs': return 1500;
    case 'tbm-fs': return 2000;
    case 'bm-fs': return 1000;
    case 'plate-a': return 4500 - run.plateMm;
    case 'plate-b': return 4000 - run.plateMm;
    case 'water-a': return 4500 - run.stageMm + (expectedLevelWaterDepth(run, id) ?? 0);
    case 'water-b': return 4000 - run.stageMm + (expectedLevelWaterDepth(run, id) ?? 0);
  }
}
export function fieldSetupComplete(run: FieldLevelRun, setup: 1 | 2): boolean {
  return LEVEL_SIGHTS.filter(s => s.setup === setup).every(s => levelSightComplete(run, s.id));
}
export function recordLevelSight(run: FieldLevelRun, id: LevelSightId, valueMm: number, timeMinutes: number): FieldLevelRun {
  const sight = LEVEL_SIGHTS.find(s => s.id === id);
  if (!sight) throw new Error('Choose a survey sight.');
  const occupation=requiredOccupation(run,id);observationTime(run,timeMinutes);
  if (!Number.isInteger(valueMm) || valueMm < 0 || valueMm > 5000) throw new Error('Enter a staff reading between 0.000 and 5.000 m.');
  if (sight.setup === 2 && !fieldSetupComplete(run, 1)) throw new Error('Record the first setup before moving the level.');
  if (!levelSightChecked(run, id)) throw new Error('Centre and check the level bubble for this sight before reading the staff.');
  if (!staffSightChecked(run, id)) throw new Error('Hold and check the staff plumb for this sight before reading.');
  const setup = levellingForSight(run, id);
  const staff = staffPlumbForSight(run, id);
  const readings = { ...run.readings, [id]: { valueMm, timeMinutes, ...(setup ? { levelCheckRevision: setup.revision } : {}),
    ...(staff ? { staffCheckRevision: staff.revision } : {}),...(occupation?{occupationRevision:occupation.revision}:{}) } };
  const supersededObservations=occupation?[...(run.supersededObservations??[])]:undefined;
  if(supersededObservations&&run.readings[id])supersededObservations.push(archiveObservation(run,id,'reading',run.readings[id]!,'reading-replaced',timeMinutes));
  // A new bed contact needs a new depth observation at that same contact.
  if (run.waterMethod === 'bed-depth' && isWaterLevelSight(id)) {
    const waterDepths = { ...run.waterDepths };
    if(supersededObservations&&waterDepths[id])supersededObservations.push(archiveObservation(run,id,'water-depth',waterDepths[id]!,'reading-replaced',timeMinutes));
    delete waterDepths[id];
    return { ...run, readings, waterDepths,...(supersededObservations?{supersededObservations}:{}) };
  }
  return { ...run, readings,...(supersededObservations?{supersededObservations}:{}) };
}
export function recordLevelWaterDepth(run: FieldLevelRun, id: LevelSightId, valueMm: number, timeMinutes: number): FieldLevelRun {
  if (run.waterMethod !== 'bed-depth' || !isWaterLevelSight(id)) throw new Error('Choose a bed-contact water observation.');
  const occupation=requiredOccupation(run,id);observationTime(run,timeMinutes);
  if (!Number.isInteger(valueMm) || valueMm < 0 || valueMm > 5000) throw new Error('Enter water depth between 0.000 and 5.000 m.');
  if (id === 'water-b' && !fieldSetupComplete(run, 1)) throw new Error('Record the first setup before moving the level.');
  if (run.staffPlumb||occupation) {
    const reading = run.readings[id], staff = staffPlumbForSight(run, id), setup = levellingForSight(run, id);
    if (!reading || !levelSightChecked(run, id) || !staffSightChecked(run, id)
      || (setup && reading.levelCheckRevision !== setup.revision) || (staff&&reading.staffCheckRevision !== staff.revision)
      ||(occupation&&reading.occupationRevision!==occupation.revision))
      throw new Error('Resight the checked bed before observing water depth.');
  }
  const setup=levellingForSight(run,id),staff=staffPlumbForSight(run,id);
  const supersededObservations=occupation?[...(run.supersededObservations??[])]:undefined;
  if(supersededObservations&&run.waterDepths?.[id])supersededObservations.push(archiveObservation(run,id,'water-depth',run.waterDepths[id]!,'depth-replaced',timeMinutes));
  return { ...run, waterDepths: { ...run.waterDepths, [id]: { valueMm, timeMinutes,...(occupation?{occupationRevision:occupation.revision,
    levelCheckRevision:setup?.revision??0,staffCheckRevision:staff?.revision??0}:{}) } },...(supersededObservations?{supersededObservations}:{}) };
}
function observationIsCurrent(run:FieldLevelRun,id:LevelSightId,observation:FieldLevelReading|FieldLevelDistance):boolean{
  const occupation=run.occupations?.[sightDefinition(id).setup];
  if(!occupation||observation.occupationRevision!==occupation.revision||!levelSightChecked(run,id)||!staffSightChecked(run,id))return false;
  const level=levellingForSight(run,id),staff=staffPlumbForSight(run,id);
  return (!level||observation.levelCheckRevision===level.revision)&&(!staff||observation.staffCheckRevision===staff.revision);
}
function distanceIsCurrent(run:FieldLevelRun,id:LevelSightId){
  const distance=run.distances?.[id];return !!distance&&observationIsCurrent(run,id,distance);
}
/** Record the observed hairs, not a hidden geometric distance. The stadia
 * multiplier is 100, with the authored horizontal sight's zero constant. */
export function recordLevelDistance(run:FieldLevelRun,id:LevelSightId,upperMm:number,lowerMm:number,timeMinutes:number):FieldLevelRun{
  const sight=sightDefinition(id);
  if(!run.occupations)throw new Error('This historical run does not capture stadia distances.');
  const occupation=requiredOccupation(run,id)!;observationTime(run,timeMinutes);
  if(![upperMm,lowerMm].every(Number.isInteger)||lowerMm<0||upperMm>5000||upperMm<=lowerMm)throw new Error('Enter upper and lower staff hairs from 0.000 to 5.000 m, with upper above lower.');
  if(sight.setup===2&&!fieldSetupComplete(run,1))throw new Error('Record the first setup before moving the level.');
  if(!levelSightChecked(run,id))throw new Error('Centre and check the level bubble before observing distance.');
  if(!staffSightChecked(run,id))throw new Error('Hold and check the staff plumb before observing distance.');
  const level=levellingForSight(run,id),staff=staffPlumbForSight(run,id),supersededObservations=[...(run.supersededObservations??[])];
  if(run.distances?.[id])supersededObservations.push(archiveObservation(run,id,'distance',run.distances[id]!,'distance-replaced',timeMinutes));
  return {...run,distances:{...run.distances,[id]:{upperMm,lowerMm,timeMinutes,occupationRevision:occupation.revision,
    levelCheckRevision:level?.revision??0,staffCheckRevision:staff?.revision??0}},supersededObservations};
}
export function fieldLevelDistances(run:FieldLevelRun){
  return LEVEL_SIGHTS.flatMap(sight=>{
    const observation=run.distances?.[sight.id];
    return observation&&distanceIsCurrent(run,sight.id)?[{id:sight.id,setup:sight.setup,point:levelSightLabel(run,sight.id),...observation,
      distanceMm:100*(observation.upperMm-observation.lowerMm)}]:[];
  });
}
export function fieldSightBalance(run:FieldLevelRun){
  const distances=fieldLevelDistances(run);let cumulative:number|null=0;
  const setups=([1,2] as const).map(setup=>{
    const bsId=setup===1?'bm-bs':'tbm-bs',fsId=setup===1?'tbm-fs':'bm-fs';
    const backsightDistanceMm=distances.find(row=>row.id===bsId)?.distanceMm??null;
    const foresightDistanceMm=distances.find(row=>row.id===fsId)?.distanceMm??null;
    const signedDifferenceMm=backsightDistanceMm===null||foresightDistanceMm===null?null:backsightDistanceMm-foresightDistanceMm;
    cumulative=cumulative===null||signedDifferenceMm===null?null:cumulative+signedDifferenceMm;
    return {setup,backsightDistanceMm,foresightDistanceMm,signedDifferenceMm,cumulativeDifferenceMm:cumulative};
  });
  return {setups,cumulativeDifferenceMm:cumulative};
}
/** Only entered values propagate into elevations. Missing sights are not filled with true readings. */
export function fieldLevelRows(run: FieldLevelRun): readonly LevelBookRow[] {
  const rows: LevelBookRow[] = [];
  const r = (id: LevelSightId) => {
    const reading=run.readings[id];return reading&&(!run.occupations||observationIsCurrent(run,id,reading))?reading.valueMm:undefined;
  };
  const benchmarkMm=run.benchmarkMm??3000;
  const hi1 = r('bm-bs') === undefined ? undefined : benchmarkMm + r('bm-bs')!;
  const tbm = hi1 === undefined || r('tbm-fs') === undefined ? undefined : hi1 - r('tbm-fs')!;
  const hi2 = tbm === undefined || r('tbm-bs') === undefined ? undefined : tbm + r('tbm-bs')!;
  let prior: number | undefined;
  for (const s of LEVEL_SIGHTS) {
    const value = r(s.id);
    if (value === undefined) continue;
    const hi = s.setup === 1 ? hi1 : hi2;
    const rl = s.id === 'bm-bs' ? benchmarkMm : s.id === 'tbm-bs' ? tbm : hi === undefined ? undefined : hi - value;
    // A reading before its backsight is retained but cannot yet produce a reduced level.
    if (rl === undefined) continue;
    const delta = prior === undefined || s.id === 'tbm-bs' ? 0 : rl - prior;
    rows.push({ point: levelSightLabel(run, s.id), setup: String(s.setup), bsMm: s.field === 'bsMm' ? value : null,
      isMm: s.field === 'isMm' ? value : null, fsMm: s.field === 'fsMm' ? value : null,
      riseMm: delta > 0 ? delta : null, fallMm: delta < 0 ? -delta : null,
      rlGaugeMm: rl, rlAhdMm: F.gaugeZeroAhdMm + rl,
      remarks: s.id === 'bm-bs' ? 'Known datum' : s.id === 'bm-fs' ? 'Close to permanent mark' : s.id === 'tbm-bs' ? 'Turning point' : 'Observed' });
    prior = rl;
    if (run.waterMethod === 'bed-depth' && isWaterLevelSight(s.id)) {
      const depth = run.waterDepths?.[s.id];
      if (depth&&(!run.occupations||observationIsCurrent(run,s.id,depth))) {
        const waterRl = rl + depth.valueMm;
        rows.push({ point: 'Water surface', setup: String(s.setup), bsMm: null, isMm: null, fsMm: null,
          riseMm: depth.valueMm > 0 ? depth.valueMm : null, fallMm: null, rlGaugeMm: waterRl, rlAhdMm: F.gaugeZeroAhdMm + waterRl,
          remarks: `Depth ${(depth.valueMm / 1000).toFixed(3)} m observed on staff.` });
        prior = waterRl;
      }
    }
  }
  return rows;
}
export function fieldLevelResults(run: FieldLevelRun) {
  const rows = fieldLevelRows(run);
  const plate = rows.filter(row => row.point.startsWith('SG1'));
  const water = rows.filter(row => row.point === 'Water surface');
  const closure = rows.find(row => row.point === 'BMGS425010' && row.setup === '2');
  return { rows, complete: fieldSetupComplete(run, 1) && fieldSetupComplete(run, 2),
    closureMm: closure ? closure.rlGaugeMm - (run.benchmarkMm??3000) : null,
    plateMm: plate.length === 2 ? Math.round((plate[0].rlGaugeMm + plate[1].rlGaugeMm) / 2) : null,
    stageMm: water.length === 2 ? Math.round((water[0].rlGaugeMm + water[1].rlGaugeMm) / 2) : null,
    plateRepeatDifferenceMm: plate.length === 2 ? plate[1].rlGaugeMm - plate[0].rlGaugeMm : null };
}
/** Authored game tolerance, not an industry survey acceptance specification. */
export function fieldSurveyIsAccurate(run: FieldLevelRun): boolean {
  const result = fieldLevelResults(run);
  return result.complete && result.closureMm !== null && Math.abs(result.closureMm) <= 2
    && LEVEL_SIGHTS.every(s => Math.abs(run.readings[s.id]!.valueMm - expectedLevelReading(run, s.id)) <= 1)
    && (run.waterMethod !== 'bed-depth' || (['water-a', 'water-b'] as const).every(id => {
      const expected = expectedLevelWaterDepth(run, id);
      return expected !== null && Math.abs(run.waterDepths![id]!.valueMm - expected) <= 1;
    }))&&(!run.occupations||fieldLevelDistances(run).every(row=>{
      const occupation=run.occupations![row.setup]!;
      return Math.abs(row.distanceMm-horizontalSightDistance(occupation,fieldSightTarget(run,row.id))*1000)<=FIELD_STADIA_ACCURACY_MM;
    }));
}

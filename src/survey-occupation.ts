import { terrainHeight, walkable, beyondWorkingSite } from './site';
import { INITIAL_SECTION_STAGE } from './section-geometry';
import { SURVEY_TRIPOD_RADIUS_M, SURVEY_TRIPOD_ANGLE_RADIANS, surveyTripodFeet } from './survey-tripod';
export { surveyTripodFeet } from './survey-tripod';

export type SurveyOccupation = {
  x:number; z:number; groundMm:number; instrumentHeightMm:number; hiMm:number; revision:number;
};
export type SurveyOccupationTarget = {x:number;z:number;contactMm:number};
export type SurveyTreeObstacle = {x:number;z:number;radius:number;heightM?:number};

/** Authored simulation limits, not survey tolerances or permission to enter water.
 * Feet share their deterministic footprint with survey-equipment.ts.
 * The K=100 stadia intercept is distance/100, with half above/below the axis.
 */
export const SURVEY_OCCUPATION_LIMITS = {
  coordinateStepM:.01,
  minInstrumentHeightMm:1200,
  maxInstrumentHeightMm:1800,
  tripodRadiusM:SURVEY_TRIPOD_RADIUS_M,
  tripodAngleRadians:SURVEY_TRIPOD_ANGLE_RADIANS,
  footGroundClearanceM:.15,
  maxFootSpreadM:.22,
  maxCentreFootDifferenceM:.18,
  minSightDistanceM:3,
  maxSightDistanceM:60,
  staffHeightMm:5000,
  stadiaFactor:100,
  sightClearanceM:.05,
  sightSampleStepM:.10,
  defaultTreeHeightM:12,
} as const;

function finitePoint(point:{x:number;z:number}|null|undefined,label:string) {
  if(!point||![point.x,point.z].every(Number.isFinite))throw new RangeError(`${label} must have finite coordinates.`);
}

export function horizontalSightDistance(occupation:Pick<SurveyOccupation,'x'|'z'>,
  target:Pick<SurveyOccupationTarget,'x'|'z'>):number {
  finitePoint(occupation,'Occupation');finitePoint(target,'Staff contact');
  return Math.hypot(target.x-occupation.x,target.z-occupation.z);
}

/** Validate a selected physical occupation without moving marks or terrain.
 * Tree obstacles are injected because the current scenery generator owns its
 * placements. Omitting them validates terrain only, not forest visibility.
 */
export function createSurveyOccupation(x:number,z:number,instrumentHeightMm:number,revision:number,
  targets:readonly SurveyOccupationTarget[],access=false,trees:readonly SurveyTreeObstacle[]=[],groundAt=terrainHeight):SurveyOccupation {
  finitePoint({x,z},'Occupation');
  if(!Number.isSafeInteger(instrumentHeightMm)||instrumentHeightMm<SURVEY_OCCUPATION_LIMITS.minInstrumentHeightMm
    ||instrumentHeightMm>SURVEY_OCCUPATION_LIMITS.maxInstrumentHeightMm)throw new RangeError('Instrument height must be 1200 to 1800 mm.');
  if(!Number.isSafeInteger(revision)||revision<0)throw new RangeError('Occupation revision must be a non-negative integer.');
  if(typeof access!=='boolean')throw new RangeError('Bank access must be true or false.');
  if(!Array.isArray(targets)||!targets.length)throw new RangeError('Choose at least one staff contact.');
  if(!Array.isArray(trees))throw new RangeError('Tree obstacles must be a list.');
  for(const target of targets){
    finitePoint(target,'Staff contact');
    if(!Number.isSafeInteger(target.contactMm))throw new RangeError('Staff contact elevation must be whole millimetres.');
  }
  for(const tree of trees){
    finitePoint(tree,'Tree');
    if(!Number.isFinite(tree.radius)||tree.radius<=0
      ||tree.heightM!==undefined&&(!Number.isFinite(tree.heightM)||tree.heightM<=0))throw new RangeError('Tree dimensions must be positive and finite.');
  }
  const step=SURVEY_OCCUPATION_LIMITS.coordinateStepM;
  x=Math.round(x/step)*step;z=Math.round(z/step)*step;
  const supports=[{x,z},...surveyTripodFeet(x,z)];
  const ground=supports.map(point=>{
    if(beyondWorkingSite(point.x,point.z)||!walkable(point.x,point.z,access))throw new RangeError('All tripod feet need accessible ground.');
    const y=groundAt(point.x,point.z);
    if(!Number.isFinite(y)||y<INITIAL_SECTION_STAGE+SURVEY_OCCUPATION_LIMITS.footGroundClearanceM)throw new RangeError('All tripod feet need firm dry ground.');
    if(trees.some(tree=>Math.hypot(tree.x-point.x,tree.z-point.z)<tree.radius+.03))throw new RangeError('Move the tripod clear of the tree.');
    return y;
  });
  const feet=ground.slice(1);
  if(Math.max(...feet)-Math.min(...feet)>SURVEY_OCCUPATION_LIMITS.maxFootSpreadM
    ||feet.some(y=>Math.abs(y-ground[0])>SURVEY_OCCUPATION_LIMITS.maxCentreFootDifferenceM))throw new RangeError('Choose more level footing for all three feet.');
  const groundMm=Math.round(ground[0]*1000),hiMm=groundMm+instrumentHeightMm;
  for(const target of targets){
    const distance=horizontalSightDistance({x,z},target);
    if(distance<SURVEY_OCCUPATION_LIMITS.minSightDistanceM||distance>SURVEY_OCCUPATION_LIMITS.maxSightDistanceM)throw new RangeError('Staff sights must be 3 to 60 m long.');
    const reading=hiMm-target.contactMm;
    const halfInterceptMm=distance*1000/(2*SURVEY_OCCUPATION_LIMITS.stadiaFactor);
    if(reading-halfInterceptMm<0||reading+halfInterceptMm>SURVEY_OCCUPATION_LIMITS.staffHeightMm)throw new RangeError('All three crosshairs must fall on the 5 m staff.');
    const count=Math.ceil(distance/SURVEY_OCCUPATION_LIMITS.sightSampleStepM);
    // All three rays leave the same eye. The lower stadia ray falls towards
    // the staff, so clearing it also clears the central and upper rays.
    // The contact can be recessed in a mark. Exclude the endpoint itself;
    // never rewrite its elevation to obtain clearance.
    for(let index=1;index<count;index++){
      const fraction=index/count;
      const px=x+(target.x-x)*fraction,pz=z+(target.z-z)*fraction;
      const lowestRayY=(hiMm-fraction*halfInterceptMm)/1000;
      if(groundAt(px,pz)+SURVEY_OCCUPATION_LIMITS.sightClearanceM>=lowestRayY)throw new RangeError('Terrain blocks a staff sight.');
    }
    for(const tree of trees){
      const dx=target.x-x,dz=target.z-z;
      const fraction=((tree.x-x)*dx+(tree.z-z)*dz)/(distance*distance);
      if(fraction<=0||fraction>=1)continue;
      const separation=Math.hypot(tree.x-(x+dx*fraction),tree.z-(z+dz*fraction));
      const top=groundAt(tree.x,tree.z)+(tree.heightM??SURVEY_OCCUPATION_LIMITS.defaultTreeHeightM);
      const lowestRayY=(hiMm-fraction*halfInterceptMm)/1000;
      if(separation<=tree.radius&&top>=lowestRayY)throw new RangeError('A tree blocks a staff sight.');
    }
  }
  return {x,z,groundMm,instrumentHeightMm,hiMm,revision};
}

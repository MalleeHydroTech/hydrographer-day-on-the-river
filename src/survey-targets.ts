import * as T from 'three';
import {SITE, terrainHeight,legacyTerrainHeight} from './site';
import {type SurveyPosition} from './survey-equipment';
import type {FieldLevelRun} from './field-survey';

/** Fixed occupations for the current authored circuit. Heights are absolute
 * fixture HIs, not heights above the mark or a user-selected setup. */
export function surveyInstrumentSetup(setup:1|2,run?:Pick<FieldLevelRun,'occupations'|'benchmarkMm'>):{origin:SurveyPosition;hi:number} {
  const occupation=run?.occupations?.[setup];
  if(occupation)return {origin:{x:occupation.x,y:(run?.benchmarkMm===undefined?legacyTerrainHeight:terrainHeight)(occupation.x,occupation.z),z:occupation.z},hi:occupation.hiMm/1000};
  if(run?.occupations)throw new RangeError('Place the tripod before taking this sight.');
  const mark=SITE[setup===1?'benchmark':'benchmark-2'];
  // Setup 2 occupies the firmer upslope side of the TBM apron. The former
  // (+.8,+.8) placement was almost 2 m above ground at the same HI.
  const x=mark.x+(setup===1?.8:-1),z=mark.z+(setup===1?.8:0);
  return {origin:{x,y:legacyTerrainHeight(x,z),z},hi:setup===1?4.5:4};
}

/** Actual enamel face, including its yaw and 18 mm offset from the plate group. */
export function surveyPlateTarget(plate:T.Object3D, plateMm:number):SurveyPosition {
  if (!Number.isFinite(plateMm)) throw new RangeError('Plate elevation must be finite.');
  const y=plateMm/1000;
  plate.updateWorldMatrix(true,false);
  const point=plate.localToWorld(new T.Vector3(0,y-plate.position.y,.018));
  // The authored graduation is an absolute elevation. Moving the plate changes
  // the snapshot elevation, never the level reading through a geometry offset.
  return {x:point.x,y,z:point.z};
}

export {surveyWaterFootprint,surveyWaterBedTarget,surveyWaterTarget} from './survey-contacts';

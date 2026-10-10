import { SITE, WORLD_HALF, LEGACY_SURVEY_MARKS, centre, halfWidth, terrainHeight, westBank } from './site';
import { STAFF_SHOE_WIDTH_M, STAFF_SHOE_DEPTH_M } from './staff-plumb';

export type SurveyContactPosition = {x:number;y:number;z:number};
export type SurveyContact = {id:'benchmark'|'benchmark-2'|'plate'|'water';x:number;z:number;contactMm:number};

/** Footprint of scenery.water: 512 half-metre rows, with a 1.3 m bank overlap. */
export function surveyWaterFootprint(z:number):{west:number;east:number} {
  if (!Number.isFinite(z) || Math.abs(z)>WORLD_HALF) throw new RangeError('Water sight must be inside the river mesh.');
  const step=WORLD_HALF*2/512;
  const a=-WORLD_HALF+Math.floor((z+WORLD_HALF)/step)*step,b=Math.min(WORLD_HALF,a+step);
  const fraction=b===a?0:(z-a)/(b-a);
  const edge=(at:number,side:number)=>centre(at)+side*(halfWidth(at)+1.3);
  return {west:edge(a,-1)*(1-fraction)+edge(b,-1)*fraction,east:edge(a,1)*(1-fraction)+edge(b,1)*fraction};
}

/** Supported shallow-edge contact. Depth is a fictional geometry snapshot,
 * not a general instruction for choosing or safely entering a river section. */
export function surveyWaterBedTarget(stageMm:number,depthMm:number,staffFacingOrigin?:{x:number;z:number}):SurveyContactPosition|null {
  if (!Number.isFinite(stageMm)) throw new RangeError('Water elevation must be finite.');
  if (!Number.isInteger(depthMm)||depthMm<=0||depthMm>5000)throw new RangeError('Supported staff depth must be between 1 and 5000 mm.');
  const z=SITE.gauge.z,stage=stageMm/1000,bed=(stageMm-depthMm)/1000;
  if(staffFacingOrigin && ![staffFacingOrigin.x,staffFacingOrigin.z].every(Number.isFinite))throw new RangeError('The staff facing position must be finite.');
  const supportedHeight=(x:number)=>{
    if(!staffFacingOrigin)return terrainHeight(x,z);
    const yaw=Math.atan2(staffFacingOrigin.x-x,staffFacingOrigin.z-z),c=Math.cos(yaw),s=Math.sin(yaw);
    let top=-Infinity;
    for(const dx of [-STAFF_SHOE_WIDTH_M/2,0,STAFF_SHOE_WIDTH_M/2])
      for(const dz of [-STAFF_SHOE_DEPTH_M/2,0,STAFF_SHOE_DEPTH_M/2])
        top=Math.max(top,terrainHeight(x+c*dx+s*dz,z-s*dx+c*dz));
    return top;
  };
  const footprint=surveyWaterFootprint(z);
  let dry=footprint.west,wet=centre(z);
  if (supportedHeight(dry)<=bed || supportedHeight(wet)>=bed) return null;
  for (let i=0;i<48;i++) {
    const x=(dry+wet)/2;
    if (supportedHeight(x)>bed) dry=x; else wet=x;
  }
  const x=(dry+wet)/2;
  if (x<footprint.west || x>footprint.east || terrainHeight(x,z)>=stage) return null;
  return {x,y:bed,z};
}

/** Historical direct-water sight. New runs use supported bed contact and depth. */
export function surveyWaterTarget(stageMm:number):SurveyContactPosition|null {
  const bed=surveyWaterBedTarget(stageMm,80);
  return bed?{...bed,y:stageMm/1000}:null;
}

/** Scene and replay share the same calibrated contacts. No client-supplied
 * target elevation or rendered Object3D is needed for physical validation. */
export function fieldSurveyTargets(stageMm:number,plateMm:number,depthMm:number,origin?:{x:number;z:number},benchmarkMm=3000):readonly SurveyContact[] {
  if(!Number.isInteger(stageMm)||!Number.isInteger(plateMm))throw new RangeError('Survey contact elevations must use integer millimetres.');
  const water=surveyWaterBedTarget(stageMm,depthMm,origin);
  if(!water)throw new RangeError('The water staff has no supported bed contact.');
  return [
    {id:'benchmark',x:SITE.benchmark.x,z:SITE.benchmark.z,contactMm:benchmarkMm},
    {id:'benchmark-2',x:SITE['benchmark-2'].x,z:SITE['benchmark-2'].z,contactMm:LEGACY_SURVEY_MARKS['benchmark-2'].contactElevation*1000},
    {id:'plate',x:westBank(SITE.gauge.z)+.22+Math.sin(-.3)*.018,z:SITE.gauge.z+Math.cos(-.3)*.018,contactMm:plateMm},
    {id:'water',x:water.x,z:water.z,contactMm:stageMm-depthMm},
  ];
}

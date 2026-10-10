/** Fixed footprint shared by the rendered rig and occupation validator. */
export const SURVEY_TRIPOD_RADIUS_M=.47;
export const SURVEY_TRIPOD_ANGLE_RADIANS=.18;
export function surveyTripodFeet(x:number,z:number):readonly {x:number;z:number}[]{
  if(![x,z].every(Number.isFinite))throw new RangeError('Tripod position must be finite.');
  return Array.from({length:3},(_,index)=>{
    const angle=index*Math.PI*2/3+SURVEY_TRIPOD_ANGLE_RADIANS;
    return {x:x+Math.sin(angle)*SURVEY_TRIPOD_RADIUS_M,z:z+Math.cos(angle)*SURVEY_TRIPOD_RADIUS_M};
  });
}

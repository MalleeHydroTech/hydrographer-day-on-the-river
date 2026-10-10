/** Tenths of a degree. These limits and initial poses are authored practice
 * fixtures, not a manufacturer's rod-level calibration or field acceptance. */
export interface StaffPlumbState {
  fore:number;
  side:number;
  revision:number;
  checkedRevision:number|null;
}
export type StaffLeanAxis='fore'|'side';
export const STAFF_PLUMB_TOLERANCE_STEPS=2;
export const STAFF_SHOE_WIDTH_M=.064;
export const STAFF_SHOE_DEPTH_M=.016;
export const STAFF_FACE_OFFSET_M=.007;
export function initialStaffPlumb(index:number):StaffPlumbState {
  return {fore:index%2===0?20:-20,side:index%3===0?12:-12,revision:0,checkedRevision:null};
}
export function turnStaffPlumb(state:StaffPlumbState,axis:StaffLeanAxis,step:number):StaffPlumbState {
  if(!['fore','side'].includes(axis)||!Number.isInteger(step)||Math.abs(step)>50)throw new Error('Choose a staff position from -5 to 5 degrees.');
  return state[axis]===step?state:{...state,[axis]:step,revision:state.revision+1,checkedRevision:null};
}
export function staffIsPlumb(state:StaffPlumbState):boolean {
  return Math.hypot(state.fore,state.side)<=STAFF_PLUMB_TOLERANCE_STEPS;
}
/** Local Rz(side) * Rx(fore). The local vertical projects into the eyepiece as
 * (-sin(side)*cos(fore), cos(side)*cos(fore)). CC8's forward-only cosine
 * projection is retained; the real flat shoe's support lift is separate. */
export function staffLeanBasis(state:StaffPlumbState) {
  if(!Number.isInteger(state.fore)||!Number.isInteger(state.side)||Math.abs(state.fore)>50||Math.abs(state.side)>50)throw new RangeError('Staff lean is outside the authored range.');
  const fore=state.fore*Math.PI/1800,side=state.side*Math.PI/1800;
  const cf=Math.cos(fore),sf=Math.sin(fore),cs=Math.cos(side),ss=Math.sin(side);
  return {xx:cs,xy:ss,xz:0,yx:-ss*cf,yy:cs*cf,yz:sf,zx:ss*sf,zy:-cs*sf,zz:cf};
}
/** Place the lowest sampled sole point on the actual support. Flat references
 * use contact.y; the tested water bed supplies its terrain function. No tilt
 * formula is allowed to sink a thick shoe through its support. */
export function staffContactLiftM(state:StaffPlumbState,contact:{x:number;y:number;z:number},yaw:number,support?:(x:number,z:number)=>number):number {
  const b=staffLeanBasis(state),cy=Math.cos(yaw),sy=Math.sin(yaw);
  let lift=-Infinity;
  for(const x of [-STAFF_SHOE_WIDTH_M/2,0,STAFF_SHOE_WIDTH_M/2])for(const z of [-STAFF_SHOE_DEPTH_M/2,0,STAFF_SHOE_DEPTH_M/2]){
    const lx=b.xx*x+b.zx*z,ly=b.xy*x+b.zy*z,lz=b.xz*x+b.zz*z;
    const wx=contact.x+cy*lx+sy*lz,wz=contact.z-sy*lx+cy*lz;
    const height=support?support(wx,wz):contact.y;
    if(!Number.isFinite(height))throw new RangeError('Staff support must be finite.');
    lift=Math.max(lift,height-contact.y-ly);
  }
  return lift;
}
export function staffApparentReadingMm(plumbReadingMm:number,state:StaffPlumbState,liftM=staffContactLiftM(state,{x:0,y:0,z:0},0),faceOffsetM=STAFF_FACE_OFFSET_M):number {
  if(!Number.isFinite(plumbReadingMm)||!Number.isFinite(liftM)||!Number.isFinite(faceOffsetM))throw new RangeError('Staff projection must be finite.');
  const b=staffLeanBasis(state);
  return (plumbReadingMm-(liftM+faceOffsetM*b.zy)*1000)/b.yy;
}
export function staffEyepieceMatrix(plumbReadingMm:number,state:StaffPlumbState,liftM:number,pxPerMm=1.8,centre=360) {
  if(![plumbReadingMm,liftM,pxPerMm,centre].every(Number.isFinite)||pxPerMm<=0)throw new RangeError('Staff projection must be finite.');
  const b=staffLeanBasis(state),pivot=centre+plumbReadingMm*pxPerMm;
  const a=b.xx,vb=-b.xy,c=-b.yx,d=b.yy;
  return [a,vb,c,d,centre-a*centre-c*pivot+b.zx*STAFF_FACE_OFFSET_M*1000*pxPerMm,
    pivot-vb*centre-d*pivot-(liftM+b.zy*STAFF_FACE_OFFSET_M)*1000*pxPerMm] as const;
}

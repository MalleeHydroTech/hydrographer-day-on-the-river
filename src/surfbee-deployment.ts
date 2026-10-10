import * as T from 'three';

export const SURFBEE_LEG_TRAVEL_SECONDS = 13;
export const SURFBEE_BANK_PAUSE_SECONDS = .75;
export const SURFBEE_FERRY_YAW_DEGREES = 3;
const LEG_SECONDS = SURFBEE_LEG_TRAVEL_SECONDS + SURFBEE_BANK_PAUSE_SECONDS;
export const SURFBEE_DURATION = 4 * LEG_SECONDS;
const BANK_MARGIN = .2;
const smooth = (t:number) => t*t*(3-2*t);

export interface SurfbeeEnvelope { radius:number; waterlineY:number }

/** Use the complete exported assembly, including anything projecting past the hull. */
export function prepareSurfbee(scene:T.Group) {
  const root=scene.getObjectByName('surfbee_adcp');
  if(!root)throw new Error('Surfbee model root is missing.');
  const metadata=root.userData;
  if(metadata.hullLengthM!==1.65||metadata.hullBeamM!==.75||metadata.hullHeightM!==.1||!Number.isFinite(metadata.waterlineY))throw new Error('Surfbee dimensions or waterline metadata are missing.');
  scene.updateMatrixWorld(true);
  const bounds=new T.Box3().setFromObject(scene);
  const radius=Math.hypot(Math.max(Math.abs(bounds.min.x),Math.abs(bounds.max.x)),Math.max(Math.abs(bounds.min.z),Math.abs(bounds.max.z)));
  if(!Number.isFinite(radius)||radius<=0)throw new Error('Surfbee geometry has invalid bounds.');
  const propellers:T.Object3D[]=[];
  scene.traverse(object=>{
    if(object instanceof T.Mesh){object.castShadow=true;object.receiveShadow=true;}
    if(['surfbee_propeller_port','surfbee_propeller_starboard','surfbee_propeller_rear'].includes(object.name))propellers.push(object);
  });
  return {model:scene,envelope:{radius,waterlineY:metadata.waterlineY} as SurfbeeEnvelope,propellers};
}

/** Conservative swept footprint includes bank slope and the complete assembly. */
export function surfbeeCorridor(z:number,envelope:SurfbeeEnvelope,west:(z:number)=>number,east:(z:number)=>number) {
  let left=-Infinity,right=Infinity;
  for(let i=0;i<=24;i++){
    const sampleZ=z-envelope.radius+2*envelope.radius*i/24;
    left=Math.max(left,west(sampleZ)+envelope.radius+BANK_MARGIN);
    right=Math.min(right,east(sampleZ)-envelope.radius-BANK_MARGIN);
  }
  if(!(right>left))throw new Error('The channel is too narrow for the Surfbee assembly.');
  return {left,right};
}

/** Four alternating transects at one quarter of the former crossing speed. Bow faces upstream. */
export function surfbeePose(elapsed:number,stage:number,z:number,envelope:SurfbeeEnvelope,corridor:{left:number;right:number}) {
  const time=Math.max(0,Math.min(SURFBEE_DURATION,elapsed));
  const leg=Math.min(3,Math.floor(time/LEG_SECONDS));
  const local=time-leg*LEG_SECONDS,travelSeconds=SURFBEE_LEG_TRAVEL_SECONDS;
  const forward=leg%2===0;
  const progress=smooth(Math.min(1,local/travelSeconds));
  const across=forward?progress:1-progress;
  const bankPause=smooth(Math.max(0,Math.min(1,(local-travelSeconds)/SURFBEE_BANK_PAUSE_SECONDS)));
  const yaw=T.MathUtils.degToRad(SURFBEE_FERRY_YAW_DEGREES);
  const crossingHeading=Math.PI+(forward?-yaw:yaw);
  const nextHeading=Math.PI+(forward?yaw:-yaw);
  return {x:corridor.left+(corridor.right-corridor.left)*across,y:stage-envelope.waterlineY,z,
    heading:leg===3?crossingHeading:crossingHeading+(nextHeading-crossingHeading)*bankPause,
    turning:leg<3&&local>travelSeconds};
}

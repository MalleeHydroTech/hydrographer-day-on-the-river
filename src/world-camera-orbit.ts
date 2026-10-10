/** World orbit. Inspection cameras and the north-up minimap stay independent. */
export const BASE_CAMERA_YAW=Math.atan2(20,24);
export const BASE_CAMERA_ELEVATION=Math.atan2(26,Math.hypot(20,24));
export const MIN_CAMERA_ELEVATION=20*Math.PI/180,MAX_CAMERA_ELEVATION=75*Math.PI/180;
const clampElevation=(angle:number)=>Math.max(MIN_CAMERA_ELEVATION,Math.min(MAX_CAMERA_ELEVATION,angle));
const QUARTER=Math.PI/2,TAU=Math.PI*2;
export const wrapCameraYaw=(yaw:number)=>((yaw%TAU)+TAU)%TAU;
export function cameraOrbitOffset(yaw:number,elevation=BASE_CAMERA_ELEVATION){
  const distance=Math.hypot(20,26,24),angle=clampElevation(elevation),radius=distance*Math.cos(angle);
  return {x:Math.sin(yaw)*radius,y:distance*Math.sin(angle),z:Math.cos(yaw)*radius};
}
export function screenWalkDirection(x:number,y:number,yaw:number){
  const length=Math.hypot(x,y)||1,s=Math.sin(yaw),c=Math.cos(yaw);
  return {x:(x*c+y*s)/length,z:(y*c-x*s)/length};
}
export class WorldCameraOrbit{
  yaw=BASE_CAMERA_YAW;
  elevation=BASE_CAMERA_ELEVATION;
  private pointer:number|null=null;
  private startX=0;
  private startYaw=0;
  private lastY=0;
  get dragging(){return this.pointer!==null;}
  cycle(direction=1){
    const relative=(this.yaw-BASE_CAMERA_YAW)/QUARTER;
    this.yaw=wrapCameraYaw(BASE_CAMERA_YAW+(direction>0?Math.floor(relative+1e-7)+1:Math.ceil(relative-1e-7)-1)*QUARTER);
  }
  tilt(direction:number){this.elevation=clampElevation(this.elevation+direction*5*Math.PI/180);}
  begin(id:number,button:number,x:number,allowed:boolean,y=0){
    if(button!==1||!allowed||this.dragging)return false;
    this.pointer=id;this.startX=x;this.startYaw=this.yaw;this.lastY=y;return true;
  }
  move(id:number,x:number,y=this.lastY){
    if(this.pointer!==id)return false;
    this.yaw=wrapCameraYaw(this.startYaw-(x-this.startX)*.008);
    this.elevation=clampElevation(this.elevation-(y-this.lastY)*.004);this.lastY=y;return true;
  }
  end(id:number){if(this.pointer!==id)return false;this.pointer=null;return true;}
  cancel(){this.pointer=null;}
}

import type { LandmarkId } from './domain/types';
import { channelBedAt, channelCentre, channelHalfWidth, sectionApproach, INITIAL_SECTION_STAGE } from './section-geometry';

export type DiscoveryId = 'lost-meter' | 'flood-boot' | 'field-diary' | 'chart-recorder' | 'signpost' | 'old-cableway';
export type SiteId = LandmarkId | 'fishing' | 'gco' | DiscoveryId;
export function isFieldSite(id:SiteId):id is LandmarkId { return !['fishing','gco','lost-meter','flood-boot','field-diary','chart-recorder','signpost','old-cableway'].includes(id); }
export interface SitePoint { id: SiteId; name: string; x: number; z: number; radius: number }
export const SITE: Record<SiteId, SitePoint> = {
  vehicle: { id: 'vehicle', name: 'Field vehicle', x: -13, z: 9, radius: 3.1 },
  benchmark: { id: 'benchmark', name: 'BMGS000902', x: -8.5-14/Math.sqrt(2), z: -3-14/Math.sqrt(2), radius: 2.3 },
  'benchmark-2': { id: 'benchmark-2', name: 'TBM 01', x: -8.5+12/Math.sqrt(2), z: -3+12/Math.sqrt(2), radius: 2.2 },
  shelter: { id: 'shelter', name: 'Gauging station', x: -8.5, z: -3, radius: 2.7 },
  gauge: { id: 'gauge', name: 'Staff gauge', x: -1.65, z: -1.1, radius: 2.4 },
  gco: { id: 'gco', name: 'Fixed GCO reference', x: channelCentre(-2.7)-channelHalfWidth(-2.7)-2.4, z: -2.7, radius: 1.7 },
  'shallow-section': { id: 'shallow-section', name: 'Wading section', ...sectionApproach('shallow'), radius: 2.8 },
  'deep-section': { id: 'deep-section', name: 'Gauging section', ...sectionApproach('deep'), radius: 2.8 },
  control: { id: 'control', name: 'Bedrock control', x: 2, z: 11.8, radius: 3.5 },
  fishing: { id: 'fishing', name: 'The Smoko Spot', x: channelCentre(-1.1)+channelHalfWidth(-1.1)+1.65, z: -1.1, radius: 2.4 },
  'lost-meter': { id: 'lost-meter', name: 'Old instrument case', x: channelCentre(-17)-channelHalfWidth(-17)-7.5, z: -17, radius: 2.0 },
  'flood-boot': { id: 'flood-boot', name: 'Gum boot', x: channelCentre(-51)-channelHalfWidth(-51)-2.7, z: -51, radius: 1.7 },
  'field-diary': { id: 'field-diary', name: 'Old field diary', x: channelCentre(34)+channelHalfWidth(34)+2.7, z: 34, radius: 2.0 },
  'chart-recorder': { id: 'chart-recorder', name: 'Old chart recorder', x: channelCentre(-37)+channelHalfWidth(-37)+4.5, z: -37, radius: 2.4 },
  signpost: { id: 'signpost', name: 'Gauging sections', x: channelCentre(-41.5)-channelHalfWidth(-41.5)-3, z: -41.5, radius: 2.0 },
  'old-cableway': { id: 'old-cableway', name: 'Old cableway', x: channelCentre(-68)+(8.35-.8*3.55)/Math.sqrt(1.64), z: -68+(.8*8.35+3.55)/Math.sqrt(1.64), radius: 2.2 },
};
/** Survey contact levels remain independent of the surrounding enclosure/rock. */
export const LEGACY_SURVEY_MARKS = {
  benchmark: { contactElevation: 3, terrainElevation: 3.09, flatRadius: .75 },
  'benchmark-2': { contactElevation: 2.5, terrainElevation: 2.49, flatRadius: .20 },
} as const;
/** New fictional installation: recessed pin in ordinary bank ground. Gauge
 * zero and every other survey contact remain unchanged. Old replay uses the
 * retained mound and 3.000 m benchmark explicitly. */
export const SURVEY_MARKS = {
  ...LEGACY_SURVEY_MARKS,
  benchmark: {
    contactElevation: Math.round(naturalTerrainHeight(SITE.benchmark.x,SITE.benchmark.z)*1000)/1000-.09,
    terrainElevation: Math.round(naturalTerrainHeight(SITE.benchmark.x,SITE.benchmark.z)*1000)/1000,
    flatRadius:.40,
  },
} as const;
export const START = { x: -10.6, z: 10.2 };
export const WORLD_HALF = 128;
export const REVEAL_HALF = 96;
export const WALKABLE_HALF = 112;
/** An irregular encounter perimeter beyond all fieldwork, well inside the scenery. */
export function beyondWorkingSite(x:number,z:number):boolean {
  const angle=Math.atan2(z,x),limit=84+4*Math.sin(angle*3)+3*Math.cos(angle*5);
  return Math.hypot(x,z)>limit;
}
export const centre = channelCentre;
export const halfWidth = channelHalfWidth;
export const westBank = (z: number) => centre(z) - halfWidth(z);
export const eastBank = (z: number) => centre(z) + halfWidth(z);
function bankTrack(fromZ:number,toZ:number){
  const count=Math.ceil(Math.abs(toZ-fromZ)/3);
  return Array.from({length:count+1},(_,i)=>{
    const z=fromZ+(toZ-fromZ)*i/count;
    return {x:westBank(z)-2,z};
  });
}
const upstreamTrack=bankTrack(SITE.gauge.z,SITE['shallow-section'].z);
export const PATH = [START, SITE.vehicle, {x:-9,z:4}, SITE.shelter, SITE.benchmark,
  SITE.shelter, SITE.gauge, ...upstreamTrack, SITE['shallow-section'],
  ...[...upstreamTrack].reverse(), SITE.gauge, SITE['benchmark-2'], {x:-.7,z:9}, SITE.control];
const trackSegments=PATH.slice(1).map((b,i)=>{
  const a=PATH[i],dx=b.x-a.x,dz=b.z-a.z;
  return {a,dx,dz,inverseLengthSquared:1/(dx*dx+dz*dz||1)};
});
function smooth(x:number) { const t=Math.max(0,Math.min(1,x)); return t*t*(3-2*t); }
export function naturalTerrainHeight(x:number,z:number):number {
  const d = Math.abs(x-channelCentre(z))-channelHalfWidth(z);
  const bed=channelBedAt(x,z);
  const base = bed + smooth((d+1.05)/3.5)*(1.49-bed);
  const hills = (Math.sin(x*.19)*Math.cos(z*.15)*.37 + Math.sin((x+z)*.31)*.1) * smooth((d+1)/4);
  const across=x-channelCentre(12),crestZ=12+.19*Math.sin(across*.85)+.08*Math.sin(across*2.6);
  const shelf = Math.exp(-(((z-crestZ)/(1.35+.13*Math.sin(across*1.4)))**4)) * (1-smooth((Math.abs(across)-5)/2));
  let y=base+hills;
  const rockCrest=.40+.11*smooth((Math.abs(across)-2.7)/1.8)+.025*(1+Math.sin(across*3.4))*smooth((Math.abs(across)-1)/3);
  y+=(Math.max(y,rockCrest)-y)*shelf;
  return y;
}
function terrainWithMarks(x:number,z:number,legacy:boolean):number {
  let y=naturalTerrainHeight(x,z);
  for(const id of ['benchmark','benchmark-2'] as const){
    const point=SITE[id],mark=(legacy?LEGACY_SURVEY_MARKS:SURVEY_MARKS)[id];
    const outer=!legacy&&id==='benchmark'?1.1:3.6;
    const distance=Math.hypot(x-point.x,z-point.z),blend=1-smooth((distance-mark.flatRadius)/(outer-mark.flatRadius));
    y=y*(1-blend)+mark.terrainElevation*blend;
  }
  return y;
}
export const terrainHeight=(x:number,z:number)=>terrainWithMarks(x,z,false);
export const legacyTerrainHeight=(x:number,z:number)=>terrainWithMarks(x,z,true);
export function distanceToSegment(x:number,z:number,a:{x:number;z:number},b:{x:number;z:number}):number {
  const dx=b.x-a.x,dz=b.z-a.z,l=dx*dx+dz*dz;
  const t=l?Math.max(0,Math.min(1,((x-a.x)*dx+(z-a.z)*dz)/l)):0;
  return Math.hypot(x-a.x-dx*t,z-a.z-dz*t);
}
export function trackDistance(x:number,z:number):number {
  let nearest=Infinity;
  for(const {a,dx,dz,inverseLengthSquared} of trackSegments){
    const t=Math.max(0,Math.min(1,((x-a.x)*dx+(z-a.z)*dz)*inverseLengthSquared));
    const px=x-a.x-dx*t,pz=z-a.z-dz*t;
    nearest=Math.min(nearest,px*px+pz*pz);
  }
  return Math.sqrt(nearest);
}
export function walkable(x:number,z:number,access:boolean):boolean {
  if(Math.abs(x)>WALKABLE_HALF||Math.abs(z)>WALKABLE_HALF) return false;
  const west = westBank(z), east=eastBank(z);
  const controlApron = z>9.6&&z<14.4&&x<3.8;
  const crossing = access&&z>10.5&&z<13.4;
  if(x>west-1.4&&x<east+1.4&&!controlApron&&!crossing&&terrainHeight(x,z)<INITIAL_SECTION_STAGE+.07)return false;
  if(x>east+.45&&!access)return false;
  if(Math.abs(x-SITE.shelter.x)<.8&&Math.abs(z-SITE.shelter.z)<.5)return false;
  if(Math.abs(x+14.6)<1.3&&Math.abs(z-9)<2.5)return false;
  return true;
}
export function sightRadius(x:number,z:number):number {
  if(Math.abs(x-centre(z))<halfWidth(z)+3.5)return 21;
  if(Object.values(SITE).some(p=>Math.hypot(x-p.x,z-p.z)<p.radius+1))return 15;
  return trackDistance(x,z)<2.3?14:7.5;
}
export function sightCost(x:number,z:number):number {
  if(Math.abs(x-centre(z))<halfWidth(z)+3.5||trackDistance(x,z)<2.5)return 1;
  if(Object.values(SITE).some(point=>Math.hypot(x-point.x,z-point.z)<point.radius+1.8))return 1;
  return 2.8;
}
export function visibilityAt(from:{x:number;z:number},to:{x:number;z:number},radius=sightRadius(from.x,from.z),cost=sightCost):number {
  const distance=Math.hypot(to.x-from.x,to.z-from.z);if(distance>radius)return 0;
  let resistance=1;
  if(radius>8){
    resistance=0;
    for(let i=1;i<=8;i++){const f=i/8;resistance+=cost(from.x+(to.x-from.x)*f,from.z+(to.z-from.z)*f)/8;}
  }
  return Math.max(0,Math.min(1,(radius-distance*resistance)/3));
}
export function nearestSite(x:number,z:number):SitePoint|null {
  let best:SitePoint|null=null, d=Infinity;
  for(const p of Object.values(SITE)){const n=Math.hypot(x-p.x,z-p.z);if(n<p.radius&&n<d){best=p;d=n;}}
  return best;
}

// Find paths against the same visible-bank constraints used for keyboard movement.
export function findPath(from:{x:number;z:number},to:{x:number;z:number},access:boolean):{x:number;z:number}[] {
  const step=.65, key=(x:number,z:number)=>`${x},${z}`;
  const start={x:Math.round(from.x/step),z:Math.round(from.z/step)};
  let end={x:Math.round(to.x/step),z:Math.round(to.z/step)};
  if(!walkable(end.x*step,end.z*step,access)){
    let found=false;
    for(let r=1;r<7&&!found;r++)for(let dx=-r;dx<=r&&!found;dx++)for(let dz=-r;dz<=r;dz++){
      if(walkable((end.x+dx)*step,(end.z+dz)*step,access)){end={x:end.x+dx,z:end.z+dz};found=true;break;}
    }
    if(!found)return [];
  }
  const open=[start], g=new Map([[key(start.x,start.z),0]]), parent=new Map<string,string>();
  const nodes=new Map<string,{x:number;z:number}>([[key(start.x,start.z),start]]);
  const closed=new Set<string>();
  const heuristic=(p:{x:number;z:number})=>Math.hypot(end.x-p.x,end.z-p.z);
  for(let it=0;open.length&&it<9000;it++){
    let bi=0,bv=Infinity;for(let j=0;j<open.length;j++){const v=(g.get(key(open[j].x,open[j].z))??Infinity)+heuristic(open[j]);if(v<bv){bv=v;bi=j;}}
    const p=open.splice(bi,1)[0],k=key(p.x,p.z);
    if(p.x===end.x&&p.z===end.z){
      const path=[];let cur=k;
      while(parent.has(cur)){const n=nodes.get(cur)!;path.unshift({x:n.x*step,z:n.z*step});cur=parent.get(cur)!;}
      // The grid plans the route, but a safe final approach ends at the actual
      // clicked point. Survey tripod placement needs that sub-grid precision.
      const last=path.at(-1)??from,length=Math.hypot(to.x-last.x,to.z-last.z);
      const samples=Math.max(1,Math.ceil(length/.05));
      if(length<step*1.5&&Array.from({length:samples+1},(_,i)=>i/samples).every(f=>walkable(last.x+(to.x-last.x)*f,last.z+(to.z-last.z)*f,access)))path.push({x:to.x,z:to.z});
      return path;
    }
    closed.add(k);
    for(let dx=-1;dx<=1;dx++)for(let dz=-1;dz<=1;dz++){
      if(!dx&&!dz)continue;const n={x:p.x+dx,z:p.z+dz},nk=key(n.x,n.z);
      if(closed.has(nk)||!walkable(n.x*step,n.z*step,access))continue;
      if(dx&&dz&&(!walkable((p.x+dx)*step,p.z*step,access)||!walkable(p.x*step,(p.z+dz)*step,access)))continue;
      const ng=g.get(k)!+Math.hypot(dx,dz);
      if(ng<(g.get(nk)??Infinity)){g.set(nk,ng);parent.set(nk,k);nodes.set(nk,n);if(!open.some(o=>o.x===n.x&&o.z===n.z))open.push(n);}
    }
  }
  return [];
}

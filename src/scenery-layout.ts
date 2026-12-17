import {centre,halfWidth,trackDistance,SITE,terrainHeight} from './site';

/** The rendered scene and survey replay consume the same ordered placements.
 * Keep rejection branches and random draws here, independent of Three.js. */
export function random(seed=0x67c32){return ()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296;};}
export type LayoutRandom=()=>number;
export function waterParticles(rnd:LayoutRandom){
  return Array.from({length:420},(_,i)=>{
    const shallow=i<72,z=shallow?SITE['shallow-section'].z+(rnd()-.5)*16:-125+rnd()*250;
    const fraction=(rnd()-.5)*1.55,accent=rnd()<(shallow?.31:.22);
    return {fraction,z,speed:.18+rnd()*.32,w:accent?.018+rnd()*.026:.004+rnd()*.010,
      l:accent?.24+rnd()*.43:.055+rnd()*.14,angle:(rnd()-.5)*(shallow?.24:.16)};
  });
}
export function controlFoamParticles(rnd:LayoutRandom){
  return Array.from({length:72},()=>({fraction:(rnd()-.5)*.78,z:12.1+rnd()*3,speed:.45+rnd()*.42,w:.010+rnd()*.028,l:.055+rnd()*.12}));
}
export function riverRockPlacements(rnd:LayoutRandom){
  const outcrops=[{z:-94,side:1,length:7},{z:-76,side:-1,length:4},{z:-46,side:-1,length:5},
    {z:-17,side:1,length:4},{z:7.5,side:1,length:2.8},{z:17,side:-1,length:4},
    {z:40,side:1,length:5},{z:65,side:-1,length:7},{z:98,side:1,length:5}];
  const rocks=[];
  for(let i=0;i<1700;i++){
    let z=-116+rnd()*232;const side=rnd()<.5?-1:1;
    if(Math.abs(z-12)<2.5)z+=z<12?-2.6:2.6;
    const geology=outcrops.reduce((strength,o)=>o.side===side?Math.max(strength,Math.exp(-(((z-o.z)/o.length)**2))):strength,0);
    if(rnd()>.018+geology*.64)continue;
    const x=centre(z)+side*(halfWidth(z)-.15+rnd()*3.4);
    if(trackDistance(x,z)<1.15)continue;
    if((['shallow-section','deep-section'] as const).some(id=>Math.hypot(x-SITE[id].x,z-SITE[id].z)<2.15))continue;
    const s=.12+rnd()*.5;
    rocks.push({variant:i%3,x,z,y:terrainHeight(x,z)-s*.27,s,sx:s*2.6,sy:s*(.75+rnd()*.65),sz:s*(1.8+rnd()*.7),
      rx:rnd()*.16,ry:.5+rnd()*.6,rz:rnd()*.12,h:.10+rnd()*.025,saturation:.015+rnd()*.02,l:.90+rnd()*.10});
  }
  return rocks;
}
export function riverGumPlacements(rnd:LayoutRandom){
  const clear=(x:number,z:number)=>Object.values(SITE).some(p=>Math.hypot(p.x-x,p.z-z)<(p.id==='vehicle'?7.5:p.id==='shelter'?6:p.radius+1.8))||trackDistance(x,z)<2.5;
  const cells=new Map<string,{x:number;z:number}[]>(),trees=[];
  const crowded=(x:number,z:number)=>{
    const gx=Math.floor(x/3),gz=Math.floor(z/3);
    for(let dx=-1;dx<=1;dx++)for(let dz=-1;dz<=1;dz++)if(cells.get(`${gx+dx},${gz+dz}`)?.some(p=>(p.x-x)**2+(p.z-z)**2<2.3**2))return true;
    return false;
  };
  for(let variant=0;variant<3;variant++)for(let i=0;i<530;i++){
    const near=i<135,x=near?-42+rnd()*76:-108+rnd()*216,z=near?-75+rnd()*110:-108+rnd()*216;
    if(!near&&((x>-42&&x<34&&z>-75&&z<35)||Math.hypot(x,z)>105+7*Math.sin(Math.atan2(z,x)*3)+5*Math.cos(Math.atan2(z,x)*5)))continue;
    if(Math.abs(x-centre(z))<halfWidth(z)+3.4||clear(x,z)||crowded(x,z))continue;
    const s=.75+rnd()*.65;trees.push({variant,x,z,s,angle:rnd()*6.28,radius:1.7*s});
    const key=`${Math.floor(x/3)},${Math.floor(z/3)}`,cell=cells.get(key)??[];cell.push({x,z});cells.set(key,cell);
  }
  return trees;
}
export function createSceneryLayout(){
  const rnd=random(),water=waterParticles(rnd),foam=controlFoamParticles(rnd),rocks=riverRockPlacements(rnd),trees=riverGumPlacements(rnd);
  return {water,foam,rocks,trees,rnd};
}
const canonical=createSceneryLayout();
const litterTrees=Object.freeze(canonical.trees.map(tree=>Object.freeze({x:tree.x,z:tree.z,s:tree.s,angle:tree.angle})));
/** Read-only source positions for build-time litter placement. No new random draws. */
export function groundLitterTreePositions(){return litterTrees;}
/** Conservative tree clearance envelopes match walking collision radii.
 * Cabinet and vehicle use circumscribed horizontal footprints and actual
 * authored top heights. They cannot be omitted by a submitted action. */
const obstacles=Object.freeze([
  ...canonical.trees.map(t=>Object.freeze({x:t.x,z:t.z,radius:t.radius})),
  Object.freeze({x:SITE.shelter.x,z:SITE.shelter.z,radius:Math.hypot(.8,.6),heightM:3.1}),
  Object.freeze({x:-14.6,z:9,radius:Math.hypot(1.3,2.5),heightM:2.46}),
]);
export function surveySceneObstacles(){return obstacles;}

import { describe, expect, it } from 'vitest';
import { createSurveyOccupation as createOccupation, horizontalSightDistance, surveyTripodFeet, SURVEY_OCCUPATION_LIMITS,
  type SurveyOccupationTarget } from '../src/survey-occupation';
import { SITE, legacyTerrainHeight as terrainHeight, walkable, westBank } from '../src/site';
import { fieldSurveyTargets } from '../src/survey-contacts';

const createSurveyOccupation=(...args:Parameters<typeof createOccupation>)=>createOccupation(args[0],args[1],args[2],args[3],args[4],args[5]??false,args[6]??[],terrainHeight);

// All four real contacts, including the supported water shoe facing this
// occupation. Freezing fixtures proves validation never moves a reference.
const targets:readonly SurveyOccupationTarget[]=Object.freeze(
  fieldSurveyTargets(456,992,80,{x:-14,z:-4}).map(point=>Object.freeze(point)));

describe('physical survey occupations',()=>{
  it('quantises the chosen position, derives HI from actual ground and preserves target contacts',()=>{
    const contacts=targets.map(point=>({...point}));
    expect(targets.map(point=>point.contactMm)).toEqual([3000,2500,992,376]);
    const occupation=createSurveyOccupation(-14.003,-4.002,1800,2,targets);
    expect(occupation.x).toBe(-14);expect(occupation.z).toBe(-4);
    expect(occupation.groundMm).toBe(Math.round(terrainHeight(-14,-4)*1000));
    expect(occupation.hiMm).toBe(occupation.groundMm+1800);
    expect(occupation.revision).toBe(2);expect(targets).toEqual(contacts);
    const shorter=createSurveyOccupation(-14,-4,1790,3,targets);
    expect(shorter.hiMm).toBe(occupation.hiMm-10);
    const moved=createSurveyOccupation(-14.10,-4,1800,4,targets);
    expect(moved.groundMm).toBe(Math.round(terrainHeight(-14.1,-4)*1000));
    expect(horizontalSightDistance(moved,targets[0])).not.toBe(horizontalSightDistance(occupation,targets[0]));
    expect(targets).toEqual(contacts);
  });

  it('uses the three real tripod foot offsets, and rejects accessible centres with an inaccessible foot',()=>{
    const x=-9.45,z=-3,feet=surveyTripodFeet(x,z);
    expect(walkable(x,z,false)).toBe(true);
    expect(feet).toHaveLength(3);
    feet.forEach((foot,index)=>{
      const angle=.18+index*Math.PI*2/3;
      expect(foot.x).toBeCloseTo(x+Math.sin(angle)*.47,12);
      expect(foot.z).toBeCloseTo(z+Math.cos(angle)*.47,12);
      expect(Math.hypot(foot.x-x,foot.z-z)).toBeCloseTo(.47,12);
    });
    expect(feet.some(foot=>!walkable(foot.x,foot.z,false))).toBe(true);
    expect(()=>createSurveyOccupation(x,z,1800,0,targets)).toThrow('All tripod feet need accessible ground.');
  });

  it('rejects a naive station midpoint instead of moving terrain or benchmark contacts',()=>{
    const midpoint={x:(SITE.benchmark.x+SITE['benchmark-2'].x)/2,
      z:(SITE.benchmark.z+SITE['benchmark-2'].z)/2};
    const heights=targets.map(point=>terrainHeight(point.x,point.z));
    expect(()=>createSurveyOccupation(midpoint.x,midpoint.z,1800,0,targets)).toThrow();
    expect(targets.map(point=>terrainHeight(point.x,point.z))).toEqual(heights);
  });

  it('requires firm dry support and accessible-bank permission at the chosen feet',()=>{
    expect(walkable(2,11.8,false)).toBe(true);
    expect(()=>createSurveyOccupation(2,11.8,1500,0,targets)).toThrow('All tripod feet need firm dry ground.');
    expect(()=>createSurveyOccupation(4,-9.1,1500,0,targets)).toThrow('All tripod feet need accessible ground.');
    const east={x:westBank(-9.1)+10,z:-9.1};
    expect(()=>createSurveyOccupation(east.x,east.z,1500,0,targets)).toThrow();
    expect(()=>createSurveyOccupation(113,30,1500,0,targets,true)).toThrow('All tripod feet need accessible ground.');
  });

  it('rejects a sloping benchmark apron even when its centre and all feet are dry and accessible',()=>{
    const x=SITE.benchmark.x+2,z=SITE.benchmark.z;
    const supports=[{x,z},...surveyTripodFeet(x,z)];
    expect(supports.every(point=>walkable(point.x,point.z,false))).toBe(true);
    expect(supports.every(point=>terrainHeight(point.x,point.z)>.606)).toBe(true);
    const feet=supports.slice(1).map(point=>terrainHeight(point.x,point.z));
    expect(Math.max(...feet)-Math.min(...feet)).toBeGreaterThan(SURVEY_OCCUPATION_LIMITS.maxFootSpreadM);
    expect(()=>createSurveyOccupation(x,z,1800,0,targets)).toThrow('Choose more level footing for all three feet.');
  });

  it('validates horizontal distances and upper and lower stadia intercepts on the whole staff',()=>{
    const occupation=createSurveyOccupation(-14,-4,1800,0,targets);
    const target={x:occupation.x+10,z:occupation.z,contactMm:occupation.hiMm-1000};
    expect(horizontalSightDistance(occupation,target)).toBe(10);
    expect(()=>createSurveyOccupation(-14,-4,1800,0,[{...target,x:-13}])).toThrow('Staff sights must be 3 to 60 m long.');
    expect(()=>createSurveyOccupation(-14,-4,1800,0,[{...target,x:47}])).toThrow('Staff sights must be 3 to 60 m long.');
    // A 10 m sight needs 100 mm between stadia hairs, extending 50 mm on
    // either side. A central hair inside the staff is not sufficient.
    expect(()=>createSurveyOccupation(-14,-4,1800,0,[{...target,contactMm:occupation.hiMm-49}]))
      .toThrow('All three crosshairs must fall on the 5 m staff.');
    expect(()=>createSurveyOccupation(-14,-4,1800,0,[{...target,contactMm:occupation.hiMm-4951}]))
      .toThrow('All three crosshairs must fall on the 5 m staff.');
    expect(SURVEY_OCCUPATION_LIMITS.stadiaFactor).toBe(100);
  });

  it('rejects a terrain-blocked horizontal optical axis independently of staff bounds',()=>{
    const occupation=createSurveyOccupation(-14,-4,1800,0,targets);
    const lowerGround={x:-14,z:-4};
    const highMark=targets[0];
    // Lowering the optical axis can make the benchmark apron block it, even
    // though the target's authored staff reading would fit between 0 and 5 m.
    expect(occupation.hiMm-highMark.contactMm).toBeGreaterThan(0);
    const loweredAxisMm=occupation.groundMm+1700;
    const halfInterceptMm=horizontalSightDistance(occupation,highMark)*5;
    expect(loweredAxisMm-highMark.contactMm-halfInterceptMm).toBeGreaterThan(0);
    expect(()=>createSurveyOccupation(lowerGround.x,lowerGround.z,1700,0,[highMark]))
      .toThrow('Terrain blocks a staff sight.');
  });

  it('rejects maintained terrain that clears every central hair but blocks a lower stadia hair',()=>{
    const origin={x:-15,z:-5},instrumentHeightMm=1725;
    const contacts=fieldSurveyTargets(456,992,80,origin);
    const hiMm=Math.round(terrainHeight(origin.x,origin.z)*1000)+instrumentHeightMm;
    const margins=contacts.map(target=>{
      const distance=horizontalSightDistance(origin,target),count=Math.ceil(distance/.10);
      const halfInterceptMm=distance*5;
      // Staff bounds all pass. The rejection must come from a ray intersecting
      // the existing benchmark apron, rather than changing a contact RL.
      expect(hiMm-target.contactMm-halfInterceptMm).toBeGreaterThan(0);
      expect(hiMm-target.contactMm+halfInterceptMm).toBeLessThan(5000);
      let central=Infinity,lower=Infinity;
      for(let index=1;index<count;index++){
        const fraction=index/count,x=origin.x+(target.x-origin.x)*fraction,z=origin.z+(target.z-origin.z)*fraction;
        const axisMargin=hiMm/1000-terrainHeight(x,z)-.05;
        central=Math.min(central,axisMargin);
        lower=Math.min(lower,axisMargin-fraction*halfInterceptMm/1000);
      }
      return {central,lower};
    });
    expect(margins.every(margin=>margin.central>0)).toBe(true);
    expect(margins[0].central).toBeCloseTo(.005,8);
    expect(margins[0].lower).toBeLessThan(-.037);
    expect(()=>createSurveyOccupation(origin.x,origin.z,instrumentHeightMm,0,contacts))
      .toThrow('Terrain blocks a staff sight.');
  });

  it('checks injected physical trunks against feet and sightlines without changing contacts',()=>{
    const occupation=createSurveyOccupation(-14,-4,1800,0,targets);
    const target=targets[0],middle={x:(occupation.x+target.x)/2,z:(occupation.z+target.z)/2};
    const tree={...middle,radius:.20,heightM:8};
    expect(()=>createSurveyOccupation(-14,-4,1800,0,targets,false,[tree]))
      .toThrow('A tree blocks a staff sight.');
    expect(createSurveyOccupation(-14,-4,1800,0,targets,false,[{...tree,radius:.001,heightM:.05}]))
      .toEqual(occupation);
    const foot=surveyTripodFeet(-14,-4)[0];
    expect(()=>createSurveyOccupation(-14,-4,1800,0,targets,false,[{...foot,radius:.15}]))
      .toThrow('Move the tripod clear of the tree.');
    expect(target.contactMm).toBe(3000);
  });

  it('rejects a tree envelope below the central axis but intersecting the lower stadia ray',()=>{
    const occupation=createSurveyOccupation(-14,-4,1800,0,targets),target=targets[0];
    const middle={x:(occupation.x+target.x)/2,z:(occupation.z+target.z)/2};
    const halfInterceptM=horizontalSightDistance(occupation,target)/200;
    const treeTop=occupation.hiMm/1000-halfInterceptM/4;
    const tree={...middle,radius:.001,heightM:treeTop-terrainHeight(middle.x,middle.z)};
    expect(tree.heightM).toBeGreaterThan(0);
    expect(treeTop).toBeLessThan(occupation.hiMm/1000);
    expect(treeTop).toBeGreaterThan(occupation.hiMm/1000-halfInterceptM/2);
    expect(()=>createSurveyOccupation(-14,-4,1800,0,targets,false,[tree]))
      .toThrow('A tree blocks a staff sight.');
  });

  it('rejects forged nonfinite coordinates, elevations, dimensions, heights and revisions',()=>{
    for(const value of [NaN,Infinity,-Infinity]){
      expect(()=>createSurveyOccupation(value,-4,1500,0,targets)).toThrow('Occupation must have finite coordinates.');
      expect(()=>createSurveyOccupation(-14,-4,1500,0,[{x:value,z:-4,contactMm:1000}])).toThrow('Staff contact must have finite coordinates.');
      expect(()=>horizontalSightDistance({x:-14,z:-4},{x:0,z:value})).toThrow();
      expect(()=>createSurveyOccupation(-14,-4,1500,0,[{x:0,z:-4,contactMm:value}])).toThrow('Staff contact elevation must be whole millimetres.');
      expect(()=>createSurveyOccupation(-14,-4,1500,0,targets,false,[{x:-5,z:-4,radius:value}])).toThrow('Tree dimensions must be positive and finite.');
    }
    for(const height of [1199,1801,1500.5,NaN])expect(()=>createSurveyOccupation(-14,-4,height,0,targets)).toThrow('Instrument height must be 1200 to 1800 mm.');
    for(const revision of [-1,.5,Infinity])expect(()=>createSurveyOccupation(-14,-4,1500,revision,targets)).toThrow('Occupation revision must be a non-negative integer.');
    expect(()=>createSurveyOccupation(-14,-4,1500,0,[])).toThrow('Choose at least one staff contact.');
  });
});

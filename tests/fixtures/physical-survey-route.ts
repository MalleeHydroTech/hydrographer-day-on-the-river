import { fieldSurveyTargets } from '../../src/survey-contacts';
import type { VisitAction } from '../../src/visit';
import { SURVEY_MARKS, type SiteId } from '../../src/site';

type Take=(type:string,site:SiteId,value?:number|string,extra?:Partial<VisitAction>)=>void;
/** Independent authored initial-site readings. The two tree-clear occupations
 * have physical HIs 3.466 and 3.453 m, with the marks and plate unchanged. */
export function appendPhysicalSurveyRoute(take:Take,benchmarkMm=Math.round(SURVEY_MARKS.benchmark.contactElevation*1000)){
  take('start-level-run','benchmark');
  const setups=[
    {setup:1 as const,site:'benchmark' as const,x:-18.9,z:6,height:1800,screws:[-4,2,2],
      rows:[['bm-bs',3466-benchmarkMm],['plate-a',2474],['water-a',3090],['tbm-fs',966]] as const},
    {setup:2 as const,site:'benchmark-2' as const,x:-18.9,z:6.3,height:1800,screws:[3,0,-3],
      rows:[['tbm-bs',953],['plate-b',2461],['water-b',3077],['bm-fs',3453-benchmarkMm]] as const},
  ];
  for(const setup of setups){
    if(setup.setup===2)take('inspect',setup.site);
    const position={x:setup.x,z:setup.z};
    take('place-survey-occupation',setup.site,undefined,{...position,setup:setup.setup,instrumentHeightMm:setup.height});
    setup.screws.forEach((value,index)=>take('adjust-level-screw',setup.site,value,{...position,rowId:`screw-${index}`}));
    const contacts=fieldSurveyTargets(456,992,80,position);
    for(const [rowId,value] of setup.rows){
      const fields={...position,rowId};
      take('check-level-bubble',setup.site,undefined,fields);
      take('adjust-staff-fore',setup.site,0,fields);take('adjust-staff-side',setup.site,0,fields);
      take('check-staff-plumb',setup.site,undefined,fields);take('record-level-sight',setup.site,value,fields);
      if(rowId==='water-a'||rowId==='water-b')take('record-level-water-depth',setup.site,80,fields);
      const targetId=rowId.startsWith('bm-')?'benchmark':rowId.startsWith('tbm-')?'benchmark-2':rowId.startsWith('plate-')?'plate':'water';
      const target=contacts.find(target=>target.id===targetId)!;
      const intercept=Math.round(Math.hypot(target.x-setup.x,target.z-setup.z)*10);
      const upperMm=value+Math.floor(intercept/2),lowerMm=upperMm-intercept;
      take('record-level-distance',setup.site,undefined,{...fields,upperMm,lowerMm});
    }
  }
  take('complete-level-run','benchmark-2',undefined,{x:-18.9,z:6.3});
}

import {centre, halfWidth, terrainHeight, trackDistance, SITE} from './site';
import {random, groundLitterTreePositions} from './scenery-layout';
import {createGroundLitterField} from './ground-litter-field';

export type BankDetailPlacement = {x:number; y:number; z:number; yaw:number;
  sx:number; sy:number; sz:number; h:number; saturation:number; lightness:number};
export const BANK_DETAIL_CAPACITIES = [1300,1600,350] as const;
export function bankDetailEligible(x:number,z:number){
  const bank=Math.abs(x-centre(z))-halfWidth(z);
  return terrainHeight(x,z)>.46&&bank>.5&&bank<12&&Math.abs(z-12)>2.15
    &&!Object.values(SITE).some(p=>Math.hypot(x-p.x,z-p.z)<(p.id==='vehicle'?2.2:1.05));
}

/** Retained draw stream gives an exact placement baseline for developer A/B. */
export function baselineBankDetailLayout(){
  const seed=random(734);
  return BANK_DETAIL_CAPACITIES.map((capacity,kind)=>{
    const entries:BankDetailPlacement[]=[];
    for(let attempt=0;attempt<capacity*8&&entries.length<capacity;attempt++){
      const z=-73+seed()*113,side=seed()<.5?-1:1;
      const x=centre(z)+side*(halfWidth(z)+.65+Math.pow(seed(),1.65)*10.5);
      if(!bankDetailEligible(x,z)||(kind>0&&trackDistance(x,z)<.65))continue;
      const ground=terrainHeight(x,z),yaw=seed()*Math.PI*2;
      let sx:number,sy:number,sz:number,y:number;
      if(kind===0){const size=.022+seed()*.074;sx=size*(1+seed());sy=size*(.26+seed()*.25);sz=size;y=ground+size*.12;}
      else if(kind===1){const length=.10+seed()*.16;sx=length*(.8+seed()*.5);sy=sz=length;y=ground+.014;}
      else{sx=sy=sz=.18+seed()*.37;y=ground+.016;}
      const h=kind===0?.10+seed()*.035:.08+seed()*.085;
      const saturation=kind===0?.10+seed()*.12:.22+seed()*.26;
      entries.push({x,y,z,yaw,sx,sy,sz,h,saturation,lightness:.49+seed()*.25});
    }
    return entries;
  });
}

/** Same quantities and assets, gathered under actual gum crowns with open gaps. */
export function alignedBankDetailLayout(baseline=baselineBankDetailLayout()){
  const field=createGroundLitterField(groundLitterTreePositions()),seed=random(734105);
  return baseline.map((entries,kind)=>{
    if(kind===0)return entries.map(p=>({...p}));
    const result:BankDetailPlacement[]=[];
    for(let attempt=0;attempt<entries.length*64&&result.length<entries.length;attempt++){
      const z=-73+seed()*113,side=seed()<.5?-1:1;
      const x=centre(z)+side*(halfWidth(z)+.65+Math.pow(seed(),1.65)*10.5);
      if(!bankDetailEligible(x,z)||trackDistance(x,z)<.65)continue;
      const bank=Math.abs(x-centre(z))-halfWidth(z);
      const dry=Math.max(0,Math.min(1,(bank-1.1)/2.3));
      if(seed()>.065+.935*field.at(x,z)*dry)continue;
      // Local drift direction with broad variation, never a comb of parallel leaves.
      const yaw=.7*Math.sin(x*.24+z*.13)+.4*Math.cos(z*.21)+(seed()-.5)*3.8;
      result.push({...entries[result.length],x,z,y:terrainHeight(x,z),yaw});
    }
    if(result.length!==entries.length)throw new Error('Bounded bank litter placement exhausted');
    return result;
  });
}

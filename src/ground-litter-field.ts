export type LitterTree = Readonly<{x:number;z:number;s:number;angle:number}>;
type Kernel={x:number;z:number;c:number;s:number;long:number;short:number;phase:number;strength:number;reach:number};
const CELL=8;
const clamp=(value:number)=>Math.max(0,Math.min(1,value));
const smooth=(value:number)=>{const t=clamp(value);return t*t*(3-2*t);};

/** Authored, irregular dry-leaf footprint. Built once; never used by terrain height or collision. */
export function createGroundLitterField(trees:readonly LitterTree[]){
  const columns=new Map<number,Map<number,Kernel[]>>();
  trees.forEach((tree,index)=>{
    const scale=Math.max(.5,Math.min(1.5,tree.s)),phase=(index*2.399963229728653)%6.283185307179586;
    const angle=tree.angle+.31*Math.sin(phase),c=Math.cos(angle),s=Math.sin(angle);
    // Unequal, offset drifts break up radial tree stamps. Adjacent drifts blend
    // by their maximum weight so dense groves do not become opaque sums.
    const long=2.35*scale+.65,short=1.55*scale+.35;
    const kernel:Kernel={x:tree.x+c*.46*scale,z:tree.z+s*.46*scale,c,s,long,short,phase,
      strength:.80+.17*(.5+.5*Math.sin(phase*1.7)),reach:long*1.30};
    const gx=Math.floor(kernel.x/CELL),gz=Math.floor(kernel.z/CELL);
    let column=columns.get(gx);if(!column){column=new Map();columns.set(gx,column);}
    const bucket=column.get(gz)??[];bucket.push(kernel);column.set(gz,bucket);
  });
  function at(x:number,z:number){
    const gx=Math.floor(x/CELL),gz=Math.floor(z/CELL);let weight=0;
    for(let ix=gx-1;ix<=gx+1;ix++){
      const column=columns.get(ix);if(!column)continue;
      for(let iz=gz-1;iz<=gz+1;iz++){
        const bucket=column.get(iz);if(!bucket)continue;
        for(const kernel of bucket){
        const dx=x-kernel.x,dz=z-kernel.z;
        if(Math.abs(dx)>kernel.reach||Math.abs(dz)>kernel.reach)continue;
        const u=(dx*kernel.c+dz*kernel.s)/kernel.long,v=(-dx*kernel.s+dz*kernel.c)/kernel.short;
        const radius=Math.hypot(u,v);if(radius>1.30)continue;
        const edge=1+.14*Math.sin(u*3.7+kernel.phase)*Math.cos(v*4.3-kernel.phase)
          +.08*Math.sin(v*6.1+kernel.phase*.7);
        const footprint=1-smooth((radius/edge-.20)/.80);
        const gaps=.73+.27*smooth(.5+.5*Math.sin(x*1.13+kernel.phase)*Math.cos(z*.91-kernel.phase));
        weight=Math.max(weight,footprint*gaps*kernel.strength);
        }
      }
    }
    return weight;
  }
  return {at,treeCount:trees.length,bucketCount:[...columns.values()].reduce((sum,column)=>sum+column.size,0)};
}

import {Mesh,type Object3D} from 'three';

// Fixed irregular timing makes seeking and replay deterministic. The short
// table repeats after several minutes, with all inter-blink gaps 3.2-6.6 s.
const starts=new Float64Array(33);
let seed=0x67c32;
for(let i=1;i<starts.length;i++){
  seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  starts[i]=starts[i-1]+3.2+(seed/4294967296)*3.4;
}
const period=starts[starts.length-1];
const smooth=(value:number)=>value*value*(3-2*value);

/** Neutral at time zero. A quick lid closure and slower release take 150 ms. */
export function blinkWeight(time:number):number{
  if(!Number.isFinite(time)||time<starts[1])return 0;
  const phase=time%period;
  let low=0,high=starts.length-2;
  while(low<high){
    const middle=Math.ceil((low+high)/2);
    if(starts[middle]<=phase)low=middle;else high=middle-1;
  }
  const elapsed=phase-starts[low];
  if(elapsed>=.15)return 0;
  if(elapsed<.045)return smooth(elapsed/.045);
  if(elapsed<.055)return 1;
  return 1-smooth((elapsed-.055)/.095);
}

type BlinkBinding={weights:number[];both:number;left:number;right:number};
const modelBindings=new WeakMap<Object3D,BlinkBinding[]>();

function expressionBindings(model:Object3D):BlinkBinding[]{
  let bindings=modelBindings.get(model);
  if(!bindings){
    bindings=[];
    model.traverse(object=>{
      if(!(object instanceof Mesh)||!object.morphTargetDictionary||!object.morphTargetInfluences)return;
      const dictionary=object.morphTargetDictionary,source=object.morphTargetInfluences;
      const index=(name:string)=>{
        const value=dictionary[name];
        return Number.isInteger(value)&&value>=0&&value<source.length?value:-1;
      };
      const both=index('blink'),left=index('blink_L'),right=index('blink_R');
      if(both<0&&left<0&&right<0)return;
      // Do not assume a loaded or cloned mesh owns its influence array. Copy
      // once so another actor cannot change this actor's eyelids through it.
      const weights=source.slice();object.morphTargetInfluences=weights;
      bindings!.push({weights,both,left,right});
    });
    modelBindings.set(model,bindings);
  }
  return bindings;
}

/** Optional authored lid morphs only. No per-frame objects or random state. */
export function animateHumanExpression(model:Object3D,time:number):void{
  const bindings=expressionBindings(model);
  if(!bindings.length)return;
  const weight=blinkWeight(time),rightWeight=blinkWeight(time-.006);
  for(let i=0;i<bindings.length;i++){
    const binding=bindings[i];
    if(binding.both>=0)binding.weights[binding.both]=weight;
    if(binding.left>=0)binding.weights[binding.left]=weight;
    if(binding.right>=0)binding.weights[binding.right]=rightWeight;
  }
}

/** Fixed review pose. The next automatic update resumes the deterministic blink. */
export function setHumanBlink(model:Object3D,weight:number):void{
  const value=Number.isFinite(weight)?Math.max(0,Math.min(1,weight)):0;
  const bindings=expressionBindings(model);
  for(let i=0;i<bindings.length;i++){
    const binding=bindings[i];
    if(binding.both>=0)binding.weights[binding.both]=value;
    if(binding.left>=0)binding.weights[binding.left]=value;
    if(binding.right>=0)binding.weights[binding.right]=value;
  }
}

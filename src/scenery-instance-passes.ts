import * as T from 'three';

type DrawBudget={mainCount:number;shadowCount:number;unionMain:boolean};
const budgets=new WeakMap<T.InstancedMesh,DrawBudget>();
const mainCount=(budget:DrawBudget)=>budget.unionMain?budget.shadowCount:budget.mainCount;

/** Use one instance buffer for a camera-visible prefix and the complete caster
 * union. Shadow callbacks are per geometry group and per light in Three.js. */
export function prepareSceneryInstancePasses(mesh:T.InstancedMesh){
  const budget:DrawBudget={mainCount:0,shadowCount:0,unionMain:false};budgets.set(mesh,budget);
  const beforeShadow=mesh.onBeforeShadow,afterShadow=mesh.onAfterShadow;
  const beforeRender=mesh.onBeforeRender,afterRender=mesh.onAfterRender;
  mesh.onBeforeShadow=function(...args){
    this.count=budget.shadowCount;
    try{beforeShadow.apply(this,args);}catch(error){this.count=mainCount(budget);throw error;}
    this.count=budget.shadowCount;
  };
  mesh.onAfterShadow=function(...args){
    try{afterShadow.apply(this,args);}finally{this.count=mainCount(budget);}
  };
  mesh.onBeforeRender=function(...args){
    // A renderer failure between the two shadow hooks must not leak the caster
    // count into a later main render. No attributes are changed by these hooks.
    this.count=mainCount(budget);
    try{beforeRender.apply(this,args);}finally{this.count=mainCount(budget);}
  };
  mesh.onAfterRender=function(...args){
    try{afterRender.apply(this,args);}finally{this.count=mainCount(budget);}
  };
}

export function setSceneryInstanceDrawBudget(mesh:T.InstancedMesh,main:number,shadow:number){
  const budget=budgets.get(mesh);if(!budget)throw new Error('Scenery instance passes are not prepared.');
  budget.mainCount=main;budget.shadowCount=shadow;mesh.count=mainCount(budget);
}

/** Read-only diagnostic counts. Callers cannot alter the render-pass state. */
export function sceneryInstanceDrawBudget(mesh:T.InstancedMesh){
  const budget=budgets.get(mesh);return budget?{mainCount:budget.mainCount,shadowCount:budget.shadowCount}:null;
}

/** Synchronous development comparison only. This function is removed from the
 * production bundle when the graphics-review module is excluded. */
export function withSceneryUnionMainDraw<R>(scene:T.Scene,render:()=>R):R{
  const changed:{mesh:T.InstancedMesh;budget:DrawBudget;previous:boolean}[]=[];
  scene.traverse(object=>{
    if(!(object instanceof T.InstancedMesh))return;
    const budget=budgets.get(object);if(!budget)return;
    changed.push({mesh:object,budget,previous:budget.unionMain});budget.unionMain=true;object.count=budget.shadowCount;
  });
  try{return render();}finally{
    for(const {mesh,budget,previous} of changed){budget.unionMain=previous;mesh.count=mainCount(budget);}
  }
}

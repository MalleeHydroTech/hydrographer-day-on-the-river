/** Keep a two-finger gesture separate from taps until every finger is lifted. */
export class PinchGesture {
  private points=new Map<number,{x:number;y:number}>();
  private previousSpan:number|null=null;
  private pinched=false;
  get count(){return this.points.size;}
  get pointerIds(){return [...this.points.keys()];}
  get suppressTap(){return this.pinched;}
  private span(){const [a,b]=[...this.points.values()];return a&&b?Math.hypot(a.x-b.x,a.y-b.y):null;}
  down(id:number,x:number,y:number){
    this.points.set(id,{x,y});
    if(this.points.size>=2){this.pinched=true;this.previousSpan=this.span();}
    return this.pinched;
  }
  move(id:number,x:number,y:number):number|null{
    if(!this.points.has(id))return null;
    this.points.set(id,{x,y});const span=this.span();
    if(span===null||span<8)return null;
    const previous=this.previousSpan;this.previousSpan=span;
    return previous!==null&&previous>=8?previous/span:null;
  }
  up(id:number){
    const tap=!this.pinched&&this.points.has(id);this.points.delete(id);this.previousSpan=this.span();
    if(this.points.size===0)this.pinched=false;
    return tap;
  }
  clear(){this.points.clear();this.previousSpan=null;this.pinched=false;}
}

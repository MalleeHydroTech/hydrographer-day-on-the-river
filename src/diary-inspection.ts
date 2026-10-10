/** Open pages use a reading view, leaving the top-right interaction panel clear. */
export function diaryInspectionFrame(width:number,height:number,open:boolean) {
  const portrait=width<950&&height>width;
  if(!open)return {half:Math.max(.30,.36*height/(Math.max(160,width-402)*1.8)),offsetX:Math.min(194,width*.25),offsetY:0,targetX:0,targetY:.05,targetZ:0};
  if(portrait){
    const top=300,bottom=height-28,availableHeight=Math.max(180,bottom-top);
    const half=Math.max(.215,.36*height/(2*availableHeight),.36*height/(2*Math.max(180,width-48)));
    return {half,offsetX:0,offsetY:height/2-(top+bottom)/2,targetX:-.055,targetY:.05,targetZ:.024};
  }
  return {half:Math.max(.215,.36*height/(2*Math.max(160,width-430))),offsetX:Math.min(194,width*.25),offsetY:0,targetX:-.055,targetY:.05,targetZ:.024};
}

export type IrisKey='up'|'down'|'left'|'right'|'enter';
export type IrisMenu={screen:'power'|'menu'|'sensors'|'reading';selection:number};
export const initialIrisMenu=():IrisMenu=>({screen:'power',selection:0});
/** Read-only subset for this authored site. Up/down browse; right enters;
 * left returns. Enter does not alter values, matching the view-only keypad. */
export function pressIrisKey(menu:IrisMenu,key:IrisKey):IrisMenu{
  if(key==='enter')return menu;
  if(key==='left')return {screen:menu.screen==='reading'?'sensors':menu.screen==='sensors'?'menu':'power',selection:menu.selection};
  if(key==='right')return {screen:menu.screen==='power'?'menu':menu.screen==='menu'?'sensors':'reading',selection:menu.selection};
  if(menu.screen==='power')return {screen:'menu',selection:0};
  if(menu.screen==='menu')return {screen:'power',selection:0};
  return {...menu,selection:(menu.selection+1)%2};
}

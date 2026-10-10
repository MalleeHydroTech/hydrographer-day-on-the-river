import {describe,it,expect} from 'vitest';
import {initialIrisMenu,pressIrisKey,type IrisKey} from '../src/iris-menu';

describe('read-only iRIS navigation',()=>{
  it('opens readings and returns through sensors and menu to power',()=>{
    let menu=initialIrisMenu();
    for(const screen of ['menu','sensors','reading']){
      menu=pressIrisKey(menu,'right');expect(menu.screen).toBe(screen);
    }
    for(const screen of ['sensors','menu','power']){
      menu=pressIrisKey(menu,'left');expect(menu.screen).toBe(screen);
    }
    expect(pressIrisKey(menu,'left').screen).toBe('power');
  });
  it('browses the two sensors without changing stored state and leaves enter view-only',()=>{
    const first={screen:'sensors' as const,selection:0};
    const second=pressIrisKey(first,'down');
    expect(second.selection).toBe(1);expect(first.selection).toBe(0);
    expect(pressIrisKey(second,'up').selection).toBe(0);
    const reading=pressIrisKey(second,'right');
    expect(reading).toEqual({screen:'reading',selection:1});
    expect(pressIrisKey(reading,'enter')).toEqual(reading);
    expect(pressIrisKey(reading,'left')).toEqual(second);
  });
  it('keeps navigation bounded under repeated keypad input',()=>{
    let menu=initialIrisMenu();
    for(let i=0;i<100;i++)for(const key of ['up','right','down','right','enter','left'] as IrisKey[]){
      menu=pressIrisKey(menu,key);
      expect(['power','menu','sensors','reading']).toContain(menu.screen);
      expect([0,1]).toContain(menu.selection);
    }
  });
});

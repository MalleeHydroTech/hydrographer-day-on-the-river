import {describe,it,expect} from 'vitest';
import {PinchGesture} from '../src/pinch-gesture';
describe('canvas pinch gestures',()=>{
  it('leaves a single finger available for a tap',()=>{const p=new PinchGesture();expect(p.down(1,0,0)).toBe(false);expect(p.move(1,10,0)).toBeNull();expect(p.up(1)).toBe(true);});
  it('zooms in when fingers spread and out when they close',()=>{const p=new PinchGesture();p.down(1,0,0);p.down(2,100,0);expect(p.move(2,200,0)).toBe(.5);expect(p.move(2,100,0)).toBe(2);});
  it('suppresses the last finger tap after a pinch, then permits a fresh tap',()=>{const p=new PinchGesture();p.down(1,0,0);p.down(2,100,0);expect(p.up(2)).toBe(false);expect(p.suppressTap).toBe(true);expect(p.move(1,50,0)).toBeNull();expect(p.up(1)).toBe(false);p.down(3,10,10);expect(p.up(3)).toBe(true);});
  it('does not jump when fingers start almost together',()=>{const p=new PinchGesture();p.down(1,0,0);p.down(2,1,0);expect(p.move(2,100,0)).toBeNull();expect(p.move(2,200,0)).toBe(.5);});
  it('clears cancelled or interrupted touches',()=>{const p=new PinchGesture();p.down(1,0,0);p.down(2,100,0);p.clear();expect(p.count).toBe(0);expect(p.move(2,200,0)).toBeNull();p.down(3,0,0);expect(p.up(3)).toBe(true);});
});

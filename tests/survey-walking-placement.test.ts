import {it,expect} from 'vitest';
import {SITE,findPath,walkable} from '../src/site';
it('ends a safe survey approach at the clicked sub-grid point',()=>{
  for(const to of [{x:-18.9,z:6},{x:-18.9,z:6.3}]){
    const path=findPath(SITE.benchmark,to,true);
    expect(path.at(-1)).toEqual(to);
    expect(path.every(p=>walkable(p.x,p.z,true))).toBe(true);
  }
});
it('does not append a clicked point inside the cabinet',()=>{
  const path=findPath(SITE.benchmark,SITE.shelter,true);
  expect(path.at(-1)).not.toEqual({x:SITE.shelter.x,z:SITE.shelter.z});
  expect(path.every(p=>walkable(p.x,p.z,true))).toBe(true);
});

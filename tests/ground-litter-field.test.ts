import {createHash} from 'node:crypto';
import {describe,expect,it} from 'vitest';
import {createGroundLitterField} from '../src/ground-litter-field';
import {groundBlendAt,groundBlendAtBaseline} from '../src/ground-surfaces';
import {createSceneryLayout,groundLitterTreePositions} from '../src/scenery-layout';
import {centre,halfWidth,trackDistance} from '../src/site';

describe('gum-linked ground litter',()=>{
  it('follows moved tree sources, stays bounded, leaves open soil and has unequal soft footprints',()=>{
    const tree={x:20,z:20,s:1,angle:.2},field=createGroundLitterField([tree]);
    const moved=createGroundLitterField([{...tree,x:40}]);
    expect(field.at(20,20)).toBeGreaterThan(.55);
    expect(field.at(40,20)).toBe(0);expect(moved.at(20,20)).toBe(0);
    expect(moved.at(40,20)).toBeGreaterThan(.55);
    const ring=Array.from({length:16},(_,i)=>field.at(20+2.3*Math.cos(i*Math.PI/8),20+2.3*Math.sin(i*Math.PI/8)));
    expect(Math.max(...ring)-Math.min(...ring)).toBeGreaterThan(.15);
    for(let z=14;z<=26;z+=.1)for(let x=14;x<=26;x+=.1){expect(field.at(x,z)).toBeGreaterThanOrEqual(0);expect(field.at(x,z)).toBeLessThanOrEqual(1);}
    expect(field.at(100,100)).toBe(0);expect(createGroundLitterField([]).at(0,0)).toBe(0);
  });

  it('preserves the canonical tree layout and seeded draw stream',()=>{
    const original=createSceneryLayout(),digest=createHash('sha256').update(JSON.stringify(original.trees)).digest('hex');
    const trees=groundLitterTreePositions(),field=createGroundLitterField(trees);
    for(const tree of trees)field.at(tree.x,tree.z);
    const repeat=createSceneryLayout();
    expect(createHash('sha256').update(JSON.stringify(repeat.trees)).digest('hex')).toBe(digest);
    expect(repeat.rnd()).toBe(original.rnd());expect(trees).toHaveLength(691);
    expect(Object.isFrozen(trees)&&trees.every(Object.isFrozen)).toBe(true);
  });

  it('changes only dry litter while retaining bank, trail and bedrock weights exactly',()=>{
    for(let z=-64;z<=32;z+=2)for(let x=-48;x<=48;x+=2){
      const baseline=groundBlendAtBaseline(x,z),candidate=groundBlendAt(x,z);
      expect([candidate[0],candidate[2],candidate[3]]).toEqual([baseline[0],baseline[2],baseline[3]]);
      expect(candidate[1]).toBeGreaterThanOrEqual(baseline[1]);expect(candidate[1]).toBeLessThanOrEqual(1);
      const distance=Math.abs(x-centre(z))-halfWidth(z);
      if(distance<=1.1||baseline[2]===1)expect(candidate[1]).toBe(baseline[1]);
    }
  });

  it('adds a visible litter share under the actual dry crowns, rather than darkening the whole world',()=>{
    const trees=groundLitterTreePositions().filter(t=>Math.abs(t.x-centre(t.z))-halfWidth(t.z)>4&&trackDistance(t.x,t.z)>3);
    const increases=trees.map(t=>groundBlendAt(t.x,t.z)[1]-groundBlendAtBaseline(t.x,t.z)[1]);
    expect(increases.filter(value=>value>.2).length).toBeGreaterThan(trees.length*.25);
    const open={x:100,z:100};expect(groundBlendAt(open.x,open.z)).toEqual(groundBlendAtBaseline(open.x,open.z));
  });
});

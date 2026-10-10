import {describe,expect,it} from 'vitest';
import {Group,Mesh,SkinnedMesh,Vector3,BufferGeometry,MeshBasicMaterial} from 'three';
import {animateHumanExpression,blinkWeight,setHumanBlink} from '../src/human-expression';
import {prepareHuman} from '../src/human-rig';
import {loadGeometryModel} from './load-model';

function firstStart(){
  let end=0;
  while(end<7&&blinkWeight(end)===0)end+=.002;
  let start=end-.002;
  for(let i=0;i<40;i++){
    const middle=(start+end)/2;
    if(blinkWeight(middle)===0)start=middle;else end=middle;
  }
  return (start+end)/2;
}

function face(dictionary:Record<string,number>,weights:number[]){
  const model=new Group(),mesh=new Mesh(new BufferGeometry(),new MeshBasicMaterial());
  mesh.morphTargetDictionary=dictionary;mesh.morphTargetInfluences=weights;model.add(mesh);
  return {model,mesh};
}

describe('optional human eyelid animation',()=>{
  it('moves only the actual authored eyelids, preserves other vertices and resets independently',async()=>{
    const source=await loadGeometryModel('hydrographer-hands-boots-20261005.glb');
    const actor=prepareHuman(source),other=prepareHuman(source),skins:SkinnedMesh[]=[],others:SkinnedMesh[]=[],originals:SkinnedMesh[]=[];
    source.traverse(object=>{if(object instanceof SkinnedMesh)originals.push(object);});
    actor.traverse(object=>{if(object instanceof SkinnedMesh)skins.push(object);});
    other.traverse(object=>{if(object instanceof SkinnedMesh)others.push(object);});
    expect(skins).toHaveLength(9);setHumanBlink(actor,0);setHumanBlink(other,0);
    actor.updateMatrixWorld(true);other.updateMatrixWorld(true);
    const rest=skins.map(skin=>{
      skin.skeleton.update();
      return Array.from({length:skin.geometry.attributes.position.count},(_,index)=>
        skin.getVertexPosition(index,new Vector3()).applyMatrix4(skin.matrixWorld));
    });
    setHumanBlink(actor,1);
    const point=new Vector3();let moved=0,maximum=0,decodedBytes=0,attributeCount=0;
    const statistics:{vertices:number;changed:number;positionBytes:number;normalBytes:number;maximumNormalDelta:number}[]=[];
    for(const [meshIndex,skin] of skins.entries()){
      const original=originals[meshIndex];
      expect(skin.geometry).toBe(others[meshIndex].geometry);
      expect(skin.geometry.index).toBe(original.geometry.index);
      for(const name of Object.keys(original.geometry.attributes))expect(skin.geometry.getAttribute(name)).toBe(original.geometry.getAttribute(name));
      expect(original.geometry.morphAttributes.position).toHaveLength(1);
      expect(original.morphTargetDictionary?.blink).toBe(0);
      expect(skin.skeleton.bones).toHaveLength(12);
      if(skin.morphTargetDictionary){
        expect(skin.morphTargetDictionary.blink).toBe(0);
        expect(skin.morphTargetInfluences).not.toBe(others[meshIndex].morphTargetInfluences);
        expect(others[meshIndex].morphTargetInfluences![0]).toBe(0);
      }else{
        expect(skin.morphTargetInfluences).toBeUndefined();
        expect(skin.geometry.morphAttributes).toEqual({});
      }
      let changed=0;
      for(let index=0;index<rest[meshIndex].length;index++){
        skin.getVertexPosition(index,point).applyMatrix4(skin.matrixWorld);
        const delta=point.distanceTo(rest[meshIndex][index]);
        expect(point.toArray().every(Number.isFinite)).toBe(true);
        if(delta>1e-7){
          moved++;changed++;maximum=Math.max(maximum,delta);
          // The exporter preserves the authored eye region in world metres.
          expect(Math.abs(rest[meshIndex][index].x)).toBeLessThan(.050);
          expect(rest[meshIndex][index].y).toBeGreaterThan(1.632);
          expect(rest[meshIndex][index].y).toBeLessThan(1.666);
          expect(rest[meshIndex][index].z).toBeGreaterThan(.025);
          expect(point.y).toBeGreaterThan(1.632);expect(point.y).toBeLessThan(1.666);
        }
      }
      const position=skin.geometry.morphAttributes.position?.[0],normal=skin.geometry.morphAttributes.normal?.[0];
      if(!position||!normal){expect(changed).toBe(0);continue;}
      const positionBytes=position.array.byteLength,normalBytes=normal.array.byteLength;
      decodedBytes+=positionBytes+normalBytes;attributeCount+=2;
      let maximumNormalDelta=0;
      for(let index=0;index<normal.count;index++)maximumNormalDelta=Math.max(maximumNormalDelta,
        Math.hypot(normal.getX(index),normal.getY(index),normal.getZ(index)));
      statistics.push({vertices:position.count,changed,positionBytes,normalBytes,maximumNormalDelta});
    }
    expect(moved).toBe(350);expect(maximum).toBeGreaterThan(.003);expect(maximum).toBeLessThan(.025);
    expect(statistics.filter(item=>item.changed>0)).toHaveLength(1);
    for(const item of statistics)if(item.changed===0)expect(item.maximumNormalDelta).toBeLessThan(1e-6);
    expect(attributeCount).toBe(2);expect(decodedBytes).toBe(114864);
    animateHumanExpression(actor,0);
    for(const [meshIndex,skin] of skins.entries())for(let index=0;index<rest[meshIndex].length;index++){
      skin.getVertexPosition(index,point).applyMatrix4(skin.matrixWorld);
      expect(point.distanceTo(rest[meshIndex][index])).toBeLessThan(1e-7);
    }
  });
  it('stays neutral before the first blink and for invalid or reset times',()=>{
    for(const time of [0,-10,NaN,Infinity,-Infinity,1,2,3])expect(blinkWeight(time)).toBe(0);
  });
  it('closes quickly, briefly holds and opens more slowly with continuous boundaries',()=>{
    const start=firstStart();
    expect(start).toBeGreaterThan(3);expect(start).toBeLessThan(7);
    expect(blinkWeight(start+.0225)).toBeCloseTo(.5,8);
    expect(blinkWeight(start+.045)).toBeCloseTo(1,8);
    expect(blinkWeight(start+.055)).toBeCloseTo(1,8);
    expect(blinkWeight(start+.1025)).toBeCloseTo(.5,8);
    expect(blinkWeight(start+.150001)).toBe(0);
    for(const boundary of [0,.045,.055,.15]){
      expect(Math.abs(blinkWeight(start+boundary+.000001)-blinkWeight(start+boundary-.000001))).toBeLessThan(.000001);
    }
  });
  it('uses irregular 3-7 second gaps across the repeating schedule boundary',()=>{
    const onsets:number[]=[];let previous=0,minimum=Infinity,maximum=-Infinity;
    for(let step=0;step<60000;step++){
      const time=step*.005,weight=blinkWeight(time);
      minimum=Math.min(minimum,weight);maximum=Math.max(maximum,weight);
      if(weight>0&&previous===0)onsets.push(time);
      previous=weight;
    }
    expect(minimum).toBeGreaterThanOrEqual(0);expect(maximum).toBeLessThanOrEqual(1);
    expect(onsets.length).toBeGreaterThan(40);
    const gaps=onsets.slice(1).map((time,index)=>time-onsets[index]);
    expect(Math.min(...gaps)).toBeGreaterThan(3);expect(Math.max(...gaps)).toBeLessThan(7);
    expect(Math.max(...gaps)-Math.min(...gaps)).toBeGreaterThan(2);
  });
  it('owns each actor influence array and leaves unrelated expressions untouched',()=>{
    const shared=[0,.37],first=face({blink:0,other:1},shared),second=face({blink:0,other:1},shared);
    const closed=firstStart()+.05;
    animateHumanExpression(first.model,closed);animateHumanExpression(second.model,0);
    expect(first.mesh.morphTargetInfluences![0]).toBe(1);
    expect(second.mesh.morphTargetInfluences![0]).toBe(0);
    expect(first.mesh.morphTargetInfluences).not.toBe(second.mesh.morphTargetInfluences);
    expect(shared).toEqual([0,.37]);expect(first.mesh.morphTargetInfluences![1]).toBe(.37);
    const cached=first.mesh.morphTargetInfluences;
    animateHumanExpression(first.model,0);expect(first.mesh.morphTargetInfluences).toBe(cached);
    expect(cached![0]).toBe(0);
    animateHumanExpression(first.model,closed);expect(cached![0]).toBe(1);
  });
  it('supports separate lids with a slight delay and ignores unavailable targets',()=>{
    const eyes=face({blink_L:0,blink_R:1},[0,0]);
    animateHumanExpression(eyes.model,firstStart()+.02);
    expect(eyes.mesh.morphTargetInfluences![0]).toBeGreaterThan(eyes.mesh.morphTargetInfluences![1]);
    animateHumanExpression(eyes.model,0);expect(eyes.mesh.morphTargetInfluences).toEqual([0,0]);
    const other=face({smile:0,blink:99},[.2]);
    const original=other.mesh.morphTargetInfluences;
    animateHumanExpression(other.model,firstStart()+.05);
    expect(other.mesh.morphTargetInfluences).toBe(original);expect(original).toEqual([.2]);
    expect(()=>animateHumanExpression(new Group(),10)).not.toThrow();
  });
  it('supports bounded review poses and resumes automatic blinking without cached override state',()=>{
    const actor=face({blink_L:0,blink_R:1,other:2},[0,0,.3]);
    for(const [input,expected] of [[.5,.5],[2,1],[-1,0],[NaN,0],[Infinity,0]]){
      setHumanBlink(actor.model,input);
      expect(actor.mesh.morphTargetInfluences).toEqual([expected,expected,.3]);
    }
    setHumanBlink(actor.model,1);const cached=actor.mesh.morphTargetInfluences;
    animateHumanExpression(actor.model,0);
    expect(actor.mesh.morphTargetInfluences).toBe(cached);
    expect(cached).toEqual([0,0,.3]);
    animateHumanExpression(actor.model,firstStart()+.052);
    expect(cached).toEqual([1,1,.3]);
  });
});

import { describe, expect, it } from 'vitest';
import * as T from 'three';
import { NativeWildlife } from '../src/wildlife';
import { START, SITE, beyondWorkingSite, findPath, terrainHeight, walkable } from '../src/site';

function fixture(){
  const scene=new T.Scene(),kit=new T.Group();
  for(const name of ['kookaburra','kangaroo','snake','murray_cod']){
    const model=new T.Group();model.name=name;
    model.add(new T.Mesh(new T.BoxGeometry(.5,.2,.8)));
    if(name==='kookaburra')for(const part of ['wing_L','wing_R']){
      const wing=new T.Group();wing.name=part;model.add(wing);
    }
    if(name==='snake'){
      const head=new T.Group();head.name='snake_head';head.position.y=.034;model.add(head);
      let parent:T.Object3D=model;
      for(let index=0;index<22;index++){
        const segment=new T.Group();segment.name=`snake_segment_${String(index).padStart(2,'0')}`;
        segment.position.set(0,index===0?.021:index>8?-.0017:0,index===0?-.01:-.057);
        const body=new T.Mesh(new T.BoxGeometry(.05,.04,.057));body.name=`${segment.name}_mesh`;segment.add(body);
        parent.add(segment);parent=segment;
      }
    }
    kit.add(model);
  }
  const treeKit=new T.Group();
  const bark=new T.MeshStandardMaterial();bark.name='River gum bark';
  treeKit.add(new T.Mesh(new T.BoxGeometry(),bark));
  return {scene,wildlife:new NativeWildlife(scene,kit,new T.Group(),treeKit)};
}

describe('snake encounter position', () => {
  it('seats every articulated body section above the bank throughout escape and after reset',()=>{
    const {scene,wildlife}=fixture(),snake=scene.getObjectByName('snake')!;
    const segments=Array.from({length:22},(_,i)=>snake.getObjectByName(`snake_segment_${String(i).padStart(2,'0')}`)!);
    const check=()=>{
      snake.updateMatrixWorld(true);
      for(const segment of segments){
        const point=segment.getWorldPosition(new T.Vector3());
        expect(Number.isFinite(point.y)).toBe(true);
        expect(point.y-terrainHeight(point.x,point.z)).toBeGreaterThanOrEqual(.011);
      }
    };
    check();
    const watcher=new T.Vector3(snake.position.x-2.6,0,snake.position.z);
    for(let i=0;i<180;i++){wildlife.update(.04,i*.04,watcher,false,.456,true);check();}
    wildlife.reset();check();
  });
  it('checks contact against the snake position without changing its route', () => {
    const {scene,wildlife}=fixture();
    const snake = scene.getObjectByName('snake')!;
    const original = snake.position.clone();
    expect(wildlife.snakeContact({ x: original.x, z: original.z })).toBe(true);
    const segment=snake.getObjectByName('snake_segment_00')!.getWorldPosition(new T.Vector3());
    expect(wildlife.snakeContact({x:segment.x,z:segment.z})).toBe(true);
    expect(wildlife.snakeContact({ x: original.x + 2, z: original.z })).toBe(false);
    snake.position.set(2, snake.position.y, 3);
    expect(wildlife.snakeContact({ x: 2.2, z: 3.1 })).toBe(true);
    expect(wildlife.snakeContact({ x: original.x, z: original.z })).toBe(false);
    expect(snake.position.x).toBe(2);
  });

  it('waits at the riverbank, then makes one visible escape towards the tree line',()=>{
    const {scene,wildlife}=fixture(),snake=scene.getObjectByName('snake')!;
    const start=snake.position.clone(),far=new T.Vector3(start.x-10,0,start.z);
    for(let i=0;i<20;i++)wildlife.update(.04,i*.04,far,false,.456,true);
    expect(snake.position.x).toBeCloseTo(start.x);
    const watcher=new T.Vector3(start.x-2.5,0,start.z);
    for(let i=0;i<230;i++){
      wildlife.update(.04,1+i*.04,watcher,false,.456,true);
      expect(wildlife.snakeContact(watcher)).toBe(false);
    }
    expect(snake.position.x).toBeLessThan(start.x-5);
    expect(wildlife.snakeContact({x:start.x,z:start.z})).toBe(false);
    const cleared=snake.position.clone();
    for(let i=0;i<250;i++)wildlife.update(.04,10+i*.04,watcher,false,.456,true);
    expect(snake.position.x).toBeCloseTo(cleared.x,1);
    wildlife.reset();expect(snake.position.x).toBeCloseTo(start.x);
  });

  it('waits for a close approach, lifts its head, and delays escape by 0.6 s',()=>{
    const {scene,wildlife}=fixture(),snake=scene.getObjectByName('snake')!;
    const head=snake.getObjectByName('snake_head')!,start=snake.position.clone(),rest=head.position.y;
    const outside=new T.Vector3(start.x-2.9,0,start.z);
    for(let i=0;i<30;i++)wildlife.update(.04,i*.04,outside,false,.456,true);
    expect(snake.position.x).toBeCloseTo(start.x);
    expect(head.position.y).toBeCloseTo(rest);
    const near=new T.Vector3(start.x-2.7,0,start.z);
    for(let i=0;i<14;i++)wildlife.update(.04,2+i*.04,near,false,.456,true);
    expect(snake.position.x).toBeCloseTo(start.x);
    expect(head.position.y).toBeGreaterThan(rest+.03);
    for(let i=0;i<10;i++)wildlife.update(.04,3+i*.04,near,false,.456,true);
    expect(snake.position.x).toBeLessThan(start.x);
    expect(head.position.y).toBeCloseTo(rest);
    wildlife.reset();
    expect(snake.position.x).toBeCloseTo(start.x);
    expect(head.position.y).toBeCloseTo(rest);
  });

  it('keeps the alert timing and escape with reduced motion but skips the head animation',()=>{
    const {scene,wildlife}=fixture(),snake=scene.getObjectByName('snake')!;
    const head=snake.getObjectByName('snake_head')!,start=snake.position.clone(),rest=head.position.y;
    const near=new T.Vector3(start.x-2.7,0,start.z);
    wildlife.update(.3,.3,near,true,.456,true);
    expect(snake.position.x).toBeCloseTo(start.x);
    expect(head.position.y).toBeCloseTo(rest);
    wildlife.update(.31,.61,near,true,.456,true);
    expect(snake.position.x).toBeLessThan(start.x);
    expect(head.position.y).toBeCloseTo(rest);
  });

  it('shows a sight-limited ground cue nearby and keeps it with the escaping snake',()=>{
    const {scene,wildlife}=fixture(),snake=scene.getObjectByName('snake')!;
    const cue=scene.getObjectByName('Snake awareness ring') as T.Mesh<T.RingGeometry,T.MeshBasicMaterial>;
    const start=snake.position.clone();
    expect(cue).toBeDefined();
    wildlife.update(.04,.04,new T.Vector3(start.x-6.2,0,start.z),false,.456,true);
    expect(cue.visible).toBe(false);
    const watcher=new T.Vector3(start.x-2.7,0,start.z);
    wildlife.update(.04,1,watcher,false,.456,true);
    expect(cue.visible).toBe(true);
    expect(cue.position.x).toBeCloseTo(snake.position.x);
    expect(cue.position.z).toBeCloseTo(snake.position.z);
    expect(cue.material.opacity).toBeGreaterThan(0);
    expect(cue.material.opacity).toBeLessThan(.34);
    wildlife.setVisible(false);
    wildlife.update(.04,1.04,watcher,false,.456,true);
    expect(cue.visible).toBe(false);
    wildlife.setVisible(true);
    for(let i=0;i<20;i++)wildlife.update(.04,2+i*.04,watcher,false,.456,true);
    expect(snake.position.x).toBeLessThan(start.x);
    expect(cue.position.x).toBeCloseTo(snake.position.x);
    expect(cue.position.z).toBeCloseTo(snake.position.z);
    wildlife.reset();
    expect(cue.visible).toBe(false);
  });

  it('holds the snake cue steady under reduced motion',()=>{
    const {scene,wildlife}=fixture(),snake=scene.getObjectByName('snake')!;
    const cue=scene.getObjectByName('Snake awareness ring') as T.Mesh<T.RingGeometry,T.MeshBasicMaterial>;
    const watcher=new T.Vector3(snake.position.x-2.9,0,snake.position.z);
    const start=snake.position.clone();
    wildlife.update(.04,1,watcher,true,.456,true);
    expect(cue.visible).toBe(true);
    const opacity=cue.material.opacity,scale=cue.scale.x;
    wildlife.update(.04,5,watcher,true,.456,true);
    expect(cue.material.opacity).toBeCloseTo(opacity);
    expect(cue.scale.x).toBeCloseTo(scale);
    expect(snake.position.x).toBeCloseTo(start.x);
  });
});

describe('fictional drop bear encounter',()=>{
  it('stays perched off-route, drops on approach, and only makes contact at impact',()=>{
    const {scene,wildlife}=fixture(),bear=scene.getObjectByName('drop_bear')!;
    const home=bear.position.clone(),under={x:home.x,z:home.z};
    expect(home.x).toBeGreaterThan(12);
    expect(walkable(home.x,home.z,true)).toBe(true);
    expect(beyondWorkingSite(home.x,home.z)).toBe(false);
    expect(findPath(SITE.control,under,true).length).toBeGreaterThan(0);
    expect(Math.hypot(home.x-SITE['field-diary'].x,home.z-SITE['field-diary'].z)).toBeGreaterThan(8);
    expect(findPath(START,under,true).length).toBeGreaterThan(0);
    expect(wildlife.dropBearContact(under)).toBe(false);
    wildlife.update(.04,.04,new T.Vector3(home.x-10,0,home.z),false,.456,true);
    expect(bear.position.y).toBeCloseTo(home.y);
    for(let i=0;i<19;i++)wildlife.update(.04,1+i*.04,new T.Vector3(home.x,0,home.z),false,.456,true);
    expect(wildlife.dropBearContact(under)).toBe(true);
    expect(wildlife.dropBearContact({x:home.x+2,z:home.z})).toBe(false);
    wildlife.reset();
    expect(bear.position.y).toBeCloseTo(home.y);
    expect(wildlife.dropBearContact(under)).toBe(false);
  });
});

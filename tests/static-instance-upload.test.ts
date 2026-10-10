import {describe,it,expect} from 'vitest';
import * as T from 'three';
import {commitStaticInstanceSelection,staticInstanceSelection,instanceChunks,updateSceneryVisibility,type SceneInstance} from '../src/scenery';
import {Understorey} from '../src/understorey';

const entries:SceneInstance[]=Array.from({length:4},(_,i)=>({matrix:new T.Matrix4().makeTranslation(i*4,0,0),colour:new T.Color(['red','green','blue','white'][i])}));
function mesh(capacity=4){const result=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshBasicMaterial(),capacity);result.setColorAt(0,new T.Color());return result;}
function uploaded(object:T.InstancedMesh){object.instanceMatrix.clearUpdateRanges();object.instanceColor?.clearUpdateRanges();}
function positions(object:T.InstancedMesh){const matrix=new T.Matrix4();return Array.from({length:object.count},(_,i)=>{object.getMatrixAt(i,matrix);return matrix.elements[12];});}
function colours(object:T.InstancedMesh){const colour=new T.Color();return Array.from({length:object.count},(_,i)=>{object.getColorAt(i,colour);return colour.getHexString();});}

describe('static instance uploads',()=>{
  it('uploads complete initial attributes then leaves identical selection versions and pending ranges alone',()=>{
    const object=mesh(),cache=staticInstanceSelection(4),selection=new Int32Array([0,1,2]);
    expect(commitStaticInstanceSelection(object,entries,selection,3,cache)).toEqual({slotsWritten:3,queuedBytes:304});
    expect(object.instanceMatrix.updateRanges).toEqual([{start:0,count:64}]);
    expect(object.instanceColor!.updateRanges).toEqual([{start:0,count:12}]);
    const versions=[object.instanceMatrix.version,object.instanceColor!.version];
    expect(commitStaticInstanceSelection(object,entries,selection,3,cache)).toEqual({slotsWritten:0,queuedBytes:0});
    expect([object.instanceMatrix.version,object.instanceColor!.version]).toEqual(versions);
    expect(object.instanceMatrix.updateRanges).toEqual([{start:0,count:64}]);
    uploaded(object);
    commitStaticInstanceSelection(object,entries,selection,3,cache);
    expect(object.instanceMatrix.updateRanges).toEqual([]);
  });

  it('updates only changed ranges and keeps transforms and colours aligned through shrink, growth and reorder',()=>{
    const object=mesh(),cache=staticInstanceSelection(4);
    commitStaticInstanceSelection(object,entries,new Int32Array([0,1,2]),3,cache);uploaded(object);
    expect(commitStaticInstanceSelection(object,entries,new Int32Array([0,2,3]),3,cache)).toEqual({slotsWritten:2,queuedBytes:152});
    expect(object.instanceMatrix.updateRanges).toEqual([{start:16,count:32}]);
    expect(object.instanceColor!.updateRanges).toEqual([{start:3,count:6}]);
    expect(positions(object)).toEqual([0,8,12]);expect(colours(object)).toEqual(['ff0000','0000ff','ffffff']);
    uploaded(object);const version=object.instanceMatrix.version;
    commitStaticInstanceSelection(object,entries,new Int32Array([0,2]),2,cache);
    expect(object.count).toBe(2);expect(object.instanceMatrix.version).toBe(version);
    commitStaticInstanceSelection(object,entries,new Int32Array([0,2,3]),3,cache);
    expect(positions(object)).toEqual([0,8,12]);expect(object.instanceMatrix.version).toBe(version);
    commitStaticInstanceSelection(object,entries,new Int32Array([3,2,0]),3,cache);
    expect(object.instanceMatrix.updateRanges).toEqual([{start:0,count:16},{start:32,count:16}]);
    expect(positions(object)).toEqual([12,8,0]);expect(colours(object)).toEqual(['ffffff','0000ff','ff0000']);
  });

  it('initialises an empty family completely and populates it correctly when it enters view',()=>{
    const object=mesh(),cache=staticInstanceSelection(4);
    expect(commitStaticInstanceSelection(object,entries,new Int32Array(),0,cache).queuedBytes).toBe(304);
    uploaded(object);
    expect(commitStaticInstanceSelection(object,entries,new Int32Array([2]),1,cache).queuedBytes).toBe(76);
    expect(positions(object)).toEqual([8]);expect(colours(object)).toEqual(['0000ff']);
  });

  it('avoids GPU attribute updates after a real camera move when the scenery membership is unchanged',()=>{
    const scene=new T.Scene(),camera=new T.OrthographicCamera(-50,50,50,-50,.1,100);
    camera.position.set(0,30,0);camera.up.set(0,0,-1);camera.lookAt(0,0,0);camera.updateMatrixWorld();
    const [object]=instanceChunks(scene,new T.BoxGeometry(),new T.MeshBasicMaterial(),entries,'Static upload proof');
    updateSceneryVisibility(scene,camera);uploaded(object);
    const versions=[object.instanceMatrix.version,object.instanceColor!.version],before=positions(object);
    camera.position.x+=.5;camera.updateMatrixWorld();updateSceneryVisibility(scene,camera);
    expect(positions(object)).toEqual(before);expect([object.instanceMatrix.version,object.instanceColor!.version]).toEqual(versions);
    expect(object.instanceMatrix.updateRanges).toEqual([]);
  });

  it('does the same for both understorey levels without changing their distance selection',()=>{
    const kit=new T.Group(),lodKit=new T.Group(),treeKit=new T.Group();
    for(const target of [kit,lodKit])for(const name of ['lomandra','wattle','eucalypt_log']){
      const root=new T.Group();root.name=name;root.add(new T.Mesh(new T.BoxGeometry(.2,.5,.2),new T.MeshStandardMaterial()));target.add(root);
    }
    treeKit.add(new T.Mesh(new T.BoxGeometry(),new T.MeshStandardMaterial({name:'River gum bark'})));
    const scene=new T.Scene(),plants=new Understorey(scene,kit,lodKit,treeKit),player=new T.Vector3(-15,0,0);
    const camera=new T.OrthographicCamera(-100,100,100,-100,.1,200);camera.position.set(0,80,0);camera.up.set(0,0,-1);camera.lookAt(0,0,0);camera.updateMatrixWorld();
    plants.update(player,camera);
    const batches=(plants as unknown as {plants:{near:T.InstancedMesh;far:T.InstancedMesh}[]}).plants.flatMap(p=>[p.near,p.far]);
    const before=batches.map(object=>({count:object.count,version:object.instanceMatrix.version,colourVersion:object.instanceColor!.version,positions:positions(object)}));
    batches.forEach(uploaded);camera.position.x+=.5;camera.updateMatrixWorld();plants.update(player,camera);
    batches.forEach((object,i)=>{
      expect(object.count).toBe(before[i].count);expect(positions(object)).toEqual(before[i].positions);
      expect(object.instanceMatrix.version).toBe(before[i].version);expect(object.instanceColor!.version).toBe(before[i].colourVersion);
      expect(object.instanceMatrix.updateRanges).toEqual([]);
    });
  });

  it('records the buffer budget for repeated unchanged 1000-instance selections',()=>{
    const count=1000,source=Array.from({length:count},(_,i)=>({matrix:new T.Matrix4().makeTranslation(i,0,0),colour:new T.Color('white')}));
    const object=mesh(count),selection=Int32Array.from({length:count},(_,i)=>i),cache=staticInstanceSelection(count);
    const initial=commitStaticInstanceSelection(object,source,selection,count,cache);uploaded(object);
    const version=object.instanceMatrix.version;let bytes=0;
    for(let i=0;i<30;i++)bytes+=commitStaticInstanceSelection(object,source,selection,count,cache).queuedBytes;
    expect(initial.queuedBytes).toBe(76_000);expect(bytes).toBe(0);expect(object.instanceMatrix.version).toBe(version);
    console.log('STATIC_INSTANCE_UPLOAD_EVIDENCE '+JSON.stringify({instances:count,initialBytes:initial.queuedBytes,unchangedRechecks:30,newQueuedBytes:bytes,previousMatrixAndColourBytes:count*76*30,limits:'Buffer accounting, not measured GPU transfers or FPS.'}));
  });
});

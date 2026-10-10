import { describe, expect, it } from 'vitest';
import * as T from 'three';
import { instanceChunks, updateSceneryVisibility, type SceneInstance } from '../src/scenery';
import { sceneryInstanceDrawBudget, withSceneryUnionMainDraw } from '../src/scenery-instance-passes';

function camera(half=5) {
  const view=new T.OrthographicCamera(-half,half,half,-half,.1,100);
  view.position.set(0,30,0);view.up.set(0,0,-1);view.lookAt(0,0,0);view.updateMatrixWorld();
  return view;
}
const entry=(x:number,z=0,colour?:string):SceneInstance=>({matrix:new T.Matrix4().makeTranslation(x,0,z),...(colour?{colour:new T.Color(colour)}:{})});
const positions=(mesh:T.InstancedMesh)=>Array.from({length:mesh.count},(_,i)=>{
  const matrix=new T.Matrix4();mesh.getMatrixAt(i,matrix);return [matrix.elements[12],matrix.elements[14]];
});

describe('scenery instance visibility',()=>{
  it('keeps original geometry, materials and remote placements while the camera pans',()=>{
    const scene=new T.Scene(),view=camera(),geometry=new T.BoxGeometry(1,1,1),material=new T.MeshStandardMaterial();
    const [mesh]=instanceChunks(scene,geometry,material,[entry(0),entry(80)],'Test family');
    updateSceneryVisibility(scene,view);
    expect(mesh.geometry).toBe(geometry);expect(mesh.material).toBe(material);expect(positions(mesh)).toEqual([[0,0]]);
    view.position.x=80;view.updateMatrixWorld();updateSceneryVisibility(scene,view);
    expect(positions(mesh)).toEqual([[80,0]]);expect(mesh.userData.totalInstances).toBe(2);
    view.position.x=0;view.updateMatrixWorld();updateSceneryVisibility(scene,view);
    expect(positions(mesh)).toEqual([[0,0]]);
  });

  it('updates for zoom and camera rotation without requiring a position change',()=>{
    const scene=new T.Scene(),view=camera();
    const [mesh]=instanceChunks(scene,new T.BoxGeometry(1,1,1),new T.MeshBasicMaterial(),[entry(0),entry(15)],'Test family');
    updateSceneryVisibility(scene,view);expect(mesh.count).toBe(1);
    view.left=-20;view.right=20;view.updateProjectionMatrix();updateSceneryVisibility(scene,view);
    expect(mesh.count).toBe(2);
    view.rotateZ(Math.PI/2);view.updateMatrixWorld();updateSceneryVisibility(scene,view);
    expect(mesh.count).toBe(1);
  });

  it('retains an offscreen canopy whose shadow reaches the visible ground',()=>{
    const scene=new T.Scene(),view=camera();
    // A high canopy is a separate primitive. Its height above the model origin,
    // not just its own thickness, determines how far its shadow can reach.
    const canopy=new T.BoxGeometry(1,1,1).translate(0,10,0),material=new T.MeshBasicMaterial();
    const [caster]=instanceChunks(scene,canopy,material,[entry(-10)],'Canopy',true);
    const [ordinary]=instanceChunks(scene,canopy,material,[entry(-10)],'No shadow');
    updateSceneryVisibility(scene,view);
    expect(ordinary.count).toBe(0);expect(caster.count).toBe(0);
    expect(sceneryInstanceDrawBudget(caster)).toEqual({mainCount:0,shadowCount:1});
    withSceneryUnionMainDraw(scene,()=>expect(caster.count).toBe(1));expect(caster.count).toBe(0);
    const shadowX=-10+10*17/29;expect(shadowX).toBeGreaterThan(view.left);
  });

  it('keeps instance colours aligned and respects inspection visibility after compaction',()=>{
    const scene=new T.Scene(),view=camera();
    const [mesh]=instanceChunks(scene,new T.BoxGeometry(1,1,1),new T.MeshBasicMaterial(),[entry(80,0,'red'),entry(0,0,'green')],'Coloured family');
    updateSceneryVisibility(scene,view);const colour=new T.Color();mesh.getColorAt(0,colour);
    expect(colour.r).toBeCloseTo(0);expect(colour.g).toBeCloseTo(new T.Color('green').g,6);expect(colour.b).toBeCloseTo(0);
    mesh.visible=false;view.position.x=80;view.updateMatrixWorld();updateSceneryVisibility(scene,view);
    expect(mesh.visible).toBe(false);mesh.getColorAt(0,colour);expect(colour.equals(new T.Color('red'))).toBe(true);
    expect(positions(mesh)).toEqual([[80,0]]);
  });
});

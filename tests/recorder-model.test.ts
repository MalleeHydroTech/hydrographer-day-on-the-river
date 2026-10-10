import {describe,expect,it} from 'vitest';
import * as T from 'three';
import {createPressureChartRecorder,fitRecorderStraps} from '../src/recorder-model';

describe('illustrative historic event recorder',()=>{
  it('has independent door, chart and pneumatic outlet with bounded finite geometry',()=>{
    const root=createPressureChartRecorder();root.updateMatrixWorld(true);
    expect(root.userData.chartIsIllustrative).toBe(true);
    expect(root.userData.provenance).toContain('not a verified Stevens model');
    expect(root.getObjectByName('recorder_door')!.rotation.y).toBe(-1.25);
    expect(root.getObjectByName('recorder_chart_drum')!.parent).toBe(root);
    const outlet=root.getObjectByName('recorder_orifice_outlet')!;
    expect(outlet.position.y).toBeLessThan(0);
    let calls=0,triangles=0;
    root.traverse(o=>{if(o instanceof T.Mesh){calls++;const g=o.geometry;triangles+=(g.index?.count??g.attributes.position.count)/3;expect(Array.from(g.attributes.position.array).every(Number.isFinite)).toBe(true);}});
    expect(calls).toBeLessThan(20);expect(triangles).toBeLessThan(23000);
    const dimensions=new T.Box3().setFromObject(root).getSize(new T.Vector3());
    expect(dimensions.y).toBeGreaterThan(.7);expect(dimensions.y).toBeLessThan(.9);
    expect(dimensions.x).toBeLessThan(1.2);
  });
  it('fits bands to a scaled trunk in transformed world coordinates without moving the cabinet',()=>{
    const root=createPressureChartRecorder();root.position.set(3,4,-2);root.rotation.y=.63;
    const tree=new T.Mesh(new T.CylinderGeometry(.20,.20,4,192),new T.MeshBasicMaterial());tree.position.set(.035,-.2,-.33);tree.scale.setScalar(.8);root.add(tree);
    const doorBefore=root.getObjectByName('recorder_door')!.position.clone();
    const fit=fitRecorderStraps(root,tree);expect(fit.missedVertices).toBe(0);expect(fit.fittedVertices).toBeGreaterThan(300);
    expect(root.getObjectByName('recorder_door')!.position.equals(doorBefore)).toBe(true);
    const inverse=root.matrixWorld.clone().invert();
    for(const name of ['recorder_tree_strap_lower','recorder_tree_strap_upper']){
      const strap=root.getObjectByName(name) as T.Mesh,p=strap.geometry.attributes.position;
      for(let i=0;i<p.count;i++){
        const v=new T.Vector3().fromBufferAttribute(p,i).applyMatrix4(strap.matrixWorld).applyMatrix4(inverse);
        expect(Math.hypot(v.x-tree.position.x,v.z-tree.position.z)).toBeCloseTo(.163,3);
      }
    }
    expect(fitRecorderStraps(root,tree).missedVertices).toBe(0);
  });
});

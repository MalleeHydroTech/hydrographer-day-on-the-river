import {describe,expect,it} from 'vitest';
import * as T from 'three';
import {createFieldDiary} from '../src/diary-model';
import {diaryInspectionFrame} from '../src/diary-inspection';

describe('readable diary inspection',()=>{
  it.each([[1280,720],[1024,768],[768,1024],[820,1180]])('fits the open cover and written page at %ix%i', (width,height)=>{
    const diary=createFieldDiary();diary.getObjectByName('diary_cover')!.rotation.z=2.35;diary.updateMatrixWorld(true);
    const frame=diaryInspectionFrame(width,height,true),aspect=width/height;
    const camera=new T.OrthographicCamera(-frame.half*aspect,frame.half*aspect,frame.half,-frame.half,.01,20);
    const target=new T.Vector3(frame.targetX,frame.targetY,frame.targetZ);
    camera.position.copy(target).add(new T.Vector3(0,2,.12));camera.lookAt(target);
    camera.setViewOffset(width,height,frame.offsetX,frame.offsetY,width,height);camera.updateProjectionMatrix();camera.updateMatrixWorld(true);
    const whole=new T.Box2(),page=new T.Box2();
    diary.traverse(object=>{
      if(!(object instanceof T.Mesh))return;
      const positions=object.geometry.attributes.position;
      for(let i=0;i<positions.count;i++){
        const world=new T.Vector3().fromBufferAttribute(positions,i).applyMatrix4(object.matrixWorld).project(camera);
        const pixel=new T.Vector2((world.x+1)*width/2,(1-world.y)*height/2);whole.expandByPoint(pixel);
        if(object.material.name==='handwritten_field_diary')page.expandByPoint(pixel);
      }
    });
    expect(whole.min.x).toBeGreaterThan(24);expect(whole.max.x).toBeLessThan(width-24);
    expect(whole.min.y).toBeGreaterThan(78);expect(whole.max.y).toBeLessThan(height-24);
    if(height>width)expect(whole.min.y).toBeGreaterThan(280);
    else expect(whole.max.x).toBeLessThan(width-374);
    expect(page.getSize(new T.Vector2()).y).toBeGreaterThan(400);
    expect(frame.half).toBeLessThan(diaryInspectionFrame(width,height,false).half);
  });
});

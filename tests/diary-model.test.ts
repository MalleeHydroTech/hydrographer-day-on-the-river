import {describe,expect,it} from 'vitest';
import * as T from 'three';
import {createFieldDiary,FIELD_DIARY_PAGES,setFieldDiaryPage} from '../src/diary-model';

describe('abandoned field diary',()=>{
  it('keeps a pocket-sized notebook and opens its cover without moving the written pages',()=>{
    const diary=createFieldDiary(),cover=diary.getObjectByName('diary_cover')!;
    const before=new T.Box3().setFromObject(diary).getSize(new T.Vector3());
    expect(before.x).toBeGreaterThan(.18);expect(before.x).toBeLessThan(.22);
    expect(before.z).toBeLessThan(.34);expect(before.y).toBeLessThan(.10);
    expect(cover.parent).toBe(diary);
    cover.rotation.z=diary.userData.coverOpenAngle;
    expect(new T.Box3().setFromObject(diary).max.y).toBeGreaterThan(.12);
    let meshes=0,triangles=0;
    diary.traverse(o=>{if(o instanceof T.Mesh){meshes++;triangles+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3;expect([...o.geometry.attributes.position.array].every(Number.isFinite)).toBe(true);}});
    expect(meshes).toBeLessThan(14);expect(triangles).toBeLessThan(7000);
  });
  it('turns through three different entries without rebuilding the book',()=>{
    const diary=createFieldDiary(),written=diary.getObjectByName('diary_written_page') as T.Mesh;
    const geometry=written.geometry,first=(written.material as T.MeshStandardMaterial).map;
    expect(FIELD_DIARY_PAGES).toHaveLength(3);
    expect(FIELD_DIARY_PAGES[1].join(' ')).toContain('Logger');
    expect(FIELD_DIARY_PAGES[2].join(' ')).toContain('Chart clock');
    expect(setFieldDiaryPage(diary,1)).toBe(1);
    expect((written.material as T.MeshStandardMaterial).map).not.toBe(first);
    expect(written.geometry).toBe(geometry);
    expect(setFieldDiaryPage(diary,99)).toBe(2);
    expect(setFieldDiaryPage(diary,-9)).toBe(0);
    expect(diary.userData.pageIndex).toBe(0);
  });
});

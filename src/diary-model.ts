import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const FIELD_DIARY_PAGES = [
  ['Tuesday. Boots wet again.','Gauge checked. Pencil blunt.','','New electronic field sheet.','Still looking for a pencil.','','Saved the visit in the app.','Left the diary on the bank.','','If found, please return','before the next flood.'],
  ['Thursday. River up 38 mm.','Logger reckons 41.','Checked the staff twice.','Checked my glasses three times.','','Control had a new log.','Photographed it before moving it.','Last photo shows the same log.','Looks like it knows the way back.'],
  ['Friday. Chart clock stopped','ten minutes before the peak.','Pen drew a nice flat line.','The river did not.','','Mick found his current meter.','Called it the standard again.','I asked for its rating table.','He gave me a long story.'],
] as const;

function texture(kind: 'cover' | 'page' | 'edges', pageIndex = 0) {
  if (typeof document === 'undefined') {
    const fallback = new T.DataTexture(new Uint8Array(kind === 'cover' ? [58,68,59,255] : [219,210,176,255]), 1, 1);
    fallback.colorSpace = T.SRGBColorSpace; fallback.needsUpdate = true; return fallback;
  }
  const canvas = document.createElement('canvas');
  canvas.width = kind === 'edges' ? 512 : 768; canvas.height = kind === 'edges' ? 128 : 1024;
  const ctx = canvas.getContext('2d')!, w = canvas.width, h = canvas.height;
  ctx.fillStyle = kind === 'cover' ? '#414a39' : '#ded3ad'; ctx.fillRect(0,0,w,h);
  let seed = 5731;
  const rnd = () => { seed = (Math.imul(seed,1664525)+1013904223) >>> 0; return seed/4294967296; };
  for(let i=0;i<17000;i++) {
    const x=rnd()*w,y=rnd()*h;
    ctx.fillStyle=`rgba(${kind==='cover'?'211,203,155':'95,77,46'},${rnd()*.13})`;
    ctx.fillRect(x,y,kind==='cover'?1.6:1,rnd()*3+1);
  }
  if(kind==='edges') {
    for(let y=2;y<h;y+=4){ctx.strokeStyle=`rgba(111,91,54,${.17+rnd()*.2})`;ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y+(rnd()-.5)*2);ctx.stroke();}
  } else if(kind==='cover') {
    ctx.strokeStyle='#8e906c';ctx.lineWidth=3;ctx.setLineDash([6,7]);ctx.strokeRect(23,24,w-46,h-48);ctx.setLineDash([]);
    ctx.strokeStyle='#292f26';ctx.lineWidth=10;ctx.strokeRect(10,11,w-20,h-22);
    ctx.fillStyle='#bbb38a';ctx.textAlign='center';ctx.font='600 48px Georgia';ctx.fillText('FIELD NOTES',w/2,235);
    ctx.font='italic 28px Georgia';ctx.fillText('Water, weather & other excuses',w/2,294);
    for(let i=0;i<600;i++){const edge=rnd()<.5?rnd()*20:w-rnd()*20;ctx.fillStyle=`rgba(181,166,126,${rnd()*.45})`;ctx.fillRect(edge,rnd()*h,4+rnd()*13,2+rnd()*24);}
    ctx.fillStyle='#b7ad85';ctx.translate(w*.65,h*.84);ctx.rotate(-.09);ctx.fillRect(-148,-34,296,68);ctx.fillStyle='#454936';ctx.font='italic 28px cursive';ctx.fillText('Property of the river',0,10);
  } else {
    for(let i=0;i<19;i++){const y=160+i*40;ctx.strokeStyle='#7d9b9b65';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(48,y);ctx.lineTo(w-40,y);ctx.stroke();}
    ctx.strokeStyle='#a76c645c';ctx.beginPath();ctx.moveTo(78,110);ctx.lineTo(78,h-45);ctx.stroke();
    ctx.fillStyle='#415752';ctx.font='italic 36px cursive';ctx.fillText('Tavi Creek at Noli',105,100,610);
    ctx.font='italic 29px cursive';
    const lines=FIELD_DIARY_PAGES[pageIndex] ?? FIELD_DIARY_PAGES[0];
    lines.forEach((line,i)=>{ctx.save();ctx.translate(103,154+i*40);ctx.rotate((i%3-1)*.005);ctx.fillText(line,0,0);ctx.restore();});
    ctx.strokeStyle='#8c6f4638';ctx.lineWidth=9;ctx.beginPath();ctx.ellipse(w*.75,h*.79,75,92,-.3,0,Math.PI*2);ctx.stroke();
    const wash=ctx.createRadialGradient(4,h-10,3,4,h-10,330);wash.addColorStop(0,'#78634275');wash.addColorStop(1,'#78634200');ctx.fillStyle=wash;ctx.fillRect(0,0,w,h);
  }
  const result = new T.CanvasTexture(canvas); result.colorSpace=T.SRGBColorSpace; result.anisotropy=4; return result;
}

function roundedCover(width:number, length:number, thickness:number) {
  const shape=new T.Shape(),r=.008,x=0,z=-length/2;
  shape.moveTo(x+r,z);shape.lineTo(width-r,z);shape.quadraticCurveTo(width,z,width,z+r);
  shape.lineTo(width,z+length-r);shape.quadraticCurveTo(width,z+length,width-r,z+length);
  shape.lineTo(r,z+length);shape.quadraticCurveTo(x,z+length,x,z+length-r);shape.lineTo(x,z+r);shape.quadraticCurveTo(x,z,x+r,z);
  const geometry=new T.ExtrudeGeometry(shape,{depth:thickness,bevelEnabled:true,bevelSegments:2,bevelSize:.001,bevelThickness:.001,curveSegments:8});
  geometry.rotateX(-Math.PI/2);return geometry;
}

/** Original weathered pocket field diary, metres. Cover opens around local Z. */
export function createFieldDiary(): T.Group {
  const root=new T.Group();root.name='old_field_diary';root.userData.units='metres';
  const cloth=new T.MeshStandardMaterial({name:'worn_olive_bookcloth',color:0x505643,roughness:.96});
  const paper=new T.MeshStandardMaterial({name:'aged_paper_edges',map:texture('edges'),roughness:.97});
  const ink=new T.MeshStandardMaterial({name:'handwritten_field_diary',map:texture('page'),roughness:.95,side:T.DoubleSide});
  const coverPrint=new T.MeshStandardMaterial({name:'diary_cover_lettering',map:texture('cover'),roughness:.94});
  const metal=new T.MeshStandardMaterial({name:'rusted_diary_staples',color:0x746449,metalness:.55,roughness:.72});
  const add=(g:T.BufferGeometry,m:T.Material,x=0,y=0,z=0,parent:T.Object3D=root)=>{const mesh=new T.Mesh(g,m);mesh.position.set(x,y,z);mesh.castShadow=mesh.receiveShadow=true;parent.add(mesh);return mesh;};
  add(roundedCover(.191,.270,.003),cloth,-.0955,.004);
  add(new T.BoxGeometry(.182,.021,.257),paper,0,.018,0);
  const spine=add(new T.CylinderGeometry(.014,.014,.26,16,1,false,0,Math.PI),cloth,-.091,.017);spine.rotation.x=Math.PI/2;spine.rotation.y=Math.PI/2;
  // A warped top page lifts at the free corner, with a fine layered paper edge.
  const page=new T.PlaneGeometry(.181,.256,24,32);page.rotateX(-Math.PI/2);
  const vertices=page.attributes.position;
  for(let i=0;i<vertices.count;i++) {
    const x=vertices.getX(i),z=vertices.getZ(i);
    const curl=Math.max(0,(x+.09)/.18)**5*Math.max(0,(z+.128)/.256)**7*.028;
    vertices.setY(i,.030+curl+.0012*Math.sin(z*47)*(x+.09)/.18);
  }
  page.computeVertexNormals();const writtenPage=add(page,ink);writtenPage.name='diary_written_page';
  const cover=new T.Group();cover.name='diary_cover';cover.position.set(-.0955,.033,0);cover.rotation.z=.13;root.add(cover);
  add(roundedCover(.191,.270,.003),cloth,0,0,0,cover);
  const face=new T.PlaneGeometry(.187,.266,8,12);face.rotateX(-Math.PI/2);
  add(face,coverPrint,.0955,.0042,0,cover);
  // Cloth seam, tied-in ribbon and two small binding staples.
  const seamPieces:T.BufferGeometry[]=[];
  for(let i=0;i<38;i++) {
    const g=new T.BoxGeometry(.0012,.001,.003);g.translate(-.087,.03,-.123+i*.0065);seamPieces.push(g);
  }
  add(mergeGeometries(seamPieces)!,cloth);seamPieces.forEach(g=>g.dispose());
  const ribbon=new T.MeshStandardMaterial({name:'faded_ribbon_bookmark',color:0x895b42,roughness:1,side:T.DoubleSide});
  const ribbonCurve=new T.CatmullRomCurve3([new T.Vector3(.032,.011,.10),new T.Vector3(.03,.009,.145),new T.Vector3(.045,.002,.175),new T.Vector3(.061,.004,.183)]);
  add(new T.TubeGeometry(ribbonCurve,16,.002,4,false),ribbon);
  for(const z of [-.068,.068]){const staple=new T.TorusGeometry(.003,.0006,5,12,Math.PI);staple.rotateX(Math.PI/2);add(staple,metal,-.092,.026,z);}
  root.userData.label='The paperless field visit';root.userData.coverClosedAngle=.13;root.userData.coverOpenAngle=2.35;root.userData.pageIndex=0;
  return root;
}

/** Replace only the visible page texture; the book stays in the same inspection frame. */
export function setFieldDiaryPage(diary:T.Group,index:number):number {
  const page=Math.max(0,Math.min(FIELD_DIARY_PAGES.length-1,Math.trunc(index)));
  const mesh=diary.getObjectByName('diary_written_page');
  if(!(mesh instanceof T.Mesh))throw new Error('Diary page is missing.');
  const material=mesh.material as T.MeshStandardMaterial;
  if(diary.userData.pageIndex===page)return page;
  const previous=material.map;
  material.map=texture('page',page);
  material.needsUpdate=true;
  previous?.dispose();
  diary.userData.pageIndex=page;
  return page;
}

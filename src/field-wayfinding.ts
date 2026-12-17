import * as T from 'three';
import { SITE, terrainHeight } from './site';

/** Small painted identifier fitted to the existing witness stake, not another post. */
export function createBenchmarkWitnessFace(): T.Mesh {
  const canvas = document.createElement('canvas'); canvas.width = 128; canvas.height = 384;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#d9bb38'; ctx.fillRect(0, 0, 128, 384);
  for (let n = 0; n < 260; n++) {
    const x = (n * 43 + 17) % 128, y = (n * 97 + 31) % 384;
    ctx.fillStyle = n % 3 ? 'rgba(66,54,31,.08)' : 'rgba(255,245,166,.18)'; ctx.fillRect(x, y, 2, 4);
  }
  ctx.fillStyle = '#34372d'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = 'bold 23px sans-serif'; ctx.fillText('SURVEY', 64, 80);
  ctx.font = 'bold 52px sans-serif'; ctx.fillText('BM', 64, 184);
  ctx.font = '21px sans-serif'; ctx.fillText('000902', 64, 290);
  const map = new T.CanvasTexture(canvas); map.colorSpace = T.SRGBColorSpace;
  const marker = new T.Mesh(new T.PlaneGeometry(.09, .20), new T.MeshStandardMaterial({ map, roughness: .96, metalness: .06, side: T.DoubleSide }));
  marker.name = 'Permanent benchmark witness face'; marker.position.set(.32, .54, -.125);
  return marker;
}

/** Original weathered timber and painted survey mark. All dimensions are metres. */
function timberTexture(label = '') {
  const width = 1024, height = 256, pixels = new Uint8Array(width * height * 4);
  let seed = 71731;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const knot = Math.hypot((x - 780) * .075, (y - 72) * .8);
    const wave = y + Math.sin(x * .009) * 3 + 6 * Math.exp(-(((x - 780) / 95) ** 2)) * Math.sin(y * .05);
    const grain = Math.sin(wave * .72) * 3.6 + Math.sin(wave * 2.61) * 1.8;
    const crack = Math.pow(Math.max(0, Math.sin(wave * .17 + x * .0008)), 90) * 28;
    const stains=(Math.exp(-x/80)+Math.exp(-(width-x)/90))*19*(.6+.4*Math.sin(y*.037+x*.008));
    const edgeWear=Math.min(y,height-1-y)<7&&seed/4294967296>.63?17:0;
    const tone = 119 + grain + (seed / 4294967296 - .5) * 13 - crack - stains + edgeWear - Math.cos(knot) * Math.exp(-knot * .026) * 14;
    const i = (y * width + x) * 4;
    pixels[i] = tone * 1.02; pixels[i + 1] = tone * .94; pixels[i + 2] = tone * .80; pixels[i + 3] = 255;
  }
  let map: T.Texture, relief: T.Texture;
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0);
    const bump = document.createElement('canvas'); bump.width = width; bump.height = height;
    const b = bump.getContext('2d')!; b.drawImage(canvas, 0, 0);
    if (label) {
      for (const c of [ctx, b]) { c.font = 'bold 69px Georgia, serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; }
      // Pale lower edge and dark recess make shallow cut lettering, without a UI placard.
      ctx.fillStyle = '#b0a58b'; ctx.fillText(label, 463, 129, 705);
      ctx.fillStyle = '#38372d'; ctx.fillText(label, 461, 125, 705);
      b.fillStyle = '#242424'; b.fillText(label, 461, 125, 705);
      // A little grain runs across the cut letters. Keep the words readable.
      ctx.globalAlpha = .2; ctx.strokeStyle = '#a29880';
      for (let y = 38; y < 226; y += 11) { ctx.beginPath(); ctx.moveTo(70, y); ctx.lineTo(907, y + 2); ctx.stroke(); }
    }
    map = new T.CanvasTexture(canvas); relief = new T.CanvasTexture(bump);
  } else {
    map = new T.DataTexture(pixels, width, height); relief = new T.DataTexture(pixels, width, height);
  }
  for (const texture of [map, relief]) {
    texture.wrapS = texture.wrapT = T.RepeatWrapping; texture.generateMipmaps = true;
    texture.minFilter = T.LinearMipmapLinearFilter; texture.magFilter = T.LinearFilter;
    texture.anisotropy = 4; texture.needsUpdate = true;
  }
  map.colorSpace = T.SRGBColorSpace;
  return new T.MeshStandardMaterial({ name: label || 'split silvered timber', map, bumpMap: relief, bumpScale: .0018, roughness: .96 });
}

function plankShape() {
  const shape = new T.Shape();
  const points = [[-.54,-.134],[-.30,-.14],[-.29,-.128],[.17,-.145],[.49,-.132],[.70,-.142],[.91,0],[.70,.148],[.42,.143],[.40,.132],[.05,.148],[-.21,.139],[-.23,.151],[-.54,.133],[-.532,.042],[-.55,.033]];
  points.forEach(([x,y],i) => i ? shape.lineTo(x,y) : shape.moveTo(x,y)); shape.closePath();
  return shape;
}

function faceUvs(g: T.BufferGeometry, reverse = false) {
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, reverse ? 1-(p.getX(i)+.55)/1.46 : (p.getX(i)+.55)/1.46, (p.getY(i)+.15)/.30);
}

export function createGaugingSignpost(origin: {x:number;z:number}): T.Group {
  const root = new T.Group(); root.name = 'Weathered gauging signpost'; root.userData.inspectionHidden = true;
  const timber = timberTexture(), rust = new T.MeshStandardMaterial({ color:'#594837', metalness:.55, roughness:.88 });
  const postGeometry = new T.BoxGeometry(.125, 1.89, .12, 3, 14, 3);
  const p = postGeometry.attributes.position;
  for (let i=0;i<p.count;i++) {
    const y=p.getY(i); p.setXYZ(i,p.getX(i)*(1-y*.08)+Math.sin(y*1.9)*.014,y,p.getZ(i)+y*.017);
  }
  postGeometry.computeVertexNormals();
  const post = new T.Mesh(postGeometry,timber); post.position.y=.925; post.rotation.z=-.025; root.add(post);
  for (const [id, label, y] of [['deep-section','GAUGING SECTION',1.63],['shallow-section','WADING SECTION',1.26]] as const) {
    const target = SITE[id], arm = new T.Group(); arm.name=label;
    arm.position.set(-.035,y,.018); arm.rotation.y=-Math.atan2(target.z-origin.z,target.x-origin.x);
    arm.rotation.z = id==='deep-section' ? -.018 : .026;
    arm.userData.target = id; arm.userData.direction = {x:target.x-origin.x,z:target.z-origin.z};
    const body = new T.Mesh(new T.ExtrudeGeometry(plankShape(),{depth:.047,bevelEnabled:true,bevelSize:.003,bevelThickness:.002,bevelSegments:2,steps:1}),timber);
    body.position.set(.40,0,-.0235); arm.add(body);
    const letterMaterial=timberTexture(label);
    for (const side of [1,-1]) {
      const geometry=new T.ShapeGeometry(plankShape()); faceUvs(geometry,side<0);
      if(side<0) { const index=geometry.index!; for(let i=0;i<index.count;i+=3){const a=index.getX(i);index.setX(i,index.getX(i+2));index.setX(i+2,a);} geometry.computeVertexNormals(); }
      const face=new T.Mesh(geometry,letterMaterial); face.position.set(.40,0,side*.026); arm.add(face);
      for(const x of [-.067,.017]) {
        const nail=new T.Mesh(new T.CylinderGeometry(.011,.011,.004,8),rust); nail.rotation.x=Math.PI/2; nail.position.set(x,.062,side*.030); arm.add(nail);
      }
    }
    root.add(arm);
  }
  // The rough offcut brace and mismatched nails keep the assembly hand-built.
  const brace=new T.Mesh(new T.BoxGeometry(.055,.63,.048),timber); brace.position.set(.13,.81,-.025);brace.rotation.z=-.40;root.add(brace);
  root.traverse(o=>{if(o instanceof T.Mesh){o.castShadow=true;o.receiveShadow=true;}});
  return root;
}

export function addGaugingSignpost(scene:T.Scene) {
  const {x,z}=SITE.signpost;
  const root=createGaugingSignpost({x,z}); root.position.set(x,terrainHeight(x,z),z); scene.add(root);
  const marker=createGaugingSectionMarker(); scene.add(marker);
  return root;
}

/** A low timber marker beside the launch approach, without prescribing equipment. */
export function createGaugingSectionMarker():T.Group {
  const section=SITE['deep-section'],x=section.x-.9,z=section.z+1.2;
  const root=new T.Group();root.name='Gauging section bank sign';root.userData.inspectionHidden=true;
  root.userData.target='deep-section';root.position.set(x,terrainHeight(x,z),z);
  const timber=timberTexture(),faceMaterial=timberTexture('GAUGING SECTION');
  const post=new T.Mesh(new T.BoxGeometry(.09,1.15,.09),timber);post.position.y=.545;post.rotation.z=.022;root.add(post);
  const board=new T.Mesh(new T.BoxGeometry(1.20,.26,.04),timber);board.position.y=.99;board.rotation.z=-.035;root.add(board);
  for(const side of [1,-1]){
    const face=new T.Mesh(new T.PlaneGeometry(1.20,.26),faceMaterial);
    face.position.set(0,.99,side*.022);face.rotation.set(0,side<0?Math.PI:0,-.035*side);root.add(face);
  }
  root.rotation.y=-.30;
  root.traverse(object=>{if(object instanceof T.Mesh){object.castShadow=true;object.receiveShadow=true;}});
  return root;
}

export const TBM_PAINT_METRES={equalSide:.200,base:.150,height:Math.sqrt(.200**2-.075**2)} as const;
function trianglePaint() {
  const n=128,pixels=new Uint8Array(n*n*4);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const grain=Math.abs((Math.sin(x*127.1+y*311.7)*43758.5453)%1),i=(y*n+x)*4;
    pixels[i]=238;pixels[i+1]=193+grain*10;pixels[i+2]=29;
    // Solid field paint with only small worn flecks. The bolt remains separate geometry.
    pixels[i+3]=grain<.018?105:245;
  }
  const map=new T.DataTexture(pixels,n,n);map.colorSpace=T.SRGBColorSpace;map.generateMipmaps=true;map.minFilter=T.LinearMipmapLinearFilter;map.magFilter=T.LinearFilter;map.needsUpdate=true;
  return new T.MeshStandardMaterial({name:'weathered yellow TBM paint',map,transparent:true,roughness:1,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2});
}

/** A solid 200/200/150 mm arrowhead, projected onto the existing rock triangles. */
export function addTbmPaint(rock:T.Mesh,point:{x:number;z:number}) {
  rock.updateMatrixWorld(true);
  const {base,height}=TBM_PAINT_METRES,n=12,positions:number[]=[],uvs:number[]=[],indices:number[]=[],rows:number[][]=[];
  const ray=new T.Raycaster(),down=new T.Vector3(0,-1,0);
  const sample=(u:number,v:number)=>{
    const x=point.x+(u-.5)*base,z=point.z+(v-2/3)*height;
    ray.set(new T.Vector3(x,terrainHeight(point.x,point.z)+1,z),down);
    const contact=ray.intersectObject(rock,false)[0];
    if(!contact)throw new Error('TBM paint must remain on exposed bedrock.');
    positions.push(x,contact.point.y+.00025,z);uvs.push(u,v);
    return positions.length/3-1;
  };
  // Tip first, widening to the short base. UVs only colour the solid triangle.
  for(let row=0;row<=n;row++){
    const v=row/n,entries:number[]=[];
    for(let col=0;col<=row;col++)entries.push(sample(.5-v/2+col/n,v));
    rows.push(entries);
  }
  for(let row=0;row<n;row++)for(let col=0;col<=row;col++){
    indices.push(rows[row][col],rows[row+1][col],rows[row+1][col+1]);
    if(col<row)indices.push(rows[row][col],rows[row+1][col+1],rows[row][col+1]);
  }
  const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));geometry.setAttribute('uv',new T.Float32BufferAttribute(uvs,2));geometry.setIndex(indices);geometry.computeVertexNormals();
  const paint=new T.Mesh(geometry,trianglePaint()); paint.name='TBM 01 yellow painted triangle';paint.receiveShadow=true;paint.renderOrder=1;
  rock.parent?.add(paint); return paint;
}

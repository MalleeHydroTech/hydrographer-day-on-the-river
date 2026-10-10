import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

/** An original illustrative pressure chart station, not a replica of a Stevens Type F. */
function finishNoise(x:number,y:number){
  const cellX=Math.floor(x),cellY=Math.floor(y),sx=x-cellX,sy=y-cellY,tx=sx*sx*(3-2*sx),ty=sy*sy*(3-2*sy);
  const hash=(a:number,b:number)=>{const v=Math.sin(a*127.1+b*311.7+71.3)*43758.5453;return v-Math.floor(v);};
  const a=T.MathUtils.lerp(hash(cellX,cellY),hash(cellX+1,cellY),tx),b=T.MathUtils.lerp(hash(cellX,cellY+1),hash(cellX+1,cellY+1),tx);
  return T.MathUtils.lerp(a,b,ty);
}
function surface(name:string,colour:string,metalness=0,roughness=.8){
  const n=256,colourData=new Uint8Array(n*n*4),reliefData=new Uint8Array(n*n*4),base=new T.Color(colour);
  let seed=18427;
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const noise=seed/4294967296,i=(y*n+x)*4;
    const weave=name.includes('webbing')?((x%4<2)!==(y%4<2)?.07:-.07):0;
    const enamel=name.includes('enamel'),patch=finishNoise(x*.027,y*.021)*.75+finishNoise(x*.083+12,y*.071)*.25;
    const edge=Math.min(x,y,n-1-x,n-1-y)<3;
    const chip=enamel&&((patch>.80&&noise>.25)||(edge&&noise>.74))?.67:0;
    const c=base.clone().lerp(new T.Color('#625344'),chip).multiplyScalar((enamel?.94+noise*.06:.83+noise*.21)+weave).convertLinearToSRGB();
    colourData[i]=c.r*255;colourData[i+1]=c.g*255;colourData[i+2]=c.b*255;colourData[i+3]=255;
    reliefData[i]=reliefData[i+1]=reliefData[i+2]=110+noise*70+weave*200;reliefData[i+3]=255;
  }
  const map=new T.DataTexture(colourData,n,n),bump=new T.DataTexture(reliefData,n,n);
  for(const t of [map,bump]){t.wrapS=t.wrapT=T.RepeatWrapping;t.generateMipmaps=true;t.minFilter=T.LinearMipmapLinearFilter;t.magFilter=T.LinearFilter;t.needsUpdate=true;}
  map.colorSpace=T.SRGBColorSpace;
  return new T.MeshStandardMaterial({name,map,bumpMap:bump,bumpScale:metalness>.4?.00025:.0007,metalness,roughness});
}

function chartMaterial(){
  const w=1024,h=512,data=new Uint8Array(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=(y*w+x)*4,major=x%128<2||y%64<2,minor=x%16===0||y%16===0;
    const trace=h*(.50+.17*Math.sin(x/w*5.1)+.025*Math.sin(x*.085)+.045*Math.exp(-(((x-590)/85)**2)));
    const ink=Math.abs(y-trace)<2,age=Math.sin(x*.055+y*.08)*2;
    data[i]=ink?34:major?149:minor?203:230+age;
    data[i+1]=ink?64:major?144:minor?194:225+age;
    data[i+2]=ink?92:major?136:minor?174:201+age;data[i+3]=255;
  }
  const map=new T.DataTexture(data,w,h);map.colorSpace=T.SRGBColorSpace;map.generateMipmaps=true;map.minFilter=T.LinearMipmapLinearFilter;map.magFilter=T.LinearFilter;map.needsUpdate=true;
  return new T.MeshStandardMaterial({name:'illustrative paper chart',map,roughness:.96});
}

function labelMaterial(){
  let map:T.Texture;
  if(typeof document!=='undefined'){
    const canvas=document.createElement('canvas');canvas.width=512;canvas.height=128;const c=canvas.getContext('2d')!;
    c.fillStyle='#aaa492';c.fillRect(0,0,512,128);c.strokeStyle='#4b4b40';c.lineWidth=4;c.strokeRect(8,8,496,112);
    c.fillStyle='#373b33';c.font='bold 35px monospace';c.textAlign='center';c.fillText('WATER LEVEL',256,54);c.font='22px monospace';c.fillText('EVENT RECORDER',256,91);
    map=new T.CanvasTexture(canvas);
  }else{map=new T.DataTexture(new Uint8Array([171,167,145,255]),1,1);map.needsUpdate=true;}
  map.colorSpace=T.SRGBColorSpace;return new T.MeshStandardMaterial({name:'original event-recorder plate',map,roughness:.72,metalness:.25});
}

type Bucket=Map<T.Material,T.BufferGeometry[]>;
function add(bucket:Bucket,g:T.BufferGeometry,m:T.Material,p=[0,0,0],r=[0,0,0]){
  const geometry=g.index?g.toNonIndexed():g;if(geometry!==g)g.dispose();
  geometry.applyMatrix4(new T.Matrix4().compose(new T.Vector3(...p),new T.Quaternion().setFromEuler(new T.Euler(...r)),new T.Vector3(1,1,1)));
  const pieces=bucket.get(m)??[];pieces.push(geometry);bucket.set(m,pieces);
}
function finish(root:T.Group,bucket:Bucket){for(const [m,parts] of bucket){const mesh=new T.Mesh(mergeGeometries(parts)!,m);mesh.name=m.name;mesh.castShadow=mesh.receiveShadow=true;root.add(mesh);parts.forEach(g=>g.dispose());}}
function tube(bucket:Bucket,from:number[],to:number[],radius:number,m:T.Material){
  const a=new T.Vector3(...from),b=new T.Vector3(...to),delta=b.clone().sub(a),g=new T.CylinderGeometry(radius,radius,delta.length(),12);
  g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),delta.clone().normalize()));add(bucket,g,m,a.add(b).multiplyScalar(.5).toArray());
}

/** Origin at case base. Face +Z. Tree centre is (0, *, -.48), nominal radius .35 m.
 * Set recorder_door.rotation.y in [-1.8,0]. Drum animation is rotation.x.
 * Attach the bank/orifice line at recorder_orifice_outlet; keep it separate from score evidence.
 */
export function createPressureChartRecorder():T.Group{
  const root=new T.Group();root.name='Historic event chart station';root.userData.inspectionHidden=true;
  root.userData.provenance='Original illustrative pressure recorder, not a verified Stevens model';
  root.userData.chartIsIllustrative=true;
  const enamel=surface('worn blue-grey enamel','#718281',.4,.78),inside=surface('cream instrument enamel','#beb6a0',.2,.76);
  const brass=surface('aged brass fittings','#a18a54',.74,.47),steel=surface('brushed steel','#9daba7',.82,.46),black=surface('rubber seals and hose','#252b28',0,.94);
  const webbing=surface('faded canvas webbing','#70684b'),paper=chartMaterial();
  const staticParts:Bucket=new Map();
  // Folded metal case: back, side walls, base, rain overhang and the internal shelf.
  add(staticParts,new T.BoxGeometry(.62,.45,.018),enamel,[0,.225,-.14]);
  for(const x of [-.305,.305])add(staticParts,new T.BoxGeometry(.018,.45,.30),enamel,[x,.225,0]);
  add(staticParts,new T.BoxGeometry(.65,.024,.34),enamel,[0,.451,.01],[0,0,.007]);
  add(staticParts,new T.BoxGeometry(.62,.022,.30),enamel,[0,.005,0]);
  add(staticParts,new T.BoxGeometry(.575,.008,.262),inside,[0,.075,.008]);
  add(staticParts,new T.BoxGeometry(.565,.355,.007),inside,[0,.255,-.126]);
  for(const x of [-.292,.292])add(staticParts,new T.BoxGeometry(.009,.414,.009),black,[x,.224,.154]);
  for(const y of [.024,.426])add(staticParts,new T.BoxGeometry(.588,.009,.009),black,[0,y,.154]);
  // Reinforcement rails, mounting straps and buckles wrap behind the cabinet.
  for(const x of [-.20,.20])add(staticParts,new T.BoxGeometry(.035,.55,.03),steel,[x,.21,-.17]);
  for(const y of [.095,.37]){
    const band=new T.Mesh(new T.CylinderGeometry(.357,.357,.045,96,1,true),webbing);webbing.side=T.DoubleSide;
    band.name=y<.2?'recorder_tree_strap_lower':'recorder_tree_strap_upper';band.position.set(0,y,-.48);
    band.castShadow=band.receiveShadow=true;root.add(band);
    add(staticParts,new T.BoxGeometry(.105,.055,.009),steel,[.232,y,-.21],[0,-.55,0]);
    add(staticParts,new T.BoxGeometry(.079,.033,.011),webbing,[.232,y,-.201],[0,-.55,0]);
  }
  // Drum lies across the cabinet. Separate pivot lets the clock advance it slowly.
  const drum=new T.Group();drum.name='recorder_chart_drum';drum.position.set(.025,.235,.005);
  const drumParts:Bucket=new Map();
  add(drumParts,new T.CylinderGeometry(.104,.104,.35,80,1,true),paper,[0,0,0],[0,0,Math.PI/2]);
  for(const x of [-.179,.179])add(drumParts,new T.CylinderGeometry(.108,.108,.009,64),brass,[x,0,0],[0,0,Math.PI/2]);
  tube(drumParts,[-.216,0,0],[.22,0,0],.007,steel);finish(drum,drumParts);root.add(drum);
  for(const x of [-.18,.235]){
    add(staticParts,new T.BoxGeometry(.018,.163,.027),brass,[x,.155,.005]);
    add(staticParts,new T.CylinderGeometry(.024,.024,.023,20),steel,[x,.235,.005],[0,0,Math.PI/2]);
  }
  // Clock case, winding handle, exposed gearing and pen linkage.
  add(staticParts,new T.CylinderGeometry(.058,.058,.026,40),brass,[-.238,.238,.005],[0,0,Math.PI/2]);
  for(let i=0;i<28;i++){
    const a=i/28*Math.PI*2;add(staticParts,new T.BoxGeometry(.025,.006,.009),brass,[-.219,.238+Math.cos(a)*.061,.005+Math.sin(a)*.061],[a,0,0]);
  }
  tube(staticParts,[-.27,.238,.005],[-.292,.238,.005],.005,steel);
  add(staticParts,new T.BoxGeometry(.005,.036,.008),brass,[-.296,.238,.005]);
  tube(staticParts,[-.235,.095,.128],[-.10,.156,.126],.004,brass);
  tube(staticParts,[-.10,.156,.126],[.12,.254,.106],.0028,steel);
  add(staticParts,new T.ConeGeometry(.003,.012,10),black,[.12,.251,.104],[Math.PI/2,0,0]);
  add(staticParts,new T.CylinderGeometry(.011,.011,.008,16),brass,[-.235,.095,.128],[Math.PI/2,0,0]);
  // Distinct pressure mechanism below the recorder, not an orifice line attached to a float shaft.
  add(staticParts,new T.BoxGeometry(.19,.145,.17),enamel,[-.125,-.09,-.025]);
  for(let i=0;i<9;i++)add(staticParts,new T.TorusGeometry(.034,.0038,8,24),brass,[-.125,-.095+i*.008,.063],[Math.PI/2,0,0]);
  tube(staticParts,[-.125,-.022,.063],[-.235,.095,.128],.004,steel);
  tube(staticParts,[-.125,-.115,.063],[.14,-.115,.063],.0048,brass);
  // Small compressed-gas bottle, retaining bands, regulator and gauge.
  add(staticParts,new T.CylinderGeometry(.057,.057,.42,40),enamel,[.40,-.065,-.025]);
  for(const y of [-.275,.145])add(staticParts,new T.SphereGeometry(.057,32,16),enamel,[.40,y,-.025]);
  for(const y of [-.19,.04]){
    add(staticParts,new T.TorusGeometry(.059,.007,8,32),steel,[.40,y,-.025],[Math.PI/2,0,0]);
    add(staticParts,new T.BoxGeometry(.12,.028,.035),steel,[.33,y,-.055]);
  }
  add(staticParts,new T.CylinderGeometry(.014,.014,.055,14),brass,[.40,.207,-.025]);
  add(staticParts,new T.BoxGeometry(.052,.014,.012),black,[.40,.231,-.025]);
  add(staticParts,new T.SphereGeometry(.024,20,12),brass,[.40,.184,.012]);
  add(staticParts,new T.CylinderGeometry(.033,.033,.02,36),steel,[.40,.184,.046],[Math.PI/2,0,0]);
  add(staticParts,new T.CylinderGeometry(.028,.028,.002,36),inside,[.40,.184,.057],[Math.PI/2,0,0]);
  tube(staticParts,[.40,.184,.060],[.417,.200,.060],.0014,black);
  tube(staticParts,[.38,.175,.005],[.14,-.115,.063],.0045,black);
  tube(staticParts,[.14,-.115,.063],[.14,-.175,.063],.006,brass);
  const outlet=new T.Object3D();outlet.name='recorder_orifice_outlet';outlet.position.set(.14,-.184,.063);root.add(outlet);
  finish(root,staticParts);
  // Front door, proper perimeter frame and cloudy inspection window.
  const door=new T.Group();door.name='recorder_door';door.position.set(-.314,.0,.163);door.rotation.y=-1.25;
  const doorParts:Bucket=new Map();
  for(const x of [.025,.599])add(doorParts,new T.BoxGeometry(.047,.448,.015),enamel,[x,.225,0]);
  add(doorParts,new T.BoxGeometry(.578,.045,.015),enamel,[.312,.426,0]);
  add(doorParts,new T.BoxGeometry(.578,.10,.015),enamel,[.312,.052,0]);
  for(const y of [.088,.354])add(doorParts,new T.CylinderGeometry(.009,.009,.073,12),steel,[0,y,.001]);
  add(doorParts,new T.BoxGeometry(.031,.09,.028),steel,[.583,.205,.017]);
  add(doorParts,new T.BoxGeometry(.016,.058,.032),black,[.583,.205,.028]);
  finish(door,doorParts);
  const glass=new T.Mesh(new T.PlaneGeometry(.542,.30),new T.MeshStandardMaterial({name:'dusty inspection glass',color:'#b6c3b8',transparent:true,opacity:.15,roughness:.3,metalness:.04,side:T.DoubleSide,depthWrite:false}));glass.position.set(.312,.252,.001);door.add(glass);
  const plate=new T.Mesh(new T.PlaneGeometry(.27,.065),labelMaterial());plate.position.set(.302,.055,.009);door.add(plate);root.add(door);
  return root;
}

/** Fit each webbing vertex to the supplied trunk after world placement and scaling.
 * Rays use the tree's actual centre; they never move the cabinet, rails or buckles.
 */
export function fitRecorderStraps(root:T.Group,tree:T.Object3D){
  root.updateWorldMatrix(true,true);tree.updateWorldMatrix(true,true);
  const centre=tree.getWorldPosition(new T.Vector3()),ray=new T.Raycaster(),rotation=root.getWorldQuaternion(new T.Quaternion());
  let fittedVertices=0,missedVertices=0;
  for(const name of ['recorder_tree_strap_lower','recorder_tree_strap_upper']){
    const strap=root.getObjectByName(name) as T.Mesh|undefined;if(!strap)continue;
    const geometry=strap.geometry,p=geometry.attributes.position;
    const original=(strap.userData.originalVertices??=Array.from(p.array)) as number[];
    const inverse=strap.matrixWorld.clone().invert();
    for(let i=0;i<p.count;i++){
      const local=new T.Vector3(original[i*3],original[i*3+1],original[i*3+2]);
      const height=local.clone().applyMatrix4(strap.matrixWorld).y;
      const radial=new T.Vector3(local.x,0,local.z).normalize().applyQuaternion(rotation);radial.y=0;radial.normalize();
      const origin=new T.Vector3(centre.x,height,centre.z).addScaledVector(radial,2);
      ray.set(origin,radial.clone().negate());ray.far=2.5;
      const hit=ray.intersectObject(tree,true)[0];
      if(!hit){missedVertices++;continue;}
      const vertex=hit.point.clone().addScaledVector(radial,.003).applyMatrix4(inverse);
      p.setXYZ(i,vertex.x,vertex.y,vertex.z);fittedVertices++;
    }
    p.needsUpdate=true;geometry.computeVertexNormals();geometry.computeBoundingBox();geometry.computeBoundingSphere();
  }
  root.userData.strapFit={fittedVertices,missedVertices};return{fittedVertices,missedVertices};
}

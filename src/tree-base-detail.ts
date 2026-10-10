import * as T from 'three';
import { terrainHeight, trackDistance, centre, halfWidth, SITE } from './site';
import { compactTreeColourAttribute } from './compact-tree-colours';

export const TREE_BASE_DETAIL_BUDGET={strips:256,segments:8,triangles:4096} as const;
type Tree={x:number;z:number;radius:number};
type Ground=(x:number,z:number)=>number;
type Clear=(x:number,z:number)=>boolean;

/** Colour only: preserve the accepted collar, UVs, normals and collision shape. */
export function soilStainedTreeGeometry(source:T.BufferGeometry,toRoot:T.Matrix4,compactColours=true){
  const geometry=source.clone(),position=geometry.attributes.position,old=geometry.attributes.color;
  const colours=new Float32Array(position.count*3),point=new T.Vector3();
  for(let i=0;i<position.count;i++){
    point.fromBufferAttribute(position,i).applyMatrix4(toRoot);
    const edge=.40+.10*Math.sin(point.x*11+point.z*7)+.06*Math.sin(point.z*17-point.x*5);
    const fade=Math.max(0,Math.min(1,(edge-point.y)/.54));
    const strength=fade*fade*(3-2*fade);
    colours[i*3]=(old?.getX(i)??1)*(1-strength*.18);
    colours[i*3+1]=(old?.getY(i)??1)*(1-strength*.20);
    colours[i*3+2]=(old?.getZ(i)??1)*(1-strength*.23);
  }
  const attribute=new T.BufferAttribute(colours,3);
  // The opt-out permits a paired render review with identical stained colours.
  geometry.setAttribute('color',compactColours?compactTreeColourAttribute(attribute):attribute);return geometry;
}

function random(seed:number){return()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}

/** Sparse one-sided drifts. Every strip vertex sits on the actual local ground. */
export function treeBarkStripGeometry(trees:readonly Tree[],ground:Ground,clear:Clear){
  const rand=random(83154),positions:number[]=[],uvs:number[]=[],colours:number[]=[],indices:number[]=[];
  let accepted=0;
  for(const tree of trees){
    if(accepted>=TREE_BASE_DETAIL_BUDGET.strips)break;
    if(rand()>.36)continue;
    const scale=tree.radius/1.7,driftAngle=rand()*Math.PI*2,count=1+Math.floor(rand()*3);
    for(let strip=0;strip<count&&accepted<TREE_BASE_DETAIL_BUDGET.strips;strip++){
      const angle=driftAngle+(rand()-.5)*.6,distance=(.44+rand()*.52)*scale;
      const x=tree.x+Math.cos(angle)*distance,z=tree.z+Math.sin(angle)*distance;
      const length=(.20+rand()*.33)*scale,width=(.028+rand()*.035)*scale,yaw=rand()*Math.PI*2;
      const cos=Math.cos(yaw),sin=Math.sin(yaw),vertices:number[]=[],texels:number[]=[],tone=.78+rand()*.18;
      const uOffset=rand()*.7,vOffset=rand()*.7;
      let valid=true;
      for(let i=0;i<=TREE_BASE_DETAIL_BUDGET.segments;i++){
        const t=i/TREE_BASE_DETAIL_BUDGET.segments,along=(t-.5)*length;
        const taper=.32+.68*Math.pow(Math.sin(Math.PI*t),.5);
        for(const side of [-1,1]){
          const across=side*width*.5*taper+Math.sin(t*Math.PI*2)*width*.12;
          const px=x+cos*along-sin*across,pz=z+sin*along+cos*across;
          if(!clear(px,pz)){valid=false;break;}
          // A low rolled edge, not a free-floating cylinder or root finger.
          const curl=.003+width*(.04+.14*Math.sin(t*Math.PI)**2)+(side===1?width*.10:0);
          vertices.push(px,ground(px,pz)+curl,pz);texels.push(uOffset+(side+1)*width/.8,vOffset+t*length/1.25);
        }
        if(!valid)break;
      }
      if(!valid)continue;
      const base=positions.length/3;positions.push(...vertices);uvs.push(...texels);
      for(let i=0;i<vertices.length/3;i++)colours.push(tone,tone*.94,tone*.84);
      for(let i=0;i<TREE_BASE_DETAIL_BUDGET.segments;i++){
        const a=base+i*2;indices.push(a,a+1,a+2,a+1,a+3,a+2);
      }
      accepted++;
    }
  }
  const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uvs,2));geometry.setAttribute('color',new T.Float32BufferAttribute(colours,3));
  geometry.setIndex(indices);geometry.computeVertexNormals();geometry.computeBoundingSphere();
  geometry.userData.stripCount=accepted;return geometry;
}

export function addTreeBaseDetail(scene:T.Scene,trees:readonly Tree[],source:T.MeshStandardMaterial){
  const clear=(x:number,z:number)=>terrainHeight(x,z)>.5&&trackDistance(x,z)>1.65
    &&Math.abs(x-centre(z))-halfWidth(z)>1
    &&!Object.values(SITE).some(p=>Math.hypot(x-p.x,z-p.z)<p.radius+1.3);
  const geometry=treeBarkStripGeometry(trees,terrainHeight,clear);
  if(!geometry.userData.stripCount){geometry.dispose();return;}
  // Existing original bark texture objects are shared, never loaded or cloned per tree.
  const material=source.clone();material.vertexColors=true;material.side=T.DoubleSide;material.roughness=1;
  material.transparent=false;material.opacity=1;material.userData={};
  const mesh=new T.Mesh(geometry,material);mesh.name='Sparse shed gum bark at tree bases';
  mesh.receiveShadow=true;mesh.castShadow=false;mesh.userData.inspectionHidden=true;
  mesh.userData.stripCount=geometry.userData.stripCount;scene.add(mesh);return mesh;
}

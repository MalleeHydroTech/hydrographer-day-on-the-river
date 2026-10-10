import * as T from 'three';

type SurfaceMaps = { normalMap:T.DataTexture; roughnessMap:T.DataTexture };
const maps = new Map<string,SurfaceMaps>();
const clamp=(n:number)=>Math.max(0,Math.min(1,n));
const smooth=(n:number)=>n*n*(3-2*n);

/** Periodic mineral noise: deterministic, seamless and independent of loading order. */
function noise(u:number,v:number,cells:number,seed:number){
  const x=u*cells,y=v*cells,ix=Math.floor(x),iy=Math.floor(y),a=smooth(x-ix),b=smooth(y-iy);
  const sample=(px:number,py:number)=>{
    let h=Math.imul((px%cells+cells)%cells+seed,374761393)^Math.imul((py%cells+cells)%cells,668265263);
    h=Math.imul(h^(h>>>13),1274126177);return ((h^(h>>>16))>>>0)/4294967295;
  };
  const top=sample(ix,iy)*(1-a)+sample(ix+1,iy)*a,bottom=sample(ix,iy+1)*(1-a)+sample(ix+1,iy+1)*a;
  return top*(1-b)+bottom*b;
}

/** One shared map pair per material family. No animation or shader modifications. */
export function naturalRelief(kind:'stone'|'bark'):SurfaceMaps{
  const existing=maps.get(kind);if(existing)return existing;
  const size=512,height=new Float32Array(size*size),rough=new Uint8Array(size*size*4);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const u=x/size,v=y/size,macro=noise(u,v,8,981),grain=noise(u,v,128,983);
    let relief:number,roughness:number;
    if(kind==='stone'){
      const mineral=noise(u,v,32,985);
      const fracture=Math.pow(Math.max(0,Math.cos(u*Math.PI*20+Math.sin(v*Math.PI*4)*.8)),22);
      const pore=Math.pow(Math.max(0,(.4-grain)/.4),3);
      relief=.44+macro*.13+mineral*.10+grain*.026-fracture*.08-pore*.045;
      roughness=.78+macro*.10+mineral*.07+fracture*.04;
    }else{
      const fibre=Math.sin(u*Math.PI*108+Math.sin(v*Math.PI*4)*.7);
      const groove=Math.pow(Math.max(0,Math.cos(u*Math.PI*42+Math.sin(v*Math.PI*4)*.7)),9);
      relief=.5-groove*.13+fibre*.014+macro*.035+grain*.008;
      roughness=.79+groove*.15+grain*.05;
    }
    const i=y*size+x;height[i]=relief;
    rough[i*4]=rough[i*4+1]=rough[i*4+2]=Math.round(clamp(roughness)*255);rough[i*4+3]=255;
  }
  const normal=new Uint8Array(size*size*4);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    // UV Y grows upwards; central differences wrap across tile boundaries.
    const left=height[y*size+(x+size-1)%size],right=height[y*size+(x+1)%size];
    const below=height[((y+size-1)%size)*size+x],above=height[((y+1)%size)*size+x];
    const dx=(left-right)*12,dy=(below-above)*12,length=Math.hypot(dx,dy,1),i=(y*size+x)*4;
    normal[i]=Math.round((dx/length*.5+.5)*255);normal[i+1]=Math.round((dy/length*.5+.5)*255);
    normal[i+2]=Math.round((1/length*.5+.5)*255);normal[i+3]=255;
  }
  const texture=(pixels:Uint8Array)=>{
    const t=new T.DataTexture(pixels,size,size,T.RGBAFormat,T.UnsignedByteType);
    t.wrapS=t.wrapT=T.RepeatWrapping;t.minFilter=T.LinearMipmapLinearFilter;t.magFilter=T.LinearFilter;
    t.generateMipmaps=true;t.anisotropy=4;t.colorSpace=T.NoColorSpace;t.needsUpdate=true;return t;
  };
  const result={normalMap:texture(normal),roughnessMap:texture(rough)};
  const repeats=kind==='stone'?.5:1;
  result.normalMap.repeat.set(repeats,repeats);result.roughnessMap.repeat.copy(result.normalMap.repeat);
  maps.set(kind,result);return result;
}

/** A curled lanceolate gum leaf, rather than a rectangular confetti card. */
export function gumLitterGeometry(){
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute([
    0,.012,-.5,-.085,0,-.23,-.11,-.009,.10,-.055,.012,.35,
    0,.032,.5,.09,.005,.15,.065,0,-.18,0,.024,0,
  ],3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute([
    .5,0,0,.27,0,.60,.18,.85,.5,1,1,.65,1,.32,.5,.5,
  ],2));
  geometry.setIndex([0,1,7,1,2,7,2,3,7,3,4,7,4,5,7,5,6,7,6,0,7]);geometry.computeVertexNormals();return geometry;
}

let leafTexture:T.DataTexture|undefined;
export function gumLitterMaterial(){
  if(!leafTexture){
    const width=64,height=256,pixels=new Uint8Array(width*height*4);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const u=x/width,v=y/height,vein=Math.exp(-Math.abs(u-.5)*90);
      const sideVein=Math.pow(Math.max(0,Math.cos((v-Math.abs(u-.5)*.22)*Math.PI*38)),18)*.12;
      const speckle=noise(u,v,32,1051),edge=Math.abs(u-.5)*.2;
      const tone=.86+vein*.12+sideVein-speckle*.12-edge,i=(y*width+x)*4;
      pixels[i]=tone*255;pixels[i+1]=tone*250;pixels[i+2]=tone*234;pixels[i+3]=255;
    }
    leafTexture=new T.DataTexture(pixels,width,height);leafTexture.colorSpace=T.SRGBColorSpace;
    leafTexture.minFilter=T.LinearMipmapLinearFilter;leafTexture.magFilter=T.LinearFilter;
    leafTexture.generateMipmaps=true;leafTexture.anisotropy=4;leafTexture.needsUpdate=true;
  }
  return new T.MeshStandardMaterial({map:leafTexture,color:'#baab8a',roughness:.98,side:T.DoubleSide});
}

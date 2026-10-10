import {Color} from 'three';

const luminance=(c:Color)=>.2126*c.r+.7152*c.g+.0722*c.b;
/** Pure authored sky radiance. The directional version retains channel means. */
export function createRiverSky(directional:boolean){
  const width=256,height=128,data=new Float32Array(width*height*4);
  const zenith=new Color('#9abdd6'),horizon=new Color('#e1dac3'),earth=new Color('#70634e'),colour=new Color();
  const sum=[0,0,0],changed=[0,0,0];let weights=0;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const altitude=Math.cos(y/(height-1)*Math.PI);
    colour.copy(altitude>=0?horizon:earth);
    if(altitude>=0)colour.lerp(zenith,Math.pow(altitude,.55));
    else colour.multiplyScalar(.58+.22*(1+altitude));
    const i=(y*width+x)*4;data[i]=colour.r;data[i+1]=colour.g;data[i+2]=colour.b;data[i+3]=1;
    const theta=(y+.5)/height*Math.PI,phi=(x+.5)/width*Math.PI*2-Math.PI;
    const weight=Math.sin(theta),dx=Math.cos(phi)*weight,dz=Math.sin(phi)*weight;
    const factor=directional?1+.70*(dx*(-17)+dz*13)/Math.hypot(17,13):1;
    weights+=weight;
    for(let c=0;c<3;c++){sum[c]+=data[i+c]*weight;data[i+c]*=factor;changed[c]+=data[i+c]*weight;}
  }
  if(directional)for(let i=0;i<data.length;i+=4)for(let c=0;c<3;c++)data[i+c]*=sum[c]/changed[c];
  const environmentMean=(.2126*sum[0]+.7152*sum[1]+.0722*sum[2])/weights;
  const hemisphereMean=(luminance(new Color('#d3e3ed'))+luminance(new Color('#79664d')))/2;
  const environmentIntensity=directional?.64:.38;
  const hemisphereIntensity=1.45-(environmentIntensity-.38)*Math.PI*environmentMean/hemisphereMean;
  return {data,width,height,environmentIntensity,hemisphereIntensity,
    diffuseSphereMean:hemisphereMean*hemisphereIntensity+Math.PI*environmentMean*environmentIntensity};
}

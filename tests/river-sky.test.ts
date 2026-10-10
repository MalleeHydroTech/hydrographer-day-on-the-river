import {describe,it,expect} from 'vitest';
import {createRiverSky} from '../src/river-sky';

describe('directional river sky radiance',()=>{
  it('is finite, positive, azimuthally varied and retains each spherical colour mean',()=>{
    const baseline=createRiverSky(false),candidate=createRiverSky(true);
    const means=(sky:typeof baseline)=>{
      const sum=[0,0,0];let weights=0,valid=true;
      for(let y=0;y<sky.height;y++)for(let x=0;x<sky.width;x++){
        const w=Math.sin((y+.5)/sky.height*Math.PI),i=(y*sky.width+x)*4;weights+=w;
        for(let c=0;c<3;c++){valid=valid&&Number.isFinite(sky.data[i+c])&&sky.data[i+c]>0;sum[c]+=sky.data[i+c]*w;}
      }
      expect(valid).toBe(true);return sum.map(c=>c/weights);
    };
    const a=means(baseline),b=means(candidate);a.forEach((v,i)=>expect(b[i]).toBeCloseTo(v,7));
    const i=(40*candidate.width)*4,j=i+128*4;
    expect(baseline.data[i]).toBe(baseline.data[j]);expect(Math.abs(candidate.data[i]-candidate.data[j])).toBeGreaterThan(.1);
    expect(candidate.diffuseSphereMean).toBeCloseTo(baseline.diffuseSphereMean,12);
    expect(candidate.data.length).toBe(baseline.data.length);
  });
});

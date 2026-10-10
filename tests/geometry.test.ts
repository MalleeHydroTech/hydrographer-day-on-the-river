import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {inflateSync} from 'node:zlib';
import { SITE, START, SURVEY_MARKS, terrainHeight, centre, westBank, walkable, findPath, sightRadius, visibilityAt } from '../src/site';
import {PLATE, GAUGE_CONTACT, rowForReading, worldHeightForRow, indicatedMm} from '../src/gauge';

// Read the actual supplied RGB PNG, independently of Three's geometry/UV mapping.
// This catches a return to the middle of a black band or an uncalibrated replacement.
function platePhotograph(){
  const file=readFileSync(new URL('../public/textures/staff-gauge.png',import.meta.url));
  const width=file.readUInt32BE(16),height=file.readUInt32BE(20),channels=3;
  if(file[24]!==8||file[25]!==2||file[28]!==0)throw new Error('Calibration test expects the supplied non-interlaced RGB photograph.');
  const chunks:Buffer[]=[];
  for(let p=8;p<file.length;){const size=file.readUInt32BE(p);if(file.toString('ascii',p+4,p+8)==='IDAT')chunks.push(file.subarray(p+8,p+8+size));p+=size+12;}
  const raw=inflateSync(Buffer.concat(chunks)),stride=width*channels,pixels=Buffer.alloc(stride*height);
  const paeth=(a:number,b:number,c:number)=>{const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);return pa<=pb&&pa<=pc?a:pb<=pc?b:c;};
  for(let y=0;y<height;y++){
    const filter=raw[y*(stride+1)];
    for(let x=0;x<stride;x++){
      const i=y*stride+x,a=x>=channels?pixels[i-channels]:0,b=y?pixels[i-stride]:0,c=y&&x>=channels?pixels[i-stride-channels]:0;
      const predictor=filter===0?0:filter===1?a:filter===2?b:filter===3?Math.floor((a+b)/2):filter===4?paeth(a,b,c):NaN;
      if(!Number.isFinite(predictor))throw new Error('Unsupported PNG scanline filter.');
      pixels[i]=(raw[y*(stride+1)+1+x]+predictor)&255;
    }
  }
  const brightness=(row:number)=>{let sum=0;for(let x=240;x<335;x++){const p=(row*width+x)*3;sum+=pixels[p]+pixels[p+1]+pixels[p+2];}return sum/(95*3);};
  const topEdge=(searchCentre:number)=>{
    let best=searchCentre,drop=-Infinity;
    for(let row=searchCentre-45;row<=searchCentre;row++){const difference=brightness(row-1)-brightness(row);if(difference>drop){drop=difference;best=row;}}
    return best;
  };
  return {width,height,topEdge};
}

describe('physical gauge calibration',()=>{
  it('pins the labelled top-edge datum and preserves the installed eight-millimetre offset',()=>{
    expect(rowForReading(500)).toBe(PLATE.labelledDatumTopRow);
    expect(worldHeightForRow(PLATE.labelledDatumTopRow,0)).toBeCloseTo(.492,9);
    expect(worldHeightForRow(PLATE.labelledDatumTopRow,8)).toBeCloseTo(.500,9);
    expect(rowForReading(464)).toBeLessThan(2160);
  });
  it('fits the real photograph leading edges, rather than testing only its own arithmetic',()=>{
    const photo=platePhotograph();
    expect([photo.width,photo.height]).toEqual([520,4000]);
    const readings=[100,200,300,400,500,600,700,800,900];
    const measured=readings.map(mm=>photo.topEdge(Math.round(2030+(500-mm)*4.01)));
    expect(measured).toEqual([3609,3212,2813,2414,2011,1609,1207,805,406]);
    const meanRow=measured.reduce((sum,row)=>sum+row,0)/measured.length;
    const fittedPitch=-readings.reduce((sum,mm,i)=>sum+(mm-500)*(measured[i]-meanRow),0)/readings.reduce((sum,mm)=>sum+(mm-500)**2,0);
    expect(PLATE.pixelsPerMm).toBeCloseTo(fittedPitch,5);
    for(const index of [3,4])expect(Math.abs(worldHeightForRow(measured[index],8)*1000-readings[index])).toBeLessThan(.5);
    // Residual photographic distortion exists at the far end; do not claim a
    // fabricated exact 1000 mm for the outer crop or warp individual sections.
    expect(Math.max(...measured.map((row,i)=>Math.abs(worldHeightForRow(row,8)*1000-readings[i])))).toBeLessThan(1.7);
  });
  it.each([[456,0,464],[456,8,456],[456,-8,472],[406,8,406]])('water %i and plate adjustment %i produce reading %i',(water,a,reading)=>{
    expect(indicatedMm(water,a)).toBe(reading);
    expect(worldHeightForRow(rowForReading(reading),a)).toBeCloseTo(water/1000,9);
  });
  it.each([[464,2156.3],[456,2188.366666666667],[406,2388.7833333333333]])('places reading %i on the checked photograph row',(reading,row)=>{
    expect(rowForReading(reading)).toBeCloseTo(row,6);
  });
  it('maps the actual 4000-row image without shrinking the metre scale',()=>{
    expect(worldHeightForRow(0,0)-worldHeightForRow(4000,0)).toBeCloseTo(4000/(PLATE.pixelsPerMm*1000),9);
    expect(worldHeightForRow(PLATE.labelledDatumTopRow,8)-worldHeightForRow(PLATE.labelledDatumTopRow,0)).toBeCloseTo(.008,9);
  });
  it('keeps the wet-enamel contact transition below one millimetre of the scale',()=>{
    expect(GAUGE_CONTACT.halfWidthM*2*1000).toBeLessThan(1);
  });
});
describe('site geometry and access',()=>{
  it('beds the survey hardware on the actual half-metre terrain triangles',()=>{
    // ground() uses 0.5 m grid cells and the diagonal from NW to SE.
    // Interpolate their vertices instead of checking only the exact function point.
    const meshHeight=(x:number,z:number)=>{
      const x0=Math.floor(x/.5)*.5,z0=Math.floor(z/.5)*.5,u=(x-x0)/.5,v=(z-z0)/.5;
      const a=terrainHeight(x0,z0),b=terrainHeight(x0,z0+.5),c=terrainHeight(x0+.5,z0+.5),d=terrainHeight(x0+.5,z0);
      return u+v<=1?a*(1-u-v)+b*v+d*u:b*(1-u)+c*(u+v-1)+d*(1-v);
    };
    const bm=SITE.benchmark;
    for(let i=0;i<12;i++){
      const angle=i/12*Math.PI*2;
      expect(Math.abs(meshHeight(bm.x+Math.cos(angle)*.12,bm.z+Math.sin(angle)*.12)-SURVEY_MARKS.benchmark.terrainElevation)).toBeLessThan(.003);
    }
    const tbm=SITE['benchmark-2'];
    expect(Math.abs(meshHeight(tbm.x,tbm.z)-2.49)).toBeLessThan(.003);
    expect(terrainHeight(tbm.x+.15,tbm.z)).toBeCloseTo(2.49,8);
    expect(SURVEY_MARKS.benchmark.contactElevation).toBe(1.382);
    expect(SURVEY_MARKS['benchmark-2'].contactElevation).toBe(2.5);
  });
  it('matches the stated section depths and surveyed mark heights',()=>{
    const shallowZ=SITE['shallow-section'].z,deepZ=SITE['deep-section'].z;
    expect(.456-terrainHeight(centre(shallowZ),shallowZ)).toBeCloseTo(.350,3);
    expect(.456-terrainHeight(centre(deepZ),deepZ)).toBeCloseTo(1.400,3);
    expect(terrainHeight(SITE.benchmark.x,SITE.benchmark.z)).toBeCloseTo(SURVEY_MARKS.benchmark.terrainElevation,6);
    expect(SURVEY_MARKS.benchmark.contactElevation).toBe(1.382);
    expect(terrainHeight(SITE['benchmark-2'].x,SITE['benchmark-2'].z)+.01).toBeCloseTo(2.5,6);
    expect(Math.hypot(SITE.benchmark.x-SITE.shelter.x,SITE.benchmark.z-SITE.shelter.z)).toBeCloseTo(14,6);
    expect(Math.hypot(SITE['benchmark-2'].x-SITE.shelter.x,SITE['benchmark-2'].z-SITE.shelter.z)).toBeCloseTo(12,6);
  });
  it('puts the plate in water with a reachable bank approach',()=>{
    expect(terrainHeight(westBank(SITE.gauge.z)+.22,SITE.gauge.z)).toBeLessThan(.406);
    expect(walkable(SITE.gauge.x,SITE.gauge.z,false)).toBe(true);
  });
  it('allows approach to the control before authorising the crossing',()=>{
    const route=findPath(START,SITE.control,false);
    expect(route.length).toBeGreaterThan(0);
    expect(route.every(p=>walkable(p.x,p.z,false))).toBe(true);
    expect(walkable(centre(12),12,false)).toBe(false);
    expect(walkable(centre(12),12,true)).toBe(true);
    expect(sightRadius(SITE.control.x,SITE.control.z)).toBeGreaterThan(15);
  });
  it('blocks water traversal outside the checked crossing',()=>{
    expect(walkable(centre(-8),-8,true)).toBe(false);
    expect(findPath(SITE.control,SITE.fishing,true).length).toBeGreaterThan(0);
  });
  it('reveals the opposite bank while forest obscures the same viewing distance',()=>{
    const from={x:-3,z:0};
    expect(visibilityAt(from,{x:11,z:0})).toBeGreaterThan(.8);
    expect(visibilityAt(from,{x:-17,z:0})).toBeLessThan(.3);
    expect(visibilityAt({x:-24,z:18},{x:-24,z:26})).toBe(0);
  });
});

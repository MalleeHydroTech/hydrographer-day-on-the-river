import {afterEach,describe,expect,it,vi} from 'vitest';
import {buildSurveyScopeSvg,createSurveyScope,parseSurveyStadiaObservations,surveyReadingToY,surveyStadiaReadings,yToSurveyReading,type SurveySight} from '../src/survey-scope';
import {staffApparentReadingMm} from '../src/staff-plumb';

describe('horizontal CC8 stadia optics',()=>{
  it('uses the actual horizontal distance with K=100 and zero additive constant',()=>{
    for(const distance of [3,20,60])for(const zoom of [1,1.5,3]){
      const central=2500,{upperMm,lowerMm}=surveyStadiaReadings(central,distance);
      expect((upperMm-lowerMm)/1000*100).toBeCloseTo(distance,10);
      const upperY=surveyReadingToY(upperMm,central,zoom,distance);
      const lowerY=surveyReadingToY(lowerMm,central,zoom,distance);
      expect(upperY).toBeCloseTo(360-180*zoom,10);
      expect(lowerY).toBeCloseTo(360+180*zoom,10);
      expect(yToSurveyReading(upperY,central,zoom,distance)).toBeCloseTo(upperMm,10);
      expect(yToSurveyReading(lowerY,central,zoom,distance)).toBeCloseTo(lowerMm,10);
      expect(buildSurveyScopeSvg(central,zoom,60,'distance',undefined,distance)).toContain(`M${360-105*zoom} ${360-180*zoom}H${360+105*zoom} M${360-105*zoom} ${360+180*zoom}H${360+105*zoom}`);
    }
  });
  it('changes the apparent staff width and graduation spacing with distance, preserving the centre',()=>{
    for(const distance of [3,20,60]){
      const svg=buildSurveyScopeSvg(2374,1,60,'distance',undefined,distance);
      expect(svg).toContain(`scale(${20/distance}) translate(-360 -360)`);
      expect(surveyReadingToY(2374,2374,1,distance)).toBe(360);
      expect(360-surveyReadingToY(2474,2374,1,distance)).toBeCloseTo(180*20/distance,10);
      expect(svg).not.toContain('2.374');
      expect(svg).not.toContain('distance="');
    }
  });
  it('keeps staff lean and shoe lift in the same calibrated geometry before distance scaling',()=>{
    const staff={fore:20,side:12,revision:0,checkedRevision:null},liftM=.001;
    const apparent=staffApparentReadingMm(2500,staff,liftM);
    for(const distance of [3,20,60]){
      expect(buildSurveyScopeSvg(2500,1,60,'pose',{staff,liftM},distance)).toContain('data-staff-pose="true" transform="matrix(');
      expect(yToSurveyReading(surveyReadingToY(apparent,2500,1,distance),2500,1,distance)).toBeCloseTo(apparent,10);
    }
  });
  it('rejects invalid sight distances without changing historical calibration',()=>{
    for(const distance of [0,2.99,60.01,NaN,Infinity]){
      expect(()=>surveyReadingToY(2001,2000,1,distance)).toThrow(RangeError);
      expect(()=>buildSurveyScopeSvg(2000,1,60,'bad',undefined,distance)).toThrow(RangeError);
    }
    expect(surveyReadingToY(2375,2374,2)).toBeCloseTo(356.4);
    expect(buildSurveyScopeSvg(2374,2,60)).toContain('M255 188H465 M255 532H465');
  });
  it('validates manual upper and lower entries without checking or supplying the answer',()=>{
    expect(parseSurveyStadiaObservations('2.600','2,400')).toEqual({upperMm:2600,lowerMm:2400});
    expect(parseSurveyStadiaObservations('4.999','0.001')).toEqual({upperMm:4999,lowerMm:1});
    for(const [upper,lower] of [['',''],['2.5',''],['x','2'],['2.4','2.6'],['2.5','2.5'],['2.5001','2.4'],['5.001','2.4']]){
      expect(parseSurveyStadiaObservations(upper,lower)).toBeNull();
    }
  });
});

class ElementStub extends EventTarget {
  innerHTML='';textContent='';className='';value='';hidden=false;removed=false;focused=false;
  children:ElementStub[]=[];nodes=new Map<string,ElementStub>();attributes=new Map<string,string>();
  querySelector(selector:string){return this.nodes.get(selector);}
  append(node:ElementStub){this.children.push(node);}
  remove(){this.removed=true;}
  setAttribute(name:string,value:string){this.attributes.set(name,value);}
  removeAttribute(name:string){this.attributes.delete(name);}
  focus(){this.focused=true;}
}
function scopeFixture(distanceM:number|undefined){
  const root=new ElementStub(),form=new ElementStub(),host=new ElementStub(),optics=new ElementStub();
  for(const selector of ['.survey-scope-focus','.survey-scope-zoom','[name="reading"]','.survey-scope-record [role="status"]','.survey-scope-target','.survey-scope-kind','form'])root.nodes.set(selector,new ElementStub());
  root.nodes.set('.survey-scope-optics',optics);
  for(const selector of ['[name="upper"]','[name="lower"]','[role="status"]'])form.nodes.set(selector,new ElementStub());
  const record=vi.fn(),recordDistance=vi.fn();
  vi.stubGlobal('document',{createElement:(tag:string)=>tag==='section'?root:form});
  const sight:SurveySight={readingMm:2500,targetLabel:'Benchmark',onRecord:record,onRecordDistance:recordDistance,distanceM};
  const handle=createSurveyScope(host as unknown as HTMLElement,sight);
  return {root,form,optics,record,recordDistance,handle,sight,upper:form.nodes.get('[name="upper"]')!,lower:form.nodes.get('[name="lower"]')!,feedback:form.nodes.get('[role="status"]')!};
}
afterEach(()=>vi.unstubAllGlobals());
describe('manual distance entry',()=>{
  it('starts blank at a view where both hairs are visible and records only typed observations',()=>{
    const f=scopeFixture(20);
    expect(f.upper.value).toBe('');expect(f.lower.value).toBe('');expect(f.form.hidden).toBe(false);
    expect(f.optics.innerHTML).toContain('M255 180H465 M255 540H465');
    expect(f.form.innerHTML).toContain('Upper hair (m)');expect(f.form.innerHTML).toContain('Lower hair (m)');
    f.form.dispatchEvent(new Event('submit',{cancelable:true}));expect(f.recordDistance).not.toHaveBeenCalled();
    expect(f.upper.focused).toBe(true);expect(f.feedback.textContent).toContain('upper reading');
    f.upper.value='2.599';f.lower.value='2.401';f.form.dispatchEvent(new Event('submit',{cancelable:true}));
    expect(f.recordDistance).toHaveBeenCalledWith(2599,2401);expect(f.record).not.toHaveBeenCalled();
    expect(f.upper.attributes.has('aria-invalid')).toBe(false);
  });
  it('clears sight-specific entries and removes callbacks when disposed',()=>{
    const f=scopeFixture(20);f.upper.value='2.600';f.lower.value='2.400';
    f.handle.setSight({...f.sight,distanceM:30});expect(f.upper.value).toBe('');expect(f.lower.value).toBe('');
    f.handle.dispose();f.upper.value='2.650';f.lower.value='2.350';f.form.dispatchEvent(new Event('submit',{cancelable:true}));
    expect(f.recordDistance).not.toHaveBeenCalled();expect(f.root.removed).toBe(true);
  });
  it('keeps the historical scope at 2x without new visible entry fields',()=>{
    const f=scopeFixture(undefined);
    expect(f.form.hidden).toBe(true);expect(f.optics.innerHTML).toContain('scale(2)');
    expect(f.optics.innerHTML).toContain('M255 188H465 M255 532H465');
    f.upper.value='2.600';f.lower.value='2.400';f.form.dispatchEvent(new Event('submit',{cancelable:true}));
    expect(f.recordDistance).not.toHaveBeenCalled();
  });
});

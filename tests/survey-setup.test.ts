import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {createSurveySetup} from '../src/survey-setup';
import {createSurveySetupView} from '../src/survey-setup-view';
import {initialSurveyLevelling,turnSurveyScrew} from '../src/survey-levelling';
vi.mock('../src/survey-setup-view',()=>({createSurveySetupView:vi.fn()}));
class ElementStub extends EventTarget{
  innerHTML='';textContent='';className='';value='';disabled=false;removed=false;
  nodes=new Map<string,ElementStub>();inputs:ElementStub[]=[];children:ElementStub[]=[];
  querySelector(selector:string){return this.nodes.get(selector);}
  querySelectorAll(){return this.inputs;}
  append(node:ElementStub){this.children.push(node);}
  remove(){this.removed=true;}
}
function fixture(){
  const root=new ElementStub(),host=new ElementStub(),status=new ElementStub(),check=new ElementStub();
  root.nodes.set('[role="status"]',status);root.nodes.set('[data-check-bubble]',check);
  root.nodes.set('.survey-setup-viewport',new ElementStub());
  for(let i=0;i<3;i++){
    root.inputs.push(new ElementStub());
    root.nodes.set(`[data-screw-less="${i}"]`,new ElementStub());root.nodes.set(`[data-screw-more="${i}"]`,new ElementStub());
  }
  vi.stubGlobal('document',{createElement:()=>root});
  const turn=vi.fn(),checked=vi.fn(),setup=initialSurveyLevelling(1);
  const handle=createSurveySetup(host as unknown as HTMLElement,{setup,onTurn:turn,onCheck:checked});
  return{root,host,status,check,turn,checked,setup,handle};
}
beforeEach(()=>{vi.clearAllMocks();vi.mocked(createSurveySetupView).mockImplementation(()=>({setSetup:vi.fn(),dispose:vi.fn()}));});
afterEach(()=>{vi.unstubAllGlobals();vi.clearAllMocks();});
describe('native levelling controls',()=>{
  it('uses labelled native ranges/buttons and records only explicit player actions',()=>{
    const f=fixture();expect(f.root.innerHTML).toContain('type="range"');expect(f.root.innerHTML).toContain('aria-label="Screw A"');
    expect(f.root.innerHTML).toContain('aria-label="Decrease screw C"');
    expect(f.root.inputs.map(input=>input.value)).toEqual(['0','0','0']);expect(f.status.textContent).toBe('Bubble off centre.');
    expect(f.turn).not.toHaveBeenCalled();expect(f.checked).not.toHaveBeenCalled();
    f.root.nodes.get('[data-screw-more="0"]')!.dispatchEvent(new Event('click'));
    expect(f.turn).toHaveBeenLastCalledWith(0,1);
    f.root.inputs[1].value='-4';f.root.inputs[1].dispatchEvent(new Event('input'));
    expect(f.turn).toHaveBeenLastCalledWith(1,-4);
    f.check.dispatchEvent(new Event('click'));expect(f.checked).toHaveBeenCalledOnce();
    expect(f.root.inputs[0].value).toBe('0');
  });
  it('updates the same controls and viewport, using absolute current steps and endpoint limits',()=>{
    const f=fixture(),view=vi.mocked(createSurveySetupView).mock.results[0].value;
    const input=f.root.inputs[0];f.handle.setSetup(turnSurveyScrew(f.setup,0,12));
    expect(f.root.inputs[0]).toBe(input);expect(input.value).toBe('12');
    expect(f.root.nodes.get('[data-screw-more="0"]')!.disabled).toBe(true);
    f.root.nodes.get('[data-screw-less="0"]')!.dispatchEvent(new Event('click'));
    expect(f.turn).toHaveBeenLastCalledWith(0,11);
    expect(createSurveySetupView).toHaveBeenCalledOnce();expect(view.setSetup).toHaveBeenCalledTimes(2);
    expect(view.dispose).not.toHaveBeenCalled();
  });
  it('removes native and viewer callbacks on disposal without changing the answer or settings',()=>{
    const f=fixture(),view=vi.mocked(createSurveySetupView).mock.results[0].value;
    const viewerTurn=vi.mocked(createSurveySetupView).mock.calls[0][1].onTurn;
    f.handle.dispose();f.handle.dispose();
    f.check.dispatchEvent(new Event('click'));f.root.inputs[0].dispatchEvent(new Event('input'));viewerTurn(0,3);
    expect(f.turn).not.toHaveBeenCalled();expect(f.checked).not.toHaveBeenCalled();
    expect(view.dispose).toHaveBeenCalledOnce();expect(f.root.removed).toBe(true);
    f.handle.setSetup(turnSurveyScrew(f.setup,0,4));expect(view.setSetup).toHaveBeenCalledTimes(1);
  });
});

import {describe,it,expect} from 'vitest';
import {SITE,START,isFieldSite,walkable,findPath,beyondWorkingSite,eastBank,visibilityAt,terrainHeight} from '../src/site';
import {applyVisitAction} from '../src/visit';
import {createInitialVisitState,currentWaterStageMm} from '../src/domain/state';
import {calculateScore} from '../src/domain/score';
import {fishingResult,recorderFinding} from '../src/discoveries';

describe('optional river discoveries',()=>{
  it('offers distinct chart notes without implying a scoring action',()=>{
    expect([0,1,2,3].map(recorderFinding)).toHaveLength(4);
    expect(new Set([0,1,2,3].map(recorderFinding)).size).toBe(4);
    expect(recorderFinding(99)).toBe(recorderFinding(3));
  });
  it('sets the diary nearer the river without putting the book or approach in water',()=>{
    const diary=SITE['field-diary'];
    expect(diary.z).toBe(34);expect(diary.x-eastBank(diary.z)).toBeCloseTo(2.7,9);
    expect(terrainHeight(diary.x,diary.z)).toBeGreaterThan(.526);
    expect(terrainHeight(diary.x+.55,diary.z)).toBeGreaterThan(.526);
    const path=findPath(START,diary,true);expect(path.length).toBeGreaterThan(0);
    expect(path.every(point=>walkable(point.x,point.z,true))).toBe(true);
  });
  it('places the meter and gum boot on reachable dry ground inside the working area',()=>{
    for(const id of ['lost-meter','flood-boot','field-diary','chart-recorder','old-cableway'] as const){
      const site=SITE[id];expect(isFieldSite(id)).toBe(false);
      const acrossRiver=id==='field-diary'||id==='chart-recorder'||id==='old-cableway';
      expect(walkable(site.x,site.z,acrossRiver)).toBe(true);
      expect(beyondWorkingSite(site.x,site.z)).toBe(false);
      const path=findPath(START,site,acrossRiver);expect(path.length).toBeGreaterThan(0);
      expect(path.every(point=>walkable(point.x,point.z,acrossRiver))).toBe(true);
    }
  });
  it('rejects discovery objects as professional observations and measurement sites',()=>{
    const state=createInitialVisitState();
    for(const id of ['lost-meter','flood-boot','field-diary','chart-recorder','old-cableway'] as const){
      const point=SITE[id];
      for(const type of ['inspect','survey','measure','adjust-up','photo'] as const){
        expect(()=>applyVisitAction(state,{type,site:id,x:point.x,z:point.z})).toThrow();
      }
    }
    expect(currentWaterStageMm(state)).toBe(456);
    expect(state.adjustmentMm).toBe(0);
  });
  it('keeps recreational casts out of professional marks and stage',()=>{
    let state=createInitialVisitState();const before=calculateScore(state).total;
    for(let cast=1;cast<=4;cast++)state=applyVisitAction(state,{type:'fish',site:'fishing',x:SITE.fishing.x,z:SITE.fishing.z});
    expect(state.fishingCasts).toBe(4);expect(state.fishingActive).toBe(false);
    expect(calculateScore(state).total).toBe(before);expect(currentWaterStageMm(state)).toBe(456);
    expect(createInitialVisitState().fishingCasts).toBe(0);
  });
  it('places the fishing nook opposite the staff gauge, upstream of the control',()=>{
    const nook=SITE.fishing;
    expect(nook.name).toBe('The Smoko Spot');
    expect(fishingResult(2)).toContain("Riddell's secret spot");
    expect(nook.z).toBeCloseTo(SITE.gauge.z);
    expect(nook.z).toBeLessThan(SITE.control.z);
    expect(nook.x).toBeGreaterThan(eastBank(nook.z));
    expect(walkable(nook.x,nook.z,true)).toBe(true);
    expect(terrainHeight(nook.x+.55,nook.z)).toBeGreaterThan(.526);
    expect(visibilityAt(SITE.gauge,nook)).toBeGreaterThan(0);
    const path=findPath(START,nook,true);expect(path.length).toBeGreaterThan(0);
    expect(path.every(point=>walkable(point.x,point.z,true))).toBe(true);
  });
});

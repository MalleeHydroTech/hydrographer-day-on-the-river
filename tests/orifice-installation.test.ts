import {describe,it,expect} from 'vitest';
import * as T from 'three';
import {ORIFICE_INSTALLATION as installation,buriedOrificeRoute,createOrificeInstallation,orificeSupports} from '../src/orifice-installation';
import {terrainHeight,SITE} from '../src/site';
import {LOGGER_FACE_FIXTURE} from '../src/visit';

describe('HS40 river line installation',()=>{
  it('retains the fixed orifice datum, submerged clear of the bed',()=>{
    const {chamber,pipeStart,pipeEnd}=installation;
    expect(installation.datum).toBe(LOGGER_FACE_FIXTURE.orificeDatumMm/1000);
    expect(chamber.y-.055).toBeCloseTo(installation.datum,8);
    expect(chamber.y+.055).toBeCloseTo(-.140,8);
    expect(chamber.y-.055-terrainHeight(chamber.x,chamber.z)).toBeGreaterThan(.15);
    const angle=Math.atan2(Math.abs(pipeStart.y-pipeEnd.y),Math.hypot(pipeStart.x-pipeEnd.x,pipeStart.z-pipeEnd.z))*180/Math.PI;
    expect(angle).toBeLessThan(30); // Documented swivel adjustment.
    expect(installation.swivel.clone().sub(pipeEnd).normalize().dot(installation.pipeDirection)).toBeCloseTo(1,6);
    expect(installation.swivel.distanceTo(pipeEnd)).toBeCloseTo(.098,6);
  });
  it('keeps the line below ground between the two separate access pits',()=>{
    const route=buriedOrificeRoute();
    expect(Math.hypot(installation.cabinetPit.x-SITE.shelter.x,installation.cabinetPit.z-SITE.shelter.z)).toBeLessThan(2);
    expect(route[0].x).toBe(installation.cabinetPit.x);expect(route.at(-1)!.x).toBe(installation.bankPit.x);
    expect(route[0].distanceTo(route.at(-1)!)).toBeGreaterThan(3);
    for(let i=1;i<route.length;i++)for(let j=0;j<=10;j++){
      const p=route[i-1].clone().lerp(route[i],j/10);
      expect(terrainHeight(p.x,p.z)-p.y).toBeGreaterThan(.35);
    }
  });
  it('creates separated seated lids and a level chamber with bounded draw calls',()=>{
    const result=createOrificeInstallation();result.root.updateMatrixWorld(true);
    for(const pit of [result.cabinetPit,result.bankPit]){
      const bounds=new T.Box3().setFromObject(pit),p=pit.userData.accessPoint;
      expect(bounds.max.y).toBeGreaterThan(terrainHeight(p.x,p.z));
      expect(bounds.getSize(new T.Vector3()).x).toBeCloseTo(.735,3);
    }
    expect(result.chamber.rotation.x).toBe(0);expect(result.chamber.rotation.z).toBe(0);
    const box=new T.Box3().setFromObject(result.chamber);
    expect(box.getSize(new T.Vector3()).x).toBeGreaterThan(.400);
    expect(box.getSize(new T.Vector3()).x).toBeLessThan(.425); // Inclined socket envelope.
    let calls=0;result.root.traverse(o=>{if(o instanceof T.Mesh)calls++;});expect(calls).toBeLessThanOrEqual(18);
  });
  it('drives supports into the bed and joins the U-bolts around pipe and stake',()=>{
    for(const {contact,foot,top,clamp,clampCentre,stakeClamp,along,across} of orificeSupports()){
      expect(terrainHeight(foot.x,foot.z)-foot.y).toBeGreaterThan(.60);
      expect(top.y).toBeGreaterThan(contact.y+.08);
      expect(foot.x).toBe(top.x);expect(foot.z).toBe(top.z);
      expect(along.dot(across)).toBeCloseTo(0,8);
      // Both threaded legs emerge behind the support; the connecting arc embraces
      // the front of the carrier, with physical clearance for its 60.3 mm OD.
      expect(clamp[0].z-contact.z).toBeCloseTo(.114,6);
      expect(clamp.at(-1)!.z-contact.z).toBeCloseTo(.114,6);
      expect(Math.min(...clamp.map(p=>p.z-contact.z))).toBeCloseTo(-.035,6);
      for(const p of clamp.slice(1,-1))expect(p.distanceTo(clampCentre)).toBeCloseTo(.035,6);
      for(const p of [clamp[0],clamp.at(-1)!])expect(Math.abs(p.x-contact.x)).toBeGreaterThan(.025);
      for(const p of stakeClamp.slice(1,-1))expect(Math.hypot(p.x-contact.x,p.z-contact.z-.074)).toBeCloseTo(.025,6);
      expect(clamp.length).toBe(27);
    }
  });
});

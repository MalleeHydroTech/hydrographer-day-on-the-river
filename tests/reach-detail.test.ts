import { describe, expect, it } from 'vitest';
import * as T from 'three';
import { addGaugingReachDetail, reachWaterAppearance } from '../src/reach-detail';
import { GAUGING_REACHES } from '../src/section-geometry';
import { centre, terrainHeight, SITE } from '../src/site';
import { waterReachNormalChunk } from '../src/scenery';

describe('gauging reach detail', () => {
  it('makes the shallow bed more visible than the pool without moving either water datum', () => {
    const shallowZ = GAUGING_REACHES.shallow.z, deepZ = GAUGING_REACHES.deep.z;
    const shallow = reachWaterAppearance(centre(shallowZ), shallowZ);
    const deep = reachWaterAppearance(centre(deepZ), deepZ);
    expect(shallow.depth).toBeCloseTo(.350, 9); expect(deep.depth).toBeCloseTo(1.400, 9);
    expect(shallow.opacity).toBeGreaterThan(.35);expect(shallow.opacity).toBeLessThan(.43); expect(deep.opacity).toBeGreaterThan(.8);
    expect(deep.rippleScale).toBeLessThan(shallow.rippleScale * .5);
    expect(deep.rippleScale).toBeGreaterThan(.48);expect(deep.rippleScale).toBeLessThan(.56);
    expect(shallow.colour.r + shallow.colour.g + shallow.colour.b).toBeGreaterThan(deep.colour.r + deep.colour.g + deep.colour.b);
    const after = reachWaterAppearance(centre(shallowZ), shallowZ, .406);
    expect(after.depth).toBeCloseTo(.300, 9); expect(after.opacity).toBeLessThan(shallow.opacity);
    // The plate's still surface and vertical datum remain unchanged.
    const gauge = reachWaterAppearance(SITE.gauge.x, SITE.gauge.z);
    expect(gauge.depth).toBe(Math.max(0,.456-terrainHeight(SITE.gauge.x,SITE.gauge.z)));expect(gauge.rippleScale).toBe(1);
    for(const z of [-58,-43,-25,-1.1,12,29]){
      const dry=reachWaterAppearance(centre(z)+20,z);
      expect(dry.depth).toBe(0);expect(dry.opacity).toBeCloseTo(.11,9);
    }
  });

  it('adds bounded static detail and keeps sampling and dry approaches clear', () => {
    const scene = new T.Scene(), detail = addGaugingReachDetail(scene);
    expect(scene.children.length).toBe(4);
    expect(detail.stats.triangles).toBeLessThan(36000);
    expect(detail.stats.textureBytes).toBeLessThanOrEqual(5 * 1024 * 1024);
    expect(detail.bed.count).toBeGreaterThan(500); expect(detail.shoulders.count).toBeGreaterThan(300);
    expect(detail.bed.castShadow).toBe(false); expect(detail.shoulders.castShadow).toBe(false);
    const matrix = new T.Matrix4(), p = new T.Vector3(), scale = new T.Vector3(), rotation = new T.Quaternion();
    for (let i = 0; i < detail.bed.count; i++) {
      detail.bed.getMatrixAt(i, matrix); matrix.decompose(p, rotation, scale);
      // Instance matrices store float32 positions. The extended reach is 58 m
      // from the origin, so allow 5 micrometres of position quantisation.
      expect(p.y).toBeCloseTo(terrainHeight(p.x, p.z), 5);
      expect(scale.y).toBeLessThanOrEqual(.004001);
      expect(Math.abs(p.z - GAUGING_REACHES.shallow.z)).toBeGreaterThan(.099);
    }
    for (let i = 0; i < detail.shoulders.count; i++) {
      detail.shoulders.getMatrixAt(i, matrix); matrix.decompose(p, rotation, scale);
      expect(p.y).toBeGreaterThan(.491);
      expect(Math.hypot(p.x - SITE['shallow-section'].x, p.z - SITE['shallow-section'].z)).toBeGreaterThan(.799);
    }
    const vertices = detail.surface.geometry.attributes.position;
    for (let i = 0; i < vertices.count; i++) {
      expect(vertices.getY(i)).toBeCloseTo(terrainHeight(vertices.getX(i), vertices.getZ(i)), 5);
    }
    const barVertices = detail.pointBars.geometry.attributes.position;
    const barColours = detail.pointBars.geometry.attributes.color;
    let wetEdge = 0, exposed = 0, feathered = 0;
    for (let i = 0; i < barVertices.count; i++) {
      const x=barVertices.getX(i),y=barVertices.getY(i),z=barVertices.getZ(i),alpha=barColours.getW(i);
      expect(y).toBeCloseTo(terrainHeight(x,z),5);
      expect(Math.abs(z-SITE.gauge.z)).toBeGreaterThan(2.3);
      for (const reach of Object.values(GAUGING_REACHES)) expect(Math.abs(z-reach.z)).toBeGreaterThan(reach.flatHalfLength);
      if(alpha>.5&&y<.456)wetEdge++;
      if(alpha>.5&&y>.50)exposed++;
      if(alpha>.02&&alpha<.95)feathered++;
    }
    expect(wetEdge).toBeGreaterThan(10);expect(exposed).toBeGreaterThan(10);expect(feathered).toBeGreaterThan(100);
    expect(detail.pointBars.material.map).toBe(detail.surface.material.map);
    for (const mesh of [detail.surface, detail.bed, detail.shoulders, detail.pointBars]) {
      mesh.geometry.dispose(); mesh.material.dispose();
    }
    detail.surface.material.map?.dispose(); detail.surface.material.bumpMap?.dispose();
  });

  it('varies the existing water material across the shallow bed and bend', () => {
    const z = GAUGING_REACHES.shallow.z;
    const looks = Array.from({ length: 19 }, (_, i) => reachWaterAppearance(centre(z) + (i - 9) * .45, z));
    const spread = (numbers: number[]) => Math.max(...numbers) - Math.min(...numbers);
    expect(spread(looks.map(look => look.opacity))).toBeGreaterThan(.008);
    expect(spread(looks.map(look => look.roughness))).toBeGreaterThan(.01);
    expect(spread(looks.map(look => look.colour.r + look.colour.g + look.colour.b))).toBeGreaterThan(.04);
    expect(reachWaterAppearance(centre(z), z).rippleScale).toBeGreaterThan(1.4);
    expect(reachWaterAppearance(centre(-41), -41).rippleScale).toBeGreaterThan(1.2);
    expect(reachWaterAppearance(SITE.gauge.x, SITE.gauge.z).rippleScale).toBe(1);
    const shader = waterReachNormalChunk();
    expect(shader).toContain('dHdxy_fwd() * riverOptics.z, faceDirection');
    expect(shader).toContain('#elif defined( USE_BUMPMAP )');
    expect(shader).not.toContain('texture2D( bumpMap');
    expect(T.ShaderChunk.bumpmap_pars_fragment.match(/texture2D\( bumpMap/g)).toHaveLength(3);
  });
});

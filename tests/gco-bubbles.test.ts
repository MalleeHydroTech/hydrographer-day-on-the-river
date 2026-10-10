import { describe, expect, it } from 'vitest';
import * as T from 'three';
import { GcoBubbles, gcoBubblePulse } from '../src/gco-bubbles';

describe('GCO visual bubbles', () => {
  it('shows one pulse every two seconds at 30 per minute, then every six seconds at 10', () => {
    expect(gcoBubblePulse(0, 30).rise).toBe(0);
    expect(gcoBubblePulse(1.8, 30).rise).toBeNull();
    expect(gcoBubblePulse(2, 30).rise).toBe(0);
    expect(gcoBubblePulse(2, 10).rise).toBeNull();
    expect(gcoBubblePulse(6, 10).rise).toBe(0);
  });

  it('uses the installed GCO and responds to a new rate without adding more meshes', () => {
    const scene = new T.Scene();
    const effect = new GcoBubbles(scene);
    expect(scene.children).toHaveLength(2);
    effect.update(0, .456);
    const pearls = scene.getObjectByName('GCO rising air bubbles') as T.InstancedMesh;
    expect(pearls.visible).toBe(true);
    expect(pearls.count).toBe(1);
    effect.setRateBpm(10);
    effect.update(2, .456);
    expect(pearls.visible).toBe(false);
    effect.update(4, .456);
    expect(pearls.visible).toBe(true);
    expect(scene.children).toHaveLength(2);
    effect.dispose();
    expect(scene.children).toHaveLength(0);
  });
});

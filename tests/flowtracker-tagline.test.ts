import { describe, expect, it, vi } from 'vitest';
import * as T from 'three';
import { createFlowTrackerTagline, flowTrackerPose, flowTrackerTransect, FLOWTRACKER_PREVIEW_DURATION, FLOWTRACKER_PREVIEW_VERTICALS } from '../src/flowtracker-tagline';
import { waterSurfaceLevel } from '../src/scenery';
import { terrainHeight } from '../src/site';

describe('shallow FlowTracker visual transect', () => {
  const stage = .456;
  const plan = flowTrackerTransect(stage, waterSurfaceLevel);
  it('uses eight visual positions in a 22-second preview', () => {
    expect(FLOWTRACKER_PREVIEW_VERTICALS).toBe(8);
    expect(FLOWTRACKER_PREVIEW_DURATION).toBe(22);
  });
  it('spans the actual wet channel with dry bank pegs and stays perpendicular to local flow', () => {
    expect(plan.tapeLengthM).toBeGreaterThan(10);
    expect(plan.tapeLengthM).toBeLessThan(21);
    expect(plan.verticals).toHaveLength(FLOWTRACKER_PREVIEW_VERTICALS);
    expect(plan.across.x * plan.downstream.x + plan.across.z * plan.downstream.z).toBeCloseTo(0, 8);
    for (const point of [plan.westStake, plan.eastStake]) {
      expect(terrainHeight(point.x, point.z)).toBeGreaterThanOrEqual(waterSurfaceLevel(point.z, stage));
    }
    for (const point of plan.verticals) {
      expect(terrainHeight(point.x, point.z)).toBeLessThan(waterSurfaceLevel(point.z, stage));
    }
  });

  it('moves the rod between positions and holds it still at each sample', () => {
    const duration = FLOWTRACKER_PREVIEW_DURATION;
    const slot = duration / FLOWTRACKER_PREVIEW_VERTICALS;
    const start = flowTrackerPose(plan, slot * 6, duration, waterSurfaceLevel);
    const moving = flowTrackerPose(plan, slot * 6.08, duration, waterSurfaceLevel);
    const holdA = flowTrackerPose(plan, slot * 6.30, duration, waterSurfaceLevel);
    const holdB = flowTrackerPose(plan, slot * 6.88, duration, waterSurfaceLevel);
    const next = flowTrackerPose(plan, slot * 7.30, duration, waterSurfaceLevel);
    expect(start.verticalIndex).toBe(6);
    expect(start.measuring).toBe(false);
    expect(moving.measuring).toBe(false);
    expect(moving.rod.x).toBeGreaterThan(start.rod.x);
    expect(holdA.measuring && holdB.measuring).toBe(true);
    expect(holdA.rod).toEqual(holdB.rod);
    expect(next.rod.x).toBeGreaterThan(holdA.rod.x);
  });

  it('places the probe at 0.6 depth, with the operator downstream of the rod', () => {
    for (let i = 0; i < FLOWTRACKER_PREVIEW_VERTICALS; i++) {
      const pose = flowTrackerPose(plan, (i + .5) / FLOWTRACKER_PREVIEW_VERTICALS * FLOWTRACKER_PREVIEW_DURATION, FLOWTRACKER_PREVIEW_DURATION, waterSurfaceLevel);
      expect(pose.verticalIndex).toBe(i);
      expect(pose.measuring).toBe(true);
      expect(pose.probeY).toBeCloseTo(pose.waterY - .6 * pose.depthM, 8);
      const displacement = { x: pose.operator.x - pose.rod.x, z: pose.operator.z - pose.rod.z };
      expect(displacement.x * plan.downstream.x + displacement.z * plan.downstream.z).toBeCloseTo(.58, 8);
    }
    const last = flowTrackerPose(plan, FLOWTRACKER_PREVIEW_DURATION, FLOWTRACKER_PREVIEW_DURATION, waterSurfaceLevel);
    expect(last.verticalIndex).toBe(FLOWTRACKER_PREVIEW_VERTICALS - 1);
    expect(last.rod).toEqual(plan.verticals.at(-1));
  });

  it('creates a hidden, two-draw-call tape that can be shown and removed', () => {
    const canvas = { width: 0, height: 0, getContext: () => ({ fillRect() {}, fillText() {} }) };
    vi.stubGlobal('document', { createElement: () => canvas });
    try {
      const scene = new T.Scene();
      const display = createFlowTrackerTagline(scene, waterSurfaceLevel, stage);
      expect(scene.children).toContain(display.root);
      expect(display.root.children).toHaveLength(2);
      expect(display.pegs.count).toBe(2);
      expect(display.root.visible).toBe(false);
      expect(display.tape.position.y).toBeGreaterThan(waterSurfaceLevel(-58, stage));
      display.setActive(true);
      expect(display.root.visible).toBe(true);
      display.dispose();
      expect(scene.children).not.toContain(display.root);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

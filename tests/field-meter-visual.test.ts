import { describe, expect, it } from 'vitest';
import * as T from 'three';
import { createFieldMeterVisual, fieldMeterReadout } from '../src/field-meter-visual';
import { loadGeometryModel } from './load-model';

const reading = {
  sectionId: 'shallow' as const,
  observedTimeMinutes: 42,
  referenceTemperatureC: 19.9,
  conductivityMicroSPerCm: 371,
  instrumentTemperatureC: 20.2,
  records: [],
};

describe('carried Cond 3310 model', () => {
  it('loads the authored body, parked probe, fixed coil and blank display', async () => {
    const scene = await loadGeometryModel('wtw-cond3310-field-meter.glb');
    const visual = createFieldMeterVisual(scene);
    expect(visual.root.visible).toBe(false);
    expect(visual.root.getObjectByName('field_meter_cond3310')).toBeDefined();
    expect(visual.probe.name).toBe('tetracon_325_probe');
    expect(visual.coil.name).toMatch(/coiled.*sensor.*lead/i);
    expect(visual.screen).toBeInstanceOf(T.Mesh);
    expect(visual.probe.position.x).toBeCloseTo(.140, 3);
    visual.dispose();
  });

  it('immerses only the connected probe, then parks it for the readback', async () => {
    const visual = createFieldMeterVisual(await loadGeometryModel('wtw-cond3310-field-meter.glb'));
    const parked = visual.probe.position.clone(), coilParent = visual.coil.parent;
    const operator = new T.Group(); operator.position.set(-7.5, 1.1, -58);
    operator.rotation.y = Math.PI / 2; operator.add(visual.root);
    const restY = visual.root.position.y;
    const wetTip = new T.Vector3(-5.8, .39, -58);
    visual.setCarried(true);
    operator.updateMatrixWorld(true);
    const deviceBefore = visual.device.getWorldPosition(new T.Vector3()).clone();
    visual.showObservation(reading, 4, wetTip, .456);
    expect(visual.readout).toEqual({ conductivity: '371 µS/cm', temperature: '19.9 °C' });
    visual.update(5.4, false);
    operator.updateMatrixWorld(true);
    const tip = visual.probe.localToWorld(new T.Vector3(0, -.078, 0));
    expect(tip.distanceTo(wetTip)).toBeLessThan(.002);
    expect(visual.device.getWorldPosition(new T.Vector3()).distanceTo(deviceBefore)).toBeLessThan(.002);
    expect(visual.coil.visible).toBe(false);
    expect(visual.samplingLead.visible).toBe(true);
    expect(visual.contactRipple.visible).toBe(true);
    expect(visual.contactRipple.getWorldPosition(new T.Vector3()).y).toBeCloseTo(.471, 3);
    expect((visual.samplingLead.geometry.getAttribute('position')?.count ?? 0)).toBeGreaterThan(60);
    expect(visual.sampling).toBe(true);
    visual.update(6.7, false);
    expect(visual.probe.position).toEqual(parked);
    expect(visual.coil.visible).toBe(true);
    expect(visual.samplingLead.visible).toBe(false);
    expect(visual.contactRipple.visible).toBe(false);
    expect(visual.sampling).toBe(false);
    visual.update(7.25, false);
    expect(visual.root.position.y).toBeGreaterThan(restY);
    expect(visual.coil.parent).toBe(coilParent);
    expect(visual.coil.visible).toBe(true);
    visual.update(9, false);
    expect(visual.root.position.y).toBeCloseTo(restY);
    visual.reset();
    expect(visual.root.visible).toBe(false);
    expect(visual.probe.position).toEqual(parked);
    expect(visual.readout).toEqual(fieldMeterReadout(null));
    expect(visual.observation).toBeNull();
    visual.dispose();
  });
});

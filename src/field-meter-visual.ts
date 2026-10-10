import * as T from 'three';
import type { SpotCheckObservation } from './domain/types';

// Seated against the right hand at the normal human-rig scale.
const REST_POSITION = new T.Vector3(.19, .91, .15);
const REST_ROTATION = new T.Euler(-.16, -.20, .10);
const READBACK_SECONDS = 1.45;
const SAMPLE_SECONDS = 2.55;
const PROBE_TIP = new T.Vector3(0, -.078, 0);
const PROBE_CABLE_ENTRY = new T.Vector3(0, .094, 0);
const BODY_CABLE_EXIT = new T.Vector3(0, .096, 0);
const smooth = (value: number) => {
  const t = T.MathUtils.clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
};

export function fieldMeterReadout(observation: SpotCheckObservation | null) {
  return observation
    ? { conductivity: `${observation.conductivityMicroSPerCm.toFixed(0)} µS/cm`,
      temperature: `${observation.referenceTemperatureC.toFixed(1)} °C` }
    : { conductivity: '--- µS/cm', temperature: '--.- °C' };
}

/** Keep the authored body in hand and extend only its connected probe for a spot check. */
export function createFieldMeterVisual(gltfScene: T.Object3D) {
  const device = gltfScene.getObjectByName('field_meter_cond3310');
  const probe = gltfScene.getObjectByName('tetracon_325_probe');
  // GLTFLoader can replace spaces and punctuation in exported object names.
  let coil: T.Object3D | undefined;
  gltfScene.traverse(part => { if (/coiled.*sensor.*lead/i.test(part.name)) coil = part; });
  const screen = gltfScene.getObjectByName('field_meter_display');
  if (!device || !probe || !coil || !(screen instanceof T.Mesh))
    throw new Error('Cond 3310 model is missing its body, probe, lead or display');

  const root = new T.Group(); root.name = 'Carried WTW Cond 3310 and TetraCon 325';
  root.position.copy(REST_POSITION); root.rotation.copy(REST_ROTATION);
  root.add(gltfScene); root.visible = false;
  root.traverse(part => { if (part instanceof T.Mesh) { part.castShadow = true; part.receiveShadow = true; } });
  const parkedProbePosition = probe.position.clone();
  // The Blender coil is a stored cable, so replace it with a flexible lead only
  // while the probe is away from its parked position. One short tube is cheaper
  // and clearer than a collection of independently drawn cable segments.
  const samplingLead = new T.Mesh(new T.BufferGeometry(),
    new T.MeshStandardMaterial({ color: '#191d22', roughness: .92, metalness: 0, side: T.DoubleSide }));
  samplingLead.name = 'Extended TetraCon cable'; samplingLead.visible = false;
  samplingLead.castShadow = false; samplingLead.receiveShadow = false;
  root.add(samplingLead);
  const contactRippleMaterial = new T.MeshBasicMaterial({ color: '#c5d9cb',
    transparent: true, opacity: .43, depthWrite: false, side: T.DoubleSide });
  const contactRipple = new T.Mesh(new T.RingGeometry(.28, .33, 32), contactRippleMaterial);
  contactRipple.name = 'Probe contact ripple'; contactRipple.visible = false;
  contactRipple.renderOrder = 3;
  root.add(contactRipple);
  let readout = fieldMeterReadout(null);
  let readbackStart = -Infinity;
  let sampleStart = -Infinity;
  let sampleTipWorld: T.Vector3 | null = null;
  let sampleSurfaceY = 0;
  let currentObservation: SpotCheckObservation | null = null;
  let texture: T.CanvasTexture | null = null;
  let screenMaterial: T.MeshBasicMaterial | null = null;
  let canvas: HTMLCanvasElement | null = null;

  if (typeof document !== 'undefined') {
    canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 320;
    texture = new T.CanvasTexture(canvas);
    // glTF UVs use an unflipped image origin.
    texture.flipY = false; texture.colorSpace = T.SRGBColorSpace;
    texture.anisotropy = 4;
    screenMaterial = new T.MeshBasicMaterial({ map: texture, toneMapped: false, side: T.DoubleSide });
    screen.material = screenMaterial;
  }

  const renderScreen = () => {
    if (!canvas || !texture) return;
    const ctx = canvas.getContext('2d'); if (!ctx) return;
    ctx.fillStyle = '#a8b7a0'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#273d32';
    ctx.font = 'bold 24px Arial, sans-serif'; ctx.fillText('COND 3310', 23, 39);
    ctx.fillRect(20, 51, 472, 3);
    ctx.font = 'bold 76px Consolas, monospace'; ctx.fillText(readout.conductivity.split(' ')[0], 22, 143);
    ctx.font = 'bold 28px Arial, sans-serif'; ctx.fillText('µS/cm', 308, 138);
    ctx.fillRect(20, 164, 472, 2);
    ctx.font = 'bold 72px Consolas, monospace'; ctx.fillText(readout.temperature.split(' ')[0], 22, 264);
    ctx.font = 'bold 29px Arial, sans-serif'; ctx.fillText('°C', 311, 259);
    texture.needsUpdate = true;
  };
  renderScreen();

  const parkProbe = () => {
    probe.position.copy(parkedProbePosition);
    coil!.visible = true;
    samplingLead.visible = false;
    contactRipple.visible = false;
  };
  const extendLead = () => {
    const start = root.worldToLocal(device!.localToWorld(BODY_CABLE_EXIT.clone()));
    const end = root.worldToLocal(probe.localToWorld(PROBE_CABLE_ENTRY.clone()));
    const span = start.distanceTo(end);
    const sag = Math.min(.42, .10 + span * .20);
    const points = [start,
      start.clone().lerp(end, .22).add(new T.Vector3(0, .055, 0)),
      start.clone().lerp(end, .55).add(new T.Vector3(0, -sag, 0)),
      start.clone().lerp(end, .86).add(new T.Vector3(0, .045, 0)), end];
    samplingLead.geometry.dispose();
    samplingLead.geometry = new T.TubeGeometry(new T.CatmullRomCurve3(points), 20, .003, 5, false);
    samplingLead.visible = true;
    coil!.visible = false;
  };

  return {
    root, device, probe, coil, screen, samplingLead, contactRipple,
    get readout() { return readout; },
    get sampling() { return sampleTipWorld !== null; },
    setCarried(carried: boolean) {
      root.visible = carried;
      if (!carried) { readbackStart = -Infinity; sampleStart = -Infinity; sampleTipWorld = null; parkProbe(); }
    },
    showObservation(observation: SpotCheckObservation, elapsed: number, wetTipWorld: T.Vector3, surfaceY: number) {
      if (!root.visible) return;
      currentObservation = observation;
      readout = fieldMeterReadout(observation);
      sampleStart = elapsed;
      sampleTipWorld = wetTipWorld.clone();
      sampleSurfaceY = surfaceY;
      readbackStart = elapsed + SAMPLE_SECONDS;
      renderScreen();
    },
    update(elapsed: number, reducedMotion: boolean) {
      if (sampleTipWorld) {
        const p = (elapsed - sampleStart) / SAMPLE_SECONDS;
        if (p >= 1) { sampleTipWorld = null; parkProbe(); }
        else if (p >= 0) {
          // The hydrographer stays on the dry bank with the display in hand.
          // Recalculate the target each frame so the tip remains at the actual
          // waterline even if the player turns during the short observation.
          root.parent?.updateMatrixWorld(true);
          const tipOffset = PROBE_TIP.clone().applyQuaternion(probe.getWorldQuaternion(new T.Quaternion()));
          const target = probe.parent!.worldToLocal(sampleTipWorld.clone().sub(tipOffset));
          const travel = reducedMotion ? (p < .82 ? 1 : 0) :
            p < .40 ? smooth(p / .40) : p < .78 ? 1 : 1 - smooth((p - .78) / .22);
          probe.position.copy(parkedProbePosition).lerp(target, travel);
          if (travel > .005) extendLead(); else parkProbe();
          contactRipple.visible = p > .39 && p < .83;
          if (contactRipple.visible) {
            contactRipple.position.copy(root.worldToLocal(new T.Vector3(sampleTipWorld.x, sampleSurfaceY + .015, sampleTipWorld.z)));
            contactRipple.quaternion.copy(root.getWorldQuaternion(new T.Quaternion()).invert())
              .multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), -Math.PI / 2));
            const pulse = reducedMotion ? 1 : .78 + .36 * Math.sin((p - .39) / .44 * Math.PI);
            contactRipple.scale.setScalar(pulse);
          }
        }
      }
      const p = (elapsed - readbackStart) / READBACK_SECONDS;
      const lift = p >= 0 && p <= 1 && !reducedMotion ? Math.sin(p * Math.PI) : 0;
      // Read the display only after the probe has been lifted clear and parked.
      root.position.copy(REST_POSITION).add(new T.Vector3(0, lift * .055, lift * .035));
      root.rotation.set(REST_ROTATION.x - lift * .30,
        REST_ROTATION.y + lift * .13, REST_ROTATION.z + lift * .08);
    },
    reset() {
      readbackStart = -Infinity; sampleStart = -Infinity; sampleTipWorld = null; currentObservation = null;
      readout = fieldMeterReadout(null); renderScreen();
      root.position.copy(REST_POSITION); root.rotation.copy(REST_ROTATION);
      parkProbe();
      root.visible = false;
    },
    get observation() { return currentObservation; },
    dispose() { texture?.dispose(); screenMaterial?.dispose(); samplingLead.geometry.dispose(); samplingLead.material.dispose(); contactRipple.geometry.dispose(); contactRippleMaterial.dispose(); },
  };
}

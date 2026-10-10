import * as T from 'three';
import { GAUGING_REACHES } from './section-geometry';
import { centre, terrainHeight } from './site';

type WaterLevel = (z: number, stage: number) => number;
type GroundPoint = { x: number; z: number };

/** Eight sampled poses show the method without prescribing real field spacing or sample time. */
export const FLOWTRACKER_PREVIEW_VERTICALS = 8;
export const FLOWTRACKER_PREVIEW_DURATION = 22;
const SECTION_Z = GAUGING_REACHES.shallow.z;
const SHORE_SETBACK_M = .38;
const TAPE_ABOVE_WATER_M = .55;
const MOVE_FRACTION = .19;
const clamp = (n: number) => Math.max(0, Math.min(1, n));
const smooth = (n: number) => { const t = clamp(n); return t * t * (3 - 2 * t); };

export interface FlowTrackerTransect {
  stage: number;
  centre: GroundPoint;
  across: GroundPoint;
  downstream: GroundPoint;
  westWet: GroundPoint;
  eastWet: GroundPoint;
  westStake: GroundPoint;
  eastStake: GroundPoint;
  tapeLengthM: number;
  verticals: GroundPoint[];
}

function at(centrePoint: GroundPoint, across: GroundPoint, metres: number): GroundPoint {
  return { x: centrePoint.x + across.x * metres, z: centrePoint.z + across.z * metres };
}

/** The tape is perpendicular to the local centreline, not to world X. */
export function flowTrackerTransect(stage: number, waterLevel: WaterLevel): FlowTrackerTransect {
  const slope = (centre(SECTION_Z + .1) - centre(SECTION_Z - .1)) / .2;
  const length = Math.hypot(1, slope);
  const across = { x: 1 / length, z: -slope / length };
  const downstream = { x: slope / length, z: 1 / length };
  const centrePoint = { x: centre(SECTION_Z), z: SECTION_Z };
  const isWet = (distance: number) => {
    const p = at(centrePoint, across, distance);
    return terrainHeight(p.x, p.z) < waterLevel(p.z, stage);
  };
  if (!isWet(0)) throw new Error('Shallow gauging transect is dry at its centre.');
  const edge = (side: -1 | 1) => {
    let wet = 0, dry = .25;
    while (isWet(dry * side) && dry < 30) { wet = dry; dry += .25; }
    if (dry >= 30 && isWet(dry * side)) throw new Error('Shallow gauging transect has no bank.');
    for (let i = 0; i < 15; i++) {
      const middle = (wet + dry) / 2;
      if (isWet(middle * side)) wet = middle; else dry = middle;
    }
    return (wet + dry) / 2 * side;
  };
  const west = edge(-1), east = edge(1);
  const wetLength = east - west;
  const verticals = Array.from({ length: FLOWTRACKER_PREVIEW_VERTICALS }, (_, i) =>
    at(centrePoint, across, west + wetLength * (i + .5) / FLOWTRACKER_PREVIEW_VERTICALS));
  return {
    stage, centre: centrePoint, across, downstream,
    westWet: at(centrePoint, across, west), eastWet: at(centrePoint, across, east),
    westStake: at(centrePoint, across, west - SHORE_SETBACK_M),
    eastStake: at(centrePoint, across, east + SHORE_SETBACK_M),
    tapeLengthM: wetLength + 2 * SHORE_SETBACK_M, verticals,
  };
}

export interface FlowTrackerPose {
  verticalIndex: number;
  measuring: boolean;
  rod: GroundPoint;
  operator: GroundPoint;
  bedY: number;
  waterY: number;
  probeY: number;
  depthM: number;
}

/** The rod moves between verticals, then remains still while its point sample is shown. */
export function flowTrackerPose(transect: FlowTrackerTransect, elapsed: number, duration: number, waterLevel: WaterLevel): FlowTrackerPose {
  const time = clamp(duration > 0 ? elapsed / duration : 0);
  const position = time * FLOWTRACKER_PREVIEW_VERTICALS;
  const verticalIndex = Math.min(FLOWTRACKER_PREVIEW_VERTICALS - 1, Math.floor(position));
  const local = time >= 1 ? 1 : position - verticalIndex;
  const previous = transect.verticals[Math.max(0, verticalIndex - 1)];
  const next = transect.verticals[verticalIndex];
  const move = verticalIndex === 0 ? 1 : smooth(local / MOVE_FRACTION);
  const rod = {
    x: previous.x + (next.x - previous.x) * move,
    z: previous.z + (next.z - previous.z) * move,
  };
  // The operator stands downstream of the sampling volume to limit disturbance.
  const operator = {
    x: rod.x + transect.downstream.x * .58,
    z: rod.z + transect.downstream.z * .58,
  };
  const bedY = terrainHeight(rod.x, rod.z);
  const waterY = waterLevel(rod.z, transect.stage);
  const depthM = Math.max(0, waterY - bedY);
  return {
    verticalIndex, measuring: verticalIndex === 0 || local >= MOVE_FRACTION,
    rod, operator, bedY, waterY, depthM,
    probeY: waterY - .6 * depthM,
  };
}

function tapeTexture(lengthM: number) {
  const canvas = document.createElement('canvas');
  canvas.width = 2048; canvas.height = 96;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Measuring tape canvas is unavailable.');
  context.fillStyle = '#efe5c9'; context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#353b35';
  context.font = 'bold 36px Arial, sans-serif';
  context.textAlign = 'center';
  for (let tenth = 0; tenth <= Math.floor(lengthM * 10); tenth++) {
    const metres = tenth / 10;
    const x = metres / lengthM * canvas.width;
    const whole = tenth % 10 === 0;
    const half = tenth % 5 === 0;
    context.fillRect(x - (whole ? 3 : 1.2), 0, whole ? 6 : 2.4, whole ? 51 : half ? 34 : 19);
    if (whole && metres < lengthM - .15) {
      context.fillStyle = tenth % 50 === 0 ? '#a43e31' : '#353b35';
      context.fillText(String(metres), x + 12, 88);
      context.fillStyle = '#353b35';
    }
  }
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** Two draw calls: a marked tape and two instanced steel pegs. Hidden until an ADV attempt. */
export function createFlowTrackerTagline(scene: T.Scene, waterLevel: WaterLevel, stage = .456) {
  const transect = flowTrackerTransect(stage, waterLevel);
  const root = new T.Group(); root.name = 'Shallow FlowTracker measuring tape';
  root.visible = false;
  root.userData.inspectionHidden = true;
  const mid = {
    x: (transect.westStake.x + transect.eastStake.x) / 2,
    z: (transect.westStake.z + transect.eastStake.z) / 2,
  };
  const tapeY = waterLevel(SECTION_Z, stage) + TAPE_ABOVE_WATER_M;
  const tapeGeometry = new T.PlaneGeometry(transect.tapeLengthM, .095);
  tapeGeometry.rotateX(-Math.PI / 2);
  const tapeMaterial = new T.MeshStandardMaterial({
    map: tapeTexture(transect.tapeLengthM), side: T.DoubleSide,
    roughness: .93, metalness: 0,
  });
  const tape = new T.Mesh(tapeGeometry, tapeMaterial);
  tape.name = 'Metre-marked tagline';
  tape.position.set(mid.x, tapeY, mid.z);
  tape.rotation.y = -Math.atan2(transect.across.z, transect.across.x);
  tape.receiveShadow = false; tape.castShadow = false;
  root.add(tape);

  const pegs = new T.InstancedMesh(
    new T.CylinderGeometry(.014, .018, 1, 8),
    new T.MeshStandardMaterial({ color: '#929b96', metalness: .68, roughness: .52 }), 2,
  );
  pegs.name = 'Tagline bank pegs';
  const dummy = new T.Object3D();
  for (const [index, point] of [transect.westStake, transect.eastStake].entries()) {
    const ground = terrainHeight(point.x, point.z);
    const height = Math.max(.52, tapeY - ground + .08);
    dummy.position.set(point.x, ground + height / 2, point.z);
    dummy.scale.set(1, height, 1);
    dummy.updateMatrix(); pegs.setMatrixAt(index, dummy.matrix);
  }
  pegs.computeBoundingSphere();
  root.add(pegs); scene.add(root);
  return {
    root, tape, pegs, transect,
    setActive(active: boolean) { root.visible = active; },
    pose(elapsed: number, duration: number) { return flowTrackerPose(transect, elapsed, duration, waterLevel); },
    dispose() {
      scene.remove(root);
      tapeGeometry.dispose(); tapeMaterial.map?.dispose(); tapeMaterial.dispose();
      pegs.geometry.dispose(); (pegs.material as T.Material).dispose();
    },
  };
}

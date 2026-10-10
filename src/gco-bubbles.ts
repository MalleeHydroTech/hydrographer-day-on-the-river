import * as T from 'three';
import { ORIFICE_INSTALLATION } from './orifice-installation';

const RIPPLE_SECONDS = .38;
const TRAIL_SECONDS = .09;

/** This visible pulse is a game effect. It is not the HS40 rate-test reading. */
export function gcoBubblePulse(elapsedSeconds: number, rateBpm: number) {
  if (!Number.isFinite(rateBpm) || rateBpm <= 0) throw new RangeError('GCO bubble rate must be positive.');
  const period = 60 / rateBpm;
  const phase = ((elapsedSeconds % period) + period) % period;
  const riseSeconds = Math.min(.95, period * .56);
  const rippleStart = riseSeconds - .12;
  return {
    period,
    phase,
    riseSeconds,
    rise: phase < riseSeconds ? phase / riseSeconds : null,
    ripple: phase >= rippleStart && phase < rippleStart + RIPPLE_SECONDS
      ? (phase - rippleStart) / RIPPLE_SECONDS : null,
  };
}

/** A few small air bubbles and a quiet surface ring at the real GCO chamber. */
export class GcoBubbles {
  private readonly pearls: T.InstancedMesh;
  private readonly ring: T.Mesh<T.RingGeometry, T.MeshBasicMaterial>;
  private readonly dummy = new T.Object3D();
  private elapsedSeconds = 0;
  private rateBpm = 30;

  constructor(private readonly scene: T.Scene) {
    const pearlMaterial = new T.MeshBasicMaterial({
      color: '#d5e9e4', transparent: true, opacity: .64, depthWrite: false, toneMapped: false,
    });
    this.pearls = new T.InstancedMesh(new T.SphereGeometry(1, 10, 8), pearlMaterial, 3);
    this.pearls.name = 'GCO rising air bubbles';
    this.pearls.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.pearls.frustumCulled = false;
    this.pearls.renderOrder = 3;
    this.pearls.count = 0;
    this.pearls.visible = false;
    this.scene.add(this.pearls);

    const ringMaterial = new T.MeshBasicMaterial({
      color: '#e5f4ed', transparent: true, opacity: 0, depthWrite: false,
      side: T.DoubleSide, toneMapped: false,
    });
    this.ring = new T.Mesh(new T.RingGeometry(.115, .155, 24), ringMaterial);
    this.ring.name = 'GCO surface bubble ring';
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.renderOrder = 4;
    this.ring.visible = false;
    this.scene.add(this.ring);
  }

  /** Changing the tested rate starts a new visible pulse. */
  setRateBpm(rateBpm: number) {
    if (!Number.isFinite(rateBpm) || rateBpm <= 0) throw new RangeError('GCO bubble rate must be positive.');
    this.rateBpm = rateBpm;
    this.elapsedSeconds = 0;
  }

  update(dtSeconds: number, waterSurfaceY: number, reducedMotion = false) {
    this.elapsedSeconds += Math.max(0, dtSeconds);
    const pulse = gcoBubblePulse(this.elapsedSeconds, this.rateBpm);
    const chamber = ORIFICE_INSTALLATION.chamber;
    const startY = chamber.y - .055;
    // The screen releases air at its rim. An offset keeps the pearls outside
    // the solid chamber housing on their way to the surface.
    const outletX = chamber.x + .112;
    let count = 0;
    if (pulse.rise !== null) {
      for (let i = 0; i < 3; i++) {
        const progress = (pulse.phase - i * TRAIL_SECONDS) / pulse.riseSeconds;
        if (progress < 0 || progress > 1) continue;
        // The pulse needs to remain legible at the normal isometric camera scale.
        // This is a deliberately enlarged visual cue, not a physical bubble size.
        const size = .052 + .013 * progress - i * .004;
        this.dummy.position.set(
          outletX + (reducedMotion ? 0 : Math.sin(progress * 5 + i) * .014),
          T.MathUtils.lerp(startY, waterSurfaceY + .01, progress),
          chamber.z + (reducedMotion ? 0 : Math.sin(progress * 3 + i * 2) * .010),
        );
        this.dummy.scale.set(size, size * 1.12, size);
        this.dummy.updateMatrix();
        this.pearls.setMatrixAt(count++, this.dummy.matrix);
      }
    }
    this.pearls.count = count;
    this.pearls.visible = count > 0;
    if (count) this.pearls.instanceMatrix.needsUpdate = true;

    this.ring.visible = pulse.ripple !== null;
    if (pulse.ripple !== null) {
      const spread = reducedMotion ? 1 : 1 + pulse.ripple * .6;
      this.ring.position.set(outletX, waterSurfaceY + .018, chamber.z);
      this.ring.scale.setScalar(spread);
      this.ring.material.opacity = .46 * (1 - pulse.ripple) ** 2;
    }
  }

  dispose() {
    this.scene.remove(this.pearls, this.ring);
    this.pearls.geometry.dispose();
    (this.pearls.material as T.Material).dispose();
    this.ring.geometry.dispose();
    this.ring.material.dispose();
  }
}

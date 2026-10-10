import './style.css';
import './welcome.css';
import { RiverWorld } from './world3d';
import { FieldInterface } from './ui';
import { watchGraphicsHealth, showGraphicsFailure, type GraphicsFailure } from './graphics-health';

const canvas = document.querySelector<HTMLCanvasElement>('#world');
if (!canvas) throw new Error('The river canvas is missing.');
const loading = document.querySelector<HTMLElement>('#loading')!;

async function launch() {
  let world: RiverWorld | undefined;
  let failed = false;
  let stopWatching: (() => void) | undefined;
  const report = (failure: GraphicsFailure) => {
    if (failed) return;
    failed = true;
    world?.setPaused(true);
    world?.setAudioEnabled(false);
    world?.renderer.setAnimationLoop(null);
    showGraphicsFailure(loading, document.querySelector<HTMLElement>('#interface')!, failure);
    if(import.meta.env.DEV&&new URLSearchParams(location.search).has('graphics-diagnostic')){
      void import('./local-graphics-diagnostic').then(({saveLocalGraphicsDiagnostic})=>saveLocalGraphicsDiagnostic(failure,canvas!,loading));
    }
  };
  try {
    world = new RiverWorld(canvas!);
    stopWatching = watchGraphicsHealth(canvas!, world.renderer, report);
    world.onRenderError = (error) => {
      console.error('Hydrographer rendering stopped', error);
      report({ code: 'render-failed', detail: 'The 3D scene could not continue.' });
    };
    world.setPaused(true);
    await world.init();
    if (failed) { stopWatching(); world.dispose(); return; }
    const ui = new FieldInterface(world);
    loading.hidden = true;
    ui.showWelcome();
    if(import.meta.env.DEV&&new URLSearchParams(location.search).has('graphics-review')){
      const {installGraphicsReview}=await import('./graphics-review');installGraphicsReview(world);
    }
  } catch (error) {
    console.error('Hydrographer could not load', error);
    report({ code: 'load-failed', detail: 'The river needs WebGL 2 graphics and a connection to load its models.' });
    stopWatching?.();
    world?.dispose();
  }
}
if(import.meta.env.DEV&&new URLSearchParams(location.search).has('graphics-probe')){
  void import('./local-graphics-probe').then(({runLocalGraphicsProbe})=>runLocalGraphicsProbe(canvas,loading));
}else void launch();

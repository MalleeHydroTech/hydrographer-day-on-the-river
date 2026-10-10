import type { WebGLRenderer } from 'three';

export type ShaderDiagnostic = {program:string;vertex:string;fragment:string;vertexSource:string;fragmentSource:string;contextLost?:boolean;vertexCompiled?:boolean|null;fragmentCompiled?:boolean|null;linked?:boolean|null};
export type GraphicsFailure = { code: 'context-lost' | 'shader-failed' | 'render-failed' | 'load-failed'; detail: string; shader?:ShaderDiagnostic };

/** WebGL failures need not throw. Report them once, without polling the GPU. */
export function watchGraphicsHealth(canvas: HTMLCanvasElement, renderer: WebGLRenderer,
  report: (failure: GraphicsFailure) => void): () => void {
  let reported = false;
  const previousShaderError = renderer.debug.onShaderError;
  const notify = (failure: GraphicsFailure) => {
    if (reported) return;
    reported = true;
    report(failure);
  };
  const contextLost = (event: Event) => {
    event.preventDefault();
    notify({ code: 'context-lost', detail: 'The browser stopped the 3D graphics.' });
  };
  const shaderError: NonNullable<WebGLRenderer['debug']['onShaderError']> = (gl, program, vertex, fragment) => {
    const shader:ShaderDiagnostic={program:gl.getProgramInfoLog(program)??'',vertex:gl.getShaderInfoLog(vertex)??'',fragment:gl.getShaderInfoLog(fragment)??'',
      vertexSource:gl.getShaderSource(vertex)??'',fragmentSource:gl.getShaderSource(fragment)??'',contextLost:gl.isContextLost(),
      vertexCompiled:gl.getShaderParameter(vertex,gl.COMPILE_STATUS),fragmentCompiled:gl.getShaderParameter(fragment,gl.COMPILE_STATUS),linked:gl.getProgramParameter(program,gl.LINK_STATUS)};
    console.error('Hydrographer shader failure', shader);
    notify({ code: 'shader-failed', detail: 'The browser could not draw the 3D materials.',shader });
    previousShaderError?.(gl, program, vertex, fragment);
  };
  canvas.addEventListener('webglcontextlost', contextLost);
  renderer.debug.onShaderError = shaderError;
  return () => {
    canvas.removeEventListener('webglcontextlost', contextLost);
    if (renderer.debug.onShaderError === shaderError) renderer.debug.onShaderError = previousShaderError;
  };
}

export function showGraphicsFailure(loading: HTMLElement, interfaceRoot: HTMLElement,
  failure: GraphicsFailure): void {
  // An open modal makes the recovery screen inert even if its parent is hidden.
  interfaceRoot.querySelectorAll<HTMLDialogElement>('dialog[open]').forEach(dialog => dialog.close());
  interfaceRoot.hidden = true;
  loading.hidden = false;
  loading.dataset.graphicsFailure = failure.code;
  loading.setAttribute('role', 'alert');
  const heading = document.createElement('h1');
  heading.textContent = 'The 3D view stopped';
  const message = document.createElement('p');
  message.textContent = failure.detail;
  const help = document.createElement('p');
  help.textContent = 'Reload to try again. If it happens again, tell us your phone model, browser and the code below.';
  const code = document.createElement('p');
  code.className = 'muted';
  code.textContent = `Graphics: ${failure.code}`;
  const reload = document.createElement('button');
  reload.textContent = 'Reload';
  reload.addEventListener('click', () => location.reload());
  loading.replaceChildren(heading, message, help, code, reload);
}

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WebGLRenderer } from 'three';
import { watchGraphicsHealth } from '../src/graphics-health';

afterEach(() => vi.restoreAllMocks());

function fixture() {
  const canvas = new EventTarget() as HTMLCanvasElement;
  const renderer = { debug: { onShaderError: undefined } } as unknown as WebGLRenderer;
  const report = vi.fn();
  const cleanup = watchGraphicsHealth(canvas, renderer, report);
  return { canvas, renderer, report, cleanup };
}

describe('graphics failure reporting', () => {
  it('reports context loss once and allows the browser to restore the context', () => {
    const { canvas, report } = fixture();
    const loss = new Event('webglcontextlost', { cancelable: true });
    canvas.dispatchEvent(loss);
    canvas.dispatchEvent(new Event('webglcontextlost'));
    expect(loss.defaultPrevented).toBe(true);
    expect(report).toHaveBeenCalledExactlyOnceWith({ code: 'context-lost', detail: 'The browser stopped the 3D graphics.' });
  });

  it('reports a shader link failure that WebGL does not throw', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { canvas, renderer, report } = fixture();
    const gl = { getProgramInfoLog: () => 'Link failed', getShaderInfoLog: () => 'Compile failed', getShaderSource: ()=>'actual shader source',
      isContextLost:()=>false,getShaderParameter:()=>false,getProgramParameter:()=>false } as unknown as WebGL2RenderingContext;
    type Program = Parameters<NonNullable<WebGLRenderer['debug']['onShaderError']>>[1];
    renderer.debug.onShaderError!(gl, {} as Program, {} as WebGLShader, {} as WebGLShader);
    canvas.dispatchEvent(new Event('webglcontextlost'));
    expect(report).toHaveBeenCalledExactlyOnceWith({ code: 'shader-failed', detail: 'The browser could not draw the 3D materials.',
      shader:{program:'Link failed',vertex:'Compile failed',fragment:'Compile failed',vertexSource:'actual shader source',fragmentSource:'actual shader source',contextLost:false,vertexCompiled:false,fragmentCompiled:false,linked:false} });
  });

  it('removes its listener and restores an existing diagnostic callback on cleanup', () => {
    const canvas = new EventTarget() as HTMLCanvasElement;
    const previous = vi.fn();
    const renderer = { debug: { onShaderError: previous } } as unknown as WebGLRenderer;
    const report = vi.fn();
    const cleanup = watchGraphicsHealth(canvas, renderer, report);
    cleanup();
    canvas.dispatchEvent(new Event('webglcontextlost'));
    expect(report).not.toHaveBeenCalled();
    expect(renderer.debug.onShaderError).toBe(previous);
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { gzipSync } from 'node:zlib';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { compressedModelUrl, fetchLosslessModelBytes, loadLosslessGltf } from '../src/lossless-model-loader';

function fixture(): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(20), view = new DataView(bytes.buffer);
  view.setUint32(0, 0x46546c67, true); view.setUint32(4, 2, true); view.setUint32(8, bytes.length, true);
  bytes.set([2, 5, 7, 13, 21, 34, 55, 89], 12); return bytes;
}
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
describe('lossless model transport', () => {
  it('preserves root and module-prefixed model URLs, including query strings', () => {
    expect(compressedModelUrl('/river-duty/models/cabinet.glb?v=2')).toBe('/river-duty/models/lossless/cabinet.glb.gz?v=2');
    expect(compressedModelUrl('./models/cabinet.glb')).toBe('./models/lossless/cabinet.glb.gz');
  });
  it('recovers the exact original bytes without requesting the full-size asset', async () => {
    const original = fixture(); const compressed = Uint8Array.from(gzipSync(original));
    const request = vi.fn(async (_url: RequestInfo | URL) => new Response(compressed)); vi.stubGlobal('fetch', request);
    expect(new Uint8Array(await fetchLosslessModelBytes('/models/test.glb'))).toEqual(original);
    expect(request).toHaveBeenCalledTimes(1); expect(request.mock.calls[0][0]).toBe('/models/lossless/test.glb.gz');
  });
  it('accepts a companion already decoded by HTTP Content-Encoding', async () => {
    const original = fixture(); const request = vi.fn(async (_url: RequestInfo | URL) => new Response(original)); vi.stubGlobal('fetch', request);
    expect(new Uint8Array(await fetchLosslessModelBytes('/models/test.glb'))).toEqual(original);
    expect(request).toHaveBeenCalledTimes(1);
  });
  it('parses against the original model directory rather than the companion folder', async () => {
    const original = fixture(); vi.stubGlobal('fetch', vi.fn(async () => new Response(original)));
    const expected = {} as GLTF; const parse = vi.spyOn(GLTFLoader.prototype, 'parseAsync').mockResolvedValue(expected);
    expect(await loadLosslessGltf('/river-duty/models/test.glb')).toBe(expected);
    expect(parse).toHaveBeenCalledWith(original.buffer, '/river-duty/models/');
  });
  it.each([404, 503])('falls back when the companion returns %s', async status => {
    const original = fixture(); const request = vi.fn().mockResolvedValueOnce(new Response(null, { status })).mockResolvedValueOnce(new Response(original)); vi.stubGlobal('fetch', request);
    expect(new Uint8Array(await fetchLosslessModelBytes('/models/test.glb'))).toEqual(original);
    expect(request.mock.calls.map(call => call[0])).toEqual(['/models/lossless/test.glb.gz', '/models/test.glb']);
  });
  it('falls back after corrupt compressed bytes', async () => {
    const original = fixture(); const request = vi.fn().mockResolvedValueOnce(new Response(Uint8Array.from([0x1f, 0x8b, 0]))).mockResolvedValueOnce(new Response(original)); vi.stubGlobal('fetch', request);
    expect(new Uint8Array(await fetchLosslessModelBytes('/models/test.glb'))).toEqual(original);
  });
  it('uses the original directly without native decompression support', async () => {
    vi.stubGlobal('DecompressionStream', undefined); const request = vi.fn(async (_url: RequestInfo | URL) => new Response(fixture())); vi.stubGlobal('fetch', request);
    await fetchLosslessModelBytes('/models/test.glb'); expect(request.mock.calls[0][0]).toBe('/models/test.glb'); expect(request).toHaveBeenCalledTimes(1);
  });
  it('does not retry or start work for an aborted caller', async () => {
    const controller = new AbortController(); controller.abort(); const request = vi.fn(); vi.stubGlobal('fetch', request);
    await expect(fetchLosslessModelBytes('/models/test.glb', controller.signal)).rejects.toMatchObject({ name: 'AbortError' }); expect(request).not.toHaveBeenCalled();
  });
  it('does not hide an abort while the compressed request is running', async () => {
    const controller = new AbortController(); const request = vi.fn(async () => { controller.abort(); throw controller.signal.reason; }); vi.stubGlobal('fetch', request);
    await expect(fetchLosslessModelBytes('/models/test.glb', controller.signal)).rejects.toMatchObject({ name: 'AbortError' }); expect(request).toHaveBeenCalledTimes(1);
  });
  it('rejects an invalid original rather than passing HTML to the model parser', async () => {
    vi.stubGlobal('DecompressionStream', undefined); vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>not a model</html>')));
    await expect(fetchLosslessModelBytes('/models/test.glb')).rejects.toThrow('Invalid GLB');
  });
});

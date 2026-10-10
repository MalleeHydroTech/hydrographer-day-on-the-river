import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';

/** Companion assets retain the source model's exact bytes, materials and node graph. */
export function compressedModelUrl(modelUrl: string): string {
  if (!/\.glb(?:[?#]|$)/i.test(modelUrl)) throw new Error('Expected a GLB model URL.');
  return modelUrl.replace(/([^/?#]+\.glb)(?=[?#]|$)/i, 'lossless/$1.gz');
}

function isGlb(bytes: ArrayBuffer): boolean {
  if (bytes.byteLength < 12) return false;
  const header = new DataView(bytes);
  return header.getUint32(0, true) === 0x46546c67 && header.getUint32(4, true) === 2 && header.getUint32(8, true) === bytes.byteLength;
}

function checkAbort(signal?: AbortSignal): void {
  if (signal?.aborted) throw signal.reason ?? new DOMException('Aborted', 'AbortError');
}

/** Fetches compressed bytes when supported, with the original URL as a safe fallback. */
export async function fetchLosslessModelBytes(modelUrl: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  checkAbort(signal);
  if (typeof DecompressionStream !== 'undefined') {
    try {
      const response = await fetch(compressedModelUrl(modelUrl), { signal });
      if (!response.ok) throw new Error(`Compressed model unavailable (${response.status}).`);
      const encoded = await response.arrayBuffer();
      checkAbort(signal);
      // Some servers apply Content-Encoding themselves; do not decompress twice.
      if (isGlb(encoded)) return encoded;
      const header = new Uint8Array(encoded, 0, Math.min(encoded.byteLength, 2));
      if (header[0] !== 0x1f || header[1] !== 0x8b) throw new Error('Invalid gzip model.');
      const decoded = await new Response(new Blob([encoded]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
      checkAbort(signal);
      if (!isGlb(decoded)) throw new Error('Invalid decompressed GLB.');
      return decoded;
    } catch (error) {
      checkAbort(signal);
      // An older asset host can keep serving the original GLBs during rollout.
      if (error instanceof DOMException && error.name === 'AbortError') throw error;
    }
  }
  const response = await fetch(modelUrl, { signal });
  if (!response.ok) throw new Error(`Model unavailable (${response.status}).`);
  const bytes = await response.arrayBuffer();
  checkAbort(signal);
  if (!isGlb(bytes)) throw new Error('Invalid GLB model.');
  return bytes;
}

export async function loadLosslessGltf(modelUrl: string, signal?: AbortSignal): Promise<GLTF> {
  const bytes = await fetchLosslessModelBytes(modelUrl, signal);
  // Preserve the original resource base even though the companion lives below it.
  const resourcePath = modelUrl.slice(0, modelUrl.lastIndexOf('/') + 1);
  checkAbort(signal);
  return new GLTFLoader().parseAsync(bytes, resourcePath);
}

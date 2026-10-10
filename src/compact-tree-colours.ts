import * as T from 'three';

/** Retain the authored 16-bit linear colour precision without float buffers.
 * Out-of-range or non-finite channels keep their original representation;
 * packing must never clamp an authored colour. The input remains untouched. */
export function compactTreeColourAttribute(source: T.BufferAttribute): T.BufferAttribute {
  if (source.itemSize !== 3) throw new Error('Tree colour packing needs RGB channels.');
  const values = new Uint16Array(source.count * 3);
  for (let vertex = 0; vertex < source.count; vertex++) {
    for (let channel = 0; channel < 3; channel++) {
      const value = source.getComponent(vertex, channel);
      if (!Number.isFinite(value) || value < 0 || value > 1) return source;
      values[vertex * 3 + channel] = Math.round(value * 65535);
    }
  }
  const packed = new T.BufferAttribute(values, 3, true);
  packed.name = source.name;
  packed.setUsage(source.usage);
  return packed;
}

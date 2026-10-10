#!/usr/bin/env node
/** Audits source GLBs and creates byte-preserving gzip companions. No packages or network. */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync, lstatSync } from 'node:fs';
import { resolve, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync, gunzipSync } from 'node:zlib';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../public/models');
const target = resolve(root, 'lossless');
const manifestPath = resolve(target, 'lossless-model-manifest.json');
export const startupModels = Object.freeze(['river-duty-kit.glb', 'native-wildlife.glb', 'river-understorey.glb', 'oss-pc1-field-lod.glb', 'surfbee-adcp.glb', 'hydrographer-hands-boots-20261005.glb', 'eucalypt-canopy.glb', 'station-cabinet.glb', 'wtw-cond3310-field-meter.glb', 'river-understorey-lod.glb','murray-cod-realism.glb']);
const modelNames = Object.freeze([...startupModels, 'oss-pc1-field.glb']);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
function plain(path) {
  for (let cursor = path; ; cursor = dirname(cursor)) {
    if (existsSync(cursor) && lstatSync(cursor).isSymbolicLink()) throw Error(`Refusing linked path: ${cursor}`);
    if (cursor === dirname(cursor)) return path;
  }
}
function inspectGlb(bytes) {
  if (bytes.readUInt32LE(0) !== 0x46546c67 || bytes.readUInt32LE(4) !== 2 || bytes.readUInt32LE(8) !== bytes.length) throw Error('Invalid GLB header.');
  let document, binary;
  for (let offset = 12; offset < bytes.length;) {
    const length = bytes.readUInt32LE(offset), type = bytes.readUInt32LE(offset + 4);
    if (offset + length + 8 > bytes.length) throw Error('Invalid GLB chunk length.');
    const chunk = bytes.subarray(offset + 8, offset + 8 + length);
    if (type === 0x4e4f534a) document = JSON.parse(chunk.toString('utf8'));
    if (type === 0x004e4942) binary = chunk;
    offset += length + 8;
  }
  if (!document || !binary) throw Error('Expected embedded GLB JSON and binary chunks.');
  const images = (document.images ?? []).map((image, index) => {
    if (image.bufferView === undefined) return { index, name: image.name, uri: image.uri, external: true };
    const view = document.bufferViews[image.bufferView], start = view.byteOffset ?? 0;
    if (view.buffer !== 0 || start + view.byteLength > binary.length) throw Error('Invalid image buffer view.');
    const content = binary.subarray(start, start + view.byteLength);
    return { index, name: image.name, mimeType: image.mimeType, bytes: content.length, sha256: sha(content) };
  });
  return { roots: document.scenes[document.scene ?? 0].nodes.map(index => document.nodes[index].name), meshes: document.meshes?.length ?? 0, materials: document.materials?.length ?? 0, images };
}
export function prepareLosslessModels({ write = false } = {}) {
  plain(root); plain(target);
  if (write) mkdirSync(target, { recursive: true });
  const models = modelNames.map(name => {
    const path = plain(resolve(root, name)), original = readFileSync(path);
    const compressed = gzipSync(original, { level: 9 });
    const restored = gunzipSync(compressed);
    if (!restored.equals(original)) throw Error(`Lossless readback failed: ${name}`);
    const compressedName = `${name}.gz`;
    if (write) {
      const output = plain(resolve(target, compressedName));
      writeFileSync(output, compressed);
      if (!gunzipSync(readFileSync(output)).equals(original)) throw Error(`Written gzip differs: ${name}`);
      if (sha(readFileSync(path)) !== sha(original)) throw Error(`Original changed while writing: ${name}`);
    }
    return { source: `models/${name}`, derived: `models/lossless/${compressedName}`, startup: startupModels.includes(name), originalBytes: original.length, originalSha256: sha(original), compressedBytes: compressed.length, compressedSha256: sha(compressed), savedBytes: original.length - compressed.length, ...inspectGlb(original) };
  });
  const imageGroups = new Map();
  for (const model of models) for (const image of model.images) if (!image.external) {
    const group = imageGroups.get(image.sha256) ?? { sha256: image.sha256, bytesEach: image.bytes, uses: [] };
    group.uses.push(`${basename(model.source)}:${image.name ?? image.index}`); imageGroups.set(image.sha256, group);
  }
  const sum = (records, field) => records.reduce((total, model) => total + model[field], 0);
  const startup = models.filter(model => model.startup), originalBytes = sum(startup, 'originalBytes'), compressedBytes = sum(startup, 'compressedBytes');
  const result = {
    format: 'river-duty-lossless-models-v1', generator: '3d/scripts/prepare-lossless-models.mjs', generatorSha256: sha(readFileSync(fileURLToPath(import.meta.url))),
    compression: 'gzip, level 9, deterministic header; decompressed bytes exactly equal source GLB',
    measurementLimit: 'Asset byte counts, not measured browser start time. Existing HTTP content encoding can reduce the incremental network saving.',
    startup: { modelCount: startup.length, originalBytes, compressedBytes, savedBytes: originalBytes - compressedBytes, reductionPercent: Number(((1 - compressedBytes / originalBytes) * 100).toFixed(2)) },
    allModels: { modelCount: models.length, originalBytes: sum(models, 'originalBytes'), compressedBytes: sum(models, 'compressedBytes') },
    embeddedImageCopies: models.reduce((total, model) => total + model.images.length, 0),
    uniqueEmbeddedImages: imageGroups.size,
    exactDuplicateImageBytes: [...imageGroups.values()].reduce((total, group) => total + group.bytesEach * (group.uses.length - 1), 0),
    duplicateImages: [...imageGroups.values()].filter(group => group.uses.length > 1), models,
  };
  if (write) writeFileSync(manifestPath, `${JSON.stringify(result, null, 2)}\n`);
  return result;
}
/** An alternate manifest supports isolated read-only checks; asset roots stay fixed. */
export function verifyLosslessModels({ manifestFile = manifestPath } = {}) {
  const manifest = JSON.parse(readFileSync(plain(resolve(manifestFile)), 'utf8'));
  if (!manifest || manifest.format !== 'river-duty-lossless-models-v1' || manifest.generator !== '3d/scripts/prepare-lossless-models.mjs') throw Error('Unexpected lossless model manifest.');
  if (manifest.generatorSha256 !== sha(readFileSync(fileURLToPath(import.meta.url)))) throw Error('Generator changed; regenerate the manifest.');
  if (!Array.isArray(manifest.models) || manifest.models.length !== modelNames.length) throw Error(`Expected exactly ${modelNames.length} model entries.`);
  const expected = new Map(modelNames.map(name => [`models/${name}`, {
    name, derived: `models/lossless/${name}.gz`, startup: startupModels.includes(name),
  }]));
  const seen = new Set();
  // Validate the whole inventory before reading any asset named by an entry.
  for (const model of manifest.models) {
    const asset = model && expected.get(model.source);
    if (!asset || model.derived !== asset.derived) throw Error('Unexpected manifest path.');
    if (seen.has(model.source)) throw Error(`Duplicate model entry: ${model.source}`);
    if (model.startup !== asset.startup) throw Error(`Incorrect startup model: ${model.source}`);
    seen.add(model.source);
  }
  let originalBytes = 0, compressedBytes = 0, startupOriginalBytes = 0, startupCompressedBytes = 0;
  for (const model of manifest.models) {
    const { name } = expected.get(model.source);
    const source = readFileSync(plain(resolve(root, name)));
    const compressed = readFileSync(plain(resolve(target, `${name}.gz`)));
    if (source.length !== model.originalBytes || sha(source) !== model.originalSha256 || compressed.length !== model.compressedBytes || sha(compressed) !== model.compressedSha256 || !gunzipSync(compressed).equals(source)) throw Error(`Model verification failed: ${model.source}`);
    if (model.savedBytes !== source.length - compressed.length) throw Error(`Incorrect model byte saving: ${model.source}`);
    originalBytes += source.length; compressedBytes += compressed.length;
    if (model.startup) { startupOriginalBytes += source.length; startupCompressedBytes += compressed.length; }
  }
  const startup = {
    modelCount: startupModels.length, originalBytes: startupOriginalBytes, compressedBytes: startupCompressedBytes,
    savedBytes: startupOriginalBytes - startupCompressedBytes,
    reductionPercent: Number(((1 - startupCompressedBytes / startupOriginalBytes) * 100).toFixed(2)),
  };
  const allModels = { modelCount: modelNames.length, originalBytes, compressedBytes };
  for (const [section, values] of Object.entries({ startup, allModels })) {
    for (const [field, value] of Object.entries(values)) {
      if (manifest[section]?.[field] !== value) throw Error(`Incorrect ${section}.${field} total.`);
    }
  }
  return { verified: true, models: modelNames.length, startup, originalsUnchanged: true };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.some(arg => !['--write', '--verify'].includes(arg)) || (args.includes('--write') && args.includes('--verify'))) throw Error('Use no arguments to audit, --write to prepare, or --verify for exact readback.');
  const result = args.includes('--verify') ? verifyLosslessModels() : prepareLosslessModels({ write: args.includes('--write') });
  console.log(JSON.stringify(args.includes('--write') ? { written: true, manifest: manifestPath, startup: result.startup, allModels: result.allModels, exactDuplicateImageBytes: result.exactDuplicateImageBytes } : result, null, 2));
}

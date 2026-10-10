import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
const folder=resolve(import.meta.dirname,'../src/domain');
const provenance=JSON.parse(readFileSync(resolve(folder,'PROVENANCE.json'),'utf8'));
if(provenance.kind === 'browser-domain-fork' && (!provenance.upstream?.hashes || !provenance.basis)) {
  throw new Error('The browser domain fork must retain its upstream source hashes and the reason for divergence.');
}
for(const [name,expected] of Object.entries(provenance.hashes)){
  const actual=createHash('sha256').update(readFileSync(resolve(folder,name))).digest('hex');
  if(actual!==expected)throw new Error(`Domain provenance differs for ${name}; review and record intentional changes.`);
}
console.log(provenance.kind === 'browser-domain-fork'
  ? `All ${Object.keys(provenance.hashes).length} browser domain modules match the reviewed fork hashes. Original upstream fingerprints are retained; this is not an unchanged vendored copy.`
  : `All ${Object.keys(provenance.hashes).length} vendored domain modules match their recorded source hashes.`);

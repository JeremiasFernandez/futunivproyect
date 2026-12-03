import { STORES, UniverseState } from '../core/state.js';
import { checkInvariants } from '../core/invariants.js';
import { SCHEMA_VERSION } from '../core/constants.js';

export function validateSnapshot(data) {
  if(!data?.meta || !Number.isInteger(data.meta.schemaVersion) || data.meta.schemaVersion<1 || data.meta.schemaVersion>SCHEMA_VERSION ||
    typeof data.meta.name!=='string' || !data.meta.name.trim() || typeof data.meta.seed!=='string' || !Number.isSafeInteger(data.meta.seq))
    throw new Error('Configuración de universo inválida o incompatible.');
  for(const key of STORES){
    const rows=data[key];
    if(!Array.isArray(rows)||rows.some(r=>typeof r?.id!=='string'||!r.id)||new Set(rows.map(r=>r.id)).size!==rows.length)
      throw new Error('Colección inválida: '+key);
  }
  if(!data.meta.config || typeof data.meta.config!=='object' || Array.isArray(data.meta.config))
    throw new Error('Configuración de universo inválida.');
  for(const entity of [...data.teams,...data.persons,...data.competitions]){
    if(typeof entity.name!=='string' || !entity.name.trim())throw new Error('Hay un integrante o una competición sin nombre.');
  }
  for(const season of data.seasons){
    if(!['setup','active','finished'].includes(season.status) || !Array.isArray(season.participantIds) ||
       !season.config || (season.status!=='setup' && !season.structure) ||
       new Set(season.participantIds).size!==season.participantIds.length)
      throw new Error('La temporada tiene datos incompatibles.');
  }
  const errors=checkInvariants(new UniverseState(data.meta,data));
  if(errors.length)throw new Error(errors[0]);
}

function base64(bytes) {
  let chars='';
  for(let i=0;i<bytes.length;i+=16384)chars+=String.fromCharCode(...bytes.subarray(i,i+16384));
  return btoa(chars);
}
async function digest(bytes){
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  return base64(new Uint8Array(hash));
}

export async function encodeSeed(file,kind) {
  const raw = new TextEncoder().encode(JSON.stringify({kind,file}));
  const gzip = typeof CompressionStream==='function';
  const bytes=gzip?new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()):raw;
  return ['TLZ1',gzip?'gz':'json',await digest(bytes),base64(bytes)].join('.');
}
export async function decodeSeed(text) {
  try {
    const parts=text.trim().split('.');
    const [tag,codec,hash,body]=parts;
    if(parts.length!==4 || tag!=='TLZ1' || !['gz','json'].includes(codec))throw new Error();
    const bytes=Uint8Array.from(atob(body),c=>c.charCodeAt(0));
    if(await digest(bytes)!==hash)throw new Error();
    const raw=codec==='gz'?await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text():new TextDecoder().decode(bytes);
    const result=JSON.parse(raw);
    if(!['initial','full'].includes(result.kind))throw new Error();
    return result;
  } catch {throw new Error('La seed está incompleta, dañada o es incompatible.');}
}

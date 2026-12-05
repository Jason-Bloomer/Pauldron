import { zipSync, strToU8 } from 'fflate';

// Works in three places:
//  * a normal browser tab (classic <a download>),
//  * inside a claude.ai artifact (sandboxed: uses the host's `downloads` capability, which
//    only accepts certain extensions, so .stl files are wrapped in a .zip there),
//  * offline from the single-file build.
let hostDownloads; // undefined = not probed, null = not available
const HOST_OK = new Set(['json', 'zip', 'txt', 'csv', 'png', 'md', 'html', 'svg', 'pdf']);

export function probeHost() {
  if (hostDownloads !== undefined) return Promise.resolve(hostDownloads);
  const c = typeof window !== 'undefined' ? window.claude : null;
  if (!c?.use) { hostDownloads = null; return Promise.resolve(null); }
  return Promise.race([
    c.use('downloads').catch(() => null),
    new Promise(r => setTimeout(() => r(null), 10000)),
  ]).then(d => (hostDownloads = d ?? null));
}

export const isSandboxedHost = () => !!hostDownloads;

/** data: string | ArrayBuffer | Uint8Array */
export const desktop = typeof window !== 'undefined' ? window.pauldronDesktop ?? null : null;

export async function saveFile(filename, data) {
  const ext = filename.split('.').pop().toLowerCase();
  // Desktop app: native "Save as…" dialog, any file type.
  if (desktop) return desktop.saveFile(filename, toU8(data));
  if (hostDownloads === undefined) await probeHost();
  if (hostDownloads) {
    let name = filename, payload = data;
    if (ext === 'pauldron') name = filename + '.json'; // sandboxed hosts only accept common types
    else if (!HOST_OK.has(ext)) {
      payload = zipSync({ [filename]: toU8(data) });
      name = filename.replace(/\.[^.]+$/, '') + '.zip';
    }
    try {
      await hostDownloads.save({ filename: name, data: payload instanceof Uint8Array ? payload : toU8(payload) });
      return { ok: true, name };
    } catch (e) {
      if (e?.code === 'declined') return { ok: false, declined: true };
      throw new Error(e?.message || 'Download was blocked');
    }
  }
  const blob = new Blob([toU8(data)], { type: mimeFor(ext) });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return { ok: true, name: filename };
}

export function makeZip(files) {
  const entries = {};
  for (const [name, data] of Object.entries(files)) entries[name] = toU8(data);
  return zipSync(entries, { level: 6 });
}

function toU8(d) {
  if (typeof d === 'string') return strToU8(d);
  if (d instanceof Uint8Array) return d;
  if (d instanceof ArrayBuffer) return new Uint8Array(d);
  if (ArrayBuffer.isView(d)) return new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
  throw new Error('Unsupported data');
}
function mimeFor(ext) {
  return { stl: 'model/stl', json: 'application/json', pauldron: 'application/json', zip: 'application/zip', txt: 'text/plain', csv: 'text/csv', png: 'image/png' }[ext] ?? 'application/octet-stream';
}

export function pickFiles(accept, multiple = true) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = accept; input.multiple = multiple;
    input.style.display = 'none';
    input.addEventListener('change', () => { resolve([...input.files]); input.remove(); });
    document.body.appendChild(input);
    input.click();
  });
}

export const safeName = (s) => (s || 'part').replace(/[^\p{L}\p{N} ._-]+/gu, '').trim().replace(/\s+/g, '_') || 'part';

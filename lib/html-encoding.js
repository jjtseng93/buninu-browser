import {MIMEType} from 'node:util';

const Decoder = globalThis.TextDecoder;
const space = c => c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f';
const replacement = new Set(['replacement','csiso2022kr','hz-gb-2312','iso-2022-cn','iso-2022-cn-ext','iso-2022-kr']);
function label(value) {
  if (value == null) return null;
  const name = String(value).replace(/^[\t\n\r\f ]+|[\t\n\r\f ]+$/g,'').toLowerCase();
  if (replacement.has(name)) return 'replacement';
  if (name === 'x-user-defined') return name;
  try { return new Decoder(name).encoding; } catch { return null; }
}

// HTML's byte prescan is deliberately separate from DOM parsing: only the
// first 1024 bytes participate, comments and quoted attributes are skipped,
// and character references in attributes are not expanded here.
function prescan(bytes) {
  const text = String.fromCharCode(...bytes.subarray(0,1024));
  let at = 0;
  while (at < text.length) {
    at = text.indexOf('<',at);
    if (at < 0) break;
    if (text.startsWith('<!--',at)) {
      const end = text.indexOf('-->',at+4);
      if (end < 0) break;
      at = end+3; continue;
    }
    at++;
    if (!/[a-zA-Z/!?]/.test(text[at] ?? '')) continue;
    const start = at;
    while (at < text.length && !space(text[at]) && text[at] !== '>' && text[at] !== '/') at++;
    const meta = text.slice(start,at).toLowerCase() === 'meta';
    const attrs = new Map();
    while (at < text.length && text[at] !== '>') {
      if (space(text[at]) || text[at] === '/') { at++; continue; }
      const begin = at;
      while (at < text.length && !space(text[at]) && !['=','>','/'].includes(text[at])) at++;
      const name = text.slice(begin,at).toLowerCase();
      while (space(text[at])) at++;
      let value = '';
      if (text[at] === '=') {
        at++; while (space(text[at])) at++;
        const quote = text[at];
        if (quote === '"' || quote === "'") {
          const valueStart = ++at;
          while (at < text.length && text[at] !== quote) at++;
          value = text.slice(valueStart,at); if (at < text.length) at++;
        } else {
          const valueStart = at;
          while (at < text.length && !space(text[at]) && text[at] !== '>') at++;
          value = text.slice(valueStart,at);
        }
      }
      if (!attrs.has(name)) attrs.set(name,value);
    }
    at++;
    if (!meta) continue;
    let selected = null, needsPragma = false;
    for (const [name,value] of attrs) {
      if (name === 'charset') { selected = label(value); needsPragma = false; }
      else if (name === 'content' && selected === null) {
        const match = /charset[\t\n\r\f ]*=[\t\n\r\f ]*(?:"([^"]*)"|'([^']*)'|([^\t\n\r\f ;]*))/i.exec(value);
        if (match) { selected = label(match[1] ?? match[2] ?? match[3]); needsPragma = true; }
      }
    }
    if (!selected || needsPragma && attrs.get('http-equiv')?.toLowerCase() !== 'content-type') continue;
    if (selected === 'utf-16le' || selected === 'utf-16be') return 'utf-8';
    if (selected === 'x-user-defined') return 'windows-1252';
    return selected;
  }
  return null;
}

export function decodeHTML(buffer, contentType = '', fallback = 'utf-8') {
  const bytes = ArrayBuffer.isView(buffer) ? new Uint8Array(buffer.buffer,buffer.byteOffset,buffer.byteLength) : new Uint8Array(buffer);
  let encoding = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 'utf-8'
    : bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le'
    : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : null;
  if (!encoding) {
    try { encoding = label(new MIMEType(contentType).params.get('charset')); } catch {}
  }
  encoding ??= prescan(bytes) ?? label(fallback) ?? 'utf-8';
  let source;
  if (encoding === 'replacement') source = bytes.length ? '\ufffd' : '';
  else if (encoding === 'x-user-defined') {
    source = ''; for (const byte of bytes) source += String.fromCharCode(byte < 128 ? byte : byte + 0xf700);
  } else source = new Decoder(encoding).decode(bytes);
  return {source,encoding};
}

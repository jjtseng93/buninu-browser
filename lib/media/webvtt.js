// Parse the timing and payload of WebVTT cues. Keep cue markup as text until
// the consumer requests a cue fragment or paints an active subtitle.
function timestampParts(text) {
  const match = /^(?:(\d+):)?(\d{2}):(\d{2})\.(\d{3})$/.exec(text);
  return match && Number(match[2]) < 60 && Number(match[3]) < 60 ? match : null;
}

export function cueTimestampText(text) {
  const parts = timestampParts(text);
  if (!parts) return null;
  const hours = (parts[1] ?? '').replace(/^0+/, '').padStart(2, '0');
  return `${hours}:${parts[2]}:${parts[3]}.${parts[4]}`;
}

function timestamp(text) {
  const match = timestampParts(text);
  if (!match) return NaN;
  return Number(match[1] ?? 0) * 3600 + Number(match[2]) * 60
    + Number(match[3]) + Number(match[4]) / 1000;
}

function percentage(value) {
  if (!/^\d+(?:\.\d+)?%$/.test(value)) return null;
  const n = Number.parseFloat(value);
  return n <= 100 ? n : null;
}

function collectRegion(lines, first, end, regions) {
  const data = {id:''};
  for (let i = first; i < end; i++) {
    for (const token of lines[i].split(/[ \t\f]+/)) {
      const colon = token.indexOf(':');
      if (colon <= 0 || colon === token.length - 1) continue;
      const key = token.slice(0, colon), value = token.slice(colon + 1);
      if (key === 'id') data.id = value;
      else if (key === 'width') {
        const width = percentage(value);
        if (width !== null) data.width = width;
      }
      else if (key === 'lines' && /^\d+$/.test(value)) data.lines = Number(value) >>> 0;
      else if (key === 'scroll' && value === 'up') data.scroll = value;
      else if (key === 'regionanchor' || key === 'viewportanchor') {
        const parts = value.split(',');
        if (parts.length !== 2) continue;
        const x = percentage(parts[0]), y = percentage(parts[1]);
        if (x === null || y === null) continue;
        const prefix = key === 'regionanchor' ? 'regionAnchor' : 'viewportAnchor';
        data[prefix+'X'] = x;
        data[prefix+'Y'] = y;
      }
    }
  }
  if (data.id) regions.set(data.id, data);
}

// File settings have stricter grammars than the JavaScript setters. Validate
// the entire token before changing even one part of a compound setting.
export function applyCueSettings(cue, settings, regions) {
  for (const token of settings.split(/[ \t\f]+/)) {
    const colon = token.indexOf(':');
    if (colon <= 0 || colon === token.length - 1) continue;
    const key = token.slice(0, colon), value = token.slice(colon + 1);
    if (key === 'region') cue.region = regions.get(value) ?? null;
    else if (key === 'vertical' && (value === 'rl' || value === 'lr')) {
      cue.vertical = value;
      cue.region = null;
    } else if (key === 'align' && /^(?:start|center|end|left|right)$/.test(value)) cue.align = value;
    else if (key === 'size') {
      const size = percentage(value);
      if (size === null) continue;
      cue.size = size;
      if (size !== 100) cue.region = null;
    } else if (key === 'line' || key === 'position') {
      const [part, align, extra] = value.split(',', 3);
      if (extra !== undefined) continue;
      const percent = percentage(part);
      if (key === 'line') {
        if (align !== undefined && !/^(?:start|center|end)$/.test(align)) continue;
        if (percent === null && !/^-?\d+(?:\.\d+)?$/.test(part)) continue;
        const line = percent ?? Number(part);
        if (!Number.isFinite(line)) continue;
        cue.line = line || 0;
        cue.snapToLines = percent === null;
        if (align !== undefined) cue.lineAlign = align;
        cue.region = null;
      } else {
        if (percent === null || align !== undefined && !/^(?:line-left|center|line-right)$/.test(align)) continue;
        cue.position = percent;
        if (align !== undefined) cue.positionAlign = align;
      }
    }
  }
}

export function parseWebVTT(source, regions = null, decoded = false) {
  // Response.text() has already consumed one leading UTF-8 signature.
  if (!decoded) source = source.replace(/^\uFEFF/, '');
  const lines = source.replace(/\r\n?/g, '\n').replace(/\0/g, '\uFFFD').split('\n');
  if (!/^WEBVTT(?:[ \t].*)?$/.test(lines[0])) return null;
  const cues = [];
  let id = '', cue = null, inHeader = true, blockLines = 0;
  for (let i = 1; i <= lines.length; i++) {
    const line = lines[i];
    if (regions && !inHeader && !cue && !cues.length && !blockLines && /^REGION[ \t\f]*$/.test(line)) {
      let end = i + 1;
      while (lines[end] && !lines[end].includes('-->')) end++;
      if (!lines[end]) {
        collectRegion(lines, i + 1, end, regions);
        i = end;
        continue;
      }
    }
    // A timing line starts a new cue even without a blank separator. A
    // single preceding line in a block becomes its identifier, including
    // "NOTE ...". Longer non-cue blocks are discarded as a unit.
    if (!line || line.includes('-->') && (cue || blockLines > 1)) {
      if (cue) cues.push({...cue, text: cue.text.join('\n')});
      cue = null;
      id = '';
      if (!line) {
        inHeader = false;
        blockLines = 0;
        continue;
      }
    }
    if (line.includes('-->')) {
      blockLines = 0;
      inHeader = false;
      const match = /^[ \t\f]*([0-9:.]+)[ \t\f]*-->[ \t\f]*((?:\d+:)?\d\d:\d\d\.\d{3})[ \t\f]*(.*)$/.exec(line);
      const startTime = match && timestamp(match[1]), endTime = match && timestamp(match[2]);
      if (Number.isFinite(startTime) && Number.isFinite(endTime)) {
        cue = {id, startTime, endTime, settings: match[3] ?? '', text: []};
      }
      id = '';
    } else if (cue) cue.text.push(line);
    else if (!inHeader) {
      blockLines++;
      id = line;
    }
  }
  return cues;
}

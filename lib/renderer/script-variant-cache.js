import { safeLiteral } from './script-rewrite.js';

// Compare every source code unit outside a bounded number of substitutions.
// Entries are deliberately conservative: this is a fallback for an exact
// cache miss, and any unproved text difference reverts to ordinary parsing.
export function planClassicLiteralReuse(source, oldSource, spans) {
  const replacements=[];
  let before=0, after=0, cursor=0;
  const nextSpan = typeof spans === 'function' ? spans : position => {
    while (spans[cursor]?.[1] < position) cursor++;
    return spans[cursor++];
  };
  while (before < oldSource.length && after < source.length) {
    const unchanged = sharedPrefix(oldSource, before, source, after);
    before += unchanged;
    after += unchanged;
    if (before === oldSource.length || after === source.length) break;
    // An append to the literal body can first differ at the old token's end.
    const next = nextSpan(before);
    if (!next || next[0] > before || replacements.length >= 64) return null;
    const [start, end, out, kind] = next;
    const from = after - (before - start);
    const to = literalEnd(source, from, kind);
    if (to < after || source[to] !== oldSource[end]) return null;
    const original = oldSource.slice(start, end);
    const replacement = source.slice(from, to);
    if (safeLiteral(original) !== kind || safeLiteral(replacement) !== kind) return null;
    replacements.push({out, original, replacement});
    before = end;
    after = to;
  }
  return before === oldSource.length && after === source.length ? replacements : null;
}

export function applyClassicLiteralReuse(prepared, replacements) {
  const result = [];
  let offset = 0;
  for (const {out, original, replacement} of replacements) {
    const end = out + original.length;
    if (out < offset || prepared.code.slice(out, end) !== original) return null;
    result.push(prepared.code.slice(offset, out), replacement);
    offset = end;
  }
  result.push(prepared.code.slice(offset));
  return {code:result.join(''), parsed:prepared.parsed, strict:prepared.strict};
}

function sharedPrefix(left, i, right, j) {
  const maximum = Math.min(left.length - i, right.length - j);
  let count = 0;
  const block = 16384;
  while (count + block <= maximum && left.slice(i + count, i + count + block) === right.slice(j + count, j + count + block))
    count += block;
  let upper = Math.min(maximum, count + block);
  while (count < upper) {
    const guess = (count + upper + 1) >>> 1;
    if (left.slice(i + count, i + guess) === right.slice(j + count, j + guess)) count = guess;
    else upper = guess - 1;
  }
  return count;
}

const DECIMAL = /[0-9]{1,2048}/y;
const HEX = /0[xX][0-9A-Fa-f]{1,2046}/y;
function literalEnd(source, start, kind) {
  if (kind === '"' || kind === "'") {
    if (source[start] !== kind) return -1;
    const end = source.indexOf(kind, start + 1);
    return end >= 0 && end - start < 2048 ? end + 1 : -1;
  }
  const pattern = kind === 'number' ? DECIMAL : HEX;
  pattern.lastIndex = start;
  return pattern.test(source) ? pattern.lastIndex : -1;
}

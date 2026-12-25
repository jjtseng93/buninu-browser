import {lineBoundaries, lineClasses} from './line-break-data.js';
import {inheritedLanguage} from '../happy-dom/selector-language.js';

function lookup(cp) {
  let lo=0, hi=lineBoundaries.length;
  while (lo+1<hi) {
    const mid=(lo+hi)>>>1;
    if ((lineBoundaries[mid]>>>5) <= cp) lo=mid;
    else hi=mid;
  }
  return lineClasses[lineBoundaries[lo]&31];
}
const ascii=Array.from({length:128},(_,cp)=>lookup(cp));
const centered=new Set([0x30fb,0xff1a,0xff1b,0xff65,0x203c,0x2047,0x2048,0x2049,0xff01,0xff1f]);
const iteration=new Set([0x3005,0x303b,0x309d,0x309e,0x30fd,0x30fe]);
const noStart=new Set(['CL','EX','IS','SY','BA','HH','HY','NS','QU']);
const word=new Set(['AL','NU','ID','CJ']);
function cjk(run) {
  return run.cjk ??= /^(?:ja|zh|yue)(?:-|$)/i.test(inheritedLanguage(run.domNode) ?? '');
}

// Pair rules at existing grapheme boundaries. CSS Text §5.2 tailors UAX #14
// for the language of the text and the requested strictness.
function allowed(left, right, cp, prev, run) {
  if (left==='ZW') return true;
  if (right==='ZW' || left==='WJ' || right==='WJ' || left==='GL' || right==='GL') return false;
  if (left==='OP' || left==='QU' || left==='BB') return false;
  const loose=run.style?.lineBreak==='loose';
  const breaking=run.style?.wordBreak;
  if (cp===0x301c || cp===0x30a0) return run.style?.lineBreak!=='strict' && cjk(run);
  if (cp===0x2010 || cp===0x2013) return loose && (left==='ID' || breaking==='break-all');
  if (right==='CJ' || right==='IN' || iteration.has(cp)) return loose;
  if (centered.has(cp) || right==='PO') return loose && cjk(run);
  if (noStart.has(right)) return false;
  if (left==='PR') return loose && cjk(prev);
  if (left==='B2' && right==='B2') return false;
  if (left==='HY' && right==='NU') return false;
  if (left==='BA' || left==='HH' || left==='HY' || left==='B2' || right==='B2' || right==='BB') return true;
  if (breaking==='keep-all' && word.has(left) && word.has(right)) return false;
  return left==='ID' || left==='CJ' || right==='ID' || breaking==='break-all' && word.has(left) && word.has(right);
}

export function unicodeOpportunities(graphemes, runAt, opportunities) {
  let prev, left;
  for (const {segment,index} of graphemes) {
    const run=runAt[index], cp=segment.codePointAt(0);
    let right=cp<128 ? ascii[cp] : lookup(cp);
    // A typographic unit can end with a spacing mark whose own class
    // provides a break after the cluster (e.g. Tibetan RNAM BCAD).
    if (segment.length>1 && right==='AL' && lookup(segment.charCodeAt(segment.length-1))==='BA') right='BA';
    if (run.wrap) {
      if (run.kind!=='text') {
        opportunities.add(index);
        opportunities.add(index+segment.length);
      } else if (segment===' ') {
        opportunities.add(index+1);
        if (run.style?.lineBreak==='anywhere' && run.style?.whiteSpace==='break-spaces') opportunities.add(index);
      } else if (prev?.wrap && (run.style?.lineBreak==='anywhere' || allowed(left,right,cp,prev,run))) {
        opportunities.add(index);
      }
    }
    prev=run;
    left=right;
  }
}

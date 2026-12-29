import {createViewportMediaMatcher,mediaLength,mediaConditionMatches} from '../style/computed-style.js';
import {parseCSSComponentValues,stripCSSComments} from '../style/css-value-tokens.js';

// HTML §4.8.4.3.10. A comma can be part of a URL (especially a data URL).
// Only trailing commas or commas outside descriptor parentheses separate
// candidates. Invalid descriptors discard that candidate alone.
const whitespace = c => c === ' ' || c === '\t' || c === '\n' || c === '\f' || c === '\r';
function candidate(url, descriptors) {
  let width, height, density;
  for (const part of descriptors) {
    const number = Number(part.slice(0,-1));
    if (/^\d+w$/.test(part)) {
      if (width != null || density != null || !number) return;
      width = number;
    } else if (/^\d+h$/.test(part)) {
      if (height != null || density != null || !number) return;
      height = number;
    } else if (/^-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?x$/.test(part)) {
      if (density != null || width != null || height != null || number < 0) return;
      density = number;
    } else return;
  }
  if (height != null && width == null) return;
  return width == null ? {url,density:density ?? 1} : {url,width};
}

export function parseSrcset(text) {
  const out=[];
  for (let i=0; i<text.length;) {
    while (i<text.length && (whitespace(text[i]) || text[i] === ',')) i++;
    if (i===text.length) break;
    const start=i;
    while (i<text.length && !whitespace(text[i])) i++;
    const url=text.slice(start,i);
    if (url.endsWith(',')) {
      out.push({url:url.replace(/,+$/,''),density:1});
      continue;
    }
    const parts=[];
    let part='', parens=false;
    while (i<text.length) {
      const c=text[i++];
      if (!parens && c === ',') break;
      if (!parens && whitespace(c)) {
        if (part) { parts.push(part); part=''; }
        continue;
      }
      if (c === '(') parens=true;
      if (c === ')') parens=false;
      part+=c;
    }
    if (part) parts.push(part);
    const item=candidate(url,parts);
    if (item) out.push(item);
  }
  return out;
}

const matches = createViewportMediaMatcher();
// CSS component lists preserve commas inside blocks, strings and escapes.
// A malformed item (including a stray close) must not discard later sizes.
function* sizeItems(raw) {
  const text=stripCSSComments(raw);
  let start=0, quote='';
  const closing=[];
  for (let i=0;i<text.length;i++) {
    const c=text[i];
    if (c==='\\') { i++; continue; }
    if (quote) {
      if (c===quote || c==='\n' || c==='\f' || c==='\r') quote='';
    } else if (c==="'" || c==='"') quote=c;
    else if (c==='(' || c==='[' || c==='{') closing.push(c==='('?')':c==='['?']':'}');
    else if (c===closing.at(-1)) closing.pop();
    else if (!closing.length && c===',') {
      yield text.slice(start,i);
      start=i+1;
    }
  }
  yield text.slice(start);
}

export function hasAutoSizes(image) {
  return image?.tagName==='IMG' && /^auto(?:,|$)/i.test(image.getAttribute('sizes') ?? '');
}

function sourceSize(sizes, viewport, image) {
  if (!sizes) return viewport.width;
  for (const item of sizeItems(sizes)) {
    const tokens=parseCSSComponentValues(item,true,true)?.tokens;
    const last=tokens?.pop();
    if (!last) continue;
    if (tokens.length && !mediaConditionMatches(tokens,viewport)) continue;
    if (last.kind==='ident' && last.value.toLowerCase()==='auto') {
      if (!hasAutoSizes(image) || image.getAttribute('loading')?.toLowerCase()!=='lazy') continue;
      const width=image.isConnected ? viewport.autoImageWidths?.get(image) : undefined;
      if (width != null) return width;
      continue;
    }
    if (last.kind==='number' && Number(last.value)===0) return 0;
    if (last.kind!=='dimension' && last.kind!=='function') continue;
    const value=last.kind==='dimension' ? Number(last.value)+last.unit : last.source;
    const length=mediaLength(value.toLowerCase(),viewport.width,viewport.height);
    if (Number.isFinite(length) && (length>=0 || last.kind==='function')) return Math.max(0,length);
  }
  return viewport.width;
}

const parsed = new WeakMap();
function candidates(node) {
  const text=node.getAttribute('srcset');
  if (!text) return [];
  const old=parsed.get(node);
  if (old?.text===text) return old.value;
  const value=parseSrcset(text);
  parsed.set(node,{text,value});
  return value;
}

// Pick the smallest density at or above the display scale, or the densest
// available fallback. The first candidate at each density wins.
export function selectCandidate(set, sizes, fallback, viewport, image) {
  const scale=viewport.deviceScaleFactor || 1;
  let best, size, hasWidth=false, hasOne=false;
  function consider(src,density) {
    if (!best || (best.density < scale ? density > best.density : density >= scale && density < best.density))
      best={src,density};
  }
  for (const item of set) {
    if (item.width != null) {
      hasWidth=true;
      size ??= sourceSize(sizes,viewport,image);
      consider(item.url,item.width/size);
    } else {
      if (item.density===1) hasOne=true;
      consider(item.url,item.density);
    }
  }
  if (fallback && !hasOne && !hasWidth) consider(fallback,1);
  return best;
}

const supported = /^image\/(?:png|jpeg|webp|gif|bmp|svg\+xml|x-icon|vnd\.microsoft\.icon)$/i;
const environments = new WeakMap();
export function setImageEnvironment(document,viewport) {
  environments.set(document,viewport);
}

// Stopping rendering is not a relevant image mutation. Retain the last
// selected request when detached and when a loading change resumes a
// deferred request. New candidates or sizes still cause a fresh selection.
const autoSelections = new WeakMap();
function choose(image,node,sizes,fallback,viewport) {
  if (!hasAutoSizes(image)) {
    autoSelections.delete(image);
    return selectCandidate(candidates(node),sizes,fallback,viewport,image);
  }
  const lazy=image.getAttribute('loading')?.toLowerCase()==='lazy';
  const previous=autoSelections.get(image);
  const srcset=node.getAttribute('srcset');
  if ((!lazy || !image.isConnected) && previous?.node===node &&
      previous.srcset===srcset && previous.sizes===sizes && previous.fallback===fallback &&
      previous.width===viewport.width && previous.height===viewport.height &&
      previous.scale===viewport.deviceScaleFactor) return previous.choice;
  const choice=selectCandidate(candidates(node),sizes,fallback,viewport,image);
  if (lazy && choice) autoSelections.set(image,{node,srcset,sizes,fallback,choice,
    width:viewport.width,height:viewport.height,scale:viewport.deviceScaleFactor});
  else autoSelections.delete(image);
  return choice;
}

export function isSvgImageElement(image) {
  return image?.localName==='image' && image.namespaceURI==='http://www.w3.org/2000/svg';
}

export function imageSelection(image) {
  if (isSvgImageElement(image)) {
    // SVG2 gives the unprefixed href priority, including the empty string.
    const src=image.getAttributeNS(null,'href') ?? image.getAttributeNS('http://www.w3.org/1999/xlink','href');
    return {src,density:1};
  }
  const fallback=image.getAttribute('src');
  const parent=image.parentElement;
  const picture=parent?.tagName==='PICTURE';
  const simple={src:fallback,density:1};
  if (image.tagName!=='IMG' || (!picture && !image.hasAttribute('srcset'))) return simple;
  const viewport=environments.get(image.ownerDocument);
  if (!viewport) return simple;
  const sizes=image.getAttribute('sizes');
  if (picture) {
    for (let child=parent.firstElementChild; child && child!==image; child=child.nextElementSibling) {
      if (child.tagName!=='SOURCE' || !child.hasAttribute('srcset')) continue;
      const type=child.getAttribute('type');
      if (type && !supported.test(type.split(';',1)[0].trim())) continue;
      if (!matches(child.getAttribute('media') ?? '',viewport)) continue;
      const choice=choose(image,child,child.getAttribute('sizes') ?? sizes,null,viewport);
      if (choice) return {...choice,source:child};
    }
  }
  return choose(image,image,sizes,fallback,viewport) ?? simple;
}

export function imageSource(image) {
  return imageSelection(image).src;
}

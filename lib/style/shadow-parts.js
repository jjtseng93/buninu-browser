import {parseCSSComponentValues, decodeCssString} from './css-value-tokens.js';
import {cssEscape, serializeCssString} from './css-escape.js';
import {serializeTypeNamespaces} from '../happy-dom/selector-namespaces.js';
import {parseAnB, serializeAnB} from './selector-anb.js';
import {normalizeSelectorPseudos} from '../happy-dom/selector-pseudo-tokens.js';

const space = /[\t\n\r\f ]+/;
const structural = new Set(['empty','first-child','last-child','only-child','first-of-type','last-of-type','only-of-type',
  'nth-child','nth-last-child','nth-of-type','nth-last-of-type','host','host-context','has','scope','root','left','right','first']);
const pseudoElements = new Set(['before','after','backdrop','first-line','first-letter','marker','placeholder','picker-icon','checkmark',
  'selection','cue','details-content','file-selector-button','grammar-error','spelling-error','search-text','target-text',
  'highlight','view-transition','view-transition-group','view-transition-image-pair','view-transition-new','view-transition-old']);

// Keep validation separate from matching. DOM queries may contain valid
// pseudo-elements (which never yield a node), but any unknown name rejects
// the whole list. Functional arguments are checked in their own parser so
// :is() and :where() retain their forgiving behavior.
export function checkedPseudoElements(source,acceptFunction) {
  if (!source.includes('::')) return source;
  const tokens=parseCSSComponentValues(source,true)?.tokens;
  if (!tokens) return null;
  let out='',last=0;
  for (let i=0;i<tokens.length;i++) {
    if (tokens[i].kind!==':' || tokens[i+1]?.kind!==':') continue;
    const token=tokens[i+2];
    if (!token) return null;
    if (token.kind==='function' && (token.name==='part' || token.name==='cue')) continue;
    if (token.kind==='function' && acceptFunction) {
      const argument=token.source.slice(token.source.indexOf('(')+1,-1).trim();
      if (!acceptFunction(token.name,argument)) return null;
      // DOM queries can parse these pseudos, but never return the
      // corresponding generated boxes or cross a shadow boundary.
      out+=source.slice(last,token.start)+'placeholder';
      last=token.end;i+=2;
      continue;
    }
    if (token.kind!=='ident') return null;
    const name=token.value.toLowerCase();
    if (name.startsWith('-webkit-')) {
      // CSS compatibility grammar also accepts escaped and otherwise
      // unimplemented WebKit names. Keep the author spelling in CSSOM.
      if (tokens[i+3]?.kind===':' && tokens[i+4]?.kind===':') return null;
      out+=source.slice(last,token.start)+'placeholder';
      last=token.end;
    } else if (!pseudoElements.has(name)) return null;
    i+=2;
  }
  return out+source.slice(last);
}

// Read a balanced function without mistaking an escaped parenthesis, quoted
// attribute value or comment for selector structure.
export function functionEnd(text, start) {
  let depth = 1, quote = '';
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (c === '\\') { i++; continue; }
    if (quote) { if (c === quote) quote = ''; continue; }
    if (c === '"' || c === "'") { quote = c; continue; }
    if (c === '/' && text[i + 1] === '*') { const end=text.indexOf('*/',i+2);if(end<0)return -1;i=end+1;continue; }
    if (c === '(') depth++;
    if (c === ')' && --depth === 0) return i;
  }
  return -1;
}

/** Part selectors expose an element, never its hidden tree relationships. */
function partSuffix(text, allowPseudoElement = true, depth = 0, strict = false) {
  if (depth > 128) return null;
  if (!text) return '';
  let at = 0, result = '';
  while (at < text.length) {
    const match = /^(:{1,2})([a-z-]+)/.exec(text.slice(at));
    if (!match) return null;
    const name = match[2], pseudo = match[1].length === 2;
    if (pseudo ? !allowPseudoElement || !pseudoElements.has(name) : structural.has(name)) return null;
    result += match[0];
    at += match[0].length;
    if (text[at] === '(') {
      const end = functionEnd(text,at+1);if(end<0)return null;
      let argument = text.slice(at+1,end);
      if (!pseudo && ['is','where','not'].includes(name)) {
        const branches = splitSelectorList(argument).map(branch=>branch.trim()).map(branch=>branch?partSuffix(branch,false,depth+1,strict):null);
        if ((strict || name === 'not') && branches.some(branch=>branch===null)) return null;
        // Forgiving lists discard inaccessible selectors instead of using
        // :is/:where to expose classes or structural state behind ::part.
        argument = branches.filter(branch=>branch!==null).join(',') || ':not(*)';
      }
      result += '('+argument+')';
      at = end + 1;
    }
    if (pseudo && at !== text.length) return null;
  }
  return result;
}

export function splitSelectorList(text) {
  const result=[];let start=0,depth=0,quote='';
  for(let i=0;i<text.length;i++) {
    const c=text[i];if(c==='\\'){i++;continue;}
    if(quote){if(c===quote)quote='';continue;}
    if(c==='"'||c==="'"){quote=c;continue;}
    if(c==='('||c==='[')depth++;else if(c===')'||c===']')depth--;
    else if(c===','&&!depth){result.push(text.slice(start,i));start=i+1;}
  }
  result.push(text.slice(start));return result;
}

/** undefined: ordinary selector; null: invalid part syntax. */
export function parsePartSelector(source,strict=false) {
  const text = normalizeSelectorPseudos(source);
  if (!text.includes(':part')) return undefined;
  let depth = 0, quote = '', start = -1, end = -1, names;
  for (let i = 0; i < text.length; i++) {
    const c=text[i];if(c==='\\'){i++;continue;}
    if(quote){if(c===quote)quote='';continue;}
    if(c==='"'||c==="'"){quote=c;continue;}
    if(c==='['||c==='('){depth++;continue;}
    if(c===']'||c===')'){depth--;continue;}
    if(depth || c!==':')continue;
    if(text.startsWith(':part(',i) && text[i-1]!==':')return null;
    if(!text.startsWith('::part(',i))continue;
    if(start>=0)return null;
    start=i;end=functionEnd(text,i+7);if(end<0)return null;
    const tokens=parseCSSComponentValues(text.slice(i+7,end))?.tokens;
    if(!tokens?.length || tokens.some(token=>token.kind!=='ident'))return null;
    names=tokens.map(token=>token.value);i=end;
  }
  if(start<0)return undefined;
  const suffix=partSuffix(text.slice(end+1).trimEnd(),true,0,strict);
  if(suffix===null)return null;
  let host=text.slice(0,start);
  if(!host || /[\t\n\r\f >+~]$/.test(host))host+='*';
  return {host,names,suffix,nativeSelector:text.slice(0,start)+text.slice(start+1,end+1)+suffix};
}

// Parsed attribute selectors serialize the value as a CSS string and
// separate the flag with one space, even after a comment or an escape.
function serializeAttribute(source) {
  const tokens = parseCSSComponentValues(source)?.tokens;
  if (!tokens) return source;
  const eq = tokens.findIndex(token => token.kind === '=');
  if (eq < 0 && tokens.at(-1)?.kind==='ident')
    return tokens.map(token=>token.kind==='ident'?cssEscape(token.value):token.kind).join('');
  if (eq < 1) return source;
  const value = tokens[eq+1], flag = tokens[eq+2];
  if (value?.kind !== 'ident' && value?.kind !== 'string') return source;
  const key = tokens.slice(0,eq).map(token => token.kind === 'ident' ? cssEscape(token.value) : token.kind).join('');
  const text = value.kind === 'ident' ? value.value : decodeCssString(value.source);
  return key + '=' + serializeCssString(text) + (flag?.kind === 'ident' ? ' ' + flag.value.toLowerCase() : '');
}

/** CSSOM serializes identifier arguments after decoding CSS escapes. */
export function serializeIdentifierPseudos(source, namespaces, depth=0, afterPart=false) {
  if (depth>128) return source;
  if (!depth) source=serializeTypeNamespaces(source,namespaces);
  const text=normalizeSelectorPseudos(source);
  let result='',last=0,quote='',brackets=0;
  for(let i=0;i<text.length;i++) {
    const c=text[i];if(c==='\\'){i++;continue;}
    if(quote){if(c===quote)quote='';continue;}
    if(c==='"'||c==="'"){quote=c;continue;}
    if(c==='[')brackets=i+1;
    if(brackets) {
      if(c===']'){
        result+=text.slice(last,brackets)+serializeAttribute(text.slice(brackets,i))+']';
        last=i+1;brackets=0;
      }
      continue;
    }
    if (c===',') afterPart=false;
    if (c==='*' && (i===0 || /[\t\n\f\r ,>+~(]/.test(text[i-1])) && /[.:#\[]/.test(text[i+1]??'')) {
      result+=text.slice(last,i);
      last=i+1;
      continue;
    }
    if(c!==':')continue;
    const match=/^(:{1,2})(state|part|is|where|not|has|lang|nth-(?:last-)?(?:child|of-type))\(/.exec(text.slice(i));if(!match)continue;
    const end=functionEnd(text,i+match[0].length);if(end<0)continue;
    if (match[2].startsWith('nth-')) {
      const formula=parseAnB(text.slice(i+match[0].length,end),match[2].endsWith('child'));
      if (formula) {
        const of=formula.of ? ' of '+splitSelectorList(formula.of)
          .map(part=>serializeIdentifierPseudos(part.trim(),namespaces,depth+1)).join(', ') : '';
        result+=text.slice(last,i)+match[0]+serializeAnB(formula)+of+')';
        last=end+1;i=end;
      }
      continue;
    }
    if (match[2]==='part' && match[1]==='::') afterPart=true;
    if (match[2]!=='state' && match[2]!=='part') {
      const forgiving=match[2]==='is'||match[2]==='where';
      const original=source.length===text.length ? source : text;
      const args=splitSelectorList(original.slice(i+match[0].length,end));
      result+=text.slice(last,i)+match[0]+args.map(part=>{
        part=part.trim();
        // An invalid pseudo-element alternative is preserved as authored
        // for serialization even though it never participates in matching.
        if (forgiving && (part.startsWith('::') || (afterPart && partSuffix(part,false)===null))) return part;
        return serializeIdentifierPseudos(part,namespaces,depth+1,afterPart);
      }).join(', ')+')';
      last=end+1;i=end;
      continue;
    }
    const tokens=parseCSSComponentValues(text.slice(i+match[0].length,end))?.tokens;
    if(!tokens?.length||tokens.some(token=>token.kind!=='ident')||match[2]==='state'&&tokens.length!==1)continue;
    result+=text.slice(last,i)+match[0]+tokens.map(token=>cssEscape(token.value)).join(' ')+')';
    last=end+1;i=end;
  }
  return result+text.slice(last);
}

const exportsCache = new WeakMap();
function exportedNames(host,names) {
  const text=host.getAttributeNS(null,'exportparts')??'';
  let cached=exportsCache.get(host);
  if(!cached||cached.text!==text) {
    const map=new Map();
    // HTML exportparts is a comma-separated name mapping, not CSS syntax.
    // Bad entries are ignored independently; repeated names retain aliases.
    for(const entry of text.split(',')) {
      const pair=entry.split(':').map(part=>part.replace(/^[\t\n\r\f ]+|[\t\n\r\f ]+$/g,''));
      if(pair.length>2||pair.some(name=>!name||space.test(name)))continue;
      const from=pair[0],to=pair[1]??from;
      if(!map.has(from))map.set(from,new Set());map.get(from).add(to);
    }
    cached={text,map};exportsCache.set(host,cached);
  }
  const result=new Set();
  for(const name of names)for(const mapped of cached.map.get(name)??[])result.add(mapped);
  return result;
}

/** Walk only enclosing shadow hosts; never enumerate a shadow tree's nodes. */
export function* exposedParts(element) {
  const value=element.getAttributeNS?.(null,'part');if(!value)return;
  let names=new Set(value.split(space).filter(Boolean)),root=element.getRootNode();
  while(root?.host&&names.size) {
    const host=root.host,scope=host.getRootNode();
    yield {host,scope,root,names};
    names=exportedNames(host,names);root=scope;
  }
}

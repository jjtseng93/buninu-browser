import {namespacedSelector} from './selector-namespaces.js';
import {parseLanguageRanges} from './selector-language.js';
import SelectorParser from '../../vendor/happy-dom/packages/happy-dom/src/query-selector/SelectorParser.ts';
import {parseCSSComponentValues,stripCSSComments} from '../style/css-value-tokens.js';
import {parseAnB} from '../style/selector-anb.js';
import {normalizeSelectorPseudos} from './selector-pseudo-tokens.js';
import {checkedPseudoElements, parsePartSelector, splitSelectorList} from '../style/shadow-parts.js';

// Unknown pseudo-classes are invalid selectors, not valid selectors with no
// matches. Libraries such as jQuery rely on that distinction to fall back to
// their own :visible/:hidden/:first implementations.
const simple = new Set(`active any-link autofill blank checked default defined disabled empty enabled first-child first-of-type focus focus-visible focus-within fullscreen future has-slotted heading host hover in-range indeterminate invalid last-child last-of-type left link local-link modal only-child only-of-type open optional out-of-range past paused picture-in-picture popover-open interest-source interest-target tool-form-active tool-submit-active placeholder-shown playing read-only read-write required right root scope target target-within user-invalid user-valid valid visited before after first-line first-letter`.split(' '));
const functional = new Set(`dir has has-slotted heading host host-context is lang not nth-child nth-last-child nth-of-type nth-last-of-type part state where`.split(' '));
const parsePseudo = SelectorParser.prototype.getPseudo;
const parseGroups = SelectorParser.prototype.getSelectorGroupsUncached;
const cachedGroups = SelectorParser.prototype.getSelectorGroups;
// CSS Syntax closes open blocks at EOF. Only retry a rejected top-level
// DOM query; CSS.supports and strict nested argument parsers retain their
// own grammar and malformed closing tokens are never discarded.
function finishSelectorBlocks(text) {
  const stack=[];
  let quote='';
  for(let i=0;i<text.length;i++) {
    const c=text[i];
    if(c==='\\'){i++;continue;}
    if(quote){if(c===quote)quote='';else if(c==='\n')return null;continue;}
    if(c==='"'||c==="'"){quote=c;continue;}
    if(c==='('||c==='[')stack.push(c==='('?')':']');
    else if((c===')'||c===']') && stack.pop()!==c)return null;
  }
  return stack.length ? text+quote+stack.reverse().join('') : null;
}

SelectorParser.prototype.getSelectorGroupsUncached = function(selector) {
  if (/[\0\r\f\ud800-\udfff]/.test(selector))
    selector=selector.toWellFormed().replace(/\r\n?|\f/g,'\n').replaceAll('\0','\ufffd');
  if (selector.endsWith('\\')) {
    let at=selector.length;
    while (selector[at-1]==='\\') at--;
    if ((selector.length-at)%2) selector=selector.slice(0,-1)+'\ufffd';
  }
  if (selector.includes('/*')) selector=stripCSSComments(selector).trim();
  selector = normalizeSelectorPseudos(selector);
  return parseSelectorGroups.call(this,selector);
};

// The recovery must happen outside the cache. An incomplete DOM selector
// cannot seed a successful parse for a later CSS rule ending at a brace.
SelectorParser.prototype.getSelectorGroups = function(selector) {
  try {
    return cachedGroups.call(this,selector);
  } catch(error) {
    if (this.ignoreErrors || this.constructor!==SelectorParser || !(error instanceof this.window.DOMException) ||
        !selector.includes('[') && !selector.includes('(')) throw error;
    const closed=finishSelectorBlocks(stripCSSComments(selector));
    if (!closed) throw error;
    return cachedGroups.call(this,closed);
  }
};

export function validFunctionalPseudoElement(name,argument) {
  if (!argument) return false;
  if (name==='picker') return argument.toLowerCase()==='select';
  if (name==='slotted') return supportsSelector(':host('+argument+')');
  if (name!=='highlight' && !/^view-transition-(?:group|image-pair|new|old)$/.test(name)) return false;
  if (name!=='highlight' && argument==='*') return true;
  const tokens=parseCSSComponentValues(argument)?.tokens;
  return tokens?.length===1 && tokens[0].kind==='ident';
}

function parseSelectorGroups(selector) {
  if (selector.includes('::')) {
    selector=checkedPseudoElements(selector,validFunctionalPseudoElement);
    if (selector===null) {
      if (this.ignoreErrors) return [];
      throw new this.window.DOMException('Invalid pseudo-element', 'SyntaxError');
    }
  }
  if (selector.includes('::') && /::cue\(/i.test(selector)) selector = splitSelectorList(selector).map(branch => {
    if (!/::cue\([\s\S]*\)\s*$/i.test(branch)) return branch;
    const cue = parseCueSelector(branch.trim());
    if (!cue) throw new this.window.DOMException('Invalid ::cue() selector', 'SyntaxError');
    // DOM queries never expose the internal cue tree.
    return cue.selector+'::cue';
  }).join(',');
  if (selector.includes(':part')) selector = splitSelectorList(selector).map(branch => {
    const part = parsePartSelector(branch.trim());
    if (part === null) throw new this.window.DOMException('Invalid ::part() selector', 'SyntaxError');
    // The legacy tokenizer handles functional pseudo-classes but not
    // functional pseudo-elements. `part` remains a nonmatching DOM pseudo.
    return part ? part.nativeSelector : branch;
  }).join(',');
  if (selector.includes('|') && hasTopLevelNamespace(parseCSSComponentValues(selector)?.tokens)) {
    try {
      return namespacedSelector(selector,null,text=>parseGroups.call(this,text));
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      if (this.ignoreErrors) return [];
      throw new this.window.DOMException('Invalid namespace selector','SyntaxError');
    }
  }
  return parseGroups.call(this, selector);
}

// Each selector-list function validates its own prefixes. Peeking inside
// :is() here would turn a single invalid alternative into a list error.
function hasTopLevelNamespace(tokens) {
  return tokens?.some((token,i)=>token.kind==='|' && tokens[i+1]?.kind!=='=' ||
    token.kind==='block' && token.bracket==='[' && hasTopLevelNamespace(token.args));
}

function branches(text) {
  const result=[];let start=0,depth=0,quote='';
  for(let i=0;i<text.length;i++) {
    const c=text[i];
    if(c==='\\'){i++;continue;}
    if(quote){if(c===quote)quote='';continue;}
    if(c==='"'||c==="'"){quote=c;continue;}
    if(c==='('||c==='[')depth++;
    else if(c===')'||c===']')depth--;
    else if(c===','&&!depth){result.push(text.slice(start,i));start=i+1;}
  }
  result.push(text.slice(start));return result;
}

SelectorParser.prototype.getPseudo = function(name,args) {
  const lower=name.toLowerCase();
  if (!(args == null ? simple : functional).has(lower)) {
    throw new this.window.DOMException(`Unknown or invalid pseudo-class :${name}`, 'SyntaxError');
  }
  if (args != null && !args.trim() && lower !== 'is' && lower !== 'where')
    throw new this.window.DOMException(`Expected an argument in :${name}()`, 'SyntaxError');
  if (lower.startsWith('nth-')) {
    const formula = parseAnB(args, lower.endsWith('child'));
    if (!formula) throw new this.window.DOMException('Invalid An+B formula', 'SyntaxError');
    const {a, b, of} = formula;
    const groups = of ? this.getSelectorGroups(of) : null;
    if (groups && (!groups.length || groups.some(group=>group.some(pseudoElementItem))))
      throw new this.window.DOMException('Invalid nth-child selector list', 'SyntaxError');
    const nthFunction = !a ? index=>index===b : a===1 ? index=>index>=b : a===-1 ? index=>index<=b
      : index=>(a>0 ? index>=b : index<=b) && (index-b)%a===0;
    return {name:lower, arguments:args, nthFunction, selectorItems:null,
      compiled:groups?.map(group=>group.slice().reverse())};
  }
  if (lower === 'heading') {
    let levels = null;
    if (args != null) {
      const tokens = parseCSSComponentValues(args)?.tokens;
      if (!tokens?.length || !(tokens.length % 2) || tokens.some((token,i) => i % 2
        ? token.kind !== ',' : token.kind !== 'number' || token.unit || !/^[+-]?\d+$/.test(token.value)))
        throw new this.window.DOMException('Expected a list of integer levels in :heading()', 'SyntaxError');
      levels = tokens.filter((_,i) => !(i % 2)).map(token => Number(token.value));
    }
    return {name:lower, arguments:args, levels, selectorItems:null, nthFunction:null};
  }
  if (lower === 'dir') {
    const tokens = parseCSSComponentValues(args ?? '')?.tokens;
    if (tokens?.length !== 1 || tokens[0].kind !== 'ident')
      throw new this.window.DOMException('Expected one identifier in :dir()', 'SyntaxError');
    return {name:lower, arguments:args, direction:tokens[0].value.toLowerCase(), selectorItems:null, nthFunction:null};
  }
  if (lower === 'lang') {
    const ranges = parseLanguageRanges(args ?? '');
    if (!ranges) throw new this.window.DOMException('Expected language ranges in :lang()', 'SyntaxError');
    return {name:lower, arguments:args, languageRanges:ranges, selectorItems:null, nthFunction:null};
  }
  if (lower === 'state') {
    const parsed = parseCSSComponentValues(args ?? '');
    if (parsed?.tokens.length !== 1 || parsed.tokens[0].kind !== 'ident')
      throw new this.window.DOMException('Expected one identifier in :state()', 'SyntaxError');
    return {name:lower, arguments:args, stateName:parsed.tokens[0].value, selectorItems:null, nthFunction:null};
  }
  if (lower === 'part') {
    const tokens = parseCSSComponentValues(args ?? '')?.tokens;
    if (!tokens?.length || tokens.some(token => token.kind !== 'ident'))
      throw new this.window.DOMException('Expected identifiers in ::part()', 'SyntaxError');
    // DOM queries never cross a shadow boundary. Style matching separately
    // supplies the exposing host and names for this pseudo-element.
    return {name:lower,arguments:args,partNames:tokens.map(token=>token.value),selectorItems:null,nthFunction:null};
  }
  if (args!=null && (lower==='host'||lower==='host-context')) {
    const parser=new ArgumentParser(this);
    const groups=parser.getSelectorGroups(args);
    if (groups.length!==1) throw new this.window.DOMException('Expected one compound selector', 'SyntaxError');
    return {name:lower,arguments:args,compiled:groups};
  }
  if (lower==='has-slotted' && args!=null) {
    // The proposed functional form matches one selector on a flattened
    // element. Siblings in its own tree are allowed, ancestors are not.
    const groups=this.getSelectorGroups(args);
    if (groups.length!==1 || groups[0].some((item,i)=>pseudoElementItem(item) ||
      (i ? item.combinator!=='adjacentSibling' && item.combinator!=='subsequentSibling' : item.combinator!=='none')))
      throw new this.window.DOMException('Expected a slotted element selector', 'SyntaxError');
    return {name:lower,arguments:args,compiled:[groups[0].slice().reverse()]};
  }
  if (lower==='has') {
    // A universal anchor makes the ordinary parser keep the leading
    // combinator on each branch. The anchor is implicit in the matcher.
    const parser=new RelativeParser(this);
    const relative=branches(args).map(branch=>{
      const [group]=parser.getSelectorGroups('* '+branch);
      if (!group || group.length<2) throw new this.window.DOMException('Expected a relative selector', 'SyntaxError');
      return group.slice(1);
    });
    return {name:lower,arguments:args,relative};
  }
  // :is() and :where() have forgiving lists. Discard an invalid branch,
  // including its negations, rather than letting :not(:unknown) match all.
  if (lower==='is'||lower==='where') {
    const valid=[];
    for(const branch of branches(args??'')) {
      if(!branch.trim())continue;
      if(parsePartSelector(branch.trim()) !== undefined)continue;
      try{this.getSelectorGroups(branch);valid.push(branch);}catch(error){
        if(!(error instanceof this.window.DOMException))throw error;
      }
    }
    if(!valid.length)return parsePseudo.call(this,name,':not(*)');
    args=valid.join(',');
  }
  if (lower==='not' && args.includes(':') && this.getSelectorGroups(args).some(group=>group.some(pseudoElementItem)))
    throw new this.window.DOMException('Pseudo-elements are not allowed in this selector list', 'SyntaxError');
  return parsePseudo.call(this,name,args);
};

function pseudoElementItem(item) {
  return item.isPseudoElement || item.pseudos?.some(p=>['part','before','after','first-letter','first-line'].includes(p.name));
}
// Compound and relative lists have different grammars. Keep context-
// dependent results out of the window cache, including nested :is() lists.
class ArgumentParser extends SelectorParser {
  cache=new Map();
  relative=false;
  getSelectorGroups(text) {
    text=text.trim();
    const cached=this.cache.get(text);
    if (cached) return cached;
    const groups=this.getSelectorGroupsUncached(text);
    if (!groups.length || groups.some(group=>(!this.relative && group.length!==1) || group.some(pseudoElementItem)))
      throw new this.window.DOMException('Invalid selector argument', 'SyntaxError');
    this.cache.set(text,groups);
    return groups;
  }
  getPseudo(name,args) {
    if ((this.relative && name.toLowerCase()==='has') || name.toLowerCase()==='part')
      throw new this.window.DOMException('Unexpected selector in argument list', 'SyntaxError');
    const pseudo=super.getPseudo(name,args);
    if (['is','where','not'].includes(pseudo.name))
      pseudo.compiled=this.getSelectorGroups(pseudo.arguments).map(group=>group.slice().reverse());
    return pseudo;
  }
}

class RelativeParser extends ArgumentParser {
  relative=true;
}

// Feature queries require every branch, even inside forgiving :is/:where,
// to be supported. Never read or populate a document's forgiving query cache.
class SupportParser extends SelectorParser {
  inHas = false;
  compoundOnly = false;
  getSelectorGroups(source) {
    const text = source.trim();
    if (!text || /^[.#]?\d/.test(text)) throw new SyntaxError();
    if (text.includes('::part(') && parsePartSelector(text,true)===null) throw new SyntaxError();
    return this.getSelectorGroupsUncached(text);
  }
  getPseudo(name, args) {
    name = name.toLowerCase();
    if (args != null && ['is', 'where', 'not', 'has', 'host', 'host-context'].includes(name)) {
      const relative = name === 'has';
      if (relative && this.inHas) throw new SyntaxError();
      if (relative) this.inHas = true;
      const previous=this.compoundOnly;
      this.compoundOnly=!relative && (previous || name.startsWith('host'));
      const list = branches(args);
      if (name.startsWith('host') && list.length !== 1) throw new SyntaxError();
      for (const branch of list) {
        const groups = this.getSelectorGroups(relative ? branch.trim().replace(/^[>+~]/, '') : branch);
        if (this.compoundOnly && groups[0].length !== 1) throw new SyntaxError();
      }
      this.compoundOnly=previous;
      if (relative) this.inHas = false;
      return {name};
    }
    if (name.startsWith('nth-') && functional.has(name) && args != null) {
      const formula = parseAnB(args, name.endsWith('child'));
      if (!formula) throw new SyntaxError();
      if (formula.of) this.getSelectorGroups(formula.of);
      return {name};
    }
    return super.getPseudo(name, args);
  }
}

// CSS WebVTT accepts a list of compound selectors, without combinators
// between the cue nodes. Use the regular parser for each compound.
export function parseCueSelector(source) {
  const match = /::cue(?:\(([\s\S]*)\))?$/i.exec(source);
  if (!match || source.slice(0,match.index).includes('::')) return null;
  const argument = match[1];
  if (argument !== undefined) {
    if (argument.includes('::')) return null;
    const parser = new SupportParser({window:{DOMException},scope:{nodeType:1}});
    try {
      for (const branch of branches(argument)) {
        const groups=parser.getSelectorGroups(branch);
        if(groups.length!==1||groups[0].length!==1)return null;
      }
    } catch { return null; }
  }
  const prefix=source.slice(0,match.index);
  return {selector:!prefix||/[>+~\s]$/.test(prefix)?prefix+'*':prefix,pseudo:'cue',cueSelector:argument??null};
}

// DOM syntax also accepts recognized, nonmatching pseudo-elements.
// Only advertise pseudo-elements recognized by the style engine.
function supportedPseudos(tokens, nested = false) {
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.kind === ':' && tokens[i+1]?.kind === ':') {
      const pseudo = tokens[i+2];
      if (nested || !pseudo) return false;
      if (pseudo.kind === 'function' && (pseudo.name === 'part' || ['cue','slotted','picker'].includes(pseudo.name) && i+3===tokens.length)) continue;
      if (i+3 !== tokens.length || pseudo.kind !== 'ident' ||
          !/^(before|after|marker|first-letter|first-line|placeholder|selection|backdrop|cue|picker-icon|checkmark)$/i.test(pseudo.value)) return false;
    }
    if (token.kind === 'function' && !supportedPseudos(token.args, true)) return false;
  }
  return true;
}

export function supportsSelector(source) {
  const tokens = parseCSSComponentValues(source)?.tokens;
  if (!tokens?.length || tokens.some(t => t.kind === ',') || !supportedPseudos(tokens)) return false;
  try {
    const parser = new SupportParser({window: {DOMException}, scope: {nodeType: 1}});
    return parser.getSelectorGroups(source).length === 1;
  } catch {
    return false;
  }
}

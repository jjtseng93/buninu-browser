import {parseLanguageRanges} from './selector-language.js';
import SelectorParser from '../../vendor/happy-dom/packages/happy-dom/src/query-selector/SelectorParser.ts';
import {parseCSSComponentValues} from '../style/css-value-tokens.js';
import {normalizeSelectorPseudos} from './selector-pseudo-tokens.js';
import {parsePartSelector, splitSelectorList} from '../style/shadow-parts.js';

// Unknown pseudo-classes are invalid selectors, not valid selectors with no
// matches. Libraries such as jQuery rely on that distinction to fall back to
// their own :visible/:hidden/:first implementations.
const simple = new Set(`active any-link autofill blank checked default defined disabled empty enabled first-child first-of-type focus focus-visible focus-within fullscreen future host hover in-range indeterminate invalid last-child last-of-type left link local-link modal only-child only-of-type open optional out-of-range past paused picture-in-picture popover-open placeholder-shown playing read-only read-write required right root scope target target-within user-invalid user-valid valid visited before after first-line first-letter`.split(' '));
const functional = new Set(`dir has host host-context is lang not nth-child nth-last-child nth-of-type nth-last-of-type part state where`.split(' '));
const parsePseudo = SelectorParser.prototype.getPseudo;
const parseGroups = SelectorParser.prototype.getSelectorGroupsUncached;
SelectorParser.prototype.getSelectorGroupsUncached = function(selector) {
  selector = normalizeSelectorPseudos(selector);
  if (selector.includes(':part')) selector = splitSelectorList(selector).map(branch => {
    const part = parsePartSelector(branch.trim());
    if (part === null) throw new this.window.DOMException('Invalid ::part() selector', 'SyntaxError');
    // The legacy tokenizer handles functional pseudo-classes but not
    // functional pseudo-elements. `part` remains a nonmatching DOM pseudo.
    return part ? part.nativeSelector : branch;
  }).join(',');
  return parseGroups.call(this, selector);
};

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
  if ((lower==='not'||lower==='has') && branches(args??'').some(branch=>parsePartSelector(branch.trim())!==undefined))
    throw new this.window.DOMException('Pseudo-elements are not allowed in this selector list', 'SyntaxError');
  return parsePseudo.call(this,name,args);
};

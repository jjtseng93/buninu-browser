import CSSRuleParser from '../../vendor/happy-dom/packages/happy-dom/src/css/utilities/CSSRuleParser.ts';
import {checkedPseudoElements, functionEnd, splitSelectorList} from '../style/shadow-parts.js';
import {hasUnknownPrefix,selectorWithoutPrefixes} from './selector-namespaces.js';
import {normalizeSelectorPseudos} from './selector-pseudo-tokens.js';
import {supportsSelector} from './selector-syntax.js';
import {parseCSSComponentValues} from '../style/css-value-tokens.js';

// Keep simple selectors off the general parser path on large sheets.
const simple = /^(?:\*|[.#]?(?:[a-z_]|-(?=[a-z_-]))[\w-]*)$/i;
const grouping = new Set(['is','where','not','has','host','host-context']);

function branch(text, namespaces, depth = 0, inHas = false, compoundOnly = false) {
  if (!text || depth > 128) return null;
  if (simple.test(text)) return text;
  let out = '', check = '', copied = 0;
  if (text.includes('(')) {
    // Keep strings, escapes and unrelated functions opaque. Check the outer
    // compound once, without reparsing validated argument lists at each level.
    const syntax = /\\[\s\S]|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|(::?)([\w-]+)\(/g;
    let match;
    while ((match=syntax.exec(text))) {
      const [,colon,name]=match;
      if (!colon) continue;
      const start=syntax.lastIndex, end=functionEnd(text,start);
      if (end<0) return null;
      syntax.lastIndex=end+1;
      // A valid but unpainted pseudo-element must not discard its siblings.
      // Validate the argument separately and keep just a terminal pseudo
      // for the selector parser, which handles the preceding compound.
      if (colon==='::' && /^(?:slotted|highlight|view-transition-(?:group|image-pair|new|old))$/.test(name)) {
        const argument=text.slice(start,end).trim();
        if (depth || !argument) return null;
        if (name==='slotted') {
          if (!supportsSelector(':host('+argument+')')) return null;
        } else if (name==='highlight' || argument!=='*') {
          const tokens=parseCSSComponentValues(argument)?.tokens;
          if (tokens?.length!==1 || tokens[0].kind!=='ident') return null;
        }
        check+=text.slice(copied,match.index)+'::placeholder';
        out+=text.slice(copied,end+1);
        copied=end+1;
        continue;
      }
      if (colon!==':' || !grouping.has(name)) continue;
      if (inHas && name==='has') return null;
      const valid=[],parts=splitSelectorList(text.slice(start,end));
      const host=name==='host' || name==='host-context';
      if (host && parts.length!==1) return null;
      for (const part of parts) {
        const source=part.trim();
        const relative=name==='has' && /^[>+~]/.test(source) ? source[0] : '';
        const value=branch(relative ? source.slice(1).trim() : source,namespaces,depth+1,inHas || name==='has',host || (compoundOnly && name!=='has'));
        if (value!==null) valid.push(relative+value);
        else if (name!=='is' && name!=='where') return null;
      }
      const before=text.slice(copied,match.index);
      check+=before+':root';
      out+=before+':'+name+'('+(valid.join(',')||':not(*)')+')';
      copied=end+1;
    }
  }
  check+=text.slice(copied);
  if (check.includes('|')) {
    if (hasUnknownPrefix(check,namespaces)) return null;
    check=selectorWithoutPrefixes(check);
  }
  if (/^[.#]?\d/.test(check)) return null;
  if (depth && /::|:(?:before|after|first-line|first-letter)\b/i.test(check.replace(/\\.|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g,''))) return null;
  if (check.includes('::')) {
    check=checkedPseudoElements(check);
    if (check===null) return null;
    check=check.replace(/::(?:file-selector-button|details-content|view-transition|grammar-error|spelling-error|target-text|search-text)$/,'::placeholder');
  }
  return supportsSelector(compoundOnly ? ':host('+check+')' : check) ? out+text.slice(copied) : null;
}

// Only :is() and :where() use forgiving selector lists. A bad argument
// invalidates :not() or :has(), even if another argument would match.
export function styleSelectorList(text, namespaces) {
  const selectors=splitSelectorList(normalizeSelectorPseudos(text));
  for (let i=0;i<selectors.length;i++) {
    const valid=branch(selectors[i].trim(),namespaces);
    if (valid===null) return null;
    selectors[i]=valid;
  }
  return selectors;
}

const validate = CSSRuleParser.prototype.validateSelectorText;
CSSRuleParser.prototype.validateSelectorText=function(text) {
  return text.includes(',') ? styleSelectorList(text)!==null : validate.call(this,text);
};

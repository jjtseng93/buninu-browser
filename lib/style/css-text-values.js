import {parseCSSComponentValues} from './css-value-tokens.js';
import {lengthOrPercentage} from './sizing-values.js';
import {cacheSpecifiedValue} from './css-specified-value-cache.js';

const alignment = ['start','end','left','right','center','justify','match-parent'];
const grammars = new Map([
  ['text-align', new Set([...alignment,'justify-all','-webkit-center','-webkit-left','-webkit-right'])],
  ['text-align-all', new Set(alignment)],
  ['text-align-last', new Set([...alignment,'auto'])],
  ['line-break', new Set(['auto','normal','loose','strict','anywhere'])],
  ['overflow-wrap', new Set(['normal', 'break-word', 'anywhere'])],
  ['word-break', new Set(['normal', 'break-all', 'keep-all', 'break-word', 'manual', 'auto-phrase'])],
]);
const wide = new Set(['initial', 'inherit', 'unset', 'revert', 'revert-layer']);
const decorationStyles = new Set(['solid', 'double', 'dotted', 'dashed', 'wavy']);
const indentValue=cacheSpecifiedValue((_name,input,allowPending)=>{
  const raw=String(input).trim();
  const parsed=parseCSSComponentValues(raw);
  if(!parsed||!parsed.tokens.length)return null;
  if(parsed.pending)return allowPending?raw:null;
  let length=null,hanging=false,each=false;
  for(const token of parsed.tokens){
    if(token.kind==='ident'){
      const word=token.value.toLowerCase();
      if(parsed.tokens.length===1&&wide.has(word))return word;
      if(word==='hanging'&&!hanging)hanging=true;
      else if(word==='each-line'&&!each)each=true;
      else return null;
    }else{
      if(length!=null)return null;
      length=lengthOrPercentage(token,true);
      if(length==null)return null;
    }
  }
  return length==null?null:length+(hanging?' hanging':'')+(each?' each-line':'');
});

// word-wrap is a legacy alias, including its CSSOM slot, priority and removal.
export function textWrappingProperty(name) {
  if (typeof name !== 'string') return name;
  const lower = name.toLowerCase();
  return lower === 'word-wrap' ? 'overflow-wrap' : grammars.has(lower) ? lower : name;
}

/** undefined: unrelated property; null: invalid; string: canonical/pending. */
export function normalizeTextWrapping(name, input, allowPending = true) {
  if(name==='text-indent')return indentValue(name,input,allowPending);
  const grammar = grammars.get(textWrappingProperty(name));
  if (!grammar) return undefined;
  return normalizeKeyword(grammar, input, allowPending);
}

export function normalizeTextDecorationStyle(name, input, allowPending = true) {
  if (name.toLowerCase() !== 'text-decoration-style') return undefined;
  return normalizeKeyword(decorationStyles, input, allowPending);
}

function normalizeKeyword(grammar, input, allowPending) {
  const text = String(input).replace(/^[ \t\n\r\f]+|[ \t\n\r\f]+$/g, '');
  const parsed = parseCSSComponentValues(text);
  if (!parsed) return null;
  if (parsed.pending) return allowPending ? text : null;
  if (parsed.tokens.length !== 1 || parsed.tokens[0].kind !== 'ident') return null;
  const value = parsed.tokens[0].value.toLowerCase();
  return grammar.has(value) || wide.has(value) ? value : null;
}

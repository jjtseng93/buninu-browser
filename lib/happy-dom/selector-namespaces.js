import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';

import {decodeSelectorIdentifier} from './selector-pseudo-tokens.js';
import {parseCSSComponentValues,decodeCssString} from '../style/css-value-tokens.js';
import {cssEscape} from '../style/css-escape.js';

const HTML='http://www.w3.org/1999/xhtml';
const any=Symbol('any namespace');

// A prefix is scoped to this stylesheet. Never mutate the document-wide
// SelectorParser cache; two sheets can bind the same prefix differently.
export function namespaceDeclaration(statement){
  const match=/^@namespace\s+(?:([a-z_-][\w-]*)\s+)?(?:url\(\s*(?:"([^"]*)"|'([^']*)'|([^\s()'"]*))\s*\)|"([^"]*)"|'([^']*)')$/i.exec(statement);
  if(match&&!statement.includes('\\'))return [match[1]??'',match.slice(2).find(s=>s!==undefined)||null];
  if(!/^@namespace\s/i.test(statement))return null;
  const parts=parseCSSComponentValues(statement.slice(10))?.tokens;
  if(!parts||parts.length!==1&&(parts.length!==2||parts[0].kind!=='ident'))return null;
  const last=parts.at(-1);
  let url;
  if(last.kind==='string')url=last.source;
  else if(last.name==='url'){
    url=last.source.slice(last.source.indexOf('(')+1,-1).trim();
    if(!(last.args.length===1&&last.args[0].kind==='string')&&/[\s"']/.test(url))return null;
  }else return null;
  return [parts.length===1?'':parts[0].value,decodeCssString(url)||null];
}

// Keep quoted strings and escaped characters opaque. A dash-match operator
// (e.g. [lang|=en]) does not introduce a namespace.
const qualified=/\\[\s\S]|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|(\[\s*)?(\*|(?<![\w\u0080-\uFFFF-])[\w\u0080-\uFFFF-]+)?\|(\*|[\w\u0080-\uFFFF-]+)|\[(?:\\[\s\S]|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|[^\]\\"'])*\]/g;
// Consume a whole escaped identifier before testing for a namespace bar.
// Keep the prefix match atomic so a failed bar cannot backtrack through
// alternate spellings of a sequence of hexadecimal CSS escapes.
const nameSource=String.raw`(?:[\w\u0080-\uFFFF-]|\\(?:[\da-fA-F]{1,6}[\t\n\f\r ]?|[^\n\r\f]))+`;
const withEscapes=new RegExp(String.raw`"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|(\[\s*)?(?=(\*|${nameSource})?)\2\|(\*|${nameSource})|\[(?:\\[\s\S]|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|[^\]\\"'])*\]|${nameSource}`,'g');
const pattern=text=>text.includes('\\')?withEscapes:qualified;
const decoded=name=>name?.includes('\\')?decodeSelectorIdentifier(name):name;

export function hasUnknownPrefix(text,namespaces){
  for(const [, ,prefix] of text.matchAll(pattern(text))){
    if(prefix&&prefix!=='*'&&!namespaces?.has(decoded(prefix)))return true;
  }
  return false;
}
export function selectorWithoutPrefixes(text){
  return text.replace(pattern(text),(all,bracket,prefix,local)=>local?(bracket??'')+local:all);
}

// For type selectors the default namespace can be omitted. Attribute
// selectors never inherit it, and *| must survive a nonempty default.
export function serializeTypeNamespaces(text, namespaces) {
  if (!text.includes('|')) return text;
  const defaultURI=namespaces?.get('');
  return text.replace(pattern(text),(all,bracket,prefix,local,at)=>{
    if (bracket || !local) return all;
    if (prefix==='*' ? defaultURI!==undefined
      : !prefix || !namespaces?.has(decoded(prefix)) || namespaces.get(decoded(prefix))!==defaultURI) return all;
    if (local==='*' && /[.:#\[]/.test(text[at+all.length]??'')) return '';
    return local.includes('\\')?cssEscape(decoded(local)):local;
  });
}

function attributeMatches(element,{namespace,local,attribute}){
  const attrs=element[S.attributes]?.[S.itemsByNamespaceURI];
  if(!attrs)return false;
  const name=element.namespaceURI===HTML&&element.ownerDocument?.contentType==='text/html'?local.toLowerCase():local;
  for(const attr of attrs.values()){
    if(attr.localName!==name||namespace!==any&&attr.namespaceURI!==namespace)continue;
    if(attribute.value===null)return true;
    const value=attr[S.value];
    if(attribute.regExp?attribute.regExp.test(value):value===attribute.value)return true;
  }
  return false;
}

export function namespacedSelector(selector,namespaces,parse){
  // Give the normal parser a single identifier for each qualified name.
  // Resolve it back to the local name and namespace at compile time, before
  // the compound is matched. No DOM attributes are synthesized.
  const names=new Map();
  let marker='-ns-',index=0;
  const lower=selector.toLowerCase();
  while(lower.includes(marker))marker='-ns'+(++index)+'-';
  const rewritten=selector.replace(pattern(selector),(all,bracket,prefix='',local)=>{
    if(!local)return all;
    if(bracket&&local==='*'||prefix&&prefix!=='*'&&!namespaces?.has(decoded(prefix)))
      throw new SyntaxError('Invalid namespace selector');
    const key=marker+names.size;
    names.set(key,{local:decoded(local),wildcard:local==='*',namespace:prefix==='*'?any:prefix?namespaces.get(decoded(prefix)):null});
    return (bracket??'')+key;
  });
  function adapt(item,nested=false){
    const copy=Object.assign(Object.create(Object.getPrototypeOf(item)),item);
    const type=names.get(item.tagName?.toLowerCase());
    if(type)copy.tagName=null;
    const namespace=type?type.namespace:(!nested||item.tagName)&&namespaces?.has('')?namespaces.get(''):any;
    const attributes=[];
    if(item.attributes){
      copy.attributes=item.attributes.filter(attribute=>{
        const name=names.get(attribute.name);
        if(!name)return true;
        attributes.push({...name,attribute});
        return false;
      });
      if(!copy.attributes.length)copy.attributes=null;
    }
    if(item.pseudos)copy.pseudos=item.pseudos.map(pseudo=>{
      if (pseudo.relative) return {...pseudo,relative:pseudo.relative.map(group=>group.map(child=>adapt(child,true)))};
      if (pseudo.compiled) return {...pseudo,compiled:pseudo.compiled.map(group=>group.map(child=>adapt(child,true)))};
      if(pseudo.arguments&&['is','where','not'].includes(pseudo.name)){
        const compiled=parse(pseudo.arguments).map(group=>group.map(child=>adapt(child,true)).reverse());
        return {...pseudo,compiled};
      }
      return pseudo.selectorItems?{...pseudo,selectorItems:pseudo.selectorItems.map(child=>adapt(child,true))}:pseudo;
    });
    const match=item.match;
    copy.match=function(scope,element,ignoreErrors){
      if(namespace!==any&&element.namespaceURI!==namespace)return null;
      if(type&&!type.wildcard){
        const name=element.namespaceURI===HTML&&element.ownerDocument?.contentType==='text/html'?type.local.toLowerCase():type.local;
        if(name!==element.localName)return null;
      }
      for(const attr of attributes)if(!attributeMatches(element,attr))return null;
      return match.call(this,scope,element,ignoreErrors);
    };
    return copy;
  }
  return parse(rewritten).map(group=>group.map(item=>adapt(item)));
}

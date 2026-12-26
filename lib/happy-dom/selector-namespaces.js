import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';

const HTML='http://www.w3.org/1999/xhtml';
const any=Symbol('any namespace');

// A prefix is scoped to this stylesheet. Never mutate the document-wide
// SelectorParser cache; two sheets can bind the same prefix differently.
export function namespaceDeclaration(statement){
  const match=/^@namespace\s+(?:([a-z_-][\w-]*)\s+)?(?:url\(\s*(?:"([^"]*)"|'([^']*)'|([^\s()'"]*))\s*\)|"([^"]*)"|'([^']*)')$/i.exec(statement);
  if(!match)return null;
  return [match[1]??'',match.slice(2).find(s=>s!==undefined)||null];
}

// Keep quoted strings and escaped characters opaque. A dash-match operator
// (e.g. [lang|=en]) does not introduce a namespace.
const qualified=/\\[\s\S]|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|(\[\s*)?(\*|(?<![\w\u0080-\uFFFF-])[\w\u0080-\uFFFF-]+)?\|(\*|[\w\u0080-\uFFFF-]+)|\[(?:\\[\s\S]|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|[^\]\\"'])*\]/g;
export function hasUnknownPrefix(text,namespaces){
  for(const [, ,prefix] of text.matchAll(qualified)){
    if(prefix&&prefix!=='*'&&!namespaces?.has(prefix))return true;
  }
  return false;
}
export function selectorWithoutPrefixes(text){
  return text.replace(qualified,(all,bracket,prefix,local)=>local?(bracket??'')+local:all);
}

// For type selectors the default namespace can be omitted. Attribute
// selectors never inherit it, and *| must survive a nonempty default.
export function serializeTypeNamespaces(text, namespaces) {
  if (!text.includes('|')) return text;
  const defaultURI=namespaces?.get('');
  return text.replace(qualified,(all,bracket,prefix,local,at)=>{
    if (bracket || !local) return all;
    if (prefix==='*' ? defaultURI!==undefined
      : !prefix || !namespaces?.has(prefix) || namespaces.get(prefix)!==defaultURI) return all;
    if (local==='*' && /[.:#\[]/.test(text[at+all.length]??'')) return '';
    return local;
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
  const rewritten=selector.replace(qualified,(all,bracket,prefix='',local)=>{
    if(!local)return all;
    if(bracket&&local==='*'||prefix&&prefix!=='*'&&!namespaces?.has(prefix))
      throw new SyntaxError('Invalid namespace selector');
    const key=marker+names.size;
    names.set(key,{local,namespace:prefix==='*'?any:prefix?namespaces.get(prefix):null});
    return (bracket??'')+key;
  });
  function adapt(item,nested=false){
    const copy=Object.assign(Object.create(Object.getPrototypeOf(item)),item);
    const type=names.get(item.tagName?.toLowerCase());
    const localTag=!type&&item.tagName!=='*'?item.tagName:null;
    // The upstream matcher compares qualified tagName. An unprefixed CSS
    // type selector always uses the local name, even on a prefixed element.
    if(type||localTag)copy.tagName=null;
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
      if(localTag&&element.localName?.toUpperCase()!==localTag)return null;
      if(type&&type.local!=='*'){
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

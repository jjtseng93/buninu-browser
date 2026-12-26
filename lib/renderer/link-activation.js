import {referrerPolicy} from '../network/referrer-policy.js';
import {parseDocumentURL} from '../legacy-encoding.js';
import {documentEncoding} from '../document-encoding.js';
import {encodingString} from './encoding-string.js';

// Pick the hyperlink before dispatch. Its attributes can still change in a
// click handler, and a cancelled click must leave the target frame alone.
const html='http://www.w3.org/1999/xhtml';
const svg='http://www.w3.org/2000/svg';
const math='http://www.w3.org/1998/Math/MathML';
const xlink='http://www.w3.org/1999/xlink';

export function linkHref(element){
  if(!element)return null;
  const href=element.getAttribute('href');
  return href??(element.namespaceURI===svg?element.getAttributeNS(xlink,'href'):null);
}

export function activationLink(node,bubbles=true){
  for(let el=node;el;el=bubbles?el.parentElement:null){
    if(el.localName!=='a'&&el.localName!=='area')continue;
    if((el.namespaceURI===html||el.localName==='a'&&(el.namespaceURI===svg||el.namespaceURI===math))&&
      linkHref(el)!==null)return el;
  }
  return null;
}

export function linkTarget(element){
  return element.getAttribute('target')||
    element.ownerDocument.querySelector('base[target]')?.getAttribute('target')||'';
}

export function hyperlinkURL(node){
  const href=linkHref(node);
  if(href===null)return null;
  try{return parseDocumentURL(href,node.baseURI,documentEncoding(node.ownerDocument));}
  catch{return null;}
}

// MathML Core exposes HyperlinkElementUtils on a dedicated anchor
// prototype. Setting individual components reserializes the resolved URL.
export function installMathAnchor(prototype,unwrap,setAttribute,typeError){
  function receiver(value){
    const node=unwrap(value);
    if(node?.namespaceURI!==math||node.localName!=='a')throw typeError('Illegal invocation');
    return node;
  }
  const string=value=>encodingString(value,(_name,message)=>typeError(message));
  Object.defineProperty(prototype,'referrerPolicy',{
    configurable:true,enumerable:true,
    get(){return referrerPolicy(receiver(this).getAttribute('referrerpolicy'));},
    set(value){receiver(this);setAttribute.call(this,'referrerpolicy',string(value));},
  });
  for(const property of ['target','hreflang','type','href','rel','download','ping']){
    Object.defineProperty(prototype,property,{
      configurable:true,enumerable:true,
      get(){
        const node=receiver(this);
        if(property==='href')return hyperlinkURL(node)?.href??linkHref(node)??'';
        return node.getAttribute(property)??'';
      },
      set(value){
        receiver(this);
        const text=string(value);
        setAttribute.call(this,property,property==='href'?text.toWellFormed():text);
      },
    });
  }
  for(const property of ['origin','protocol','username','password','host','hostname','port','pathname','search','hash']){
    Object.defineProperty(prototype,property,{
      configurable:true,enumerable:true,
      get(){
        const url=hyperlinkURL(receiver(this));
        return url?url[property]:(property==='protocol'?':':'');
      },
      set:property==='origin'?undefined:function(value){
        const node=receiver(this),text=string(value).toWellFormed();
        const url=hyperlinkURL(node);
        if(!url)return;
        url[property]=text;
        setAttribute.call(this,'href',url.href);
      },
    });
  }
}

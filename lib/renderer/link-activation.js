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

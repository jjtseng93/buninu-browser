import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';

// A page can retain an item or its matrix without ever reading the list
// again. Synchronize it at the attribute change, including remove + re-add
// in a single task. Ordinary elements and unobserved SVGs take no hooks.
const observed=new WeakMap();
export function observeSvgList(node,name,update) {
  let attributes=observed.get(node);
  if(!attributes){
    attributes=new Map();
    observed.set(node,attributes);
    for(const hook of [S.onSetAttribute,S.onRemoveAttribute]){
      const base=node[hook];
      Object.defineProperty(node,hook,{configurable:true,writable:true,value(attribute,previous){
        base.call(this,attribute,previous);
        if(attribute?.[S.namespaceURI]===null)attributes.get(attribute[S.localName])?.();
      }});
    }
  }
  // Base and sampled lists maintain independent item identities. Both
  // follow content writes while a SMIL effect is inactive.
  const current=attributes.get(name);
  attributes.set(name,current?()=>{current();update();}:update);
}

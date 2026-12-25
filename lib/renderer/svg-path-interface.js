import {parsePathData,normalizedPathData,serializePathData,segmentAtLength} from '../render-tree/svg-path-data.js';

// The segment APIs expose the base attribute. CSS d and SMIL affect geometry
// and painting independently and never change these dictionaries.
export function installPathData(prototype,realm,geometryElement,elementPrototype,number){
  const fail=message=>{throw new realm.inputValueIntrinsics.TypeError(message);};
  const path=receiver=>{
    const node=geometryElement(receiver);
    if(node.localName!=='path')fail('Illegal invocation');
    return node;
  };
  const set=elementPrototype.setAttribute,remove=elementPrototype.removeAttribute;
  function array(items){return Object.setPrototypeOf(items,realm.inputValueIntrinsics.ArrayPrototype);}
  function segment(s){
    if(!s)return null;
    return Object.setPrototypeOf({type:s.type,values:array(s.values)},realm.inputValueIntrinsics.ObjectPrototype);
  }
  function sequence(value,convert){
    if(!value||typeof value!=='object'&&typeof value!=='function')fail('Expected a sequence');
    const iterator=value[Symbol.iterator];
    if(typeof iterator!=='function')fail('Expected an iterable');
    const list=[];
    for(const item of {[Symbol.iterator](){return Reflect.apply(iterator,value,[]);}})list.push(convert(item));
    return list;
  }
  const methods={
    getPathData(options=undefined){
      const node=path(this);
      if(options!=null&&typeof options!=='object'&&typeof options!=='function')fail('Expected a dictionary');
      const normalize=!!options?.normalize;
      const data=parsePathData(node.getAttribute('d'));
      return array((normalize?normalizedPathData(data):data).map(segment));
    },
    setPathData(input){
      path(this);
      const data=sequence(input,s=>{
        if(s==null||typeof s!=='object'&&typeof s!=='function')fail('Expected an SVG path segment');
        const type=s.type;
        if(type===undefined||typeof type==='symbol')fail('Expected a segment type');
        return {type:String(type),values:sequence(s.values,number)};
      });
      const text=serializePathData(data);
      if(text)set.call(this,'d',text);
      else remove.call(this,'d');
    },
    getPathSegmentAtLength(distance){
      const node=path(this),n=Math.fround(number(distance));
      if(!Number.isFinite(n))fail('Expected a finite distance');
      return segment(segmentAtLength(parsePathData(node.getAttribute('d')),n));
    },
  };
  Object.defineProperties(prototype,Object.getOwnPropertyDescriptors(methods));
}

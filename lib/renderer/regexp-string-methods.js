import {types} from 'node:util';

// String's fallback match/search constructors must use the document's RegExp
// realm as well. Explicit @@match/@@search/@@matchAll methods keep their native
// lookup order, receiver and result identity, including user-defined methods.
export function installRegExpStringMethods(page, RegExp, member) {
  const TypeError=page.TypeError;
  const arrayPrototype=page.Array.prototype;
  const nativeSplit=String.prototype.split, regexpSplit=RegExp.prototype[Symbol.split];
  const exposeArray=value=>Object.setPrototypeOf(value,arrayPrototype);
  const object=value=>value!==null&&(typeof value==='object'||typeof value==='function');
  const requireReceiver=value=>{if(value===null||value===undefined)throw new TypeError('String method called on null or undefined');};
  const getMethod=(value,key)=>{
    const method=member(value,key);
    if(method===null||method===undefined)return undefined;
    if(typeof method!=='function')throw new TypeError('RegExp symbol method is not callable');
    return method;
  };
  const splitRegExp={
    [Symbol.split](text,limit){
      return exposeArray(Reflect.apply(regexpSplit,this,[text,limit]));
    },
  };
  Object.defineProperty(RegExp.prototype,Symbol.split,{value:splitRegExp[Symbol.split]});
  const operations={
    split(separator,limit) {
      requireReceiver(this);
      if(separator!=null){
        const method=getMethod(separator,Symbol.split);
        if(method!==undefined)return Reflect.apply(method,separator,[this,limit]);
      }
      // Do not repeat an author's @@split lookup. Native split still orders
      // receiver, limit and separator conversions, including abrupt exits.
      const input=object(separator)?{[Symbol.toPrimitive](){return `${separator}`;}}:separator;
      return exposeArray(Reflect.apply(nativeSplit,this,[input,limit]));
    },
    match(regexp) {
      requireReceiver(this);
      if(regexp!==null&&regexp!==undefined){
        const method=getMethod(regexp,Symbol.match);
        if(method!==undefined)return Reflect.apply(method,regexp,[this]);
      }
      const text=`${this}`,expression=new RegExp(regexp);
      return Reflect.apply(expression[Symbol.match],expression,[text]);
    },
    search(regexp) {
      requireReceiver(this);
      if(regexp!==null&&regexp!==undefined){
        const method=getMethod(regexp,Symbol.search);
        if(method!==undefined)return Reflect.apply(method,regexp,[this]);
      }
      const text=`${this}`,expression=new RegExp(regexp);
      return Reflect.apply(expression[Symbol.search],expression,[text]);
    },
    matchAll(regexp) {
      requireReceiver(this);
      if(regexp!==null&&regexp!==undefined){
        const match=object(regexp)?regexp[Symbol.match]:undefined;
        const isRegExp=match===undefined?types.isRegExp(regexp):Boolean(match);
        if(isRegExp&&!`${regexp.flags}`.includes('g'))throw new TypeError('matchAll requires a global RegExp');
        const method=getMethod(regexp,Symbol.matchAll);
        if(method!==undefined)return Reflect.apply(method,regexp,[this]);
      }
      const text=`${this}`,expression=new RegExp(regexp,'g');
      return Reflect.apply(expression[Symbol.matchAll],expression,[text]);
    },
  };
  for(const [name,value] of Object.entries(operations))
    Object.defineProperty(page.String.prototype,name,{value,writable:true,configurable:true});
}

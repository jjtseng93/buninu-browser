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
  const intrinsicExec=RegExp.prototype.exec;
  function execute(receiver,text) {
    const exec=receiver.exec;
    if(typeof exec!=='function'){
      if(!types.isRegExp(receiver))throw new TypeError('RegExp receiver expected');
      return Reflect.apply(intrinsicExec,receiver,[text]);
    }
    const result=Reflect.apply(exec,receiver,[text]);
    if(result!==null&&!object(result))throw new TypeError('RegExp exec must return an object or null');
    return result;
  }
  function setIndex(receiver,value) {
    if(!Reflect.set(receiver,"lastIndex",value))throw new TypeError("Cannot set RegExp lastIndex");
  }
  const regexpMethods={
    [Symbol.match](input){
      if(!object(this))throw new TypeError('RegExp match requires an object');
      const text=`${input}`,flags=`${this.flags}`;
      // A non-global match returns the author's exec result unchanged.
      if(!flags.includes('g'))return execute(this,text);
      const unicode=flags.includes('u')||flags.includes('v');
      setIndex(this,0);
      const matches=[];
      while(true){
        const result=execute(this,text);
        if(result===null)return matches.length?exposeArray(matches):null;
        const value=`${result[0]}`;
        matches.push(value);
        if(value===''){
          // AdvanceStringIndex follows a surrogate pair only in Unicode mode.
          const index=Math.min(Number.MAX_SAFE_INTEGER,Math.max(0,Math.trunc(+this.lastIndex)||0));
          setIndex(this,index+(unicode&&text.codePointAt(index)>0xffff?2:1));
        }
      }
    },
    [Symbol.split](text,limit){
      return exposeArray(Reflect.apply(regexpSplit,this,[text,limit]));
    },
  };
  for(const symbol of [Symbol.match,Symbol.split])
    Object.defineProperty(RegExp.prototype,symbol,{value:regexpMethods[symbol]});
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

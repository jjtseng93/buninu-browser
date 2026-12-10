// Legacy RegExp properties observe successful matches performed by this
// document's exec operation. They must never expose the engine's own matches
// (source rewriting and other documents use the same host RegExp intrinsic).
export function installRegExpLegacy(constructor) {
  const state = {input:'',lastMatch:'',lastParen:'',leftContext:'',rightContext:''};
  const names = new Map([['input','input'],['$_','input'],['lastMatch','lastMatch'],['$&','lastMatch'],
    ['lastParen','lastParen'],['$+','lastParen'],['leftContext','leftContext'],['$`','leftContext'],
    ['rightContext','rightContext'],["$'",'rightContext']]);
  for (let index=1;index<=9;index++) {const name=`$${index}`;names.set(name,name);state[name]='';}
  for (const [name,slot] of names) {
    const accessors = {
      get [name]() {return state[slot];},
      set [name](value) {if (slot==='input') state.input=`${value}`;},
    };
    Object.defineProperty(constructor,name,{...Object.getOwnPropertyDescriptor(accessors,name),enumerable:false});
  }
  return result => {
    if (!result) return;
    state.input=result.input;
    state.lastMatch=result[0];
    state.lastParen=result.length>1 ? result[result.length-1]??'' : '';
    state.leftContext=result.input.slice(0,result.index);
    state.rightContext=result.input.slice(result.index+result[0].length);
    for (let index=1;index<=9;index++) state[`$${index}`]=result[index]??'';
  };
}

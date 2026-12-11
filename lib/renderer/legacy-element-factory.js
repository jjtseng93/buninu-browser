import {functionRealmOf} from './callback-realm.js';

const object=value=>value!==null&&(typeof value==='object'||typeof value==='function');

// Chromium's legacy element factories resolve NewTarget.prototype before
// argument conversion, and use its realm's Object.prototype as fallback.
// A construct trap avoids an extra, observable prototype read by JS allocation.
export function legacyElementFactory(name,prototype,realm,create,global=()=>globalThis){
  const intrinsics=()=>realm.inputValueIntrinsics??global();
  const typeError=message=>new (intrinsics().TypeError)(message);
  const factory={ [name]:function(){throw typeError(`${name} requires new`);} }[name];
  Object.defineProperty(factory,'prototype',{value:prototype,writable:false});
  return new Proxy(factory,{construct(_target,args,newTarget){
    const requested=newTarget.prototype;
    const parent=object(requested)?requested:functionRealmOf(newTarget,typeError)?.ObjectPrototype
      ??intrinsics().ObjectPrototype??intrinsics().Object.prototype;
    const result=create(args);
    Object.setPrototypeOf(result,parent);
    return result;
  }});
}

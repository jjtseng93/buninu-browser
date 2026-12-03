import {encodeIDBKey} from './keys.js';

// Callers evaluate paths on the structured clone, never on the original page
// value. This avoids repeating getters and ignores non-enumerable properties
// dropped by structured serialization. Missing and present-but-invalid keys
// must stay distinct: only a missing inline key can use a key generator.
export const MISSING_KEY_PATH=Symbol('missing IndexedDB key path');
const identifier=/^[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*$/u;
const object=value=>value!==null&&(typeof value==='object'||typeof value==='function');
const blobGetters=Object.fromEntries(['size','type'].map(name=>[name,Object.getOwnPropertyDescriptor(Blob.prototype,name).get]));
const fileGetters=Object.fromEntries(['name','lastModified'].map(name=>[name,Object.getOwnPropertyDescriptor(File.prototype,name).get]));

export function validIDBKeyPath(path) {
  if(Array.isArray(path)){
    if(!path.length)return false;
    for(const value of path)if(typeof value!=='string'||!validIDBKeyPath(value))return false;
    return true;
  }
  return typeof path==='string'&&(path===''||path.split('.').every(part=>identifier.test(part)));
}
function implicit(value,name) {
  if(typeof value==='string'&&name==='length'||Array.isArray(value)&&name==='length')return value.length;
  const getter=Object.hasOwn(blobGetters,name)?blobGetters[name]:Object.hasOwn(fileGetters,name)?fileGetters[name]:null;
  if(getter){try{return getter.call(value);}catch{/* Native brand mismatch; try own properties below. */}}
  return MISSING_KEY_PATH;
}
export function evaluateIDBKeyPath(value,path) {
  if(Array.isArray(path)){
    const result=[];
    for(const part of path){const key=evaluateIDBKeyPath(value,part);if(key===MISSING_KEY_PATH)return key;result.push(key);}
    return result;
  }
  if(path==='')return value;
  for(const name of path.split('.')){
    const special=implicit(value,name);
    if(special!==MISSING_KEY_PATH){value=special;continue;}
    if(!object(value)||!Object.hasOwn(value,name))return MISSING_KEY_PATH;
    value=value[name];
  }
  return value;
}
export function canInjectIDBKey(value,path) {
  if(typeof path!=='string'||path===''||!validIDBKeyPath(path))return false;
  for(const name of path.split('.')){
    if(!object(value)||implicit(value,name)!==MISSING_KEY_PATH)return false;
    if(!Object.hasOwn(value,name))return true;
    value=value[name];
  }
  return true;
}
export function injectIDBKey(value,path,key) {
  if(!canInjectIDBKey(value,path))return false;
  const parts=path.split('.');
  for(let i=0;i<parts.length;i++){
    const name=parts[i];
    if(i===parts.length-1)return Reflect.defineProperty(value,name,{value:key,writable:true,enumerable:true,configurable:true});
    if(!Object.hasOwn(value,name)){
      const child={};
      if(!Reflect.defineProperty(value,name,{value:child,writable:true,enumerable:true,configurable:true}))return false;
    }
    value=value[name];
  }
  return false;
}
export function indexKeysForValue(value,path,multiEntry=false) {
  const extracted=evaluateIDBKeyPath(value,path);
  if(extracted===MISSING_KEY_PATH)return [];
  const values=multiEntry&&Array.isArray(extracted)?extracted:[extracted],result=[],seen=new Set();
  // Catch only conversion failures we create, never exceptions from getters.
  const invalid={};
  for(const value of values){
    let key;try{key=encodeIDBKey(value,()=>invalid);}catch(error){if(error===invalid)continue;throw error;}
    const identity=Buffer.from(key).toString('hex');
    if(!seen.has(identity)){seen.add(identity);result.push(key);}
  }
  return result;
}

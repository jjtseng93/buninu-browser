import {geometryNumber} from './geometry-number.js';

// Web IDL sequence conversion finishes before Canvas validates the numbers.
// Keep caller-owned arrays/iterators out of the native shim, which retains its
// input and extends odd arrays in place. Do not use Array.from: malformed
// protocols must fail in the defining realm, without closing the iterator.
export function lineDashSequence(source,fail){
 const object=value=>value!==null&&(typeof value==='object'||typeof value==='function');
 if(!object(source))fail('Line dash segments must be a sequence');
 const method=source[Symbol.iterator];
 if(typeof method!=='function')fail('Line dash segments must be iterable');
 const iterator=Reflect.apply(method,source,[]);
 if(!object(iterator))fail('Iterator must be an object');
 const next=iterator.next;
 if(typeof next!=='function')fail('Iterator next must be callable');
 const values=[];
 for(;;){
  const step=Reflect.apply(next,iterator,[]);
  if(!object(step))fail('Iterator result must be an object');
  if(step.done)break;
  values.push(geometryNumber(step.value,fail));
 }
 if(values.some(value=>!Number.isFinite(value)||value<0))return null;
 const length=values.length;
 if(length%2)for(let i=0;i<length;i++)values.push(values[i]);
 return values;
}

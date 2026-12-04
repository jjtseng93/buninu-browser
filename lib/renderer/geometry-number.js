// Web IDL unrestricted double conversion. Perform ToPrimitive before checking
// BigInt/Symbol so the TypeError belongs to the calling interface's realm,
// while exceptions raised by author conversion hooks retain their identity.
export function geometryNumber(value,fail) {
  if(typeof value==='number')return value;
  if(value!==null&&(typeof value==='object'||typeof value==='function')) {
    const exotic=value[Symbol.toPrimitive];
    if(exotic!==undefined&&exotic!==null) {
      if(typeof exotic!=='function')fail('Cannot convert value to a number');
      value=Reflect.apply(exotic,value,['number']);
      if(value!==null&&(typeof value==='object'||typeof value==='function'))fail('Cannot convert value to a primitive');
    } else {
      let primitive=false;
      for(const name of ['valueOf','toString']) {
        const method=value[name];
        if(typeof method!=='function')continue;
        const next=Reflect.apply(method,value,[]);
        if(next===null||(typeof next!=='object'&&typeof next!=='function')){value=next;primitive=true;break;}
      }
      if(!primitive)fail('Cannot convert value to a primitive');
    }
  }
  if(typeof value==='bigint'||typeof value==='symbol')fail('A number is required');
  return +value;
}

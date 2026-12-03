import {encodingString} from '../renderer/encoding-string.js';
const slots=new WeakMap();
const object=value=>value!==null&&(typeof value==='object'||typeof value==='function');
export function idbVersionChangeEventInterface(Event,global=()=>globalThis){
  const error=(name,message)=>new (global()[name])(message);
  const unsigned=value=>{
    if(object(value)){
      const exotic=value[Symbol.toPrimitive];
      if(exotic!=null){
        if(typeof exotic!=='function')throw error('TypeError','Invalid primitive converter');
        value=Reflect.apply(exotic,value,['number']);
      }else{
        const original=value;
        for(const key of ['valueOf','toString']){
          const method=original[key];
          if(typeof method==='function'){
            value=Reflect.apply(method,original,[]);if(!object(value))break;
          }
        }
      }
    }
    if(object(value)||typeof value==='bigint'||typeof value==='symbol')throw error('TypeError','Version must be a number');
    const number=Number(value);
    if(!Number.isFinite(number)||number===0)return 0;
    const size=1n<<64n;return Number((BigInt(Math.trunc(number))%size+size)%size);
  };
  function IDBVersionChangeEvent(type,options=undefined){
    if(!new.target||!arguments.length)throw error('TypeError','Event requires new and a type');
    type=encodingString(type,error);
    if(options!=null&&!object(options))throw error('TypeError','Event options must be a dictionary');
    const init={bubbles:Boolean(options?.bubbles),cancelable:Boolean(options?.cancelable),composed:Boolean(options?.composed)};
    const next=options?.newVersion;
    const newVersion=next==null?null:unsigned(next);
    const old=options?.oldVersion;
    const oldVersion=old===undefined?0:unsigned(old);
    const event=new Event(type,init),prototype=new.target.prototype;
    Object.setPrototypeOf(event,object(prototype)?prototype:IDBVersionChangeEvent.prototype);
    slots.set(event,{oldVersion,newVersion});return event;
  }
  IDBVersionChangeEvent.prototype=Object.create(Event.prototype,{constructor:{value:IDBVersionChangeEvent,writable:true,configurable:true}});
  Object.setPrototypeOf(IDBVersionChangeEvent,Event);
  Object.defineProperty(IDBVersionChangeEvent,'prototype',{writable:false});
  for(const name of ['oldVersion','newVersion'])Object.defineProperty(IDBVersionChangeEvent.prototype,name,{
    get(){const values=slots.get(this);if(!values)throw error('TypeError','Illegal invocation');return values[name];},enumerable:true,configurable:true,
  });
  Object.defineProperty(IDBVersionChangeEvent.prototype,Symbol.toStringTag,{value:'IDBVersionChangeEvent',configurable:true});
  return IDBVersionChangeEvent;
}

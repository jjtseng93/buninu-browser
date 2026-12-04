import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function page(source){
 const host=new RendererHost({timeout:15000});
 try{
  await host.call('loadDocument',{url:'https://typed-conversion.test/',source:'<!doctype html><div id="box" style="width:23px"></div>'});
  return await host.call('evaluate',source);
 }finally{await host.close();}
}

test('Typed OM numeric APIs throw exact page TypeErrors for rejected primitive conversions',async()=>{
 expect(await page(`(()=>{
  const failures=[],unit=CSS.px(7),check=(name,ok)=>{if(!ok)failures.push(name);};
  const inputs=[()=>Symbol(),()=>1n,()=>Object(1n),()=>Object(Symbol()),()=>({valueOf(){return 1n;}}),()=>({[Symbol.toPrimitive](){return Symbol();}}),()=>({[Symbol.toPrimitive]:1}),()=>({[Symbol.toPrimitive](){return {};}}),()=>({valueOf(){return {};},toString(){return {};}})];
  const operations=[v=>new CSSUnitValue(v,'px'),v=>CSS.px(v),v=>unit.value=v,v=>CSS.number(1).add(v),v=>new CSSMathSum(v),v=>new CSSScale(v,1),v=>new CSSRotate(v,0,1,CSS.deg(0))];
  for(let i=0;i<inputs.length;i++)for(let j=0;j<operations.length;j++){
   let error;try{operations[j](inputs[i]());}catch(value){error=value;}
   check(i+':'+j,error&&Object.getPrototypeOf(error)===TypeError.prototype);
  }
  check('setter atomic',unit.value===7);
  const sentinel=new TypeError('author');
  for(let j=0;j<operations.length;j++){
   let error;try{operations[j]({valueOf(){throw sentinel;}});}catch(value){error=value;}
   check('author '+j,error===sentinel);
  }
  const order=[];new CSSUnitValue({[Symbol.toPrimitive](hint){order.push(hint);return 2;}},{toString(){order.push('unit');return 'px';}});
  check('order',order.join(',')==='number,unit');
  for(const value of [NaN,Infinity,-Infinity,-0])check('number '+String(value),Object.is(CSS.number(value).value,value));
  return failures;
 })()`)).toEqual([]);
},20000);

test('readonly Typed OM map readers reject forged receivers before getters and preserve genuine altered prototypes',async()=>{
 expect(await page(`(()=>{
  const failures=[],box=document.getElementById('box'),Read=StylePropertyMapReadOnly.prototype;
  for(const receiver of [{},null,undefined,Object.create(Read),new Proxy(box.attributeStyleMap,{})])for(const name of ['get','getAll','has']){
   let touches=0,error;const property={toString(){touches++;return 'width';}};
   try{Read[name].call(receiver,property);}catch(value){error=value;}
   if(!error||Object.getPrototypeOf(error)!==TypeError.prototype)failures.push(name+': exact realm');
   if(touches)failures.push(name+': conversion before brand');
  }
  const forged={getAll(){failures.push('forged public getAll');return [];}};
  for(const name of ['get','has']){let error;try{Read[name].call(forged,'width');}catch(value){error=value;}if(!error||Object.getPrototypeOf(error)!==TypeError.prototype)failures.push(name+': forged method');}
  for(const map of [box.attributeStyleMap,box.computedStyleMap()]){
   Object.defineProperty(map,'getAll',{get(){throw Error('author getter');}});Object.setPrototypeOf(map,null);
   if(Read.get.call(map,'width').value!==23||!Read.has.call(map,'width')||Read.getAll.call(map,'width')[0].value!==23)failures.push('genuine private brand');
  }
  return failures;
 })()`)).toEqual([]);
},20000);

test('borrowed Typed OM numeric and map operations retain their defining iframe realm and author errors',async()=>{
 expect(await page(`(()=>{
  const failures=[],frame=document.createElement('iframe');document.body.appendChild(frame);const other=frame.contentWindow;
  const wrong=(name,fn)=>{let error;try{fn();}catch(value){error=value;}if(!error||Object.getPrototypeOf(error)!==other.TypeError.prototype||Object.getPrototypeOf(error)===TypeError.prototype)failures.push(name);};
  wrong('factory',()=>other.CSS.px(Symbol()));
  wrong('constructor',()=>new other.CSSUnitValue({valueOf(){return 1n;}},'px'));
  const local=other.CSS.px(5),setter=Object.getOwnPropertyDescriptor(other.CSSUnitValue.prototype,'value').set;
  wrong('setter',()=>setter.call(local,Object(1n)));
  for(const name of ['get','getAll','has'])wrong('map '+name,()=>other.StylePropertyMapReadOnly.prototype[name].call(null,'width'));
  const sentinel=new TypeError('parent author');let error;try{other.CSS.px({valueOf(){throw sentinel;}});}catch(value){error=value;}
  if(error!==sentinel)failures.push('author exception changed');
  const sum=new CSSMathSum(CSS.number(1),CSS.number(2));if(sum.operator!=='sum')failures.push('initial operator');Function('value','value.operator="ignored"')(sum);
  if(sum.operator!=='sum')failures.push('sloppy readonly write');
  try{Function('value','"use strict";value.operator="bad"')(sum);failures.push('strict readonly missing error');}catch(value){if(value.name!=='TypeError')failures.push('strict readonly error kind');}
  if(sum.operator!=='sum')failures.push('readonly value changed');
  return failures;
 })()`)).toEqual([]);
},20000);

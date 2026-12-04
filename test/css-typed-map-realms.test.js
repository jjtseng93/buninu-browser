import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function page(source) {
 const host=new RendererHost({timeout:15000});
 try{
  await host.call('loadDocument',{url:'https://typed-map-realms.test/',source:'<!doctype html><div id="box"></div>'});
  return await host.call('evaluate',`(()=>{
   const frame=document.createElement('iframe');document.body.append(frame);
   const other=frame.contentWindow,target=other.document.createElement('div');other.document.body.append(target);
   const map=target.attributeStyleMap,Read=StylePropertyMapReadOnly.prototype,Write=StylePropertyMap.prototype;
   ${source}
  })()`);
 }finally{await host.close();}
}

test('borrowed Typed OM map readers keep the source declaration but create values in their own realm',async()=>{
 expect(await page(`
  target.style.cssText='width:23px;animation-duration:1s,2s';
  const value=Read.get.call(map,'width'),values=Read.getAll.call(map,'animation-duration');
  const size=Object.getOwnPropertyDescriptor(Read,'size').get.call(map);
  const entries=Read.entries.call(map),savedKeys=[...Read.keys.call(map)];
  target.style.width='42px';const snapshot=new Map(entries);
  const snapshotValues=snapshot.get('width');
  const calls=[],receiver={};Read.forEach.call(map,function(values,key,self){calls.push([this===receiver,self===map,Object.getPrototypeOf(values)===Array.prototype,key]);},receiver);
  Object.setPrototypeOf(map,null);
  return {value:[value.value,Object.getPrototypeOf(value)===CSSUnitValue.prototype],
    values:[Object.getPrototypeOf(values)===Array.prototype,values.map(v=>v.value)],size,
    snapshot:[snapshotValues[0].value,Object.getPrototypeOf(snapshotValues)===Array.prototype],
    keys:savedKeys,live:Read.get.call(map,'width').value,has:Read.has.call(map,'width'),calls};
 `)).toEqual({value:[23,true],values:[true,[1,2]],size:2,snapshot:[23,true],keys:['width','animation-duration'],live:42,has:true,
  calls:[[true,true,true,'width'],[true,true,true,'animation-duration']]});
},20000);

test('borrowed map mutators accept foreign inline maps but still reject computed and forged brands first',async()=>{
 expect(await page(`
  Write.set.call(map,'width',CSS.px(23));
  const computed=target.computedStyleMap();Object.setPrototypeOf(computed,other.StylePropertyMap.prototype);
  const failures=[],bad=[computed,{},Object.create(other.StylePropertyMap.prototype),new Proxy(map,{})];
  const revoked=Proxy.revocable(map,{});revoked.revoke();bad.push(revoked.proxy);
  for(const receiver of bad)for(const method of ['set','append','delete','clear']){
   let touches=0,error;try{Write[method].call(receiver,{toString(){touches++;return 'animation-duration';}},'1s');}catch(e){error=e;}
   if(!error||Object.getPrototypeOf(error)!==TypeError.prototype||touches)failures.push(method);
  }
  const local=document.getElementById('box').attributeStyleMap;let error;
  try{other.StylePropertyMap.prototype.set.call(local,'width',CSS.deg(2));}catch(e){error=e;}
  if(!error||Object.getPrototypeOf(error)!==other.TypeError.prototype)failures.push('method exception realm');
  const initial=target.style.width;Write.delete.call(map,'width');const removed=target.style.width;
  Write.set.call(map,'height','7px');Write.clear.call(map);
  return {failures,values:[initial,removed,target.style.cssText]};
 `)).toEqual({failures:[],values:['23px','','']});
},20000);

test('computed maps borrowed across documents retain source registration, connectivity and reification',async()=>{
 expect(await page(`
  other.CSS.registerProperty({name:'--length',syntax:'<length>',inherits:false,initialValue:'2px'});
  target.style.cssText='--length:3in;width:50%';const computed=target.computedStyleMap();
  const value=Read.get.call(computed,'--length'),width=Read.get.call(computed,'width');
  const saved=Read.entries.call(computed);target.style.setProperty('--length','4in');
  const next=Read.get.call(computed,'--length');target.remove();
  const absent=Read.get.call(computed,'width')===undefined,size=Object.getOwnPropertyDescriptor(Read,'size').get.call(computed);
  const old=new Map(saved).get('--length')[0];other.document.body.append(target);
  return {values:[value.value,value.unit,next.value,old.value,width.value,width.unit],
    realms:[Object.getPrototypeOf(value)===CSSUnitValue.prototype,Object.getPrototypeOf(old)===CSSUnitValue.prototype],
    detached:[absent,size],reconnected:Read.get.call(computed,'--length').value};
 `)).toEqual({values:[288,'px',384,288,50,'percent'],realms:[true,true],detached:[true,0],reconnected:384});
},20000);

test('StylePropertyMap append uses its own built-in setter even when author code replaces public set',async()=>{
 expect(await page(`
  const local=document.getElementById('box').attributeStyleMap,append=Write.append;
  const sentinel=new Error('author set');let touches=0;
  Write.set=function(){touches++;throw sentinel;};other.StylePropertyMap.prototype.set=Write.set;
  for(const value of [local,map]){
   Object.defineProperty(value,'set',{get(){touches++;throw sentinel;}});
   append.call(value,'animation-duration','1s');append.call(value,'animation-duration',CSS.s(2));
  }
  return {touches,local:document.getElementById('box').style.animationDuration,foreign:target.style.animationDuration};
 `)).toEqual({touches:0,local:'1s, 2s',foreign:'1s, 2s'});
},20000);

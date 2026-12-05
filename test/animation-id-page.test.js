import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
async function page(body){const h=new RendererHost();try{await h.call('loadDocument',{url:'https://animation-id.test/',source:'<!doctype html><body></body>'});return await h.call('evaluate',`(()=>{${body}})()`)}finally{await h.close()}}
test('Animation.id defaults to empty and converts DOMString values in private state',async()=>{
 expect(await page(`const a=new Animation(),b=document.body.animate({},1000),rows=[a.id,b.id];for(const v of [12,null,undefined]){a.id=v;rows.push(a.id)}let hint;a.id={[Symbol.toPrimitive](h){hint=h;return 'named'}};rows.push(a.id,hint,b.id,Object.hasOwn(a,'id'));a.cancel();b.cancel();return rows;`)).toEqual(['','','12','null','undefined','named','string','',false]);
});
test('Animation.id rejects forged receivers before conversion and preserves failed assignments',async()=>{
 expect(await page(`const a=new Animation();a.id='saved';const d=Object.getOwnPropertyDescriptor(Animation.prototype,'id');if(!d)return {missing:true};let touched=false,brand=false,symbol=false;try{d.set.call({}, {toString(){touched=true;return 'bad'}})}catch(e){brand=e instanceof TypeError}try{a.id=Symbol()}catch(e){symbol=e instanceof TypeError}const sentinel={};let identity=false;try{a.id={toString(){throw sentinel}}}catch(e){identity=e===sentinel}let getter=false;try{d.get.call({})}catch(e){getter=e instanceof TypeError}const r=[touched,brand,symbol,identity,getter,a.id];a.cancel();return r;`)).toEqual([false,true,true,true,true,'saved']);
});

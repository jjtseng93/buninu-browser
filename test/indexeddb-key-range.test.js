import {test,expect} from 'bun:test';
import {createIDBKeyRange} from '../lib/indexeddb/key-range.js';
import {RendererHost} from '../lib/renderer/host.js';

test('key range illegal constructor calls throw in their supplied realm',()=>{
 class PageTypeError extends TypeError {}
 const {IDBKeyRange}=createIDBKeyRange({global:()=>({TypeError:PageTypeError,DOMException})});
 expect(()=>IDBKeyRange()).toThrow(PageTypeError);
 expect(()=>new IDBKeyRange()).toThrow(PageTypeError);
 expect(IDBKeyRange.only(3).includes(3)).toBe(true);
 expect(Object.getOwnPropertyDescriptor(IDBKeyRange,'prototype').writable).toBe(false);
});

test('key ranges preserve private bounds and reject invalid or empty ranges',()=>{
 const {IDBKeyRange:R,toRange}=createIDBKeyRange();
 const input=[new Date(10),new Uint8Array([1,2])],range=R.only(input);
 input[0].setTime(20);input[1][0]=9;
 const lower=range.lower;lower[0].setTime(30);new Uint8Array(lower[1])[0]=7;
 expect(range.includes([new Date(10),new Uint8Array([1,2])])).toBe(true);
 expect(range.includes(input)).toBe(false);
 const encoded=toRange(range);encoded.lower.fill(0);
 expect(range.includes([new Date(10),new Uint8Array([1,2])])).toBe(true);
 expect(R.lowerBound(0).upperOpen).toBe(true);expect(R.upperBound(0).lowerOpen).toBe(true);
 for(const f of [()=>R.bound(2,1),()=>R.bound(1,1,true),()=>R.only(NaN),()=>R.only(undefined)])expect(f).toThrow(expect.objectContaining({name:'DataError'}));
 for(const f of [()=>R.bound(1),()=>R.only(),()=>new R(),()=>R.prototype.includes.call({},1),()=>range.includes()])expect(f).toThrow(TypeError);
 expect(Object.prototype.toString.call(range)).toBe('[object IDBKeyRange]');
 expect(toRange(null)).toBeNull();
 const other=createIDBKeyRange();
 expect(other.IDBKeyRange.prototype.includes.call(range,[new Date(10),new Uint8Array([1,2])])).toBe(true);
 expect(other.toRange(range)).toEqual(toRange(range));
 expect(Object.keys(R)).toEqual(['only','lowerBound','upperBound','bound']);
});

test('page key range interfaces use realm errors and expose cloned bounds',async()=>{
 const host=new RendererHost({timeout:20000});
 try{
  await host.call('loadDocument',{url:'https://idb.test/',source:'<p>key ranges</p>'});
  expect(await host.call('evaluate',`(()=>{
   const r=IDBKeyRange.bound([1],[3],true);const a=r.lower;a[0]=99;
   const result=[r instanceof IDBKeyRange,r.lower[0],r.includes([2]),!r.includes([1]),r.includes([3]),Array.isArray(r.lower)];
   try{r.includes()}catch(e){result.push(e instanceof TypeError)}
   try{IDBKeyRange.only(null)}catch(e){result.push(e instanceof DOMException,e.name==='DataError')}
   return result;
  })()`)).toEqual([true,1,true,true,true,true,true,true,true]);
 }finally{await host.close();}
},30000);

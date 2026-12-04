import {expect,test} from 'bun:test';
import {beginImageLoad,finishImageLoad,imageSourceChanged,installImageLoadingAttributes} from '../lib/renderer/image-loading.js';

function setup(request=()=>{}){
  class Image {constructor(src='/pending'){this.src=src;}getAttribute(name){return name==='src'?this.src:null;}}
  const dispose=installImageLoadingAttributes(Image.prototype,image=>image,request);
  return {Image,dispose};
}
const result=promise=>promise.then(value=>({ok:true,value}),error=>({ok:false,error}));

test('pending image decode requests settle together and permit another request',async()=>{
  const {Image,dispose}=setup();const image=new Image();
  const first=result(image.decode()),second=result(image.decode());
  await Promise.resolve();
  beginImageLoad(image,image.src);finishImageLoad(image,image.src,{width:3,height:2});
  expect(await first).toEqual({ok:true,value:undefined});
  expect(await second).toEqual({ok:true,value:undefined});
  expect(image.naturalWidth).toBe(3);
  image.src='/broken';imageSourceChanged(image);
  const third=result(image.decode());await Promise.resolve();
  finishImageLoad(image,image.src,null);
  expect((await third).error.name).toBe('EncodingError');
  dispose();
});

test('changing or removing a source rejects only its pending decode request',async()=>{
  const {Image,dispose}=setup();const image=new Image();
  const first=result(image.decode());await Promise.resolve();
  image.src='/replacement';imageSourceChanged(image);
  expect((await first).error.name).toBe('EncodingError');
  const second=result(image.decode());await Promise.resolve();
  finishImageLoad(image,'/pending',{width:1,height:1});
  image.src=null;imageSourceChanged(image);
  expect((await second).error.name).toBe('EncodingError');
  const empty=await result(image.decode());
  expect(empty.error.name).toBe('EncodingError');
  dispose();
});

test('request exceptions reject decode even when the thrown value is falsey',async()=>{
  for(const value of [new Error('request failed'),undefined,null,0,false]){
    const {Image,dispose}=setup(()=>{throw value;});
    const image=new Image();
    const outcome=await result(image.decode());
    expect(outcome.ok).toBe(false);expect(outcome.error).toBe(value);
    // A later resource callback and disposal cannot change a rejected result.
    finishImageLoad(image,image.src,{width:1,height:1});dispose();
  }
});

test('disposing an image scope rejects registered and queued decodes without touching another scope',async()=>{
  let requests=0;
  const a=setup(()=>requests++),b=setup();
  const first=new a.Image(),second=new a.Image(),other=new b.Image();
  const pending=result(first.decode()),unrelated=result(other.decode());
  await Promise.resolve();
  const queued=result(second.decode());
  a.dispose();a.dispose();
  expect((await pending).error.name).toBe('EncodingError');
  expect((await queued).error.name).toBe('EncodingError');
  expect((await result(second.decode())).error.name).toBe('EncodingError');
  expect(requests).toBe(1);
  finishImageLoad(other,other.src,{width:1,height:1});
  expect((await unrelated).ok).toBe(true);
  b.dispose();
});

test('a synchronous image completion is not undone by a later request exception',async()=>{
  const {Image,dispose}=setup(image=>{
    finishImageLoad(image,image.src,{width:2,height:1});
    throw new Error('after completion');
  });
  expect((await result(new Image().decode())).ok).toBe(true);
  dispose();
});

test('only pending decode activity retains detached images across GC',async()=>{
  const child=Bun.spawn([process.execPath,new URL('./fixtures/image-decode-gc.js',import.meta.url).pathname],{stdout:'pipe',stderr:'pipe'});
  const [out,error,code]=await Promise.all([new Response(child.stdout).text(),new Response(child.stderr).text(),child.exited]);
  expect({code,error,out}).toEqual({code:0,error:'',out:'pending image decode GC lifetime passed\n'});
},10000);

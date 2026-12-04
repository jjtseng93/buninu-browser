// Run in a separate process so unrelated test/renderer references cannot keep
// a target alive. GC happens in a later job than creation or WeakRef.deref().
import {strict as assert} from 'node:assert';
import {finishImageLoad,imageSourceChanged,installImageLoadingAttributes} from '../../lib/renderer/image-loading.js';
import {WeakElementSet} from '../../lib/renderer/weak-element-set.js';
const sleep=Bun.sleep,requests=new WeakElementSet();
class Image {constructor(name){this.name=name;this.src='/pending';}getAttribute(name){return name==='src'?this.src:null;}}
const dispose=installImageLoadingAttributes(Image.prototype,image=>image,image=>requests.add(image));
const observe=(record,promise)=>{
  record.promise=promise;
  promise.then(()=>{record.outcome='resolved';},error=>{record.outcome=error?.name;});
};
function make(name,decode=true){
  const image=new Image(name),record={name,ref:new WeakRef(image),outcome:null};
  if(decode)observe(record,image.decode());else requests.add(image);
  return record;
}
async function collect(){for(let i=0;i<12;i++){await sleep(0);Bun.gc(true);}await sleep(0);}
function complete(){for(const image of requests)finishImageLoad(image,image.src,image.name==='success'?{width:1,height:1}:null);}
function cancel(record){const image=record.ref.deref();image.src=null;imageSourceChanged(image);}
const success=make('success'),error=make('error'),plain=make('plain',false);
await sleep(0);
await collect();
assert.equal(!!plain.ref.deref(),false,'GC control without a pending decode must be collected');
assert.equal(!!success.ref.deref(),true,'pending success image must survive without an author reference');
assert.equal(!!error.ref.deref(),true,'pending failure image must survive without an author reference');
complete();await sleep(0);
assert.equal(success.outcome,'resolved');assert.equal(error.outcome,'EncodingError');
await collect();
assert.equal(!!success.ref.deref(),false,'successful decode must release its image');
assert.equal(!!error.ref.deref(),false,'failed decode must release its image');

const changed=make('changed');await sleep(0);cancel(changed);await sleep(0);
assert.equal(changed.outcome,'EncodingError');
await collect();assert.equal(!!changed.ref.deref(),false,'source cancellation must release its image');
const stopped=make('stopped');await sleep(0);dispose();await sleep(0);
assert.equal(stopped.outcome,'EncodingError');
await collect();assert.equal(!!stopped.ref.deref(),false,'realm disposal must release pending images');

class ThrowImage extends Image {}
const failure=new Error('request failure');
const disposeThrows=installImageLoadingAttributes(ThrowImage.prototype,image=>image,()=>{throw failure;});
function makeThrow(){
  const image=new ThrowImage('throws'),record={ref:new WeakRef(image),outcome:null};
  observe(record,image.decode());return record;
}
const thrown=makeThrow();await sleep(0);
assert.equal(thrown.outcome,'Error');
await collect();assert.equal(!!thrown.ref.deref(),false,'a throwing request must release its image');
disposeThrows();
process.stdout.write('pending image decode GC lifetime passed\n');

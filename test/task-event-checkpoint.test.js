import {test,expect} from 'bun:test';
import {createMicrotaskCheckpointQueue,withTaskEventCheckpoint,checkpointTaskEvent} from '../lib/renderer/task-event-checkpoint.js';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {BindingRealm,eventConstructors,eventTargetConstructor} from '../lib/renderer/bindings.js';

test('checkpoint drains first and cleans transactions created in every page realm',()=>{
  const queue=createMicrotaskCheckpointQueue(),a=new Set(),b=new Set(),seen=[];
  queue.add(a,()=>seen.push('A'));
  queue.run(()=>{
    seen.push('microtask');queue.add(b,()=>seen.push('B'));
    expect(queue.run(()=>{throw Error('recursive drain');})).toBe(false);
    expect(seen).toEqual(['microtask']);
  });
  expect(seen).toEqual(['microtask','A','B']);expect(a.size+b.size).toBe(0);
  queue.run(()=>seen.push('next'));expect(seen).toEqual(['microtask','A','B','next']);
});

test('disposal forgets pending owner cleanup without retaining an idle realm',()=>{
  const queue=createMicrotaskCheckpointQueue(),owner=new Set();let calls=0;
  queue.add(owner,()=>calls++);queue.forget(owner);queue.run(()=>{});
  expect(calls).toBe(0);expect(owner.size).toBe(0);
  queue.add(owner,()=>calls++);queue.run(()=>{});expect(calls).toBe(1);
});

test('a throwing drain restores checkpoint state and leaves cleanup for a later checkpoint',()=>{
  const queue=createMicrotaskCheckpointQueue(),owner=new Set(),sentinel={};let calls=0;
  queue.add(owner,()=>calls++);
  let caught;try{queue.run(()=>{throw sentinel;});}catch(error){caught=error;}
  expect(caught).toBe(sentinel);
  expect(calls).toBe(0);queue.run(()=>{});expect(calls).toBe(1);
});

test('only the explicitly marked native event checkpoints and its mark is finally removed',()=>{
  const outer={},nested={},sentinel={};let calls=0;
  let caught;try{withTaskEventCheckpoint(outer,()=>calls++,()=>{
    checkpointTaskEvent(nested);expect(calls).toBe(0);
    checkpointTaskEvent(outer);expect(calls).toBe(1);throw sentinel;
  });}catch(error){caught=error;}
  expect(caught).toBe(sentinel);
  checkpointTaskEvent(outer);expect(calls).toBe(1);
  // Nested marks, including the same event, must not clear the outer fast-path
  // guard. A throwing inner dispatch restores both the marker and the count.
  const seen=[];
  withTaskEventCheckpoint(outer,()=>seen.push('outer'),()=>{
    withTaskEventCheckpoint(nested,()=>seen.push('nested'),()=>{
      checkpointTaskEvent(nested);checkpointTaskEvent(outer);
    });
    checkpointTaskEvent(nested);checkpointTaskEvent(outer);
    try{withTaskEventCheckpoint(outer,()=>seen.push('replacement'),()=>{
      checkpointTaskEvent(outer);throw sentinel;
    });}catch(error){expect(error).toBe(sentinel);}
    checkpointTaskEvent(outer);
  });
  checkpointTaskEvent(outer);checkpointTaskEvent(nested);
  expect(seen).toEqual(['nested','outer','outer','replacement','outer']);
});

function bindings(checkpoint,errors,eventCapture=false){
  const {window}=parseHTMLDocument('<!doctype html><body>');let targets;
  const global={TypeError,DOMException};
  const captures={ordinary:0,event:0};
  const capture=callback=>event=>{try{return callback(event);}catch(error){errors.push(error);}};
  const hooks={pageGlobal:()=>global,targetOf:real=>targets.targetOf(real),
    microtaskCheckpoint:checkpoint,captureCallback:callback=>{captures.ordinary++;return capture(callback);},
    call:(fn,self,args)=>{try{return Reflect.apply(fn,self,args);}catch(error){errors.push(error);}}};
  if(eventCapture)hooks.captureEventCallback=callback=>{
    captures.event++;const captured=capture(callback);
    return event=>{try{return captured(event);}finally{checkpointTaskEvent(event);}};
  };
  const realm=new BindingRealm(window,hooks);
  realm.inputValueIntrinsics=global;targets=eventTargetConstructor(realm);
  return {targets,...eventConstructors(realm),captures,close:()=>window.happyDOM.close()};
}

test('native task onhandler finishes return-false cancellation before its checkpoint',()=>{
  const seen=[],errors=[];let event;
  const f=bindings(()=>seen.push(['checkpoint',event.defaultPrevented]),errors);
  try{
    const target=new f.targets.EventTarget();
    f.targets.defineHandler(Object.getPrototypeOf(target),'probe');
    target.onprobe=()=>{seen.push(['handler']);return false;};
    target.addEventListener('probe',()=>seen.push(['listener',event.defaultPrevented]));
    event=new f.Event('probe',{cancelable:true});
    expect(f.targets.dispatchTaskEventResult(target,event)).toEqual({canceled:true,threw:false});
    expect(seen).toEqual([['handler'],['checkpoint',true],['listener',true],['checkpoint',true]]);
    seen.length=0;target.dispatchEvent(event);
    expect(seen).toEqual([['handler'],['listener',true]]);expect(errors).toEqual([]);
  }finally{f.close();}
});

test('listener getter exceptions are reported before a native callback checkpoint',()=>{
  const seen=[],errors=[];const sentinel={};
  const f=bindings(()=>seen.push(errors.length),errors);
  try{
    const target=new f.targets.EventTarget();
    target.addEventListener('probe',{get handleEvent(){throw sentinel;}});
    f.targets.dispatchTaskEvent(target,new f.Event('probe'));
    expect(errors).toEqual([sentinel]);expect(seen).toEqual([1]);
  }finally{f.close();}
});


test('event captures replace ordinary wrappers without moving onhandler order or double checkpoints',()=>{
  const seen=[],errors=[];let event;
  const f=bindings(()=>seen.push(['checkpoint',event.defaultPrevented]),errors,true);
  try{
    const target=new f.targets.EventTarget();
    f.targets.defineHandler(Object.getPrototypeOf(target),'probe');
    target.addEventListener('probe',()=>seen.push(['first']));
    target.onprobe=()=>seen.push(['old']);
    target.addEventListener('probe',()=>seen.push(['last']));
    target.onprobe=()=>{seen.push(['replacement']);return false;};
    event=new f.Event('probe',{cancelable:true});
    expect(f.targets.dispatchTaskEventResult(target,event)).toEqual({canceled:true,threw:false});
    expect(seen).toEqual([['first'],['checkpoint',false],['replacement'],['checkpoint',true],['last'],['checkpoint',true]]);
    expect(f.captures).toEqual({ordinary:0,event:4});expect(errors).toEqual([]);
    seen.length=0;target.dispatchEvent(event);
    expect(seen).toEqual([['first'],['replacement'],['last']]);
  }finally{f.close();}
});

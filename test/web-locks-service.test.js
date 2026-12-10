import {test,expect} from 'bun:test';
import {WebLockService} from '../lib/web-locks/service.js';
import {createWebLocks} from '../lib/web-locks/page-api.js';
import {IDBHostChannel} from '../lib/indexeddb/channel.js';
import {createIDBRendererChannel} from '../lib/indexeddb/renderer-channel.js';

const request=(id,name='test',options={})=>({action:'request',request:id,name,mode:'exclusive',ifAvailable:false,steal:false,...options});
test('host coordinator owns handle namespaces, validates wire values and drops dead clients',async()=>{
  const service=new WebLockService(),aEvents=[],bEvents=[];
  const a=service.bind('https://a.test',event=>aEvents.push(event)),b=service.bind('https://a.test',event=>bEvents.push(event));
  const other=service.bind('https://b.test',()=>{});
  try {
    a.handle(request(1));b.handle(request(1));other.handle(request(1));
    b.handle({action:'release',request:2});
    expect(b.handle({action:'query'}).held).toHaveLength(1);
    expect(aEvents.map(e=>e.request)).toEqual([1]);expect(bEvents).toEqual([]);
    expect(()=>b.handle(request(1))).toThrow(TypeError);
    for (const value of [request(0),request(2,'-reserved'),request(2,'x',{mode:'invalid'}),request(2,'x',{steal:true,mode:'shared'})])
      expect(()=>b.handle(value)).toThrow(TypeError);
    a.close();expect(bEvents.map(e=>e.request)).toEqual([1]);
    b.close();expect(other.handle({action:'query'}).held).toHaveLength(1);
    expect(()=>service.bind('null',()=>{})).toThrow(DOMException);
  } finally {a.close();b.close();other.close();}
});

test('stolen callbacks cannot release a later lock, and closing clients removes all their pending requests',()=>{
  const service=new WebLockService(),events=[];
  const a=service.bind('https://a.test',event=>events.push(['a',event.type,event.request]));
  const b=service.bind('https://a.test',event=>events.push(['b',event.type,event.request]));
  const c=service.bind('https://a.test',event=>events.push(['c',event.type,event.request]));
  try {
    a.handle(request(1));a.handle(request(2));b.handle(request(1));c.handle(request(1,'test',{steal:true}));
    expect(events).toEqual([['a','grant',1],['a','stolen',1],['c','grant',1]]);
    a.handle({action:'release',request:1});expect(c.handle({action:'query'}).held).toHaveLength(1);
    a.close();expect(c.handle({action:'query'}).pending).toHaveLength(1);
    c.close();expect(events.at(-1)).toEqual(['b','grant',1]);
  } finally {a.close();b.close();c.close();}
});

test('an abort between host grant and callback task releases the lock without invoking the callback',async()=>{
  const service=new WebLockService(),tasks=[];let host;
  const renderer=createIDBRendererChannel(message=>{void host.handle(structuredClone(message));});
  host=new IDBHostChannel({origin:'https://a.test',send:message=>renderer.handle(structuredClone(message)),
    createLockEndpoint:emit=>service.bind('https://a.test',emit)});
  const api=createWebLocks({origin:()=> 'https://a.test',createScope:renderer.createScope,queueTask:task=>tasks.push(task)});
  api.initialize(globalThis);
  const navigator=Object.create({});api.attachNavigator(navigator);
  try {
    const controller=new AbortController(),sentinel={};let called=false;
    const pending=navigator.locks.request('test',{signal:controller.signal},()=>called=true);
    expect(tasks).toHaveLength(1);
    controller.signal.dispatchEvent(new Event('abort'));
    expect((await navigator.locks.query()).held).toHaveLength(1);
    controller.abort(sentinel);await expect(pending).rejects.toBe(sentinel);
    tasks.shift()();
    expect(called).toBe(false);
    expect(await navigator.locks.query()).toEqual({held:[],pending:[]});
    const forged=renderer.createScope({origin:'https://other.test',storage:'locks'});
    await expect(forged.rpc({action:'query'})).rejects.toMatchObject({name:'SecurityError'});
  } finally {api.dispose();renderer.close();host.close();}
});

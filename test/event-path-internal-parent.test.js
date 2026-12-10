import {test,expect} from 'bun:test';
import Window from '../vendor/happy-dom/packages/happy-dom/src/window/Window.ts';
import * as S from '../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {assignSlotNodes} from '../lib/renderer/slot-assignment.js';
test('event paths use internal parents and do not read Window named parentNode',()=>{
 const w=new Window();const d=w.document;const child=d.createElement('div');d.body.append(child);
 let reads=0;Object.defineProperty(w,'parentNode',{configurable:true,get(){reads++;throw Error('author parentNode getter')}});
 const e=new w.Event('probe',{bubbles:true});e[S.target]=child;
 expect(e.composedPath()).toEqual([child,d.body,d.documentElement,d,w]);expect(reads).toBe(0);
});
test('assigned event paths use internal slot roots and freeze the path during dispatch',()=>{
 const w=new Window(),d=w.document,host=d.createElement('div');d.body.append(host);
 const root=host.attachShadow({mode:'closed',slotAssignment:'manual'}),slot=d.createElement('slot'),child=d.createElement('span');
 root.append(slot);host.append(child);assignSlotNodes(slot,[child],()=>{});
 for(const [object,key] of [[child,'parentNode'],[root,'host'],[root,'mode'],[slot,'getRootNode']])Object.defineProperty(object,key,{configurable:true,get(){throw Error('author '+key)}});
 const expected=[child,slot,root,host,d.body,d.documentElement,d,w],seen=[];
 w.addEventListener('probe',()=>{slot.remove();},{capture:true});
 for(const node of [child,slot,root,host])node.addEventListener('probe',e=>seen.push(e.composedPath()));
 child.dispatchEvent(new w.Event('probe',{bubbles:true}));
 expect(seen).toEqual(Array.from({length:4},()=>expected));
});
test('composed paths ignore author parent and host getters and respect shadow boundaries',()=>{
 const w=new Window(),d=w.document,host=d.createElement('div');d.body.append(host);
 const root=host.attachShadow({mode:'open'}),child=d.createElement('span');root.append(child);
 for(const [object,key] of [[child,'parentNode'],[root,'host'],[w,'parentNode']])Object.defineProperty(object,key,{configurable:true,get(){throw Error('author '+key)}});
 for(const composed of [false,true]){
  const e=new w.Event('probe',{bubbles:true,composed});e[S.target]=child;
  expect(e.composedPath()).toEqual(composed?[child,root,host,d.body,d.documentElement,d,w]:[child,root]);
 }
 const load=new w.Event('load');load[S.target]=d;expect(load.composedPath()).toEqual([d]);
 const standalone=new w.EventTarget();Object.defineProperty(standalone,'parentNode',{get(){throw Error('not a Node')}});
 const e=new w.Event('probe');e[S.target]=standalone;expect(e.composedPath()).toEqual([standalone]);
});

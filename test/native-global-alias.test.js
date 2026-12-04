import {test,expect} from 'bun:test';
import {markNativeApi} from '../lib/renderer/native-functions.js';

test('global aliases retain their canonical function name regardless of property order',()=>{
 for(const aliasFirst of [false,true]){
  const DOMPoint=function DOMPoint(){},DOMRect=function DOMRect(){};
  const root=aliasFirst?{SVGPoint:DOMPoint,SVGRect:DOMRect,DOMPoint,DOMRect}:{DOMPoint,DOMRect,SVGPoint:DOMPoint,SVGRect:DOMRect};
  markNativeApi(root);markNativeApi(root);
  expect(DOMPoint.name).toBe('DOMPoint');expect(DOMRect.name).toBe('DOMRect');
  expect(root.DOMPoint).toBe(root.SVGPoint);expect(root.DOMRect).toBe(root.SVGRect);
 }
});

test('unrelated implementation names still become the first exposed API name without calling global getters',()=>{
 const fn=function implementation(){},root={publicOperation:fn,alias:fn};let calls=0;
 Object.defineProperty(root,'implementation',{get(){calls++;return fn;},configurable:true});
 markNativeApi(root);
 expect(fn.name).toBe('publicOperation');expect(root.alias.name).toBe('publicOperation');expect(calls).toBe(0);
 expect(Object.getOwnPropertyDescriptor(root,'implementation').get.name).toBe('get implementation');
});

test('member aliases and accessor names retain their existing native metadata rules',()=>{
 const fn=function canonical(){},object={alias:fn,canonical:fn};
 Object.defineProperty(object,'length',{get(){return 3;},configurable:true});
 markNativeApi({Utility:object});
 expect(fn.name).toBe('canonical');expect(object.alias).toBe(object.canonical);
 expect(Object.getOwnPropertyDescriptor(object,'length').get.name).toBe('get length');expect(object.length).toBe(3);
});

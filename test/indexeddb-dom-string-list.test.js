import {test,expect} from 'bun:test';
import {createDOMStringLists} from '../lib/indexeddb/dom-string-list.js';
test('DOMStringList is a sorted readonly indexed snapshot with Web IDL methods',()=>{
 const {DOMStringList,create}=createDOMStringLists(),names=['z','a','b'],list=create(names);names.push('c');
 expect(list instanceof DOMStringList).toBe(true);expect(Array.isArray(list)).toBe(false);
 expect([...list]).toEqual(['a','b','z']);expect(list.length).toBe(3);
 expect(Object.prototype.toString.call(list)).toBe('[object DOMStringList]');
 expect(list.item(-1)).toBe(null);expect(list.item(2**32)).toBe('a');expect(list.item(NaN)).toBe('a');
 expect(list.contains({toString:()=> 'b'})).toBe(true);
 expect(()=>list.item()).toThrow(TypeError);expect(()=>list.contains()).toThrow(TypeError);
 expect(()=>list.contains(Symbol())).toThrow(TypeError);expect(()=>list.item(1n)).toThrow(TypeError);
 expect(()=>DOMStringList.prototype.item.call({},0)).toThrow(TypeError);
 expect(Reflect.set(list,'0','other')).toBe(false);expect(Reflect.defineProperty(list,'0',{value:'other'})).toBe(false);
 expect(Reflect.deleteProperty(list,'0')).toBe(false);expect(Reflect.preventExtensions(list)).toBe(false);
 list.extra=1;expect(list.extra).toBe(1);expect([...list]).toEqual(['a','b','z']);
 expect(Object.keys(list)).toEqual(['0','1','2','extra']);
});

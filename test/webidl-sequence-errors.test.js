import {expect,test} from 'bun:test';
import {roundRectArguments} from '../lib/renderer/canvas-round-rect.js';
import {createDOMMatrixInterfaces} from '../lib/renderer/dom-matrix.js';

const fail=message=>{throw new TypeError(message);},rangeFail=message=>{throw new RangeError(message);};
const radii=source=>roundRectArguments([0,0,20,20,source],fail,rangeFail);
const {DOMMatrix,DOMMatrixReadOnly}=createDOMMatrixInterfaces().interfaces;
const capture=fn=>{try{fn();return null;}catch(error){return error;}};

// Web IDL sequence conversion does not close its input on an abrupt completion.
// In particular, an iterator result's value getter is not the conversion hook.
test('roundRect sequence value getter failures do not read iterator return',()=>{
 const sentinel={},events=[];
 const source={[Symbol.iterator](){return {
  next(){return {done:false,get value(){events.push('value');throw sentinel;}};},
  get return(){events.push('return');throw Error('return must not be read');}
 };}};
 expect(capture(()=>radii(source))).toBe(sentinel);expect(events).toEqual(['value']);
});

test('matrix sequence value getter failures do not read iterator return',()=>{
 for(const Matrix of [DOMMatrix,DOMMatrixReadOnly]){
  const sentinel={},events=[];
  const source={[Symbol.iterator](){return {
   next(){return {done:false,get value(){events.push('value');throw sentinel;}};},
   get return(){events.push('return');throw Error('return must not be read');}
  };}};
  expect(capture(()=>new Matrix(source))).toBe(sentinel);expect(events).toEqual(['value']);
 }
});

test('sequence element conversion failures leave a generator suspended and resumable',()=>{
 const sentinel={};
 const radius={get x(){throw sentinel;}},number={valueOf(){throw sentinel;}};
 for(const [convert,element]of [[radii,radius],[value=>new DOMMatrix(value),number],[value=>new DOMMatrixReadOnly(value),number]]){
  let finalized=0;
  function* input(){try{yield element;yield 'resumed';}finally{finalized++;}}
  const iterator=input();expect(capture(()=>convert(iterator))).toBe(sentinel);
  expect(finalized).toBe(0);expect(iterator.next()).toEqual({value:'resumed',done:false});
  expect(iterator.next()).toEqual({value:undefined,done:true});expect(finalized).toBe(1);
 }
});

test('successful sequence completion never looks up iterator return',()=>{
 for(const [convert,values]of [[radii,[2]],[value=>new DOMMatrix(value),[1,0,0,1,2,3]],[value=>new DOMMatrixReadOnly(value),[1,0,0,1,2,3]]]){
  let returnReads=0,index=0;
  const input={[Symbol.iterator](){return {
   next(){return index<values.length?{done:false,value:values[index++]}:{done:true};},
   get return(){returnReads++;throw Error('return must not be read');}
  };}};
  expect(capture(()=>convert(input))).toBe(null);expect(index).toBe(values.length);expect(returnReads).toBe(0);
 }
});

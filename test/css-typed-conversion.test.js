import {test,expect} from 'bun:test';
import {createTypedOM} from '../lib/renderer/css-typed-om.js';
import {createInertWindow} from '../lib/happy-dom/parser.js';

function fixture(){
 class LocalTypeError extends TypeError{}
 const {document}=createInertWindow('https://typed-conversion.test/');
 const page={TypeError:LocalTypeError,Array,Object,Function,DOMException,RangeError};
 const api=createTypedOM({global:()=>page,supports:()=>true,declaration:()=>document.createElement('div').style,computed:element=>element.style});
 api.initialize(page);return {...api,LocalTypeError,document};
}

test('Typed OM number conversion uses interface errors and preserves author exceptions and conversion order',()=>{
 const {interfaces:{CSSUnitValue:Unit},LocalTypeError}=fixture();
 const rejects=[Symbol(),1n,Object(1n),Object(Symbol()),{valueOf(){return 1n;}},{[Symbol.toPrimitive](){return Symbol();}},{[Symbol.toPrimitive]:1},{[Symbol.toPrimitive](){return {};}},{valueOf(){return {};},toString(){return {};}}];
 for(const bad of rejects){
  let error;try{new Unit(bad,'px');}catch(value){error=value;}
  expect(Object.getPrototypeOf(error)).toBe(LocalTypeError.prototype);
 }
 const log=[],unit=new Unit({[Symbol.toPrimitive](hint){log.push(hint);return 2.5;}},{toString(){log.push('unit');return 'px';}});
 expect(log).toEqual(['number','unit']);expect(unit.value).toBe(2.5);
 for(const value of [NaN,Infinity,-Infinity,-0])expect(Object.is(new Unit(value,'number').value,value)).toBe(true);
 for(const [value,wanted]of [[null,0],[true,1],['2.5',2.5],[undefined,NaN]])expect(Object.is(new Unit(value,'number').value,wanted)).toBe(true);
 const sentinel={};let caught;
 try{unit.value={valueOf(){throw sentinel;}};}catch(error){caught=error;}
 expect(caught).toBe(sentinel);expect(unit.value).toBe(2.5);
 let readUnit=false;
 try{new Unit(Symbol(),{toString(){readUnit=true;return 'px';}});}catch{}
 expect(readUnit).toBe(false);
});

test('Typed OM map readers check private brands first and do not dispatch through public getAll',()=>{
 const api=fixture(),{StylePropertyMapReadOnly:Read}=api.interfaces;
 const element=api.document.createElement('div');element.style.width='12px';
 const inline=api.inline(element),computed=api.computed(element);
 for(const receiver of [{},null,undefined,Object.create(Read.prototype),new Proxy(inline,{})])for(const name of ['get','getAll','has']){
  let touched=false,error;
  try{Read.prototype[name].call(receiver,{toString(){touched=true;return 'width';}});}catch(value){error=value;}
  expect(Object.getPrototypeOf(error)).toBe(api.LocalTypeError.prototype);expect(touched).toBe(false);
 }
 for(const map of [inline,computed]){
  Object.defineProperty(map,'getAll',{get(){throw Error('public getAll must not be read');}});
  Object.setPrototypeOf(map,null);
  expect(Read.prototype.get.call(map,'width').value).toBe(12);
  expect(Read.prototype.getAll.call(map,'width')[0].value).toBe(12);
  expect(Read.prototype.has.call(map,'width')).toBe(true);
 }
});

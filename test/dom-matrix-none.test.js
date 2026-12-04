import {expect,test} from 'bun:test';
import {createDOMMatrixInterfaces} from '../lib/renderer/dom-matrix.js';
import {createTypedOM} from '../lib/renderer/css-typed-om.js';
import {createInertWindow} from '../lib/happy-dom/parser.js';
import {supportsDeclaration} from '../lib/style/computed-style.js';

const identities=['','none',' NONE ','NoNe','none/**/','/**/none','/**/ NoNe /**/',String.raw`\6e one`,String.raw`n\6f ne`];
const invalid=[' ','\t\n\r\f','/**/','\u00a0','\u00a0none','none\u00a0','no/**/ne','none none','none;','none !important','inherit','initial','unset','revert','revert-layer','var(--x)'];
function setup(typed){
 const matrices=createDOMMatrixInterfaces();let window;
 if(typed){window=createInertWindow('https://matrix-none.test/');createTypedOM({matrices,supports:supportsDeclaration,declaration:()=>window.document.createElement('div').style});}
 return {interfaces:matrices.interfaces,close(){window?.happyDOM.abort();}};
}

test('DOMMatrix none is one decoded CSS identifier with comments and ASCII case matching',()=>{
 for(const typed of [false,true]){
  const {interfaces,close}=setup(typed);
  try{for(const Ctor of Object.values(interfaces))for(const value of identities){
   const result=new Ctor(value);expect(result.isIdentity).toBe(true);expect(result.is2D).toBe(true);
  }}finally{close();}
 }
});

test('DOMMatrix raw empty string differs from CSS whitespace, comments and invalid tokens',()=>{
 for(const typed of [false,true]){
  const {interfaces,close}=setup(typed);
  try{for(const Ctor of Object.values(interfaces)){
   expect(new Ctor('').isIdentity).toBe(true);expect(new Ctor().isIdentity).toBe(true);
   for(const value of invalid){let error;try{new Ctor(value);}catch(caught){error=caught;}
    expect(error?.name).toBe('SyntaxError');expect(Object.getPrototypeOf(error)).toBe(DOMException.prototype);
   }
   expect(new Ctor(' \tmatrix(1,0,0,1,2,3)\n').e).toBe(2);
  }}finally{close();}
 }
});

test('setMatrixValue none resets dimensional history while parsing errors stay atomic after conversion',()=>{
 for(const typed of [false,true]){
  const {interfaces:{DOMMatrix:M,DOMMatrixReadOnly:R},close}=setup(typed);
  try{
   const matrix=M.fromMatrix({is2D:false,e:5}),sentinel={author:true};let calls=0;
   expect(matrix.setMatrixValue({toString(){calls++;return ' /**/NONE/**/ ';}})).toBe(matrix);
   expect(calls).toBe(1);expect(matrix.isIdentity).toBe(true);expect(matrix.is2D).toBe(true);
   matrix.e=7;const before=matrix.toString();
   for(const value of invalid){expect(()=>matrix.setMatrixValue(value)).toThrow(DOMException);expect(matrix.toString()).toBe(before);}
   let caught;try{matrix.setMatrixValue({toString(){throw sentinel;}});}catch(error){caught=error;}
   expect(caught).toBe(sentinel);expect(matrix.toString()).toBe(before);
   expect(()=>matrix.setMatrixValue({toString(){matrix.e=19;return ' ';}})).toThrow(DOMException);
   expect(matrix.e).toBe(19);
   calls=0;expect(()=>M.prototype.setMatrixValue.call(new R(),{toString(){calls++;return 'none';}})).toThrow(TypeError);
   expect(calls).toBe(0);
  }finally{close();}
 }
});

test('Workers keep rejecting all DOMMatrix CSS strings and preserve author conversion failures',()=>{
 const {DOMMatrix:M,DOMMatrixReadOnly:R}=createDOMMatrixInterfaces(()=>globalThis,{worker:true}).interfaces;
 for(const Ctor of [M,R]){
  for(const value of [...identities,...invalid])expect(()=>new Ctor(value)).toThrow(TypeError);
  expect(new Ctor().isIdentity).toBe(true);expect(new Ctor([1,0,0,1,2,3]).e).toBe(2);
  expect('setMatrixValue' in Ctor.prototype).toBe(false);
  const sentinel={author:true};let caught,calls=0;
  try{new Ctor({toString(){calls++;throw sentinel;}});}catch(error){caught=error;}
  expect(calls).toBe(1);expect(caught).toBe(sentinel);
 }
});

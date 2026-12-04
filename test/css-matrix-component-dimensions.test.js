import {test,expect} from 'bun:test';
import {createTypedOM} from '../lib/renderer/css-typed-om.js';
import {createDOMMatrixInterfaces} from '../lib/renderer/dom-matrix.js';
import {createInertWindow} from '../lib/happy-dom/parser.js';
import {supportsDeclaration} from '../lib/style/computed-style.js';

function setup(){
 const document=createInertWindow('https://matrix-component.test/').document;
 const matrices=createDOMMatrixInterfaces();
 const typed=createTypedOM({matrices,supports:supportsDeclaration,declaration:()=>document.createElement('div').style});
 return {...typed.interfaces,...matrices.interfaces,typed,document};
}

test('CSSMatrixComponent serializes its 2D projection without changing its underlying 3D matrix',()=>{
 const {DOMMatrixReadOnly,CSSMatrixComponent}=setup();
 const values=Array.from({length:16},(_,i)=>i+1),matrix=new DOMMatrixReadOnly(values);
 const component=new CSSMatrixComponent(matrix,{is2D:true});
 expect(String(component)).toBe('matrix(1, 2, 5, 6, 13, 14)');
 const flattened=component.toMatrix();
 expect(flattened.is2D).toBe(true);
 expect(Array.from(flattened.toFloat64Array())).toEqual([1,2,0,0,5,6,0,0,0,0,1,0,13,14,0,1]);
 flattened.m41=999;
 expect(component.matrix).toBe(matrix);
 expect(Array.from(matrix.toFloat64Array())).toEqual(values);
 component.is2D=false;
 expect(String(component)).toBe('matrix3d('+values.join(', ')+')');
 expect(Array.from(component.toMatrix().toFloat64Array())).toEqual(values);
});

test('a 3D CSSMatrixComponent backed by a 2D matrix serializes 16 entries but copies the original matrix dimension',()=>{
 const {DOMMatrix,CSSMatrixComponent}=setup();
 const matrix=new DOMMatrix([1,2,3,4,5,6]),component=new CSSMatrixComponent(matrix,{is2D:false});
 expect(component.is2D).toBe(false);
 expect(String(component)).toBe('matrix3d(1, 2, 0, 0, 3, 4, 0, 0, 0, 0, 1, 0, 5, 6, 0, 1)');
 const copy=component.toMatrix();
 expect(copy).not.toBe(matrix);
 expect(copy).not.toBe(component.toMatrix());
 expect(copy.is2D).toBe(true);
 copy.m41=999;
 expect(matrix.m41).toBe(5);
 matrix.m43=7;
 expect(component.toMatrix().is2D).toBe(false);
 expect(component.toMatrix().m43).toBe(7);
});

test('replacing a CSSMatrixComponent matrix preserves its own dimension and validates before mutation',()=>{
 const {DOMMatrixReadOnly,CSSMatrixComponent}=setup();
 const component=new CSSMatrixComponent(new DOMMatrixReadOnly(Array.from({length:16},(_,i)=>i+1)),{is2D:false});
 const replacement=new DOMMatrixReadOnly([2,0,0,3,4,5]);
 component.matrix=replacement;
 expect(component.is2D).toBe(false);
 expect(component.toMatrix().is2D).toBe(true);
 expect(String(component)).toBe('matrix3d(2, 0, 0, 0, 0, 3, 0, 0, 0, 0, 1, 0, 4, 5, 0, 1)');
 expect(()=>{component.matrix={a:1,b:0,c:0,d:1,e:0,f:0};}).toThrow(TypeError);
 expect(component.matrix).toBe(replacement);
 expect(component.is2D).toBe(false);
});

test('Typed OM style-map writes preserve the matrix component dimension chosen by the caller',()=>{
 const {DOMMatrixReadOnly,CSSMatrixComponent,CSSTransformValue,typed,document}=setup();
 const component=new CSSMatrixComponent(new DOMMatrixReadOnly(Array.from({length:16},(_,i)=>i+1)),{is2D:true});
 const value=new CSSTransformValue([component]),element=document.createElement('div'),map=typed.inline(element);
 map.set('transform',value);
 expect(element.style.transform).toBe('matrix(1, 2, 5, 6, 13, 14)');
 expect(map.get('transform')[0].is2D).toBe(true);
 component.is2D=false;
 component.matrix=new DOMMatrixReadOnly([1,2,3,4,5,6]);
 map.set('transform',value);
 expect(map.get('transform')[0].is2D).toBe(false);
 expect(String(map.get('transform'))).toBe('matrix3d(1, 2, 0, 0, 3, 4, 0, 0, 0, 0, 1, 0, 5, 6, 0, 1)');
});

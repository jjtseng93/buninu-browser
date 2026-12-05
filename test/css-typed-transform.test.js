import {test,expect} from 'bun:test';
import {createTypedOM} from '../lib/renderer/css-typed-om.js';
import {createDOMMatrixInterfaces} from '../lib/renderer/dom-matrix.js';
import {createInertWindow} from '../lib/happy-dom/parser.js';
import {supportsDeclaration} from '../lib/style/computed-style.js';

function setup(){
 const window=createInertWindow('https://transform.test/'),matrices=createDOMMatrixInterfaces();
 const typed=createTypedOM({supports:supportsDeclaration,declaration:()=>window.document.createElement('div').style,matrices});
 return {...typed.interfaces,...matrices.interfaces,CSS:typed.factories,typed,document:window.document};
}

test('Typed OM transform components validate dimensions atomically and retain numeric objects',()=>{
 const {CSS,CSSTransformComponent,CSSTranslate,CSSRotate,CSSScale,CSSSkew,CSSSkewX,CSSSkewY,CSSPerspective,CSSMathSum}=setup();
 const x=new CSSMathSum(CSS.px(2),CSS.percent(10)),translation=new CSSTranslate(x,CSS.px(3));
 expect(translation.x).toBe(x);expect(translation.is2D).toBe(true);
 expect(translation.z.value).toBe(0);expect(translation).toBeInstanceOf(CSSTransformComponent);
 expect(()=>new CSSTransformComponent()).toThrow(TypeError);
 for(const make of [()=>new CSSTranslate(CSS.deg(1),CSS.px(1)),()=>new CSSTranslate(CSS.px(1),CSS.px(1),CSS.percent(1)),()=>new CSSRotate(CSS.number(0)),()=>new CSSScale(CSS.px(1),1),()=>new CSSSkew(CSS.deg(0)),()=>new CSSSkewX(0),()=>new CSSSkewY(CSS.px(1)),()=>new CSSPerspective('10px')])expect(make).toThrow(TypeError);
 expect(()=>{translation.x=CSS.deg(1);}).toThrow(TypeError);expect(translation.x).toBe(x);
 const rotate=new CSSRotate(1,2,3,CSS.turn(.25));rotate.is2D=true;
 expect(rotate.x.value).toBe(1);expect(rotate.toString()).toBe('rotate(0.25turn)');
 for(const value of [new CSSSkew(CSS.deg(1),CSS.deg(2)),new CSSSkewX(CSS.deg(1)),new CSSSkewY(CSS.deg(1))]){value.is2D=false;expect(value.is2D).toBe(true);}
 const perspective=new CSSPerspective('NoNe');perspective.is2D=true;expect(perspective.is2D).toBe(false);
 expect(new CSSPerspective(CSS.px(-1)).toString()).toBe('perspective(calc(-1px))');
 expect(()=>Object.getOwnPropertyDescriptor(CSSTranslate.prototype,'x').get.call(new CSSScale(1,1))).toThrow(TypeError);
});

test('Typed OM transform matrices compose in order, flatten 2D and reject unresolved units',()=>{
 const {CSS,CSSTranslate,CSSRotate,CSSScale,CSSSkew,CSSPerspective,CSSMatrixComponent,CSSTransformValue,DOMMatrix,DOMMatrixReadOnly}=setup();
 const transform=new CSSTransformValue([new CSSTranslate(CSS.px(10),CSS.px(20)),new CSSRotate(CSS.deg(90)),new CSSScale(2,3)]);
 const matrix=transform.toMatrix();expect(matrix).toBeInstanceOf(DOMMatrix);
 for(const [i,expected]of [0,2,0,0,-3,0,0,0,0,0,1,0,10,20,0,1].entries())expect(matrix.toFloat64Array()[i]).toBeCloseTo(expected,10);
 const three=new CSSTranslate(CSS.in(1),CSS.cm(2.54),CSS.em(4));expect(()=>three.toMatrix()).toThrow(TypeError);
 three.is2D=true;expect([three.toMatrix().e,three.toMatrix().f,three.toMatrix().is2D]).toEqual([96,96,true]);
 expect(()=>new CSSTranslate(CSS.percent(0),CSS.px(0)).toMatrix()).toThrow(TypeError);
 expect(()=>new CSSPerspective(CSS.em(1)).toMatrix()).toThrow(TypeError);
 for(const n of [-1,0,.5,1,10])expect(new CSSPerspective(CSS.px(n)).toMatrix().m34).toBe(-1/Math.max(1,n));
 expect(new CSSPerspective('none').toMatrix().is2D).toBe(false);
 const skew=new CSSSkew(CSS.deg(45),CSS.deg(45)).toMatrix();expect(skew.a).toBe(1);expect(skew.d).toBe(1);expect(skew.b).toBeCloseTo(1,10);expect(skew.c).toBeCloseTo(1,10);
 const original=new DOMMatrixReadOnly(Array.from({length:16},(_,i)=>i+1)),component=new CSSMatrixComponent(original);
 component.is2D=true;const flat=component.toMatrix();expect([flat.a,flat.b,flat.c,flat.d,flat.e,flat.f]).toEqual([1,2,5,6,13,14]);
 flat.e=123;expect(original.m41).toBe(13);expect(component.toMatrix()).not.toBe(flat);
 const identity3D=new CSSScale(1,1,1).toMatrix();expect(identity3D.isIdentity).toBe(true);expect(identity3D.is2D).toBe(false);
});

test('Typed OM transform lists retain mutable components and validate indexed writes',()=>{
 const {CSS,CSSScale,CSSRotate,CSSTransformValue}=setup();
 const scale=new CSSScale(2,3),source=[scale],list=new CSSTransformValue(source);
 source.pop();expect(list.length).toBe(1);expect(list[0]).toBe(scale);
 const rotation=new CSSRotate(CSS.deg(90));list[1]=rotation;
 expect([...list]).toEqual([scale,rotation]);expect(Object.keys(list)).toEqual(['0','1']);
 expect(()=>{list[3]=rotation;}).toThrow(RangeError);expect(list.length).toBe(2);
 expect(()=>{list[0]=CSS.px(1);}).toThrow(TypeError);expect(list[0]).toBe(scale);
 scale.is2D=false;expect(list.is2D).toBe(false);expect(list.toString()).toBe('scale3d(2, 3, 1) rotate(90deg)');
 expect(()=>new CSSTransformValue([])).toThrow(TypeError);
 expect(()=>new CSSTransformValue([{}])).toThrow(TypeError);
 const events=[];list.forEach((value,index,self)=>events.push([value===list[index],index,self===list]));expect(events).toEqual([[true,0,true],[true,1,true]]);
});

test('Typed OM parses, normalizes and round-trips transform functions through declarations',()=>{
 const {CSS,CSSStyleValue,CSSTransformValue,CSSUnparsedValue,CSSKeywordValue,DOMMatrix,typed,document}=setup();
 const cases=[['translateX(2px)','translate(2px, 0px)'],['translateY(2%)','translate(0px, 2%)'],['translateZ(3px)','translate3d(0px, 0px, 3px)'],['scale(2)','scale(2, 2)'],['scaleY(3)','scale(1, 3)'],['scaleZ(2)','scale3d(1, 1, 2)'],['rotateX(90deg)','rotate3d(1, 0, 0, 90deg)'],['rotateY(90deg)','rotate3d(0, 1, 0, 90deg)'],['rotateZ(90deg)','rotate3d(0, 0, 1, 90deg)'],['skew(0, 45deg)','skew(0deg, 45deg)'],['skewX(30deg)','skewX(30deg)'],['skewY(30deg)','skewY(30deg)'],['perspective(none)','perspective(none)'],['matrix(1, 2, 3, 4, 5, 6)','matrix(1, 2, 3, 4, 5, 6)']];
 const element=document.createElement('div'),map=typed.inline(element);
 for(const [text,expected]of cases){const value=CSSStyleValue.parse('transform',text);expect(value).toBeInstanceOf(CSSTransformValue);expect(String(value)).toBe(expected);map.set('transform',value);expect(String(map.get('transform'))).toBe(expected);}
 const mixed=CSSStyleValue.parse('transform','translate(calc(1px + 2em), 3%) rotate(90deg)');expect(mixed[0].x.type()).toEqual({length:1});expect(()=>mixed.toMatrix()).toThrow(TypeError);
 expect(CSSStyleValue.parse('transform','none')).toBeInstanceOf(CSSKeywordValue);
 expect(CSSStyleValue.parse('transform','var(--move)')).toBeInstanceOf(CSSUnparsedValue);
 const value=CSSStyleValue.parse('transform','translate(10px, 20px) scale(2, 3)');value[0].x=CSS.px(12);map.set('transform',value);expect(map.get('transform')[0].x.value).toBe(12);
 expect(new DOMMatrix('translate(10px, 20px) scale(2, 3)').toString()).toBe('matrix(2, 0, 0, 3, 10, 20)');
 expect(()=>new DOMMatrix('translate(2em)')).toThrow(DOMException);
});

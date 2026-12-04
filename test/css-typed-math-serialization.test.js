import {test,expect} from 'bun:test';
import {createTypedOM} from '../lib/renderer/css-typed-om.js';
import {createDOMMatrixInterfaces} from '../lib/renderer/dom-matrix.js';
import {supportsDeclaration} from '../lib/style/computed-style.js';

function setup(){
 const typed=createTypedOM({supports:supportsDeclaration,matrices:createDOMMatrixInterfaces()});
 return {...typed.interfaces,CSS:typed.factories};
}

test('Typed OM transforms canonicalize calculations without changing the original math objects',()=>{
 const {CSS,CSSMathSum,CSSMathProduct,CSSTranslate,CSSRotate,CSSSkew,CSSPerspective,CSSScale,CSSTransformValue}=setup();
 const first=CSS.px(1),second=CSS.em(2),sum=new CSSMathSum(first,second);
 const transform=new CSSTranslate(sum,CSS.px(0));
 expect(String(sum)).toBe('calc(1px + 2em)');
 expect(String(transform)).toBe('translate(calc(2em + 1px), 0px)');
 expect(transform.x).toBe(sum);expect([...sum.values]).toEqual([first,second]);
 first.value=4;expect(String(transform)).toBe('translate(calc(2em + 4px), 0px)');
 expect(String(sum)).toBe('calc(4px + 2em)');
 const angle=new CSSMathSum(CSS.deg(90),CSS.turn(1));
 const list=new CSSTransformValue([
  transform,new CSSRotate(angle),new CSSPerspective(sum),
  new CSSSkew(new CSSMathProduct(CSS.deg(90),2),new CSSMathProduct(CSS.turn(1),2)),
  new CSSScale(new CSSMathProduct(1,2),new CSSMathSum(1,1),new CSSMathProduct(3)),
 ]);
 expect(String(list)).toBe('translate(calc(2em + 4px), 0px) rotate(calc(90deg + 360deg)) perspective(calc(2em + 4px)) skew(calc(2 * 90deg), calc(2 * 360deg)) scale3d(calc(1 * 2), calc(1 + 1), calc(3))');
 expect(String(angle)).toBe('calc(90deg + 1turn)');
 expect(new CSSRotate(CSS.turn(.25)).toString()).toBe('rotate(0.25turn)');
});

test('CSS calculation serialization handles nested sums, products, signs and stable operand order',()=>{
 const {CSS,CSSMathSum:Sum,CSSMathProduct:Product,CSSMathNegate:Negate,CSSMathInvert:Invert,CSSTranslate}=setup();
 const text=value=>String(new CSSTranslate(value,CSS.px(0)));
 const cases=[
  [new Sum(CSS.px(1),new Sum(CSS.em(2),CSS.px(3))),'calc(2em + 1px + 3px)'],
  [new Sum(CSS.px(1),CSS.em(-2)),'calc(-2em + 1px)'],
  [new Sum(CSS.px(1),new Negate(CSS.em(2))),'calc(-2em + 1px)'],
  [new Negate(new Sum(CSS.px(1),CSS.em(2))),'calc(-2em - 1px)'],
  [new Sum(CSS.px(1),new Negate(new Sum(CSS.em(2),CSS.px(3)))),'calc(-2em + 1px - 3px)'],
  [new Product(CSS.cm(1),2,3),'calc(2 * 3 * 37.7953px)'],
  [new Product(CSS.px(1),new Product(2,3)),'calc(2 * 3 * 1px)'],
  [new Product(new Sum(CSS.px(1),CSS.em(2)),3),'calc(3 * (2em + 1px))'],
  [new Product(CSS.px(1),new Invert(2)),'calc(0.5 * 1px)'],
  [new Product(CSS.px(1),new Invert(0)),'calc(1px / 0)'],
  [new Sum(CSS.px(1),CSS.percent(2),CSS.em(3)),'calc(2% + 3em + 1px)'],
  [new Sum(CSS.px(1),CSS.percent(0)),'calc(0% + 1px)'],
 ];
 for(const [value,expected]of cases)expect(text(value)).toBe(`translate(${expected}, 0px)`);
 const direct=new Sum(new Sum(1,2),3);expect(String(direct)).toBe('calc((1 + 2) + 3)');
 expect(String(new Product(new Invert(1),2,3))).toBe('calc((1 / 1) * 2 * 3)');
});

test('CSS calculation comparison functions preserve argument order and serialize from internal values',()=>{
 const {CSS,CSSMathSum:Sum,CSSMathMin:Min,CSSMathMax:Max,CSSMathClamp:Clamp,CSSTranslate}=setup();
 const value=new Sum(CSS.px(1),CSS.em(2)),text=value=>String(new CSSTranslate(value,CSS.px(0)));
 expect(text(new Min(value,CSS.cm(3)))).toBe('translate(min(2em + 1px, 113.386px), 0px)');
 expect(text(new Max(CSS.cm(3),value))).toBe('translate(max(113.386px, 2em + 1px), 0px)');
 expect(text(new Clamp(CSS.px(1),CSS.em(2),CSS.cm(3)))).toBe('translate(clamp(1px, 2em, 113.386px), 0px)');
 const x=CSS.px(7);x.toString=()=>{throw new Error('author stringifier is not an internal conversion');};
 expect(text(x)).toBe('translate(7px, 0px)');
 expect(text(new Sum(x,CSS.em(2)))).toBe('translate(calc(2em + 7px), 0px)');
});

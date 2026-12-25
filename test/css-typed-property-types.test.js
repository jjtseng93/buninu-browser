import {test,expect} from 'bun:test';
import {createTypedOM} from '../lib/renderer/css-typed-om.js';
import {createInertWindow} from '../lib/happy-dom/parser.js';
import {supportsDeclaration} from '../lib/style/computed-style.js';
async function fixture(run){
  const window=createInertWindow('https://typed-types.test/'),document=window.document;
  const typed=createTypedOM({supports:supportsDeclaration,declaration:()=>document.createElement('div').style});
  const element=document.createElement('div'),map=typed.inline(element);
  try{return await run({map,element,CSS:typed.factories,...typed.interfaces});}
  finally{await window.happyDOM.close();}
}

test('Typed OM rejects all numeric dimensions for nonnumeric properties without changing the declaration',async()=>{
  await fixture(({map,element,CSS,CSSMathSum})=>{
    map.set('transform','translateX(9px)');const original=element.style.transform;
    const values=[CSS.px(0),CSS.percent(0),CSS.s(0),CSS.deg(0),CSS.fr(0),CSS.Hz(0),CSS.dppx(0),CSS.number(0),new CSSMathSum(CSS.px(0),CSS.em(0))];
    for(const value of values){expect(()=>map.set('transform',value)).toThrow(TypeError);expect(element.style.transform).toBe(original);}
    expect(()=>map.set('display',CSS.number(0))).toThrow(TypeError);
    expect(()=>map.set('color',CSS.px(0))).toThrow(TypeError);
  });
});

test('numeric brands distinguish unitless zero, custom properties and shorthands from strings',async()=>{
  await fixture(({map,element,CSS,CSSMathSum,CSSMathProduct})=>{
    for(const [name,value]of [['width',CSS.number(0)],['opacity',CSS.px(0)],['animation-duration',CSS.number(0)],['margin',CSS.px(0)],['--x',CSS.px(0)]])expect(()=>map.set(name,value)).toThrow(TypeError);
    map.set('width','0');map.set('margin','10px');map.set('--x','10px');
    expect(element.style.margin).toBe('10px');expect(element.style.getPropertyValue('--x')).toBe('10px');
    expect(()=>map.set('width',new CSSMathSum(CSS.px(1),CSS.percent(2)))).toThrow(TypeError);
    expect(()=>map.set('width',new CSSMathProduct(CSS.px(0),CSS.px(0)))).toThrow(TypeError);
    map.set('width',CSS.percent(25));expect(element.style.width).toBe('25%');
    for(const [name,value,text]of [['width',CSS.cm(2),'2cm'],['opacity',CSS.number(.5),'0.5'],['animation-duration',CSS.s(2),'2s'],['line-height',CSS.number(1.5),'1.5']]){map.set(name,value);expect(element.style.getPropertyValue(name)).toBe(text);}
  });
});

test('map writes use numeric records without touching author type or stringification getters',async()=>{
  await fixture(({map,element,CSS,CSSMathSum})=>{
    const unit=CSS.px(7),sum=new CSSMathSum(unit,CSS.px(2)),sentinel={};let touches=0;
    for(const value of [unit,sum])for(const key of ['type','toString',Symbol.toPrimitive])Object.defineProperty(value,key,{get(){touches++;throw sentinel;}});
    Object.defineProperty(unit,'unit',{get(){touches++;throw sentinel;}});
    Object.defineProperty(unit,'value',{get(){touches++;throw sentinel;}});
    map.set('width',unit);expect(element.style.width).toBe('7px');
    map.set('width',sum);expect(element.style.width).toContain('calc(');
    expect(()=>map.set('transform',unit)).toThrow(TypeError);expect(touches).toBe(0);
  });
});

test('variadic input coercions finish before type validation and retain reentrant mutations',async()=>{
  await fixture(({map,element,CSS})=>{
    const value=CSS.s(1),calls=[];
    map.set({toString(){calls.push('property');return 'animation-duration';}},value,{toString(){calls.push('value');value.value=2;return '3s';}});
    expect(calls).toEqual(['property','value']);expect(element.style.animationDuration).toBe('2s, 3s');
    let converted=0;
    expect(()=>map.set('animation-duration',CSS.px(1),{toString(){converted++;return '4s';}})).toThrow(TypeError);
    expect(converted).toBe(1);expect(element.style.animationDuration).toBe('2s, 3s');
    const sentinel={};let caught;
    try{map.set('animation-duration',CSS.px(1),{toString(){throw sentinel;}});}catch(error){caught=error;}
    expect(caught).toBe(sentinel);expect(element.style.animationDuration).toBe('2s, 3s');
    map.append('animation-duration',{toString(){element.style.animationDuration='5s';return '6s';}});
    expect(element.style.animationDuration).toBe('5s, 6s');
  });
});

test('out-of-range typed inputs defer clamping without changing CSS text or signed lengths',async()=>{
  await fixture(({map,element,CSS,CSSMathSum,CSSUnitValue})=>{
    map.set('width',CSS.percent(-20));
    expect(element.style.width).toBe('calc(-20%)');
    const width=map.get('width');
    expect(width).toBeInstanceOf(CSSMathSum);expect(width.values[0].value).toBe(-20);
    expect(()=>map.set('width','-20%')).toThrow(TypeError);
    expect(element.style.width).toBe('calc(-20%)');
    map.set('margin-left',CSS.em(-2));expect(map.get('margin-left')).toBeInstanceOf(CSSUnitValue);
    map.set('padding-top',new CSSMathSum(CSS.em(0),CSS.px(0)));
    expect(Array.from(map.get('padding-top').values,part=>part.unit).sort()).toEqual(['em','px']);
    map.set('flex-grow',CSS.number(-1));expect(map.get('flex-grow')).toBeInstanceOf(CSSMathSum);
    map.set('z-index',CSS.number(2.7));expect(map.get('z-index')).toBeInstanceOf(CSSMathSum);
  });
});

test('nonnegative track, outline, and basis use typed calculations and reject negative strings',async()=>{
  await fixture(({map,CSS,CSSMathSum})=>{
    for(const property of ['outline-width','flex-basis','grid-auto-rows']){
      map.set(property,CSS.em(-2));
      expect(map.get(property)).toBeInstanceOf(CSSMathSum);
      expect(()=>map.set(property,'-2em')).toThrow(TypeError);
    }
    map.set('flex-basis','min-content');expect(map.get('flex-basis').value).toBe('min-content');
  });
});

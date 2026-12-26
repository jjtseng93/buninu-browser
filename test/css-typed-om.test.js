import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('Typed OM values, conversions and style maps use the real style declaration',async()=>{
 const host=new RendererHost({timeout:20000});
 try {
  await host.call('loadDocument',{url:'https://typed.test/',source:'<div id=box></div>'});
  await host.call('whenLoaded');
  expect(await host.call('evaluate',`(()=>{
    const box=document.getElementById('box'),map=box.attributeStyleMap;
    map.set('width',CSS.cm(2.54));map.set('display',new CSSKeywordValue('block'));
    const width=map.get('width');
    const result=[width instanceof CSSUnitValue,width instanceof CSSNumericValue,width.to('px').value,width.type().length,map.get('display').value,map===box.attributeStyleMap,box.style.width];
    width.value=5;result.push(box.style.width);map.set('width',width);result.push(box.style.width);
    map.delete('display');result.push(map.has('display'));
    try{map.set('width',CSS.s(1));result.push(false)}catch(e){result.push(e instanceof TypeError)}
    try{new CSSKeywordValue('');result.push(false)}catch(e){result.push(e instanceof TypeError)}
    return result;
  })()`)).toEqual([true,true,96,1,'block',true,'2.54cm','2.54cm','5cm',false,true,true]);
 }finally{await host.close();}
},30000);

test('Typed OM fragments preserve indexing, variable fallback and token boundaries',async()=>{
 const host=new RendererHost({timeout:20000});
 try{
  await host.call('loadDocument',{url:'https://typed.test/',source:'<div></div>'});
  expect(await host.call('evaluate',`(()=>{
    const fallback=new CSSUnparsedValue(['red']);
    const variable=new CSSVariableReferenceValue('--color',fallback);
    const value=new CSSUnparsedValue(['foo','bar ',variable]);
    const result=[value.length,value.toString(),[...value].length,Object.keys(value).join(',')];
    value[3]='tail';result.push(value.length,value[3],value[9]===undefined);
    try{value[9]='bad';result.push(false)}catch(e){result.push(e instanceof RangeError)}
    const cycle=new CSSUnparsedValue([]);cycle[0]=new CSSVariableReferenceValue('--cycle',cycle);
    try{cycle.toString();result.push(false)}catch(e){result.push(e instanceof TypeError)}
    result.push(new CSSKeywordValue('3 word').toString()===CSS.escape('3 word'));
    return result;
  })()`)).toEqual([3,'foo/**/bar var(--color,red)',3,'0,1,2',4,'tail',true,true,true,true]);
 }finally{await host.close();}
},30000);

test('Typed OM math checks dimensions and preserves strict versus sloppy readonly assignment',async()=>{
 const host=new RendererHost({timeout:20000});
 try{
  await host.call('loadDocument',{url:'https://typed.test/',source:'<div></div>'});
  expect(await host.call('evaluate',`(()=>{
    const sum=CSS.px(2).add(CSS.percent(10));
    const result=[sum.type().percentHint,sum.toString(),CSS.px(10).sub(CSS.px(3)).value,
      new CSSMathProduct(CSS.px(4),new CSSMathInvert(CSS.px(2))).to('number').value,
      Math.abs(new CSSMathSum(CSS.cm(1),CSS.mm(10)).toSum('mm','cm').values[0].value-20)<1e-12];
    const readonly=()=>{'use strict';sum.operator='bad'};
    try{readonly();result.push(false)}catch(e){result.push(e instanceof TypeError)}
    Function('sum','sum.operator="ignored"')(sum);result.push(sum.operator);
    try{CSS.s(1).add(CSS.px(1));result.push(false)}catch(e){result.push(e.constructor===TypeError)}
    return result;
  })()`)).toEqual(['length','calc(2px + 10%)',7,2,true,true,'sum',true]);
 }finally{await host.close();}
},30000);

test('Typed OM parses numeric expressions without running script or resolving layout units',async()=>{
 const host=new RendererHost({timeout:20000});
 try{
  await host.call('loadDocument',{url:'https://typed.test/',source:'<div></div>'});
  expect(await host.call('evaluate',`(()=>{
    const mixed=CSSNumericValue.parse('calc(1px + 2em)');
    const simple=CSSNumericValue.parse('calc(1in + 1px)');
    const result=[mixed.toString(),simple.to('px').value,CSSNumericValue.parse('min(10px, 20%)').operator];
    for(const source of ['calc(1px + 1s)','calc(1px+ 2px)','calc(alert(1))','1 2']){
      try{CSSNumericValue.parse(source);result.push(false)}catch(e){result.push(e.name==='SyntaxError')}
    }
    const custom=new TypeError('custom');custom.constructor=123;result.push(custom.constructor);
    const ordinary={constructor:Object.getPrototypeOf(TypeError)};result.push(ordinary.constructor===Object.getPrototypeOf(TypeError));
    return result;
  })()`)).toEqual(['calc(1px + 2em)',97,'min',true,true,true,true,123,true]);
 }finally{await host.close();}
},30000);

test('Typed OM list values preserve nested commas and validate append atomically',async()=>{
 const host=new RendererHost({timeout:20000});
 try{
  await host.call('loadDocument',{url:'https://typed.test/',source:'<div id=box></div>'});
  expect(await host.call('evaluate',`(()=>{
   const map=document.getElementById('box').attributeStyleMap;
   const parsed=CSSStyleValue.parseAll('transition-duration','1s, 2s, 3s');
   map.set('transition-duration',CSS.s(1),'2s');map.append('transition-duration','3s, 4s');
   const result=[parsed.map(x=>x.value).join(','),map.getAll('transition-duration').map(x=>x.value).join(',')];
   map.set('transition-timing-function','cubic-bezier(0, 0, 1, 1), ease');result.push(map.getAll('transition-timing-function').length);
   try{map.append('transition-duration','5s','var(--bad)');result.push(false)}catch(e){result.push(e instanceof TypeError)}
   result.push(map.getAll('transition-duration').length);
   map.set('transition-duration','inherit');map.append('transition-duration');result.push(map.get('transition-duration').value);
   try{map.append('transition-duration','1s');result.push(false)}catch(e){result.push(e instanceof TypeError)}
   return result;
  })()`)).toEqual(['1,2,3','1,2,3,4',2,true,4,'inherit',true]);
 }finally{await host.close();}
},30000);

test('Typed OM reifies nested variable references and keeps shorthand association',async()=>{
 const host=new RendererHost({timeout:20000});
 try{
  await host.call('loadDocument',{url:'https://typed.test/',source:'<div id=box></div>'});
  expect(await host.call('evaluate',`(()=>{
   const value=CSSStyleValue.parse('width','calc(var(--x, var(--y, 2px)) + 1px)');
   const ref=[...value].find(x=>x instanceof CSSVariableReferenceValue);
   const nested=[...ref.fallback].find(x=>x instanceof CSSVariableReferenceValue);
   const map=document.getElementById('box').attributeStyleMap;
   map.set('margin','10px');const margin=map.get('margin');
   const result=[value instanceof CSSUnparsedValue,ref.variable,nested.variable,nested.fallback.toString().trim(),margin.constructor.name];
   try{map.set('padding',margin);result.push(false)}catch(e){result.push(e instanceof TypeError)}
   map.set('transition-duration','1s');try{map.set('transition-duration','2s','var(--x)');result.push(false)}catch(e){result.push(e instanceof TypeError)}
   result.push(map.get('transition-duration').value);return result;
  })()`)).toEqual([true,'--x','--y','2px','CSSStyleValue',true,true,1]);
 }finally{await host.close();}
},30000);

test('CSSStyleRule styleMap is stable and updates its real stylesheet declaration',async()=>{
 const host=new RendererHost({timeout:20000});
 try{
  await host.call('loadDocument',{url:'https://typed.test/',source:'<style>#box {width:10px}</style><div id=box></div>'});
  expect(await host.call('evaluate',`(()=>{
   const rule=document.styleSheets[0].cssRules[0],map=rule.styleMap;
   map.set('width',CSS.px(20));map.set('transition-duration','1s, 2s');
   return [map===rule.styleMap,rule.style.width,map.get('width').value,map.getAll('transition-duration').length];
  })()`)).toEqual([true,'20px',20,2]);
 }finally{await host.close();}
},30000);

test('inline maps retain typed math operands until a declaration is replaced',async()=>{
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://typed.test/',source:'<div></div>'});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(()=>{
      const el=document.querySelector('div'),map=el.attributeStyleMap;
      const n=CSS.number(2);
      map.set('widows',new CSSMathSum(n,CSS.number(3)));
      n.value=100;
      map.get('widows').values[0].value=49;
      const result=[...map.get('widows').values].map(v=>v.value);
      result.push(el.computedStyleMap().get('widows').value);
      el.style.widows='7';
      result.push(map.get('widows').value);
      map.set('column-count',CSS.number(-1));
      result.push(el.computedStyleMap().get('column-count').value);
      map.clear();
      return result.concat(map.has('widows'));
    })()`)).toEqual([2,3,5,7,1,false]);
  }finally{host.close();}
},30000);

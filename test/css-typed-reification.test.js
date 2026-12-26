import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function evaluate(script) {
  const host=new RendererHost({timeout:25000});
  try {
    await host.call('loadDocument',{url:'https://typed.test/',contentType:'text/html',source:'<!doctype html><div id="box"></div>'});
    await host.call('whenLoaded');
    return await host.call('evaluate',`(()=>{
      const node=document.getElementById('box'),map=node.attributeStyleMap,computed=node.computedStyleMap();
      const read=value=>value.constructor.name+':'+value;
      ${script}
    })()`);
  } finally {await host.close();}
}

test('property-associated values retain singleton lists, grid lines and named colors',async()=>{
  expect(await evaluate(`
    const result=[];
    for(const [name,text] of [
      ['font-family','serif'],['grid-row-start','3'],['grid-row-start','auto'],
      ['grid-template','none'],['will-change','scroll-position'],['color','red'],
      ['color','currentcolor'],['color','inherit'],['fill','black'],
    ]){
      const parsed=CSSStyleValue.parse(name,text);
      map.set(name,parsed);
      result.push([read(parsed),read(map.get(name))]);
    }
    const rejected=(name,value)=>{try{map.set(name,value);return false}catch(e){return e instanceof TypeError}};
    return [result,rejected('background-color',CSSStyleValue.parse('color','red')),
      rejected('color',new CSSKeywordValue('red')),read(map.get('color'))];
  `)).toEqual([[
    'CSSStyleValue:serif','CSSStyleValue:3','CSSKeywordValue:auto',
    'CSSStyleValue:none','CSSStyleValue:scroll-position','CSSStyleValue:red',
    'CSSKeywordValue:currentcolor','CSSKeywordValue:inherit','CSSStyleValue:black',
  ].map(value=>[value,value]),true,true,'CSSKeywordValue:inherit']);
},30000);

test('transition property names survive list round trips and keep declaration association',async()=>{
  expect(await evaluate(`
    map.set('transition-property','width');
    map.append('transition-property','height');
    const before=map.getAll('transition-property'),other=document.createElement('div');
    other.attributeStyleMap.set('transition-property',before[0]);
    const parsed=CSSStyleValue.parseAll('transition-property','width, height');
    map.set('transition-property',new CSSKeywordValue('none'));
    return [before.map(read),other.style.transitionProperty,parsed.map(read),read(map.get('transition-property'))];
  `)).toEqual([['CSSStyleValue:width, height'],'width, height',['CSSStyleValue:width, height'],'CSSKeywordValue:none']);
},30000);

test('inline numeric and rule primitives are snapshots and return to CSS grammar after a text edit',async()=>{
  expect(await evaluate(`
    const opacity=CSS.percent(32),line=new CSSKeywordValue('dashed');
    map.set('opacity',opacity);
    map.set('column-rule-style',line);
    map.set('column-rule-width',CSS.px(5));
    const snapshot=map.entries();
    opacity.value=60;
    line.value='double';
    const values=['opacity','column-rule-style','column-rule-width'].map(n=>[read(map.get(n)),read(computed.get(n))]);
    node.style.opacity='50%';
    node.style.columnRuleStyle='solid';
    map.delete('column-rule-width');
    return [values,Array.from(snapshot,([name,items])=>read(items[0])).sort(),
      read(map.get('opacity')),read(map.get('column-rule-style')),map.has('column-rule-width')];
  `)).toEqual([[['CSSUnitValue:32%','CSSUnitValue:0.32'],['CSSKeywordValue:dashed','CSSStyleValue:dashed'],
    ['CSSUnitValue:5px','CSSStyleValue:5px']],['CSSKeywordValue:dashed','CSSUnitValue:32%','CSSUnitValue:5px'],
    'CSSUnitValue:0.5','CSSStyleValue:solid',false]);
},30000);

test('deferred nonnegative ranges leave signed values and percentages distinguishable',async()=>{
  expect(await evaluate(`
    return [
      ['column-height',CSS.em(-2)],['stroke-miterlimit',CSS.number(-4)],
      ['scroll-padding-inline-start',CSS.percent(-3)],['margin-left',CSS.percent(-3)],
    ].map(([name,input])=>{
      map.set(name,input);
      return [read(map.get(name)),read(computed.get(name))];
    });
  `)).toEqual([['CSSMathSum:calc(-2em)','CSSUnitValue:0px'],['CSSMathSum:calc(-4)','CSSUnitValue:0'],
    ['CSSMathSum:calc(-3%)','CSSUnitValue:0%'],['CSSUnitValue:-3%','CSSUnitValue:-3%']]);
},30000);

test('associated calculations canonicalize absolute operands without sorting them or changing the source',async()=>{
  expect(await evaluate(`
    const delay=CSS.ms(5),sum=new CSSMathSum(CSS.s(2),delay);
    map.set('transition-duration',sum);
    map.set('animation-delay',delay);
    map.set('width',new CSSMathSum(CSS.in(1),CSS.em(3)));
    const parts=name=>Array.from(map.get(name).values,read);
    return [parts('transition-duration'),read(map.get('animation-delay')),parts('width'),String(sum)];
  `)).toEqual([['CSSUnitValue:2s','CSSUnitValue:0.005s'],'CSSUnitValue:5ms',
    ['CSSUnitValue:96px','CSSUnitValue:3em'],'calc(2s + 5ms)']);
},30000);

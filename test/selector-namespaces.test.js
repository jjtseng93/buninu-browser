import {test,expect} from 'bun:test';
import {parseActiveXMLDocument} from '../lib/renderer/xhtml-document.js';
import {StyleEngine} from '../lib/style/computed-style.js';

const root='<root xmlns:a="urn:example" xmlns:b="urn:other"><a:item id="first" a:label="one two"/><b:item id="second" label="one"/><item id="third" xml:lang="en-GB"/></root>';
function matching(...sheets){
  const {document,window}=parseActiveXMLDocument(root,'https://selector.test/');
  try{
    const style=new StyleEngine();
    style.compute(document,sheets);
    return [...document.querySelectorAll('[id]')].filter(e=>style.get(e).color==='rgba(0, 255, 0, 1)').map(e=>e.id);
  }finally{window.happyDOM.close()}
}
test('style rules match expanded names independently of document prefixes and sibling sheet bindings',()=>{
  expect(matching('@namespace x url(urn:example); x|item {color:lime}')).toEqual(['first']);
  expect(matching('@namespace x "urn:example"; x|* {color:lime}', '@namespace x "urn:other"; x|item {color:lime}')).toEqual(['first','second']);
  expect(matching('@namespace "urn:other"; item {color:lime}')).toEqual(['second']);
  expect(matching('|item {color:lime}')).toEqual(['third']);
  expect(matching('*|item:not(|item) {color:lime}')).toEqual(['first','second']);
  expect(matching('x|item {color:lime}')).toEqual([]);
  expect(matching('#third, x|item {color:lime}')).toEqual([]);
  expect(matching('item{} @namespace x "urn:example"; x|item{color:lime}')).toEqual([]);
});
test('attribute namespaces, wildcard matching, nested selectors and specificity',()=>{
  expect(matching('@namespace x "urn:example"; *|item[x|label~="two"] {color:lime}')).toEqual(['first']);
  expect(matching('[*|label] {color:lime}')).toEqual(['first','second']);
  expect(matching('item[|label] {color:lime}')).toEqual(['second']);
  expect(matching('[*|lang|="en"] {color:lime}')).toEqual(['third']);
  expect(matching('item:not([|label="one"]) {color:lime}')).toEqual(['first','third']);
  expect(matching(':is(root > *|item[|label]) {color:lime}')).toEqual(['second']);
  expect(matching('@namespace x "urn:example"; x|* {color:red} * {color:lime}')).toEqual(['first','second','third']);
});

test('namespace rules retain their bindings across CSSOM edits and reject invalid ordering',async()=>{
  const {RendererHost}=await import('../lib/renderer/host.js');
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://namespace.test/',source:`<!doctype html><style>
      @namespace "http://www.w3.org/1999/xhtml";
      @namespace v url(http://www.w3.org/2000/svg);
      @media all { @namespace k "urn:invalid"; v|*.new {color:green} }
    </style><svg class="old"></svg>`});
    expect(await host.call('evaluate',`(()=>{
      const sheet=document.styleSheets[0],rules=sheet.cssRules,group=rules[2],ns=rules[1],rule=group.cssRules[0];
      const result=[ns instanceof CSSNamespaceRule,ns.type,ns.prefix,ns.namespaceURI,ns.cssText,
        group.cssRules.length,rule.selectorText];
      const svg=document.querySelector('svg'),color=()=>getComputedStyle(svg).color;
      rule.selectorText='*.old';
      result.push(rule.selectorText,color());
      rule.selectorText='*|*.old';
      result.push(rule.selectorText,color());
      rule.selectorText='x|*.old';
      result.push(rule.selectorText);
      rule.selectorText='v|*.old';
      result.push(rule.selectorText,color());
      for(const op of [()=>sheet.insertRule('@namespace o url(urn:other)',0),
        ()=>sheet.deleteRule(0),()=>sheet.insertRule('p{}'),()=>sheet.insertRule('z|p{}',3)])
        try{op();result.push('')}catch(e){result.push(e.name)}
      result.push(rules.length,sheet.insertRule('v|rect{}',3));
      return result;
    })()`)).toEqual([true,10,'v','http://www.w3.org/2000/svg','@namespace v url("http://www.w3.org/2000/svg");',
      1,'v|*.new','.old','rgb(0, 0, 0)','*|*.old','rgb(0, 128, 0)','*|*.old','v|*.old','rgb(0, 128, 0)',
      'InvalidStateError','InvalidStateError','HierarchyRequestError','SyntaxError',3,3]);
  }finally{host.close();}
},20000);

test('XML type selectors use the local name, and structural positions use the expanded name',async()=>{
  const {RendererHost}=await import('../lib/renderer/host.js');
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://namespace.test/',source:'<!doctype html><main><p></p></main>'});
    expect(await host.call('evaluate',`(()=>{
      const doc=new DOMParser().parseFromString('<Root xmlns:a="urn:a" xmlns:b="urn:b" xmlns:c="urn:a">'+
        '<a:Item id="one"/><b:Item id="two"/><c:Item id="three"/></Root>','application/xml');
      const items=doc.querySelectorAll('Item');
      const result=[document.querySelector('MAIN > P').localName,doc.querySelector('root'),items.length,
        doc.querySelector('Root > Item').id,doc.querySelectorAll('item, root').length,
        doc.querySelector('Item:nth-of-type(2)').id,doc.querySelector('Item:only-of-type').id,
        items[0].matches(':first-of-type'),items[2].matches(':last-of-type'),items[0].matches(':nth-last-of-type(2)')];
      for(const q of ['a|Item','[a|foo]']){
        try{doc.querySelector(q);result.push(false)}
        catch(e){result.push(e instanceof DOMException && e.name==='SyntaxError' && e.code===12)}
      }
      return result;
    })()`)).toEqual(['p',null,3,'one',0,'three','two',true,true,true,true,true]);
  }finally{host.close();}
},20000);

test('CSS escapes resolve in both namespace bindings and local names',()=>{
  expect(matching('@namespace n\\:s "urn:example"; n\\3a s|i\\74 em {color:lime}')).toEqual(['first']);
  expect(matching('@namespace n\\:s "urn:example"; [n\\:s|l\\61 bel] {color:lime}')).toEqual(['first']);
  expect(matching('@namespace other "urn:example"; #third,[n\\:s|label] {color:lime}')).toEqual([]);
  expect(matching('@namespace n\\:s "urn:example"; [label="n\\:s|label"],#third {color:lime}')).toEqual(['third']);
});

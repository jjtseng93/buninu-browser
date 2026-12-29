import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {htmlSanitizerAPI} from '../lib/renderer/html-sanitizer.js';

const html='http://www.w3.org/1999/xhtml';
const svg='http://www.w3.org/2000/svg';
const {Sanitizer,options}=htmlSanitizerAPI({
  inputValueIntrinsics:{TypeError,ObjectPrototype:Object.prototype,ArrayPrototype:Array.prototype},
},new Set(['load','click','error']));

test('sanitizer configuration detects conflicts and returns independent sorted dictionaries',()=>{
  expect(()=>new Sanitizer({attributes:[],removeAttributes:[]})).toThrow(TypeError);
  expect(()=>new Sanitizer({elements:['b',{name:'b'}]})).toThrow(TypeError);
  expect(()=>new Sanitizer({replaceWithChildrenElements:[{name:'svg',namespace:svg}]})).toThrow(TypeError);
  expect(()=>new Sanitizer({attributes:['title'],elements:[{name:'a',attributes:['title']}]})).toThrow(TypeError);
  const filter=new Sanitizer({elements:['strong','a',{name:'a',namespace:svg}]});
  const first=filter.get();
  expect(first.elements.map(e=>e.name)).toEqual(['a','strong','a']);
  first.elements[0].removeAttributes.push({name:'href',namespace:null});
  expect(filter.get().elements[0].removeAttributes).toEqual([]);
  expect(filter.replaceElementWithChildren('strong')).toBeTrue();
  expect(filter.replaceElementWithChildren('strong')).toBeFalse();
  expect(filter.allowElement('strong')).toBeTrue();
  expect(filter.get().replaceWithChildrenElements).toEqual([]);
});

test('sanitizer snapshots separate the mandatory baseline from unsafe configuration',()=>{
  const filter=new Sanitizer({});
  const safe=options(filter,true),unsafe=options(filter,false);
  expect(filter.removeUnsafe()).toBeTrue();
  expect(filter.removeUnsafe()).toBeFalse();
  expect(unsafe.action('script',html)).toBe('keep');
  expect(safe.action('script',html)).toBe('remove');
  expect(safe.action('use',svg)).toBe('remove');
  const attrs=[{name:'href',value:'\tJava\nScript:alert(0)'},{name:'onclick',value:'x'},{name:'title',value:'ok'}];
  expect(unsafe.attributes('a',html,attrs)).toEqual(attrs);
  expect(safe.attributes('a',html,attrs)).toEqual(attrs.slice(2));
  expect(safe.attributes('animate',svg,[{name:'attributeName',value:'xlink:href'}])).toEqual([]);
});

test('sanitized documents, fragments and shadow roots apply policy before reactions',async()=>{
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://parser.test/',contentType:'text/html',source:'<main>old</main>'});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(() => {
      const main=document.querySelector('main');
      let constructors=0;
      customElements.define('x-probe',class extends HTMLElement {constructor(){super();constructors++}});
      main.setHTML('<x-probe></x-probe><p id=q onclick=bad>hello<!--no--><script>bad()</script></p>');
      const first=[main.innerHTML,constructors];
      main.setHTMLUnsafe('<b>x</b><script>y</script>',{sanitizer:'default'});
      const root=main.attachShadow({mode:'open'});
      root.setHTML('<section><x-probe></x-probe></section><a href="javascript:bad()">link</a>',
        {sanitizer:{replaceWithChildrenElements:['section']}});
      const d=Document.parseHTML('<p>safe</p><script>bad()</script>');
      return [...first,main.innerHTML,root.innerHTML,constructors,d.body.innerHTML,d.defaultView];
    })()`))
      .toEqual(['<p>hello</p>',0,'<b>x</b>','<x-probe></x-probe><a>link</a>',1,'<p>safe</p>',null]);
    expect(await host.call('evaluate',`(() => {
      const main=document.querySelector('main');
      main.setHTMLUnsafe('<div is="aspiring-button">one</div>',{sanitizer:{}});
      const original=main.innerHTML;
      main.firstChild.firstChild.afterHTML('<b>two</b><script>bad()</script>');
      main.prependHTML('<i>before</i>');
      main.lastChild.replaceWithHTML('<em>replaced</em>');
      const template=document.createElement('template');
      template.appendHTMLUnsafe('<tr></tr>');
      template.content.firstChild.beforeHTMLUnsafe('<tr id="zero"></tr>');
      let error;
      try {document.documentElement.appendHTML('<div>bad</div>');}
      catch(e){error=e.name;}
      return [original,main.innerHTML,template.innerHTML,error];
    })()`)).toEqual(['<div is="aspiring-button">one</div>','<i>before</i><em>replaced</em>',
      '<tr id="zero"></tr><tr></tr>','HierarchyRequestError']);
    expect(await host.call('evaluate',`(() => {
      const main=document.querySelector('main');
      globalThis.scriptRuns=[];
      main.setHTMLUnsafe('<script>scriptRuns.push("inert")</script>');
      main.appendHTMLUnsafe('<script>scriptRuns.push("enabled")</script>',{runScripts:true});
      main.appendHTML('<script>scriptRuns.push("blocked")</script>',{runScripts:true,sanitizer:{}});
      return scriptRuns;
    })()`)).toEqual(['enabled']);
  }finally{await host.close();}
},30000);

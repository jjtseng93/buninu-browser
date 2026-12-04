import {test, expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {createElementInternalsInterface} from '../lib/renderer/element-internals.js';
import {sheetTraits} from '../lib/style/selector-traits.js';
import {parseCSSComponentValues} from '../lib/style/css-value-tokens.js';
import {compileShadowSelector, matchesShadowSelector, shadowSelectorDependencies} from '../lib/style/shadow-selectors.js';
import {RendererHost} from '../lib/renderer/host.js';
import * as S from '../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';

function fixture(source) {
  const {document, window} = parseHTMLDocument(source), changes = [];
  const api = createElementInternalsInterface({realm:{wrap:node=>node}, nodeOf:node=>node,
    definitionOf:()=>({state:'custom',autonomous:true}),
    customStateChanged(node,key){changes.push(key);node[S.clearCache]();}});
  api.initialize(globalThis);
  return {document, changes, states:node=>api.attachInternals.call(node).states, close:()=>window.happyDOM.close()};
}

test(':state parses a single CSS identifier and matches decoded case-sensitive values', () => {
  const f=fixture('<x-test class="item"></x-test>');
  try {
    const node=f.document.querySelector('x-test'), states=f.states(node);
    for(const key of ['foo','--','--16px','green','(escaped state','中文','initial','inherit','default','revert','unset'])states.add(key);
    for(const selector of [':state(foo)', ':state(--)', ':state(--16px)', ':STATE(green)',
      String.raw`:st\61te(\67 reen)`,String.raw`:state(\(escaped\ state)`, ':state(中文)',
      '.item:is(:state(foo))', ':not(:state(FOO))', ':is(:state(16px),:state(foo))',
      ':state(initial)',':state(inherit)',':state(default)',':state(revert)',':state(unset)'])
      expect(node.matches(selector)).toBeTrue();
    expect(node.matches(':state(FOO)')).toBeFalse();
    for(const selector of [':state', ':state(', ':state()', ':state(=)', ':state(foo bar)', ':state(name=value)', ':state(16px)', ':state(url())', ':state("foo")'])
      expect(()=>f.document.querySelector(selector)).toThrow();
  } finally {f.close();}
});

test('state queries invalidate ancestor, sibling and filtered-nth results without changing attributes', () => {
  const f=fixture('<section><x-test id=a><span></span></x-test><x-test id=b></x-test><x-test id=c></x-test></section>');
  try {
    const d=f.document, a=d.getElementById('a'), b=d.getElementById('b'), c=d.getElementById('c');
    const as=f.states(a), bs=f.states(b), cs=f.states(c);
    const selectors=[':state(on)', 'section:has(> :state(on))', ':state(on) + x-test', ':state(on) ~ x-test', ':state(on) span', ':nth-child(2 of :state(on))', ':nth-last-child(2 of :state(on))'];
    for(const selector of selectors)expect(d.querySelectorAll(selector).length).toBe(0);
    as.add('on');bs.add('on');cs.add('on');
    expect(selectors.map(selector=>d.querySelectorAll(selector).length)).toEqual([3,1,2,2,1,1,1]);
    expect(d.querySelector(':nth-child(2 of :state(on))')).toBe(b);
    expect(d.querySelector(':nth-last-child(2 of :state(on))')).toBe(b);
    as.delete('on');
    expect(d.querySelector(':nth-child(2 of :state(on))')).toBe(c);
    cs.delete('on');
    expect(d.querySelector(':nth-child(2 of :state(on))')).toBeNull();
    const before=f.changes.length;bs.add('on');bs.delete('absent');
    expect(f.changes.length).toBe(before);
    bs.clear();
    expect(d.querySelector('section:has(> :state(on))')).toBeNull();
    expect(a.getAttributeNames()).toEqual(['id']);
  } finally {f.close();}
});

test('state dependency traits include escaped ancestor, sibling and filtered-nth selectors', () => {
  const traits=sheetTraits(String.raw`
    @media(min-width:1px){.panel:st\61te(on) .desc{color:red}}
    .gate:state(on) + .next .inside{color:green}
    .gate:state(on) ~ .later{color:blue}
    .container:has(> :state(on)) .label{color:yellow}
    :nth-child(2 of :state(on)) .inner{color:pink}
    :nth-last-child(2 of .included:is(:state(on),[data-included])){color:black}
  `);
  expect(traits.descendantFeatures.has(':state')).toBeTrue();
  expect(traits.descendantStateCompounds.some(entry=>entry.required.includes('.panel')&&entry.states.includes(':state'))).toBeTrue();
  expect(traits.siblingFeatures.has(':state')).toBeTrue();
  expect(traits.siblingStateFeatures.has(':state')).toBeTrue();
  expect([...traits.hasCompounds]).toContain('.container:has(> :state(on))');
  expect([...traits.nthOfFeatures].sort()).toEqual(['.included',':state','[data-included'].sort());
  expect(sheetTraits('.ordinary:hover .child{}:nth-child(2){}').nthOfFeatures.size).toBe(0);
  const nested=sheetTraits(String.raw`:nth-child(2 /* of */ \6f f :has(:st\61te(on))){}`);
  expect([...nested.nthOfFeatures]).toEqual([':state']);
  expect([...nested.nthOfAncestorFeatures]).toEqual([':state']);
  expect(traits.nthOfAncestorFeatures.size).toBe(0);
  const text=String.raw`2 /* of */ \6f f :has(:state(on))`;
  const tokens=parseCSSComponentValues(text,true).tokens;
  expect(tokens[1].value).toBe('of');
  expect(text.slice(tokens[1].end)).toBe(' :has(:state(on))');
  expect(parseCSSComponentValues(text).tokens[1]).not.toHaveProperty('end');
});

test('state selectors respect shadow boundaries and host-local dependencies', () => {
  const f=fixture('<x-test></x-test>');
  try {
    const host=f.document.querySelector('x-test'), root=host.attachShadow({mode:'closed'});
    root.innerHTML='<x-inner><b></b></x-inner>';
    const inner=root.firstElementChild, hs=f.states(host), ins=f.states(inner);
    const hostSelector=compileShadowSelector(host,String.raw`:host(:st\61te(on)) b`);
    expect(shadowSelectorDependencies(host,hostSelector).outside).toBeFalse();
    expect(matchesShadowSelector(inner.firstElementChild,hostSelector,root)).toBeFalse();
    hs.add('on');
    expect(matchesShadowSelector(inner.firstElementChild,hostSelector,root)).toBeTrue();
    ins.add('on');
    expect(root.querySelector(':state(on)')).toBe(inner);
    expect(f.document.querySelectorAll(':state(on)').length).toBe(1);
    hs.clear();expect(matchesShadowSelector(inner.firstElementChild,hostSelector,root)).toBeFalse();
  } finally {f.close();}
});

test('rendered state changes update ancestors, siblings, nth-of ranks and shadow styles incrementally', async () => {
  const host=new RendererHost({timeout:20000});
  try {
    await host.call('loadDocument',{url:'https://state.test/',source:String.raw`<style>
      *{color:black} .gate:st\61te(on) .desc{color:blue}
      .gate:state(on) + .adj .label{color:red}
      .gate:state(on) ~ .later{color:green}
      section:has(> :state(on)) .haslabel{color:purple}
      #list > :nth-child(2 of :state(on)){color:green}
      #list > :nth-child(2 of :state(on)) b{color:blue}
      #list > :nth-child(2 of :state(on)) + x-state b{color:red}
      #list > :nth-last-child(1 of :state(on)){background-color:yellow}
      #buckets > :nth-child(2 of :has(:state(on))){color:blue}
      </style><x-state id=gate class=gate><span id=desc class=desc></span></x-state>
      <div class=adj><span id=adj class=label></span></div><p id=later class=later></p>
      <section><x-state id=child></x-state><span id=haslabel class=haslabel></span></section>
      <div id=list><x-state id=one><b id=oneb></b></x-state><x-state id=two><b id=twob></b></x-state><x-state id=three><b id=threeb></b></x-state></div>
      <x-state id=shadow></x-state><script>
      customElements.define('x-state',class extends HTMLElement{constructor(){super();this.states=this.attachInternals().states}});
      const sr=document.getElementById('shadow').attachShadow({mode:'open'});
      sr.innerHTML='<style>b{color:black}:host(:state(on)) b{color:red}</style><b>shadow</b>';
      </script>`});
    await host.call('whenLoaded');
    const read=()=>host.call('evaluate',`(()=>({colors:['desc','adj','later','haslabel','one','two','three','oneb','twob','threeb'].map(id=>getComputedStyle(document.getElementById(id)).color),backgrounds:['one','two','three'].map(id=>getComputedStyle(document.getElementById(id)).backgroundColor),shadow:getComputedStyle(document.getElementById('shadow').shadowRoot.querySelector('b')).color}))()`);
    const black='rgb(0, 0, 0)',red='rgb(255, 0, 0)',blue='rgb(0, 0, 255)',green='rgb(0, 128, 0)',purple='rgb(128, 0, 128)',yellow='rgb(255, 255, 0)';
    expect((await read()).colors).toEqual(Array(10).fill(black));
    await host.call('evaluate',`for(const id of ['gate','child','one','two','three','shadow'])document.getElementById(id).states.add('on')`);
    let current=await read();
    expect(current.colors).toEqual([blue,red,green,purple,black,green,black,black,blue,red]);
    expect(current.backgrounds[2]).toBe(yellow);expect(current.shadow).toBe(red);
    await host.call('evaluate',`document.getElementById('one').states.clear();document.getElementById('three').states.clear()`);
    current=await read();
    expect(current.colors.slice(4)).toEqual(Array(6).fill(black));
    expect(current.backgrounds[1]).toBe(yellow);expect(current.backgrounds[2]).not.toBe(yellow);
    await host.call('evaluate',`for(const id of ['gate','child','two','shadow'])document.getElementById(id).states.clear()`);
    current=await read();expect(current.colors).toEqual(Array(10).fill(black));expect(current.shadow).toBe(black);
    await host.call('evaluate',`document.body.insertAdjacentHTML('beforeend','<div id=buckets><section id=ba><x-state id=ai></x-state></section><section id=bb><x-state id=bi></x-state></section><section id=bc><x-state id=ci></x-state></section></div>');document.getElementById('ai').states.add('on');document.getElementById('bi').states.add('on')`);
    const buckets=()=>host.call('evaluate',`['ba','bb','bc'].map(id=>getComputedStyle(document.getElementById(id)).color)`);
    expect(await buckets()).toEqual([black,blue,black]);
    await host.call('evaluate',`document.getElementById('ai').states.clear()`);
    expect(await buckets()).toEqual([black,black,black]);
    await host.call('evaluate',`document.getElementById('ci').states.add('on')`);
    expect(await buckets()).toEqual([black,black,blue]);
  } finally {await host.close();}
},30000);

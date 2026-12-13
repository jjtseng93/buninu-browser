import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';

const ids = nodes => Array.from(nodes, node => node.id);

test('sibling selectors return actual tree order, including mixed lists and chains',()=>{
 const {window,document}=parseHTMLDocument('<div id="outer"><div id="first"></div><div id="desired"></div><span id="last"></span></div><section id="late"></section>');
 try{
  for(const selector of ['div + *','div ~ *','div + *, #desired','section, div + *']){
   expect(document.querySelector(selector)?.id).toBe('desired');
   expect(ids(document.querySelectorAll(selector))).toEqual(['desired','last','late']);
  }
  expect(document.querySelector('div + * + *')?.id).toBe('last');
  expect(ids(document.querySelectorAll('div ~ * ~ *'))).toEqual(['last']);
  expect(document.querySelector('#outer > div + *')?.id).toBe('desired');
  expect(document.querySelector('body > div + *')?.id).toBe('late');
 }finally{window.happyDOM.close()}
});

test('sibling query results stay scoped and invalidate after sibling and ancestor mutations',()=>{
 const {window,document}=parseHTMLDocument('<main id="scope"><i id="a"></i><b id="b"></b></main><div id="outside"></div>');
 try{
  const scope=document.getElementById('scope'),a=document.getElementById('a'),b=document.getElementById('b');
  expect(scope.querySelector('main + *')).toBeNull();
  expect(scope.querySelector(':scope > i + b')).toBe(b);
  expect(scope.querySelector('body > main > i + b')).toBe(b);
  expect(ids(scope.querySelectorAll('.on > i + b'))).toEqual([]);
  scope.className='on';expect(ids(scope.querySelectorAll('.on > i + b'))).toEqual(['b']);
  const x=document.createElement('span');x.id='x';scope.insertBefore(x,b);
  expect(scope.querySelector('i + b')).toBeNull();expect(scope.querySelector('i ~ b')).toBe(b);
  x.remove();expect(scope.querySelector('i + b')).toBe(b);
  a.remove();expect(scope.querySelector('i ~ b')).toBeNull();
  const fragment=document.createDocumentFragment();fragment.append(a,b);
  expect(fragment.querySelector('i + b')).toBe(b);
  const host=document.createElement('div');document.body.append(host);const shadow=host.attachShadow({mode:'closed'});shadow.append(a,b);
  expect(shadow.querySelector('i + b')).toBe(b);expect(document.querySelector('i + b')).toBeNull();
 }finally{window.happyDOM.close()}
});

test('functional pseudo arguments accept CSS whitespace without changing string values',()=>{
 const {window,document}=parseHTMLDocument('<div id="one" lang="en" data-value="a b"></div><div id="two"></div>');
 try{
  const one=document.getElementById('one');
  for(const ws of ['\n','\r','\f','\t',' ']){
   expect(document.querySelector(':is('+ws+'#one'+ws+')')).toBe(one);
   expect(document.querySelector(':lang('+ws+'en'+ws+')')).toBe(one);
   expect(document.querySelector(':nth-child('+ws+'1'+ws+')#one')).toBe(one);
  }
  expect(document.querySelector(':is([data-value="a b"])')).toBe(one);
  expect(document.querySelector(':is()')).toBeNull();
  expect(()=>document.querySelector(':lang()')).toThrow();
 }finally{window.happyDOM.close()}
});

test('compound lists stop at the first descendant and invalidate earlier candidates',()=>{
 const {window,document}=parseHTMLDocument('<main class="hit"><div><i></i></div><em class="hit"></em></main>');
 try {
  const root=document.querySelector('main'), early=root.firstChild.firstChild, late=root.lastChild;
  const list='em, [data-first], .hit';
  expect(root.querySelector(list)).toBe(late);
  early.setAttribute('data-first','');
  expect(root.querySelector(list)).toBe(early);
  expect(Array.from(root.querySelectorAll(list))).toEqual([early,late]);
  early.removeAttribute('data-first');
  expect(root.querySelector(list)).toBe(late);
  expect(root.querySelector('em, i')).toBe(early);
  early.remove();
  expect(root.querySelector('em, i')).toBe(late);
  expect(root.querySelector('em, *')).toBe(root.firstChild);
 } finally { window.happyDOM.close(); }
});

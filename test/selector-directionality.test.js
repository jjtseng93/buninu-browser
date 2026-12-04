import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {firstStrongDirection,elementDirectionality} from '../lib/happy-dom/directionality.js';

test(':dir syntax, inheritance and foreign namespaces use HTML directionality',()=>{
 const {document,window}=parseHTMLDocument('<main dir=rtl><span id=a></span><bdi id=b></bdi><input id=tel type=tel></main>');
 try{
  const a=document.getElementById('a');
  expect(a.matches(':dir(rtl)')).toBeTrue();expect(a.matches(':DIR(RTL)')).toBeTrue();expect(a.matches(String.raw`:dir(r\74l)`)).toBeTrue();
  for(const invalid of [':dir()',':dir("ltr")',':dir(ltr,rtl)',':dir(ltr rtl)',':dir(1)'])expect(()=>a.matches(invalid)).toThrow();
  for(const other of [':dir(auto)',':dir(unknown)',':dir(lol )',':dir( auto)',':dir(\nauto\t)'])expect(a.matches(other)).toBeFalse();
  a.style.direction='ltr';expect(a.matches(':dir(rtl)')).toBeTrue();
  expect(document.getElementById('b').matches(':dir(ltr)')).toBeTrue();
  expect(document.getElementById('tel').matches(':dir(ltr)')).toBeTrue();
  const foreign=document.createElementNS('urn:other','element');foreign.setAttribute('dir','ltr');a.append(foreign);
  expect(foreign.matches(':dir(rtl)')).toBeTrue();
  a.remove();expect(a.matches(':dir(ltr)')).toBeTrue();expect(foreign.matches(':dir(ltr)')).toBeTrue();
 }finally{window.happyDOM.close()}
});

test('Unicode first-strong classification skips neutral, numeric and combining characters',()=>{
 for(const text of ['', '123 .?!','٠١٢','\u0301','\u202e'])expect(firstStrongDirection(text)).toBeNull();
 for(const text of ['123 Aא','😀中文','٠A','\u05b0A'])expect(firstStrongDirection(text)).toBe('ltr');
 for(const text of ['123 אA','٠بA','\u0301א','😀\u{1e900}'])expect(firstStrongDirection(text)).toBe('rtl');
});

test('auto direction excludes isolated subtrees and follows DOM text and control values',()=>{
 const {document,window}=parseHTMLDocument('<div id=auto dir=auto><script>א</script><style>א</style><bdi>א</bdi><textarea>א</textarea>123<span id=text>A</span></div>');
 try{
  const auto=document.getElementById('auto'),text=document.getElementById('text');
  expect(auto.matches(':dir(ltr)')).toBeTrue();text.firstChild.data='א';expect(auto.matches(':dir(rtl)')).toBeTrue();
  text.dir='ltr';expect(auto.matches(':dir(ltr)')).toBeTrue();text.removeAttribute('dir');expect(auto.matches(':dir(rtl)')).toBeTrue();
  for(const type of ['text','hidden','password','tel','url','email','submit','reset','button']){
   const input=document.createElement('input');input.type=type;input.dir='auto';input.value='א';
   expect(elementDirectionality(input)).toBe('rtl');input.value='A';expect(elementDirectionality(input)).toBe('ltr');
  }
  const area=document.createElement('textarea');area.dir='auto';area.value='א';expect(area.matches(':dir(rtl)')).toBeTrue();
  area.value='A';expect(area.matches(':dir(ltr)')).toBeTrue();
 }finally{window.happyDOM.close()}
});

test('shadow direction inheritance and automatic slots respect assigned DOM text',()=>{
 const {document,window}=parseHTMLDocument('<div id=host dir=rtl><span id=a>A</span><span id=b>א</span></div>');
 try{
  const host=document.getElementById('host'),a=document.getElementById('a'),root=host.attachShadow({mode:'closed'});
  root.innerHTML='<div id=inherited></div><slot id=slot dir=auto></slot>';
  const slot=root.getElementById('slot');expect(root.getElementById('inherited').matches(':dir(rtl)')).toBeTrue();
  expect(slot.matches(':dir(ltr)')).toBeTrue();a.remove();expect(slot.matches(':dir(rtl)')).toBeTrue();
  document.getElementById('b').textContent='A';expect(slot.matches(':dir(ltr)')).toBeTrue();
  host.dir='ltr';expect(root.getElementById('inherited').matches(':dir(ltr)')).toBeTrue();
 }finally{window.happyDOM.close()}
});

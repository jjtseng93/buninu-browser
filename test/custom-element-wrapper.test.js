import {test,expect} from 'bun:test';
import {BindingRealm} from '../lib/renderer/bindings.js';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';

async function realms(run) {
 const a=parseHTMLDocument('<body></body>'),b=parseHTMLDocument('<body></body>');
 try {await run(a,b,new BindingRealm(a.window,{}),new BindingRealm(b.window,{}));}
 finally {await a.window.happyDOM.close();await b.window.happyDOM.close();}
}

test('custom candidate first wrapped by a foreign definition retains identity and document references',async()=>{
 await realms((a,b,ar,br)=>{
  for(const node of [b.document.createElement('scope-owner'),b.document.createElement('button',{is:'scope-button'})]) {
   const foreign=ar.wrap(node),local=br.wrap(node);
   expect(foreign).toBe(local);
   expect(foreign.ownerDocument).toBe(br.wrap(b.document));
   b.document.body.append(node);
   expect(foreign.parentNode).toBe(br.wrap(b.document.body));
  }
 });
});

test('custom candidates keep their original wrapper and expandos across document adoption',async()=>{
 await realms((a,b,ar,br)=>{
  const node=b.document.createElement('scope-adopt'),original=br.wrap(node);
  original.marker={token:19};
  a.document.body.append(node);
  expect(ar.wrap(node)).toBe(original);
  expect(ar.wrap(node).marker).toBe(original.marker);
  expect(original.ownerDocument).toBe(ar.wrap(a.document));
  expect(original.parentNode).toBe(ar.wrap(a.document.body));
  b.document.body.append(node);
  expect(br.wrap(node)).toBe(original);
  expect(original.ownerDocument).toBe(br.wrap(b.document));
 });
});

test('a detached document retains its first binding realm for scoped candidate allocation',async()=>{
 await realms((a,b,ar,br)=>{
  const detached=b.document.implementation.createHTMLDocument('detached'),doc=br.wrap(detached);
  const node=detached.createElement('scope-detached'),foreign=ar.wrap(node);
  expect(ar.wrap(detached)).toBe(doc);
  expect(foreign).toBe(br.wrap(node));
  expect(foreign.ownerDocument).toBe(doc);
 });
});

test('ordinary local wrappers still initialize their prototype once and reuse local cached identity',async()=>{
 await realms((a,b,ar,br)=>{
  let count=0;const prototype=Object.create(null);
  ar.elementPrototype=prototype;ar.elementPrototypeOf=()=>{count++;return prototype;};
  const node=a.document.createElement('div'),wrapper=ar.wrap(node);
  expect(ar.wrap(node)).toBe(wrapper);expect(ar.wrap(node)).toBe(wrapper);
  expect(Object.getPrototypeOf(wrapper)).toBe(prototype);expect(count).toBe(1);
  expect(br.wrap(a.document)).toBe(ar.wrap(a.document));
 });
});

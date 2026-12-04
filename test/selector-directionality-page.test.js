import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('dir auto updates computed direction after nested text changes without a :dir rule',async()=>{
 const host=new RendererHost({timeout:20000});
 try{
  await host.call('loadDocument',{url:'https://direction.test/',source:'<main id=auto dir=auto><span id=text>A</span><i id=leaf></i></main>'});await host.call('whenLoaded');
  const read=()=>host.call('evaluate',`JSON.stringify(['auto','leaf'].map(id=>getComputedStyle(document.getElementById(id)).direction))`);
  expect(JSON.parse(await read())).toEqual(['ltr','ltr']);
  await host.call('evaluate',`document.getElementById('text').firstChild.data='א'`);expect(JSON.parse(await read())).toEqual(['rtl','rtl']);
  await host.call('evaluate',`document.getElementById('text').dir='ltr'`);expect(JSON.parse(await read())).toEqual(['ltr','ltr']);
  await host.call('evaluate',`document.getElementById('text').removeAttribute('dir')`);expect(JSON.parse(await read())).toEqual(['rtl','rtl']);
  await host.call('evaluate',`document.getElementById('text').remove()`);expect(JSON.parse(await read())).toEqual(['ltr','ltr']);
 }finally{await host.close()}
},30000);

test('dir changes update relational selectors and automatic form control state',async()=>{
 const host=new RendererHost({timeout:20000});
 try{
  await host.call('loadDocument',{url:'https://direction.test/',source:`<style>#outside{opacity:.1}#outside:has(#auto:dir(rtl)){opacity:.8}#auto:dir(rtl) + #sibling{opacity:.6}input:dir(rtl){opacity:.5}</style><main id=outside><div id=auto dir=auto><span id=text>A</span></div><aside id=sibling></aside><form id=form><input id=control name=message dirname=message.dir dir=auto></form></main>`});await host.call('whenLoaded');
  const read=()=>host.call('evaluate',`JSON.stringify(['outside','sibling','control'].map(id=>getComputedStyle(document.getElementById(id)).opacity))`);
  expect(JSON.parse(await read())).toEqual(['0.1','1','1']);
  await host.call('evaluate',`document.getElementById('text').firstChild.data='א';document.getElementById('control').value='א'`);
  expect(JSON.parse(await read())).toEqual(['0.8','0.6','0.5']);
  expect(await host.call('evaluate',`new FormData(document.getElementById('form')).get('message.dir')`)).toBe('rtl');
  await host.call('evaluate',`document.getElementById('text').textContent='A';document.getElementById('control').value='A'`);
  expect(JSON.parse(await read())).toEqual(['0.1','1','1']);
 }finally{await host.close()}
},30000);

test('shadow part direction styles follow host inheritance and local automatic overrides',async()=>{
 const host=new RendererHost({timeout:20000});
 try{
  await host.call('loadDocument',{url:'https://direction.test/',source:`<style>#host::part(inner):dir(ltr){opacity:.4}#host::part(inner):dir(rtl){opacity:.8}</style><div id=host dir=rtl></div><script>globalThis.owner=document.getElementById('host');globalThis.root=owner.attachShadow({mode:'closed'});root.innerHTML='<span part=inner>A</span>';globalThis.inner=root.firstChild;</script>`});await host.call('whenLoaded');
  const read=()=>host.call('evaluate','getComputedStyle(inner).opacity');
  expect(await read()).toBe('0.8');await host.call('evaluate',`owner.dir='ltr'`);expect(await read()).toBe('0.4');
  await host.call('evaluate',`inner.dir='auto';inner.firstChild.data='א'`);expect(await read()).toBe('0.8');
  await host.call('evaluate',`inner.firstChild.data='A'`);expect(await read()).toBe('0.4');
 }finally{await host.close()}
},30000);

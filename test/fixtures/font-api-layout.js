import {strict as assert} from 'node:assert';
import {createPageRenderer} from '../../lib/renderer/page-renderer.js';
import {StyleEngine} from '../../lib/style/computed-style.js';
import {LayoutEngine} from '../../lib/layout/text-layout.js';
const compute=StyleEngine.prototype.compute,layout=LayoutEngine.prototype.layout;
const counts={style:0,layout:0};let document;
StyleEngine.prototype.compute=function(...args){counts.style++;document=args[0];return Reflect.apply(compute,this,args);};
LayoutEngine.prototype.layout=function(...args){counts.layout++;return Reflect.apply(layout,this,args);};
const bytes=await Bun.file(new URL('../../usr/share/fonts/DejaVuSansMono.ttf',import.meta.url)).bytes();
const messages=[];
const renderer=await createPageRenderer({fetchResource:async url=>({ok:false,status:404,url,body:new Uint8Array()}),
  pageFetch:async()=>({status:200,body:bytes}),consoleMessage(level,text){messages.push([text,{...counts}]);}});
renderer.setScripting('host');
try{
  await renderer.loadDocument({url:'https://font-layout.test/',contentType:'text/html',source:'<style id=faces>@font-face{font-family:CSS;src:url(/font.ttf)}#text{font:30px Loaded,sans-serif;display:inline-block}</style><span id=text>iiii</span>'});
  await renderer.whenLoaded();
  const result=await renderer.evaluate(`(async()=>{
    const fonts=document.fonts,text=document.getElementById('text'),sheet=document.getElementById('faces'),before=text.getBoundingClientRect().width;
    const script=new FontFace('Loaded','url(/font.ttf)');await script.load();
    console.log('before collections');
    text.style.paddingLeft='1px';fonts.add(script);const size=fonts.size,has=fonts.has(script);
    const old=[...fonts];const iterator=fonts.values();iterator.next();
    sheet.textContent+='@font-face{font-family:Added;src:url(/unused.ttf)}';
    const current=[...fonts];fonts.delete(script);fonts.add(script);const count=fonts.size;fonts.forEach(()=>{});
    sheet.sheet.insertRule('@font-face{font-family:ViaCSSOM;src:url(/unused2.ttf)}',sheet.sheet.cssRules.length);
    const cssom=[...fonts].some(face=>face.family==='ViaCSSOM');
    console.log('after collections');
    const ready=fonts.ready;console.log('after ready read');await ready;
    const after=text.getBoundingClientRect().width;
    return {size,has,old:old.length,current:current.length,count,cssom,before,after};
  })()`);
  assert.equal(typeof result,'object',String(result));
  const phases=new Map(messages.filter(([text])=>['before collections','after collections','after ready read'].includes(text)));
  assert.deepEqual(phases.get('after collections'),phases.get('before collections'),'collection reads must not compute CSS or layout');
  assert.ok(phases.get('after ready read').layout>phases.get('after collections').layout,'ready flushes pending geometry');
  assert.equal(result.size,2);assert.equal(result.has,true);assert.equal(result.old,2);assert.equal(result.current,3);assert.equal(result.count,3);assert.equal(result.cssom,true);
  assert.ok(result.after>result.before*2,'ready reflects loaded font geometry');
  process.stdout.write('font API collection/layout boundaries passed\n');
}finally{renderer.dispose();StyleEngine.prototype.compute=compute;LayoutEngine.prototype.layout=layout;}

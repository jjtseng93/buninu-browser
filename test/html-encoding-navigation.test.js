import {test,expect} from 'bun:test';
import {createBrowser} from '../lib/headless-shell.js';

test('top-level navigation decodes legacy HTML and exposes the selected charset',async()=>{
 const bytes=new Uint8Array([...new TextEncoder().encode('<meta charset=big5><p>'),0xa4,0xa4,0xa4,0xe5,...new TextEncoder().encode('</p>')]);
 const server=Bun.serve({port:0,fetch:()=>new Response(bytes,{headers:{'content-type':'text/html'}})});
 const browser=await createBrowser({spareRenderer:false,webkit:false});
 try{
  await browser.context.navigate(`http://127.0.0.1:${server.port}/`);
  expect(await browser.context.evaluate('[document.characterSet,document.querySelector("p").textContent]')).toEqual(['Big5','中文']);
 }finally{browser.close();server.stop(true);}
},30000);

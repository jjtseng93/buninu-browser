import {test,expect} from 'bun:test';
import {createWebView} from '../lib/qml/webview-host.js';

const until=async fn=>{for(let i=0;i<300;i++){if(fn())return;await Bun.sleep(20);}throw Error('WebView timed out');};

test('HTTP WebView navigates, forwards input, reloads/history, scales and disposes',async()=>{
 const events=[],frames=[],requests=[],received=[];
 const server=Bun.serve({port:0,hostname:'127.0.0.1',fetch(req){
  const u=new URL(req.url);requests.push(u.pathname);
  if(u.pathname==='/event'){received.push(u.searchParams.get('keys'));return new Response('ok');}
  return new Response(`<style>body{margin:0;background:red}a{display:block;width:100px;height:50px}</style><a href="/two">next</a><script>
  let keys='';
  document.addEventListener('keydown',e=>{
    keys+=e.key;
    e.preventDefault();
    document.body.style.background=e.key==='z'?'lime':'blue';
  });
  document.addEventListener('keyup',e=>{
    keys+=e.key.toUpperCase();
    if(e.key==='z')fetch('/event?keys='+keys);
  });
  </script>`,{headers:{'Content-Type':'text/html'}});
 }});
 const view=createWebView({onFrame:f=>frames.push(f),onState:s=>events.push(s),clipboard:{read:async()=>'',write:async()=>{}}});
 const origin=`http://127.0.0.1:${server.port}`;
 try{
  view.resize(160,100,2);view.navigate(origin+'/one');
  await until(()=>events.some(e=>e.loaded&&e.url===origin+'/one'));
  await until(()=>frames.some(f=>f.width===320&&f.height===200));
  expect(events.some(e=>e.url==='about:blank')).toBe(false);
  expect(frames[0].width).toBe(320);
  expect([...frames[0].pixels.slice(-4)]).toEqual([255,0,0,255]);
  const burst='abcdefghijxyz';
  for(const key of burst){
    view.input('key',{key,eventType:'keydown',text:key});
    view.input('key',{key,eventType:'keyup',text:''});
  }
  await until(()=>requests.includes('/event'));
  expect(received).toEqual([[...burst].map(key=>key+key.toUpperCase()).join('')]);
  await until(()=>frames.some(f=>f.pixels.at(-3)===255 && f.pixels.at(-4)===0 && f.pixels.at(-2)===0));
  view.input('button',{x:20,y:20,button:'left',phase:'down'});
  view.input('button',{x:20,y:20,button:'left',phase:'up'});
  await until(()=>events.some(e=>e.url===origin+'/two'));
  events.length=0;view.reload();
  await until(()=>events.some(e=>e.loaded));expect(events.some(e=>e.loading)).toBe(true);
  events.length=0;view.back();await until(()=>events.some(e=>e.loaded&&e.url===origin+'/one'));
  events.length=0;view.forward();await until(()=>events.some(e=>e.loaded&&e.url===origin+'/two'));
  expect(frames[0].pixels.byteLength).toBe(frames[0].width*frames[0].height*4);
 }finally{await view.dispose();server.stop(true);}
},30000);

test('HTTP WebView can dispose during initial renderer startup',async()=>{
 const states=[];
 const view=createWebView({onFrame:()=>{},onState:s=>states.push(s),clipboard:{read:async()=>'',write:async()=>{}}});
 view.navigate('http://127.0.0.1:1/');
 await view.dispose();
 expect(states).toEqual([]);
 await view.dispose();
},10000);

test('WebView closes while a remote navigation never returns',async()=>{
 let requested=false;
 const server=Bun.serve({port:0,hostname:'127.0.0.1',fetch(){requested=true;return new Promise(()=>{});}});
 const view=createWebView({onFrame:()=>{},onState:()=>{},clipboard:{read:async()=>'',write:async()=>{}}});
 try{
  view.navigate(`http://127.0.0.1:${server.port}/`);await until(()=>requested);
  await view.dispose();
 }finally{server.stop(true);await view.dispose();}
},10000);

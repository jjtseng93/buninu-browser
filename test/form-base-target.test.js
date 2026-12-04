import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {NetworkService} from '../lib/network/network-service.js';

const sourceURL='https://form-target.test/document/page';
const frames='<iframe name=one srcdoc="one"></iframe><iframe name=two srcdoc="two"></iframe><iframe name=three srcdoc="three"></iframe>';
const form='<form id=f action=submit accept-charset=big5><input name=q value="中文"><button id=button type=submit>Submit</button></form>';
async function fixture(base,options={}){
 const requests=[],events=[];let pending=null;
 const report=value=>{events.push(value);if(pending){const complete=pending;pending=null;complete(value);}};
 const host=new RendererHost({timeout:20000,
  onNavigate:(url,download,fragment,post)=>report({kind:'top',url,post}),
  network:new NetworkService({fetch:async(url,init)=>{
   const address=new URL(url);
   if(address.pathname==='/finished'){
    report({kind:'frame',name:address.searchParams.get('target')});
    return new Response('ok');
   }
   requests.push({url:String(url),method:init.method,headers:new Headers(init.headers),body:init.body});
   return new Response('<p>loaded</p>',{headers:{'content-type':'text/html; charset=utf-8'}});
  }}),
 });
 try{
  await host.call('loadDocument',{url:sourceURL,source:'<!doctype html>'+base+(options.frames??frames)+form});
  await host.call('whenLoaded');
  await host.call('evaluate',`for(const frame of document.querySelectorAll('iframe'))frame.addEventListener('load',()=>{
   void fetch('/finished?target='+encodeURIComponent(frame.name));
  });`);
 }catch(error){await host.close();throw error;}
 return {host,requests,events,async send(code){
  let timer;
  const completion=new Promise((resolve,reject)=>{pending=resolve;timer=setTimeout(()=>reject(Error('No form destination observed')),15000);});
  try{await host.call('evaluate',code);return await completion;}
  finally{clearTimeout(timer);pending=null;}
 }};
}
function requestMatches(request,method,path='/document/submit'){
 expect(request.method).toBe(method);
 const url=new URL(request.url);expect(url.pathname).toBe(path);
 expect(request.headers.get('sec-fetch-dest')).toBe('iframe');
 expect(request.headers.get('referer')).toBe(sourceURL);
 if(method==='POST'){
  expect(request.headers.get('origin')).toBe('https://form-target.test');
  expect(request.headers.get('content-type')).toStartWith('application/x-www-form-urlencoded');
  expect(Buffer.from(request.body).toString()).toBe('q=%A4%A4%A4%E5');
  expect(url.search).toBe('');
 }else{
  expect(url.search).toBe('?q=%A4%A4%A4%E5');
  expect(request.body==null||request.body.byteLength===0).toBe(true);
 }
}

for(const method of ['GET','POST'])test(`base target ${method} honors submitter and form precedence including explicit empty values`,async()=>{
 const t=await fixture('<base target=one>');
 try{
  const cases=[
   ["f.target='two';button.setAttribute('formtarget','three')",'three'],
   ["button.setAttribute('formtarget','')",'one'],
   ["button.removeAttribute('formtarget')",'two'],
   ["f.target=''",'one'],
   ["f.removeAttribute('target')",'one'],
  ];
  for(const [setup,name]of cases){
   const event=await t.send(`f.method=${JSON.stringify(method)};${setup};f.requestSubmit(button)`);
   expect(event).toEqual({kind:'frame',name});requestMatches(t.requests.at(-1),method);
  }
  const event=await t.send("f.target='_self';f.submit()");
  expect(event.kind).toBe('top');expect(new URL(event.url).pathname).toBe('/document/submit');
  expect(t.requests.length).toBe(cases.length);
 }finally{await t.host.close();}
},60000);

for(const method of ['GET','POST'])test(`base target ${method} selects target independently of href and excludes foreign namespace bases`,async()=>{
 const t=await fixture('<base id=target target=one><base href=/assets/>');
 try{
  expect(await t.send(`f.method=${JSON.stringify(method)};f.submit()`)).toEqual({kind:'frame',name:'one'});
  requestMatches(t.requests.at(-1),method,'/assets/submit');
  expect(await t.send(`
   const foreign=document.createElementNS('http://www.w3.org/2000/svg','base');
   foreign.setAttribute('target','three');document.head.prepend(foreign);
   document.getElementById('target').remove();
   const next=document.createElement('base');next.target='two';document.head.appendChild(next);
   f.submit();
  `)).toEqual({kind:'frame',name:'two'});
  requestMatches(t.requests.at(-1),method,'/assets/submit');
  expect(t.events.every(event=>event.kind==='frame')).toBe(true);
 }finally{await t.host.close();}
},60000);

test('the first base target empty value stops selection instead of using a later base target',async()=>{
 const t=await fixture('<base id=first target=""><base target=one>');
 try{
  const first=await t.send('f.submit()');expect(first.kind).toBe('top');expect(t.requests.length).toBe(0);
  expect(await t.send("document.getElementById('first').remove();f.submit()")).toEqual({kind:'frame',name:'one'});
  requestMatches(t.requests.at(-1),'GET');
 }finally{await t.host.close();}
},30000);

test('base target reads live tree order and changes made during formdata',async()=>{
 const t=await fixture('<base id=first target=one><base id=second target=two>');
 try{
  expect(await t.send("f.method='post';f.addEventListener('formdata',()=>{document.getElementById('first').target='three'},{once:true});f.submit()"))
   .toEqual({kind:'frame',name:'three'});
  requestMatches(t.requests.at(-1),'POST');
  expect(await t.send("document.getElementById('first').removeAttribute('target');f.submit()"))
   .toEqual({kind:'frame',name:'two'});
  requestMatches(t.requests.at(-1),'POST');
  expect(await t.send("document.getElementById('first').target='one';document.head.appendChild(document.getElementById('first'));f.submit()"))
   .toEqual({kind:'frame',name:'two'});
  requestMatches(t.requests.at(-1),'POST');
  expect(await t.send("document.head.prepend(document.getElementById('first'));f.submit()"))
   .toEqual({kind:'frame',name:'one'});
  requestMatches(t.requests.at(-1),'POST');
  expect(await t.send("document.getElementById('first').remove();f.submit()"))
   .toEqual({kind:'frame',name:'two'});
  requestMatches(t.requests.at(-1),'POST');
 }finally{await t.host.close();}
},60000);

test('base target POST to an opaque child keeps the submitting parent origin and body',async()=>{
 const t=await fixture('<base target=one>',{frames:'<iframe name=one sandbox srcdoc="opaque"></iframe>'});
 try{
  expect(await t.host.call('evaluate','document.querySelector("iframe").contentDocument')).toBeNull();
  expect(await t.send("f.method='post';f.submit()")).toEqual({kind:'frame',name:'one'});
  requestMatches(t.requests.at(-1),'POST');
  expect(t.events.filter(event=>event.kind==='top')).toEqual([]);
 }finally{await t.host.close();}
},30000);

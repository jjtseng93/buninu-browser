import {test,expect} from 'bun:test';
test('legacy form charset targets an existing iframe and keeps the parent document',async()=>{
 const {RendererHost}=await import('../lib/renderer/host.js');
 const requests=[];
 const host=new RendererHost({timeout:20000,fetch:async(url)=>{requests.push(String(url));return new Response('<p>response</p>',{headers:{'content-type':'text/html'}});}});
 try{
  await host.call('loadDocument',{url:'https://forms.test/',source:'<iframe name=result></iframe><form target=result action="/search" accept-charset=big5><input name=q value="中文"><input type=hidden name=_charset_></form>'});
  await host.call('whenLoaded');
  expect(await host.call('evaluate',`new Promise(resolve=>{document.querySelector('iframe').onload=()=>resolve(location.href);document.querySelector('form').submit()})`)).toBe('https://forms.test/');
  expect(requests).toContain('https://forms.test/search?q=%A4%A4%A4%E5&_charset_=big5');
  expect(await host.call('evaluate',`new Promise(resolve=>{
    const frame=document.createElement('iframe');frame.name='dynamic';document.body.append(frame);
    const form=document.createElement('form');form.target='dynamic';form.action='/dynamic';form.acceptCharset='big5';
    const input=document.createElement('input');input.name='q';input.value='中文';form.append(input);document.body.append(form);
    frame.onload=()=>resolve(frame.contentWindow.location.href);
    form.submit();
  })`)).toBe('https://forms.test/dynamic?q=%A4%A4%A4%E5');
  expect(requests).toContain('https://forms.test/dynamic?q=%A4%A4%A4%E5');
 }finally{await host.close();}
},30000);

test('legacy POST form encodings preserve bytes, charset fields and native UTF-8 fallback',async()=>{
 const {RendererHost}=await import('../lib/renderer/host.js');
 const navigations=[];
 const host=new RendererHost({timeout:20000,onNavigate:(...args)=>navigations.push(args)});
 try{
  await host.call('loadDocument',{url:'https://forms.test/',encoding:'big5',source:'<form id=f method=post action="/submit?existing=中文"><input name=q value="中文"><input type=hidden name=_charset_></form>'});
  await host.call('whenLoaded');
  for(const enctype of ['application/x-www-form-urlencoded','text/plain','multipart/form-data']){
   await host.call('evaluate',`f.enctype=${JSON.stringify(enctype)};f.submit()`);
   for(let n=0;n<100&&navigations.length<1;n++)await Bun.sleep(10);
   const navigation=navigations.shift();expect(navigation[0]).toBe('https://forms.test/submit?existing=%A4%A4%A4%E5');
   const post=navigation[3],raw=Buffer.from(post.body).toString('latin1');
   expect(post.method).toBe('POST');expect(post.contentType.startsWith(enctype)).toBeTrue();
   if(enctype==='application/x-www-form-urlencoded')expect(raw).toBe('q=%A4%A4%A4%E5&_charset_=big5');
   else if(enctype==='text/plain')expect(raw).toBe('q=\xa4\xa4\xa4\xe5\r\n_charset_=big5\r\n');
   else {expect(raw).toContain('\r\n\r\n\xa4\xa4\xa4\xe5\r\n');expect(raw).toContain('name="_charset_"\r\n\r\nbig5\r\n');}
  }
  await host.call('evaluate',`f.enctype='application/x-www-form-urlencoded';f.acceptCharset='invalid utf-8 big5';f.submit()`);
  expect(new TextDecoder().decode(navigations.shift()[3].body)).toBe('q=%E4%B8%AD%E6%96%87&_charset_=UTF-8');
 }finally{await host.close();}
},30000);

test('legacy URLs use document query bytes while fetch and Location.search remain UTF-8',async()=>{
 const {RendererHost}=await import('../lib/renderer/host.js');
 const seen=[];
 const host=new RendererHost({timeout:15000,fetch:async url=>{
   seen.push(String(url));
   return new Response('<body>ok</body>',{headers:{'content-type':'text/html'}});
 }});
 try{
  await host.call('loadDocument',{url:'https://forms.test/base/',encoding:'windows-1252',
    source:'<!doctype html><base href="/target/"><body><iframe id="child"></iframe>'});
  await host.call('whenLoaded');
  expect(await host.call('evaluate',`(async()=>{
    const f=document.getElementById("child"), path='å?å#å';
    history.replaceState(null,'',path);
    const stream=new EventSource('events?å');
    stream.close();
    const xhr=new XMLHttpRequest();
    xhr.open('GET','xhr?å');
    await new Promise(resolve=>{xhr.onloadend=resolve;xhr.send()});
    await fetch('fetch?å');
    await new Promise(resolve=>{f.onload=resolve;f.contentWindow.location.assign('child?å')});
    const first=f.contentWindow.location.search;
    await new Promise(resolve=>{f.onload=resolve;f.contentWindow.location.search='ÿ'});
    return [location.href,stream.url,first,f.contentWindow.location.search];
  })()`)).toEqual(['https://forms.test/target/%C3%A5?%E5#%C3%A5','https://forms.test/target/events?%E5','?%E5','?%C3%BF']);
  expect(seen).toContain('https://forms.test/target/xhr?%E5');
  expect(seen).toContain('https://forms.test/target/fetch?%C3%A5');
 }finally{await host.close();}
},20000);

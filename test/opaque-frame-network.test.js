import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {NetworkService} from '../lib/network/network-service.js';

for(const kind of ['sandbox','data'])test(`opaque ${kind} iframe uses null Origin, CORS and isolated cookies across network APIs`,async()=>{
 const requests=[],sockets=[];
 const network=new NetworkService({fetch:async(url,init)=>{
  const headers=new Headers(init?.headers);requests.push({url:String(url),origin:headers.get('origin'),cookie:headers.get('cookie'),referer:headers.get('referer')});
  if(String(url).endsWith('/resource.js'))return new Response('globalThis.resourceLoaded=true',{headers:{'content-type':'text/javascript'}});
  return new Response('ok',{headers:String(url).endsWith('/allow')?{'access-control-allow-origin':'*'}:{}});
 },webSocket:(url,options)=>{sockets.push(options);throw new Error('test socket ends');}});
 network.setDocumentCookie('https://origin.test/','secret=parent; Secure; SameSite=None');
 const host=new RendererHost({network,timeout:20000});
 const script=`<script>(async()=>{
  const result=[];
  try{document.cookie;result.push(false)}catch(e){result.push(e.name==='SecurityError')}
  try{document.cookie='secret=changed';result.push(false)}catch(e){result.push(e.name==='SecurityError')}
  try{await fetch('https://origin.test/deny');result.push(false)}catch(e){result.push(e instanceof TypeError)}
  result.push(await (await fetch('https://origin.test/allow')).text());
  result.push(await new Promise(resolve=>{const x=new XMLHttpRequest();x.open('GET','https://origin.test/deny');x.onerror=()=>resolve(true);x.onload=()=>resolve(false);x.send()}));
  await new Promise(resolve=>{const ws=new WebSocket('wss://origin.test/socket');ws.onerror=resolve});
  await new Promise(resolve=>{const s=document.createElement('script');s.src='https://origin.test/resource.js';s.onload=resolve;s.onerror=resolve;document.body.append(s)});
  result.push(globalThis.resourceLoaded===true);
  parent.postMessage(result,'*');
 })();</script>`;
 const frame=kind==='sandbox'?`<iframe sandbox=allow-scripts srcdoc="${Bun.escapeHTML(script)}"></iframe>`:`<iframe src="data:text/html,${encodeURIComponent(script)}"></iframe>`;
 try{
  await host.call('loadDocument',{url:'https://origin.test/',source:`<script>var received=new Promise(resolve=>addEventListener('message',e=>resolve(e.data)));</script>${frame}`});
  expect(await host.call('evaluate','received')).toEqual([true,true,true,'ok',true,true]);
  expect(requests.length).toBe(4);
  for(const request of requests){if(!request.url.endsWith('/resource.js')){expect(request.origin).toBe('null');expect(request.cookie).toBeNull();}expect(request.referer).toBeNull();}
  expect(sockets[0].headers.Origin).toBe('null');
  expect(await host.call('evaluate',`fetch('/parent').then(r=>r.text())`)).toBe('ok');
  expect(requests.at(-1).cookie).toBe('secret=parent');
 }finally{await host.close();}
},30000);

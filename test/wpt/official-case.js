import {createKeyboardActionDriver,keyboardDriverScript,keyboardActionPath} from './keyboard-actions.js';
import {createBrowser} from '../../lib/headless-shell.js';
import {NetworkService} from '../../lib/network/network-service.js';
import http2 from 'node:http2';
import {publicFixtureFiles} from './file-fixtures.js';
const [url, output, timeout='15000',root=process.env.WPT_ROOT??'../wpt']=process.argv.slice(2);
// Match wptrunner's timeout_multiplier on slow devices. Apply the same
// factor to every testharness document, including nested frames.
const multiplier=Number(process.env.WPT_TIMEOUT_MULTIPLIER??1);
if(!Number.isFinite(multiplier)||multiplier<=0)throw new RangeError('Invalid WPT_TIMEOUT_MULTIPLIER');
const reporter=multiplier===1?'\n;setup({output:false});':
  '\n;setup({output:false,timeout_multiplier:'+multiplier+'});';
const collector=`\n;(()=>{const results=[];globalThis.__buninuWpt={results,done:false};add_result_callback(t=>results.push({name:t.name,status:t.status,message:t.message}));add_completion_callback((tests,status)=>{globalThis.__buninuWpt.status={status:status.status,message:status.message};globalThis.__buninuWpt.done=true;});})();`;
const infrastructure=[], networkErrors=[];
const domainConfig=await Bun.file(new URL('./domains.json',import.meta.url)).json();
const domains=new Set(domainConfig.domains),missingDomains=new Set(domainConfig.notDomains);
// Official vendor file is empty: only flag automation when actually invoked.
const driverProbe=`;(()=>{const visit=(object,prefix)=>{for(const key of Object.keys(object)){const value=object[key],name=prefix+key;if(typeof value==='function')object[key]=function(){(globalThis.__buninuWptUnsupported??=[]).push('testdriver: '+name);fetch('/__buninu_wpt__/unsupported',{method:'POST',body:'testdriver: '+name}).catch(()=>{});throw new Error('WPT adapter has no automation command: '+name);};else if(value&&typeof value==='object')visit(value,name+'.');}};if(globalThis.test_driver_internal){visit(globalThis.test_driver_internal,'');globalThis.test_driver_internal.in_automation=true;}})();`;

let browser;
const keyboardActions=createKeyboardActionDriver((...args)=>browser.context.press(...args),undefined,{
  move:(...args)=>browser.context.move(...args), click:(...args)=>browser.context.click(...args),
  scroll:(...args)=>browser.context.scroll(...args),
});
const result={url,results:[],done:false};
if(multiplier!==1)result.timeoutMultiplier=multiplier;
const started=performance.now();
try {
 const network=new NetworkService({fetch:async(input,init={})=>{
  const original=new URL(input), target=new URL(input);
  if(original.pathname===keyboardActionPath){
   try{
    const command=JSON.parse(typeof init.body==='string'?init.body:new TextDecoder().decode(init.body));
    if(['permission','document-click','delete-cookies','get-cookies','accessibility','window'].includes(command?.command)){
      if(typeof command.href!=='string'||new URL(command.href).origin!==original.origin)
        throw new Error('Wrong automation origin');
      if(command.command==='window'){
        const {action,href,rect}=command;
        if(action==='minimize_window')return Response.json({result:await browser.context.minimizeWindow(href)});
        if(action==='get_window_rect')return Response.json({result:await browser.context.getWindowRect(href)});
        if(action==='set_window_rect')return Response.json({result:await browser.context.setWindowRect(rect,href)});
        throw Error('Invalid window command');
      }
      if(command.command==='accessibility'){
        const result=await browser.context.accessibility(command.target,command.property,command.href);
        return Response.json({result});
      }
      if(command.command==='get-cookies'){
        const rows=network.cookies.recordsFor(command.href).map(c=>({
          name:c.name,value:c.value,domain:c.domain,
          path:c.path,secure:c.secure,httpOnly:c.httpOnly,
          expiry:Number.isFinite(c.expires)?Math.floor(c.expires/1000):undefined,
          sameSite:c.sameSite[0].toUpperCase()+c.sameSite.slice(1),
        }));
        return Response.json({result:command.name===undefined?rows:rows.find(c=>c.name===command.name)??null});
      }
      if(command.command==='delete-cookies')network.deleteCookiesFor(command.href);
      else if(command.command==='permission')browser.context.setPermission({name:command.name,state:command.state},command.href);
      else{
        if(!Number.isFinite(command.x)||!Number.isFinite(command.y))throw new Error('Invalid click coordinates');
        await browser.context.clickDocument(command.href,command.x,command.y);
        // A sandboxed auxiliary document sends Origin: null. Its input
        // request crosses origins even when the URL is on the helper host.
        // Acknowledge only after the controller dispatched the real click.
        if(new Headers(init.headers).get('origin')==='null')
          return Response.json({},{headers:{'access-control-allow-origin':'null'}});
      }
    }else if(command?.command==='files'){
      if(!Number.isSafeInteger(command.index)||command.index<0)throw new Error('Invalid file input');
      await browser.context.setInputFiles(command.index,await publicFixtureFiles(root,command.paths),true);
    }else await keyboardActions(command);
    return Response.json({});
   }
   catch(error){const message=String(error);infrastructure.push(message);return Response.json({error:message});}
  }
  if(original.pathname==='/__buninu_wpt__/unsupported'){infrastructure.push(typeof init.body==='string'?init.body:new TextDecoder().decode(init.body));return new Response('ok');}
  if(missingDomains.has(original.hostname)||original.hostname.endsWith('.invalid'))throw new TypeError('Expected nonexistent test domain');
  if(!domains.has(original.hostname)&&!['127.0.0.1','localhost','[::1]'].includes(original.hostname)) {
   infrastructure.push('Unmapped host: '+original.hostname);throw Error('Unmapped WPT host');
  }
  target.hostname='127.0.0.1';
  const headers=new Headers(init.headers);headers.set('host',original.host);
  try {
   const response=await fetch(target,{...init,headers,redirect:'manual',tls:{rejectUnauthorized:false}});
   if(['/resources/testharness.js','/resources/testdriver.js','/resources/testharnessreport.js'].includes(original.pathname)){
    const h=new Headers(response.headers);h.delete('content-length');h.delete('content-encoding');
    // Match wptrunner's automated (pause_after_test=false) reporter. A
    // document can legitimately replace body, detaching the interactive
    // results UI and preventing its rerun button from being found.
    const adapter=original.pathname.endsWith('testharnessreport.js')?reporter:
      original.pathname.endsWith('testdriver.js')?driverProbe+keyboardDriverScript:collector;
    return new Response(await response.text()+adapter,{status:response.status,headers:h});
   }
   return response;
  } catch(error){networkErrors.push({url:String(input),error:String(error)});throw error;}
 },
 // ws:/wss: to a WPT domain go to the loopback server too, with the original Host header.
 webSocket:(url,options)=>{
  const original=new URL(url),target=new URL(url);
  if(missingDomains.has(original.hostname)||original.hostname.endsWith('.invalid'))throw new TypeError('Expected nonexistent test domain');
  if(!domains.has(original.hostname)&&!['127.0.0.1','localhost','[::1]'].includes(original.hostname)){
   infrastructure.push('Unmapped host: '+original.hostname);throw Error('Unmapped WPT host');
  }
  target.hostname='127.0.0.1';
  return new WebSocket(target.href,{...options,headers:{...options.headers,Host:original.host},tls:{rejectUnauthorized:false}});
 },
 // The HTTP/2 session a WebSocket over HTTP/2 (RFC 8441) opens, to the same loopback server.
 http2Connect:(authority,options)=>{
  const original=new URL(authority),target=new URL(authority);
  if(!domains.has(original.hostname)&&!['127.0.0.1','localhost','[::1]'].includes(original.hostname)){
   infrastructure.push('Unmapped host: '+original.hostname);throw Error('Unmapped WPT host');
  }
  target.hostname='127.0.0.1';
  return http2.connect(target.origin,{...options,servername:original.hostname,rejectUnauthorized:false});
 }});
 // Provide the WebXR Test API with no devices until a test connects one.
 // Like wptrunner's fake device and fake UI flags, accept virtual camera
 // and microphone prompts. Explicit permission decisions still take priority.
 browser=await createBrowser({network,virtualXR:true,virtualMedia:'auto-accept',spareRenderer:false,rendererTimeout:Number(timeout)});
 await browser.context.navigate(url);
 while(performance.now()-started<Number(timeout)){
  const state=await browser.context.evaluate('globalThis.__buninuWpt ? JSON.stringify(globalThis.__buninuWpt) : null');
  if(state)Object.assign(result,JSON.parse(state));
  const unsupported=await browser.context.evaluate('JSON.stringify(globalThis.__buninuWptUnsupported||[])');
  if(unsupported)infrastructure.push(...JSON.parse(unsupported));
  if(result.done)break;
  await Bun.sleep(50);
 }
 if(!result.done)result.runnerError='Case deadline exceeded';
} catch(error){result.runnerError=String(error);}
finally {browser?.close();}
result.runtime={platform:process.platform,arch:process.arch,bun:Bun.version,revision:Bun.revision};result.infrastructure=[...new Set(infrastructure)];result.networkErrors=networkErrors;result.ms=Math.round(performance.now()-started);
result.classification=infrastructure.length?'unsupported-infrastructure':result.runnerError?'incomplete':result.status?.status!==0?'harness-error':result.results.every(t=>t.status===0)?'pass':'fail';
await Bun.write(output,JSON.stringify(result));
process.exit(0);

import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function withPage(check) {
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://callback.test/',source:'<iframe srcdoc="<p>resolver</p>"></iframe><iframe srcdoc="<p>method</p>"></iframe>'});
    await host.call('whenLoaded');
    await check(host);
  } finally {await host.close();}
}

test('XPath reports revoked object and callable Proxy errors in their creation realm',async()=>{
  await withPage(async host=>{
    expect(await host.call('evaluate',`(()=>{
      const child=document.querySelector('iframe').contentWindow,events=[],outer=[];
      child.addEventListener('error',event=>{events.push(event.error);event.preventDefault();});
      addEventListener('error',event=>{outer.push(event.error);event.preventDefault();});
      const expected=child.TypeError;
      const proxies=[child.Proxy.revocable(new child.Object,{}),child.Proxy.revocable(new child.Function,{})];
      child.TypeError=function WrongError(){};
      const thrown=[];
      for(const {proxy,revoke} of proxies){revoke();try{document.evaluate('/p:x',document.documentElement,proxy);}catch(error){thrown.push(error instanceof DOMException&&error.name==='NamespaceError');}}
      return [events.length,events.every(error=>error.constructor===expected),outer.length,...thrown];
    })()`)).toEqual([2,true,0,true,true]);
  });
},30000);

test('XPath tracks Function constructor callbacks and preserves getter, method and conversion throws',async()=>{
  await withPage(async host=>{
    expect(await host.call('evaluate',`(()=>{
      const frames=document.querySelectorAll('iframe'),child=frames[0].contentWindow,other=frames[1].contentWindow;
      const sentinel={marker:1},events=[],outer=[];child.sentinel=sentinel;
      child.addEventListener('error',event=>{events.push(event.error);event.preventDefault();});
      addEventListener('error',event=>{outer.push(event.error);event.preventDefault();});
      const callable=new child.Function('throw sentinel');
      Object.defineProperty(callable,'lookupNamespaceURI',{get(){throw Error('must not look up callable property');}});
      const getter=new child.Proxy({}, {get(){throw sentinel;},getPrototypeOf(){throw Error('must not inspect prototype');}});
      const method=new child.Proxy({lookupNamespaceURI(){throw sentinel;}},{});
      const convert=new child.Proxy({lookupNamespaceURI(){return {toString(){throw sentinel;}};}},{});
      const revoked=other.Proxy.revocable(new other.Function,{});revoked.revoke();
      const methodProxy=new child.Proxy({lookupNamespaceURI:revoked.proxy},{});
      const result=[];
      for(const callback of [callable,getter,method,convert,methodProxy])try{document.evaluate('/p:x',document.documentElement,callback);}catch(error){result.push(error instanceof DOMException&&error.name==='NamespaceError');}
      return [events.length,events.slice(0,4).every(error=>error===sentinel),events[4]?.constructor===child.TypeError,outer.length,result.every(Boolean)];
    })()`)).toEqual([5,true,true,0,true]);
  });
},30000);

test('creation tracking preserves Object identity and does not expose a host Function constructor',async()=>{
  await withPage(async host=>{
    expect(await host.call('evaluate',`(()=>{
      const child=document.querySelector('iframe').contentWindow,value=new child.Object;
      const record=child.Proxy.revocable(value,{});
      return [Object.prototype.constructor===Object,child.Object.prototype.constructor===child.Object,
        Object(value)===value,child.Object(value)===value,
        child.Proxy.constructor.constructor('return typeof Bun')(),
        child.Proxy.revocable.constructor.constructor('return typeof Bun')(),
        record.revoke.constructor.constructor('return typeof Bun')(),
        (new child.Function('return 1')).constructor.constructor('return typeof Bun')()];
    })()`)).toEqual([true,true,true,true,'undefined','undefined','undefined','undefined']);
  });
},30000);

test('runtime-created Proxy revokers retain their native function shape',async()=>{
  await withPage(async host=>{
    expect(await host.call('evaluate',`(()=>{
      const child=document.querySelector('iframe').contentWindow;
      const {revoke}=child.Proxy.revocable({},{});
      const before=Function.prototype.toString.call(revoke);
      revoke();revoke();
      return [revoke.name,revoke.length,Object.hasOwn(revoke,'prototype'),before,
        child.Function.prototype.toString.call(revoke)];
    })()`)).toEqual(['',0,false,'function () { [native code] }','function () { [native code] }']);
  });
},30000);

// The shared SES Object constructor cannot distinguish aliases originating in
// another page. Replacing it alone would break Object.prototype.constructor.
// The official page still exercises these three unresolved ordinary-object
// cases: missing operation, non-callable operation, and revoked method Proxy.
// Do not assert a wrong realm or syntax-match them merely to turn a page green.

import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function check(source,callback){
  const host=new RendererHost({timeout:15000});
  try{
    await host.call('loadDocument',{url:'https://a.example.co.uk/start',source:'<!doctype html>'+source});
    await host.call('whenLoaded');
    await callback(code=>host.call('evaluate',code));
  }finally{host.close();}
}

test('Origin compares canonical tuples, schemeful sites and opaque origin identity',async()=>{
  await check('<body>',async evaluate=>{
    expect(await evaluate(`(()=>{
      const a=Origin.from(window),b=Origin.from('https://b.example.co.uk:8000');
      const o=new Origin(),d=Origin.from('data:,1');
      const url=new URL('HTTPS://A.example.co.uk:443/path');
      Object.defineProperty(url,'origin',{value:'https://other.example'});
      return [a.opaque,a.isSameOrigin(Origin.from(url)),a.isSameSite(b),a.isSameOrigin(b),
        b.isSameSite(Origin.from('http://b.example.co.uk')),b.isSameSite(Origin.from('https://b.other.co.uk')),
        o.opaque,o.isSameOrigin(Origin.from(o)),o.isSameOrigin(new Origin()),
        d.isSameOrigin(Origin.from('data:,1')),d.isSameSite(d)];
    })()`)).toEqual([false,true,true,false,false,false,true,true,false,false,true]);
    expect(await evaluate(`[location,new MessageEvent('message',{origin:location.origin}),
      new Proxy(window,{}),new Proxy(new Origin(),{}),{origin:location.origin},'relative',
      {get href(){throw 1}}].every(value=>{
        try{Origin.from(value);return false}catch(e){return e instanceof TypeError}
      })`)).toBe(true);
  });
},25000);

test('trusted message origins retain identity across repeated posts but not opaque document replacement',async()=>{
  await check('<body>',async evaluate=>{
    expect(await evaluate(`new Promise(resolve=>{
      const f=document.createElement('iframe'),origins=[];
      f.setAttribute('sandbox','allow-scripts');
      addEventListener('message',event=>{
        if(event.source!==f.contentWindow)return;
        Object.defineProperty(event,'origin',{value:'https://other.example'});
        const value=Origin.from(event);
        origins.push(value);
        if(origins.length===2)f.srcdoc='<script>parent.postMessage("next","*")<\\/script>';
        if(origins.length===3)resolve([value.opaque,origins[0].isSameOrigin(origins[1]),origins[0].isSameOrigin(value)]);
      });
      f.srcdoc='<script>parent.postMessage(1,"*");parent.postMessage(2,"*")<\\/script>';
      document.body.append(f);
    })`)).toEqual([true,true,false]);
  });
},25000);

test('MathML anchors reflect the URL and do not expose hyperlink setters on other MathML elements',async()=>{
  await check('<base href="https://b.example.co.uk/docs/"><body><math><a>link</a><mi>text</mi></math>',
    async evaluate=>{
      expect(await evaluate(`(()=>{
        const a=document.querySelector('a'),other=document.querySelector('mi');
        a.href='link';a.search='q=hi';a.target='frame';a.hreflang='en';
        return [a instanceof MathMLAnchorElement,a instanceof MathMLElement,
          a.getAttribute('href'),a.origin,a.getAttribute('target'),a.getAttribute('hreflang'),
          Origin.from(a).isSameSite(Origin.from(window)), 'href' in other];
      })()`)).toEqual([true,true,'https://b.example.co.uk/docs/link?q=hi','https://b.example.co.uk','frame','en',true,false]);
    });
},25000);

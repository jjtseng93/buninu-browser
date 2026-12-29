import {expect,test} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {parseRefresh,declarativeRefresh} from '../lib/renderer/declarative-refresh.js';
import {RendererHost} from '../lib/renderer/host.js';
import {NetworkService} from '../lib/network/network-service.js';

const source='https://refresh.test/doc/page';

test('refresh accepts HTML numeric and URL separators, quoted targets and rejects script navigation',()=>{
  expect(parseRefresh('  10.233; URL = "next#part" tail',source)).toEqual({seconds:10,url:'https://refresh.test/doc/next#part'});
  expect(parseRefresh('.5, ../next',source)).toEqual({seconds:0,url:'https://refresh.test/next'});
  expect(parseRefresh('0;',source)).toEqual({seconds:0,url:source});
  expect(parseRefresh('2 url=other',source,'https://refresh.test/new/')).toEqual({seconds:2,url:'https://refresh.test/new/other'});
  for(const invalid of ['','-1','x','5x','0;JavaScript:alert(1)','0;url=http://['])
    expect(parseRefresh(invalid,source)).toBeNull();
});

test('each document schedules at most one successful refresh, after load, even if the meta element is removed',()=>{
  const {window,document}=parseHTMLDocument('<!doctype html><meta http-equiv="refresh" content="invalid"><body>',source);
  const callbacks=new Map(),urls=[];
  const refresh=declarativeRefresh(document,null,{
    navigate:url=>urls.push(url),metaAllowed:()=>true,
    schedule:(callback,delay)=>{callbacks.set(delay,callback);return delay;},
    cancel:delay=>callbacks.delete(delay),
  });
  try {
    const meta=document.createElement('meta');
    meta.httpEquiv='Refresh';
    meta.content='1; url=first';
    document.body.appendChild(meta);
    meta.remove();
    document.body.innerHTML='<meta http-equiv="refresh" content="0; url=second">';
    expect(callbacks.size).toBe(0);
    refresh.loaded();
    expect([...callbacks.keys()]).toEqual([1000]);
    callbacks.get(1000)();
    expect(urls).toEqual(['https://refresh.test/doc/first']);
  } finally {refresh.dispose();window.close();}
});

test('an iframe HTTP refresh follows its original load and uses the child as referrer',async()=>{
  const requests=[];
  const network=new NetworkService({fetch:async(url,init)=>{
    const path=new URL(url).pathname;
    requests.push([path,new Headers(init.headers).get('referer')]);
    const first=path==='/first';
    return new Response(first?'<meta http-equiv="refresh" content="0; url=/ignored">':'Done',{
      headers:{'content-type':'text/html',...(first?{Refresh:'0; URL=/next'}:{})},
    });
  }});
  const host=new RendererHost({network,timeout:30000});
  try {
    await host.call('loadDocument',{url:source,source:`<!doctype html><body>
      <script>let events=[]; window.done=new Promise(resolve=>{
        const child=document.createElement('iframe');
        child.onload=()=>{
          events.push(child.contentWindow.location.pathname);
          if(events.length===2) resolve(events);
        };
        child.src='/first'; document.body.append(child);
      });</script>`});
    expect(await host.call('evaluate','window.done')).toEqual(['/first','/next']);
    expect(requests).toEqual([['/first',source],['/next','https://refresh.test/first']]);
  } finally {await host.close();}
},30000);

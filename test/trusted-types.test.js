import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
const requireScript="require-trusted-types-for 'script'";
async function check(policy,script,{head='',report=false}={}){
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://policies.test/',source:'<!doctype html><head>'+head+'</head><body><div></div>',
      [report?'reportPolicies':'contentPolicies']:policy});
    await host.call('whenLoaded');
    return await host.call('evaluate',`(async()=>{
      const reports=[];
      addEventListener('securitypolicyviolation',event=>reports.push([event.disposition,event.effectiveDirective,event.blockedURI,event.sample,event.isTrusted]));
      const attempt=fn=>{try{return fn()}catch(e){return e instanceof TypeError?'TypeError':e.name}};
      const div=document.querySelector('div'),script=document.createElement('script');
      ${script}
    })()`);
  }finally{await host.close()}
}

test('policy factories enforce allowed names and duplicate rules and report actual policy violations',async()=>{
  expect(await check([], `
    const ok=trustedTypes.createPolicy('ok',{createHTML:s=>s});
    const errors=[attempt(()=>trustedTypes.createPolicy('ok')),attempt(()=>trustedTypes.createPolicy('NO'))];
    div.innerHTML=ok.createHTML('<b>ok</b>');
    await new Promise(resolve=>setTimeout(resolve,20));
    return [errors,div.innerHTML,reports];`,{head:'<meta http-equiv="Content-Security-Policy" content="trusted-types ok">'}))
  .toEqual([['TypeError','TypeError'],'<b>ok</b>',[
    ['enforce','trusted-types','trusted-types-policy','ok',true],
    ['enforce','trusted-types','trusted-types-policy','NO',true],
  ]]);
},30000);

test('HTML and script sinks use internal brands, default callbacks and namespaces',async()=>{
  expect(await check([requireScript],`
    const factory=trustedTypes, trusted=factory.createPolicy('p',{createHTML:s=>s,createScript:s=>s});
    const html=trusted.createHTML('<b>ok</b>');
    html.toString=()=>'<em>no</em>';div.innerHTML=html;
    const first=[div.innerHTML,attempt(()=>div.innerHTML='blocked'),div.innerHTML,
      attempt(()=>script.src=html),attempt(()=>script.setAttribute('onclick','no')),
      attempt(()=>new DOMParser().parseFromString('text','text/html'))];
    const calls=[],convert=(s,kind,sink)=>{calls.push([s,kind,sink]);return 'safe'};
    trustedTypes.createPolicy('default',{createHTML:convert,createScript:convert,createScriptURL:convert});
    div.insertAdjacentHTML('beforeend','tail');
    script.textContent=trusted.createScript('allowed');
    const src=document.createAttribute('src');src.value='url';script.setAttributeNode(src);
    src.value='updated';
    const svg=document.createElementNS('http://www.w3.org/2000/svg','script');
    svg.setAttributeNS('http://www.w3.org/1999/xlink','xlink:href','external');
    return [first,div.innerHTML,script.textContent,src.value,svg.getAttribute('xlink:href'),calls];`))
  .toEqual([['<b>ok</b>','TypeError','<b>ok</b>','TypeError','TypeError','TypeError'],
    '<b>ok</b>safe','allowed','safe','safe',[
      ['tail','TrustedHTML','Element insertAdjacentHTML'],
      ['url','TrustedScriptURL','HTMLScriptElement src'],
      ['updated','TrustedScriptURL','HTMLScriptElement src'],
      ['external','TrustedScriptURL','SVGScriptElement href'],
    ]]);
},30000);

test('TrustedHTMLParserOptions snapshot the sanitizer and gate independent markup and script options',async()=>{
  expect(await check([requireScript],`
    const policy=trustedTypes.createPolicy('approved',{createHTML:s=>s,createParserOptions:o=>o});
    const s=new Sanitizer({removeElements:['span']});
    const options=policy.createParserOptions({sanitizer:s});
    s.allowElement('span');
    const html=policy.createHTML('<p>one</p><span>two</span>');
    const unvetted=attempt(()=>div.setHTMLUnsafe(html,{sanitizer:s}));
    div.setHTMLUnsafe('<p>one</p><span>two</span>',options);
    const initial=div.innerHTML;
    const calls=[];
    trustedTypes.createPolicy('default',{
      createHTML(){throw Error('unexpected string conversion')},
      createParserOptions(o,type,sink){
        calls.push([type,sink,o.runScripts]);
        return {sanitizer:{removeElements:['p']}};
      }
    });
    div.innerHTML=html;
    const getters=Object.getOwnPropertyDescriptor(window,'trustedTypes');
    return [unvetted,initial,div.innerHTML,options instanceof TrustedHTMLParserOptions,
      'sanitizer' in options,'runScripts' in options,calls,attempt(()=>getters.get.call({}))];`))
  .toEqual(['TypeError','<p>one</p>','<span>two</span>',true,false,false,
    [['TrustedHTMLParserOptions','Element innerHTML',false]],'TypeError']);
},30000);

test('contextual fragment scripts use their approved original text and run once after insertion',async()=>{
  expect(await check([requireScript],`
    const policy=trustedTypes.createPolicy('approved',{createParserOptions:o=>o});
    const options=policy.createParserOptions({runScripts:true});
    globalThis.seen=[];
    const detached=document.createElement('section');
    detached.setHTMLUnsafe('<script>seen.push("first")</script><script>seen.push("second")</script>',options);
    const first=detached.firstChild,second=detached.lastChild;
    second.firstChild.data='seen.push("modified")';
    div.append(detached);
    div.append(first);
    const range=document.createRange();
    range.selectNodeContents(div);
    trustedTypes.createPolicy('default',{createParserOptions:o=>o});
    const frag=range.createContextualFragment('<script>seen.push("range")</script>');
    const async=frag.firstChild.async;
    range.insertNode(frag);
    return [seen,async];`)).toEqual([['first','range'],true]);
},30000);

test('report-only directs strings through the default policy but permits reported failures',async()=>{
  expect(await check([requireScript],`
    trustedTypes.createPolicy('default',{createHTML:s=>s==='allowed'?'transformed':null});
    div.innerHTML='allowed';const first=div.innerHTML;
    div.innerHTML='plain';
    await new Promise(resolve=>setTimeout(resolve,20));
    return [first,div.innerHTML,reports];`,{report:true})).toEqual(['transformed','plain',
      [['report','require-trusted-types-for','trusted-types-sink','Element innerHTML|plain',true]]]);
  expect(await check([],`
    trustedTypes.createPolicy('default',{createHTML:()=>{throw Error()}});
    div.innerHTML='unchanged';
    return div.innerHTML;`)).toBe('unchanged');
},30000);

test('script preparation uses child text, preserves trust across text splits and checks untrusted clones',async()=>{
  expect(await check([requireScript],`
    const p=trustedTypes.createPolicy('p',{createScript:s=>s});
    globalThis.hits=[];
    script.text=p.createScript('hits.push(1)');
    script.firstChild.splitText(5);
    const copy=script.cloneNode(true);
    document.body.append(script,copy);
    const plain=document.createElement('script');
    plain.append('hits.push(2)');
    document.body.append(plain);
    const calls=[];
    trustedTypes.createPolicy('default',{createScript:(s,kind,sink)=>{
      calls.push([s,sink]);
      return 'hits.push(3)';
    }});
    const svg=document.createElementNS('http://www.w3.org/2000/svg','script');
    svg.append('hits.push(4)');
    document.body.append(svg);
    const original=document.querySelector('script[type="text/plain"]');
    original.remove();
    original.removeAttribute('type');
    original.firstChild.data='hits.push(5)';
    document.body.append(original);
    await new Promise(resolve=>setTimeout(resolve,25));
    return [hits,calls,svg.textContent,reports.map(r=>r[3])];`,{head:'<script type="text/plain">old</script>'}))
  .toEqual([[1,3,3],[['hits.push(4)','SVGScriptElement text'],['hits.push(5)','HTMLScriptElement text']],
    'hits.push(4)',['HTMLScriptElement text|hits.push(1)','HTMLScriptElement text|hits.push(2)']]);
},30000);

test('a preparation callback may remove or change a script without executing it twice',async()=>{
  expect(await check([requireScript],`
    globalThis.hits=[];
    const detached=document.createElement('script');
    trustedTypes.createPolicy('default',{createScript:text=>{
      if(text==='detach')detached.remove();
      else script.type='application/javascript';
      return 'hits.push(1)';
    }});
    detached.append('detach');
    script.type='ignored';
    script.append('classic');
    document.body.append(detached,script);
    script.remove();
    document.body.append(script,script.cloneNode(true));
    return hits;`)).toEqual([1]);
},30000);

test('eval and Function require unchanged code, while string timers run policy output before CSP',async()=>{
  expect(await check([requireScript,"script-src 'trusted-types-eval'"],`
    const p=trustedTypes.createPolicy('p',{createScript:s=>s});
    const two=p.createScript('1+1'),body=p.createScript('return a');
    two.toString=body.toString=()=>{throw new Error('overridden')};
    const calls=[];
    trustedTypes.createPolicy('default',{createScript:(code,kind,sink)=>{
      calls.push(sink);return sink==='Window setTimeout'?'globalThis.accepted=1':code+' ';
    }});
    const input={},values=[eval(input)===input,eval(two),(0,eval)(two),
      new Function(p.createScript('a'),body)(3),
      attempt(()=>eval('4')),attempt(()=>new Function('a',body)),
      attempt(()=>new Function(p.createScript('a'),'return a'))];
    setTimeout('unused',0);
    await new Promise(resolve=>setTimeout(resolve,25));
    return [values,calls,globalThis.accepted];`))
    .toEqual([[true,2,2,3,'EvalError','EvalError','EvalError'],['eval','Function','Function','Window setTimeout'],1]);
  expect(await check(["default-src 'self' 'report-sample'"],`
    const blocked=[attempt(()=>eval('1')),setInterval('2',10)];
    await new Promise(resolve=>setTimeout(resolve,25));
    return [blocked,reports];`))
    .toEqual([['EvalError',0],[['enforce','script-src','eval','1',true],['enforce','script-src','eval','2',true]]]);
},30000);

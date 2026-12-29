import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function checkPage(source,contentPolicies=[],reportPolicies=[]) {
  const requests=[];
  const host=new RendererHost({timeout:30000,fetch:async url=>{
    const path=new URL(url).pathname;
    requests.push(path);
    const code='ran.push('+JSON.stringify(path)+');';
    return new Response(path==='/bundle.js'?code.padEnd(65536):code,{headers:{'content-type':'text/javascript'}});
  }});
  try {
    await host.call('loadDocument',{url:'https://script.test/',source:'<!doctype html>'+source,contentPolicies,reportPolicies,hideNonces:true});
    await host.call('whenLoaded');
    const result=await host.call('evaluate',`(async()=>{
      await new Promise(resolve=>setTimeout(resolve,30));
      return {ran,violations:violations.sort((a,b)=>a[0].localeCompare(b[0]))};
    })()`);
    return {...result,requests:requests.sort()};
  } finally {await host.close();}
}

const listener=`<script nonce="ok">
  window.ran=[];
  window.violations=[];
  addEventListener('securitypolicyviolation',e=>{
    violations.push([e.target.id,e.effectiveDirective,e.blockedURI,e.disposition,e.isTrusted,e.bubbles,e.sample]);
  });
</script>`;

test('CSP accepts precompiled classic scripts transferred without original source',async()=>{
  const result=await checkPage(listener+'<script nonce="ok" src="/bundle.js"></script>',["script-src 'nonce-ok'"]);
  expect(result.ran).toEqual(['/bundle.js']);
  expect(result.violations).toEqual([]);
},30000);

test('strict-dynamic blocks parser scripts before fetching, allowing nonced and dynamically loaded scripts',async()=>{
  const result=await checkPage(listener+`
    <script id="a">ran.push('inline');</script>
    <script id="b" src="/rejected.js"></script>
    <script id="c" type="module">ran.push('module');</script>
    <script nonce="ok" src="/accepted.js"></script>
    <script nonce="ok">
      const child=document.createElement('script');
      child.src='/child.js';
      document.head.append(child);
      const inline=document.createElement('script');
      inline.id='d';
      inline.text="ran.push('child');";
      document.head.append(inline);
    </script>`,["script-src 'nonce-ok' 'strict-dynamic' 'self' 'unsafe-inline' 'report-sample'"]);
  expect(result.requests).toEqual(['/accepted.js','/child.js']);
  expect(result.ran).toEqual(['/accepted.js','/child.js']);
  expect(result.violations).toEqual([
    ['a','script-src-elem','inline','enforce',true,true,"ran.push('inline');"],
    ['b','script-src-elem','https://script.test/rejected.js','enforce',true,true,''],
    ['c','script-src-elem','inline','enforce',true,true,"ran.push('module');"],
    ['d','script-src-elem','inline','enforce',true,true,"ran.push('child');"],
  ]);
},30000);

test('CSP hashes match source text, require unsafe-hashes for handlers and honor report-only policies',async()=>{
  const code="ran.push('✓');";
  const digest=new Bun.CryptoHasher('sha256').update(code).digest('base64url');
  const result=await checkPage(listener+`
    <script>${code}</script>
    <script id="a">${code} </script>
    <button id="b" nonce="ok" onclick="${code}"></button>
    <button id="c" nonce="ok" onclick="ran.push('wrong')"></button>
    <script nonce="ok">
      for(const button of document.querySelectorAll('button'))button.click();
    </script>`,["script-src 'nonce-ok' 'sha256-"+digest+"' 'unsafe-hashes'"],["script-src-attr 'sha256-"+digest+"'"]);
  expect(result.ran).toEqual(['✓','✓']);
  expect(result.violations).toContainEqual(['a','script-src-elem','inline','enforce',true,true,'']);
  expect(result.violations).toContainEqual(['b','script-src-attr','inline','report',true,true,'']);
  expect(result.violations).toContainEqual(['c','script-src-attr','inline','enforce',true,true,'']);
  expect(result.violations).toContainEqual(['c','script-src-attr','inline','report',true,true,'']);
  expect(result.violations).toHaveLength(4);
},30000);

test('a parsed meta policy only governs scripts after it and applies to document.write',async()=>{
  const result=await checkPage(listener+`
    <script>ran.push('before');</script>
    <script src="/early.js"></script>
    <meta http-equiv="Content-Security-Policy" content="script-src 'strict-dynamic' 'nonce-ok'">
    <script nonce="ok">document.write('<script id="w" src="/written.js"><\\/script>');</script>
    <script id="x">ran.push('after');</script>`);
  expect(result.requests).toEqual(['/early.js']);
  expect(result.ran).toEqual(['before','/early.js']);
  expect(result.violations).toEqual([
    ['w','script-src-elem','https://script.test/written.js','enforce',true,true,''],
    ['x','script-src-elem','inline','enforce',true,true,''],
  ]);
},30000);

test('markup swallowed by script attributes cannot authorize a script nonce',async()=>{
  const result=await checkPage(listener+`
    <script id="a" data-x="<LinK" nonce="ok">ran.push(1);</script>
    <script id="b" data-x="x<sCript" nonce="ok">ran.push(2);</script>
    <script id="c" data-x="x<sTyLe" nonce="ok">ran.push(3);</script>
    <script nonce="ok">ran.push(4);</script>`,["script-src 'nonce-ok'"]);
  expect(result.ran).toEqual([4]);
  expect(result.violations.map(row=>row[0])).toEqual(['a','b','c']);
},30000);

test('scripted links and Location apply CSP to the javascript URL after the current task',async()=>{
  const code="ran.push('link');";
  const digest=new Bun.CryptoHasher('sha256').update('javascript:'+code).digest('base64');
  const result=await checkPage(listener+`
    <a id="go" href="javascript:${code}"></a>
    <a id="cancel" href="javascript:ran.push('cancel')"></a>
    <script nonce="ok">
      const canceled=document.getElementById('cancel');
      canceled.onclick=e=>e.preventDefault();
      canceled.click();
      document.getElementById('go').click();
      location.href="javascript:ran.push('location');";
      ran.push('sync');
    </script>`,["script-src 'nonce-ok' 'unsafe-hashes' 'sha256-"+digest+"'"]);
  expect(result.requests).toEqual([]);
  expect(result.ran).toEqual(['sync','link']);
  expect(result.violations).toHaveLength(1);
  expect(result.violations[0].slice(1,6)).toEqual(['script-src-elem','inline','enforce',true,true]);
},30000);

test('both HTML parsers reject duplicate script attributes and report the source line of each inline violation',async()=>{
  const host=new RendererHost({timeout:30000,fetch:async ()=>{throw new Error('Unexpected external script request')}});
  try {
    for (const prefix of ['<body>', '<body><table></table>']) {
      const source=prefix+'\r\n'+`<script nonce="ok">
          window.failures=[];
          window.started=0;
          addEventListener('securitypolicyviolation',e=>failures.push([e.target.id,e.blockedURI,e.lineNumber]));
        </script>
        <script id="one" class="first" CLASS="second" nonce=" ok ">started++;</script>
        <script id="two" src="/two.js" x x nonce="ok"></script>
        <script id="three" nonce="wrong">started++;</script>
        <script nonce=" ok ">started++;</script>`;
      await host.call('loadDocument',{url:'https://script.test/',source,contentPolicies:["script-src 'nonce-ok'"]});
      await host.call('whenLoaded');
      const result=await host.call('evaluate',`(async()=>{
        await new Promise(resolve=>setTimeout(resolve,30));
        return [started,failures];
      })()`);
      expect(result).toEqual([1,[['one','inline',7],['two','https://script.test/two.js',0],['three','inline',9]]]);
    }
  } finally {await host.close();}
},30000);

test('CSP reports handlers on assignment and attributes script-triggered violations to their source',async()=>{
  const result=await checkPage(`<script nonce="ok">
    window.ran=[];
    window.violations=[];
    document.addEventListener('securitypolicyviolation',e=>ran.push([e.target===document?'document':e.target.id,e.sourceFile,e.lineNumber,e.columnNumber,e.effectiveDirective]));
  </script>
  <button id="parsed" onclick="void(0)"></button>
  <script nonce="ok">
    const d=document.createElement('div');
    d.id='assigned';
    d.setAttribute('onchange','void(0)');
    document.body.appendChild(d);
    const i=new Image();
    i.src='/blocked.png';
    try {
      eval('void(0)');
    } catch {}
  </script>`,["script-src 'nonce-ok'; img-src 'none'"]);
  expect(result.requests).toEqual([]);
  expect(result.ran.sort()).toEqual([
    ['assigned','https://script.test/',10,7,'script-src-attr'],
    ['document','https://script.test/',13,5,'img-src'],
    ['document','https://script.test/',15,7,'script-src'],
    ['parsed','https://script.test/',0,0,'script-src-attr'],
  ]);
},30000);

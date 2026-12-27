import {strict as assert} from 'node:assert';
import '../../vendor/ses/dist/ses.mjs';
import {createPageRenderer} from '../../lib/renderer/page-renderer.js';
import {StyleEngine} from '../../lib/style/computed-style.js';

const original=StyleEngine.prototype.compute;
let rendererEngine=null,passes=[];
StyleEngine.prototype.compute=function(...args){
  rendererEngine??=this;
  const result=original.apply(this,args);
  if(this===rendererEngine&&args[5]?.size)passes.push({restyled:this.restyled,full:!this.incremental,
    stable:args[6]?.stableComposition===true,
    requested:args[6]?.reuseUnchangedShadowScopes===true,hosts:args[6]?.scopedMutationHosts?.size??0,
    hostIds:Array.from(args[6]?.scopedMutationHosts??[],host=>host.id)});
  return result;
};
const errors=[];
const renderer=await createPageRenderer({verifyStyle:true,reportError:error=>errors.push(String(error))});
lockdown({errorTaming:'safe',overrideTaming:'severe',consoleTaming:'unsafe',localeTaming:'unsafe',stackFiltering:'concise',reporting:'none'});
const run=source=>renderer.evaluate(source);
const source=`<!doctype html><style>body{margin:0}section{color:black}article{display:block}</style>
  <section id="outer"><article id="a"><span id="light">Light</span></article><article id="b"></article></section>
  <aside>${'<div>Unrelated</div>'.repeat(120)}</aside>`;
async function load(){
  await renderer.loadDocument({url:'https://scope-mutation.test/',contentType:'text/html',source});
  await renderer.whenLoaded();
  assert.deepEqual(errors,[],'each navigation creates a fresh page realm');
  await run(`globalThis.outer=document.getElementById('outer');globalThis.a=document.getElementById('a');
    globalThis.b=document.getElementById('b');globalThis.light=document.getElementById('light');`);
}
async function setup(){
  await load();
  await run(`globalThis.ra=a.attachShadow({mode:'closed',slotAssignment:'manual'});
    globalThis.rb=b.attachShadow({mode:'closed',slotAssignment:'manual'});
    ra.innerHTML='<style>:host{color:black}:host([title=blue]){color:blue}.item{color:inherit}.fallback{display:block;height:17px;color:red}::slotted(.green){color:green}</style><div class="item"><slot><span class="fallback">Fallback A</span></slot></div>';
    rb.innerHTML='<style>:host{color:purple}.fallback{display:block;height:19px}</style><slot><span class="fallback">Fallback B</span></slot>';
    globalThis.sa=ra.querySelector('slot');globalThis.sb=rb.querySelector('slot');sa.assign(light);
    getComputedStyle(a).color`);
  await renderer.screenshot();assert.deepEqual(errors,[]);
}
async function scoped(script,label,minHosts=1){
  passes=[];
  const result=await run(script);
  await renderer.screenshot();
  assert.ok(passes.some(pass=>pass.requested&&pass.hosts>=minHosts&&pass.restyled<60),`${label}: retain unrelated styles ${JSON.stringify(passes)}`);
  assert.deepEqual(errors,[],`${label}: styles match full traversal`);
  return result;
}
async function stable(script,label){
  passes=[];
  const result=await (typeof script==='function'?script():run(script));
  await renderer.screenshot();
  assert.ok(passes.some(pass=>pass.stable&&pass.restyled>0)&&passes.every(pass=>!pass.full&&pass.restyled<60),
    `${label}: update the affected scope without rebuilding composition ${JSON.stringify(passes)}`);
  assert.deepEqual(errors,[],`${label}: styles match full traversal`);
  return result;
}
async function unknown(script,label){
  passes=[];
  const result=await run(script);
  await renderer.screenshot();
  assert.ok(passes.some(pass=>pass.full&&!pass.requested&&pass.restyled>=120),`${label}: independent unknown marker ${JSON.stringify(passes)}`);
  assert.deepEqual(errors,[],`${label}: styles match full traversal`);
  return result;
}
try{
  renderer.resize(320,200,1);renderer.setScripting('ses');await setup();
  assert.equal(await scoped(`a.title='blue';getComputedStyle(ra.querySelector('.item')).color`,'standard reflected host attribute'),'rgb(0, 0, 255)');
  assert.equal(await scoped(`a.setAttribute('title','black');getComputedStyle(a).color`,'host attribute removal of selector match'),'rgb(0, 0, 0)');
  assert.equal(await scoped(`light.classList.add('green');getComputedStyle(light).color`,'assigned light DOM selector'),'rgb(0, 128, 0)');
  assert.equal(await stable(`ra.querySelector('.item').style.backgroundColor='blue';getComputedStyle(ra.querySelector('.item')).backgroundColor`,
    'internal inline declaration'),'rgb(0, 0, 255)');
  assert.equal(await scoped(`ra.querySelector('.fallback').textContent='Changed fallback';getComputedStyle(a).color`,'hidden fallback text mutation'),'rgb(0, 0, 0)');
  await scoped(`globalThis.label=document.createElement('strong');label.textContent='One';ra.querySelector('.item').appendChild(label);getComputedStyle(label).color`,
    'internal inserted subtree');
  await stable(`label.firstChild.data='Two';getComputedStyle(label).color`,'internal character data');
  await scoped(`label.firstChild.appendData(' more');label.firstChild.splitText(3);getComputedStyle(label).color`,'character data and sibling insertion');
  await scoped(`label.remove();getComputedStyle(a).color`,'internal removed subtree');

  // Both MutationRecords remain visible when a light node moves across roots.
  assert.deepEqual(await scoped(`b.appendChild(light);[a.contains(light),b.contains(light),getComputedStyle(a).color]`,
    'old and new host on a cross-scope move',2),[false,true,'rgb(0, 0, 0)']);
  await scoped(`a.appendChild(light);getComputedStyle(a).color`,'moving light node back also invalidates both hosts',2);
  await run(`sa.assign(light);getComputedStyle(light).color`);await renderer.screenshot();

  // Document selectors can observe host/light mutations outside either scope.
  await run(`document.querySelector('style').textContent+='section:has(article[title=hot]){background:red}article[title=hot]+article{background:blue}';
    getComputedStyle(outer).backgroundColor`);await renderer.screenshot();
  assert.deepEqual(await scoped(`a.title='hot';[getComputedStyle(outer).backgroundColor,getComputedStyle(b).backgroundColor]`,
    'host attributes still run document has and sibling invalidation'),['rgb(255, 0, 0)','rgb(0, 0, 255)']);

  // Structural changes cover the outermost host. Inline style alone can
  // reuse that composition and update just the affected nested scope.
  await scoped(`globalThis.nested=document.createElement('article');ra.querySelector('.item').appendChild(nested);
    globalThis.nr=nested.attachShadow({mode:'closed'});nr.innerHTML='<style>span{color:orange}</style><span>Nested</span>';
    getComputedStyle(nr.querySelector('span')).color`,'new nested shadow root');
  assert.equal(await stable(`nr.querySelector('span').style.color='purple';getComputedStyle(nr.querySelector('span')).color`,
    'nested inline style preserves composition'),'rgb(128, 0, 128)');
  await scoped(`globalThis.lightHost=document.createElement('article');a.appendChild(lightHost);
    globalThis.lr=lightHost.attachShadow({mode:'closed'});lr.innerHTML='<span>Unslotted nested host</span>';
    getComputedStyle(a).color`,'light-DOM nested root retains outermost boundary');
  await scoped(`lr.querySelector('span').textContent='Changed';getComputedStyle(a).color`,'inactive light-DOM nested root mutation');

  await unknown(`a.normalize();a.title='blue';getComputedStyle(a).color`,'unknown before known record');
  await unknown(`a.title='black';a.normalize();getComputedStyle(a).color`,'known record before unknown');
  await unknown(`a.normalize();ra.querySelector('style').textContent+=':host{font-size:18px}';getComputedStyle(a).fontSize`,
    'changed stylesheet cannot cover an unknown marker');
  await unknown(`a.normalize();globalThis.extra=document.createElement('article');ra.querySelector('.item').appendChild(extra);
    extra.attachShadow({mode:'closed'}).innerHTML='<b>Extra</b>';getComputedStyle(a).color`,
    'new scope cannot cover an earlier unknown marker');

  // Manual ownership is not a DOM mutation. Moving a node's ownership to a
  // different root must restore old fallback content, even if the receiving
  // slot is detached and the same batch contains a known stylesheet change.
  await setup();
  assert.equal(await run(`ra.querySelector('.fallback').getBoundingClientRect().height`),0);
  assert.equal(await unknown(`sb.assign(light);rb.querySelector('style').textContent+=':host{font-size:21px}';
    ra.querySelector('.fallback').getBoundingClientRect().height`,'cross-host manual assignment plus known scope update'),17);
  await run(`sa.assign(light);getComputedStyle(a).color`);await renderer.screenshot();
  assert.equal(await unknown(`globalThis.detached=document.createElement('article');globalThis.dr=detached.attachShadow({mode:'closed',slotAssignment:'manual'});
    dr.innerHTML='<slot></slot>';dr.querySelector('slot').assign(light);a.title='blue';
    ra.querySelector('.fallback').getBoundingClientRect().height`,'detached receiving slot invalidates the old connected host'),17);

  // A slot in an outer component must not force every other light-DOM
  // subtree through the cascade as the pointer moves inside a button.
  await load();
  await run(`globalThis.wrap=document.body.attachShadow({mode:'open'});
    wrap.innerHTML='<style>.group:focus-within .item{color:red}</style><slot></slot>';
    document.querySelector('style').textContent +=
      '@media (hover:hover) and (pointer:fine){article:hover + article{background:blue}} article::part(mark){font-size:14px}';
    globalThis.ra=a.attachShadow({mode:'closed'});
    ra.innerHTML='<style>button{width:82px;height:32px}.flag{color:black}button:hover + .flag{color:red}button:active + .flag{color:green}:host(:focus-within) .flag{background:blue}</style><button>Action</button><span class="flag" part="mark">State</span>';
    globalThis.btn=ra.querySelector('button');globalThis.flag=ra.querySelector('.flag');
    globalThis.rb=b.attachShadow({mode:'closed'});
    rb.innerHTML='<style>:host-context(section:hover) span{color:orange}</style><span>Other</span>';
    getComputedStyle(flag).color`);
  await renderer.screenshot();
  await stable(()=>renderer.move(10,10),'hover on a button across nested shadow boundaries');
  assert.deepEqual(await run('[getComputedStyle(flag).color,getComputedStyle(rb.querySelector("span")).color]'),
    ['rgb(255, 0, 0)','rgb(255, 165, 0)']);
  await stable(()=>renderer.click(10,10,{phase:'down'}),'active button and focus paths');
  assert.deepEqual(await run('[getComputedStyle(flag).color,getComputedStyle(flag).backgroundColor]'),
    ['rgb(0, 128, 0)','rgb(0, 0, 255)']);
  await stable(()=>renderer.click(10,10,{phase:'up'}),'release restores hover');
  assert.equal(await run('getComputedStyle(flag).color'),'rgb(255, 0, 0)');
  await stable(`flag.firstChild.data='New';btn.setAttribute('aria-pressed','true');btn.style.color='navy';
    getComputedStyle(btn).color`,'retained focus during local style and text mutation');
  await stable(()=>renderer.move(-1,-1),'leaving the viewport clears hover');
  assert.deepEqual(await run('[getComputedStyle(flag).color,getComputedStyle(rb.querySelector("span")).color]'),
    ['rgb(0, 0, 0)','rgb(0, 0, 0)']);
  await stable('btn.blur();getComputedStyle(flag).backgroundColor','focus leaves the tree');

  await load();
  await run(`globalThis.ra=a.attachShadow({mode:'closed'});
    ra.innerHTML='<style>i:last-child{color:green}i+div{color:blue}</style><i>Before</i>';
    globalThis.rb=b.attachShadow({mode:'closed'});
    rb.innerHTML='<style>:host-context(html:has(head link[rel=preload])) span{color:purple}</style><span>Observing</span>';
    document.querySelector('style').textContent+='head:has(link[rel=preload]){color:red}';
    getComputedStyle(ra.querySelector("i")).color`);
  await renderer.screenshot();
  assert.deepEqual(await stable(`history.pushState(null, '', '/next/article/');
    globalThis.bar=document.createElement('div');
    bar.hidden=false;bar.style.width='9px';ra.appendChild(bar);
    [getComputedStyle(ra.querySelector('i')).color,getComputedStyle(bar).color,bar.offsetWidth]`,
    'same-document navigation with a new shadow leaf updates its siblings locally'),['rgb(0, 0, 0)','rgb(0, 0, 255)',9]);
  assert.equal(await run('document.baseURI'),'https://scope-mutation.test/next/article/');
  assert.deepEqual(await stable(`globalThis.hint=document.createElement('link');hint.rel='preload';
    document.head.appendChild(hint);[getComputedStyle(document.head).color,getComputedStyle(rb.querySelector('span')).color]`,
    'resource hints still update document selectors and outside shadow dependencies'),
    ['rgb(255, 0, 0)','rgb(128, 0, 128)']);
  assert.equal(await run('bar.hidden=true;bar.offsetWidth'),0);
  assert.equal(await run('bar.hidden=false;bar.offsetWidth'),9);
  await renderer.screenshot();assert.deepEqual(errors,[]);

  await run(`rb.innerHTML='<style>:host-context(body:has(>script)) span{color:purple}:host-context(body:has(>div>iframe)) span{color:green}</style><span>Observing</span>';
    document.querySelector('style').textContent+='body>script:last-child{opacity:.4}body>script+div{width:37px}';
    getComputedStyle(rb.querySelector("span")).color`);
  await renderer.screenshot();
  assert.deepEqual(await stable(`globalThis.loader=document.createElement('script');loader.type='text/plain';
    loader.src='data:text/plain,test';document.body.append(loader);
    [getComputedStyle(loader).opacity,getComputedStyle(rb.querySelector("span")).color]`,
    'appending a script updates matching hosts and structural selectors'),['0.4','rgb(128, 0, 128)']);
  assert.deepEqual(await stable(`globalThis.wrapper=document.createElement('div');wrapper.style.height='20px';
    const frame=document.createElement('iframe');frame.src='about:blank';wrapper.append(frame);
    document.body.append(wrapper);
    [getComputedStyle(loader).opacity,wrapper.offsetWidth,getComputedStyle(rb.querySelector("span")).color]`,
    'a new frame container preserves unrelated component styles'),['1',37,'rgb(0, 128, 0)']);
  assert.deepEqual(await stable(`wrapper.remove();
    [getComputedStyle(loader).opacity,getComputedStyle(rb.querySelector("span")).color]`,
    'removing the frame container restores structural matches'),['0.4','rgb(128, 0, 128)']);
  await run(`rb.innerHTML='<style>:host-context(body:has(>div:empty)) span{color:green}</style><span>Observing</span>';
    document.querySelector('style').textContent+='body>div:empty{height:3px}';
    getComputedStyle(rb.querySelector('span')).color`);
  await renderer.screenshot();
  assert.deepEqual(await stable(`globalThis.probe=document.createElement('div');document.body.append(probe);
    outer.append(document.createComment('marker'));
    [probe.offsetHeight,getComputedStyle(rb.querySelector('span')).color]`,
    'comment markers do not change slots'),[3,'rgb(0, 128, 0)']);
  assert.deepEqual(await stable(`probe.style.lineHeight='28px';probe.append('measure');
    [probe.offsetHeight,getComputedStyle(rb.querySelector('span')).color]`,
    'text measurement updates :empty and observing hosts'),[28,'rgb(0, 0, 0)']);
  assert.equal(await stable(`probe.remove();getComputedStyle(loader).opacity`,
    'removing a text measurement box restores the previous sibling'), '0.4');
  assert.equal(await stable(`const transient=document.createElement('iframe');document.head.append(transient);
    transient.remove();getComputedStyle(loader).opacity`,'a temporary frame leaves slot assignments intact'),'0.4');
  // A component upgrade can publish a document sheet and populate several
  // existing trees in the same microtask. Check against a fresh cascade,
  // including dependencies outside the newly populated shadow root.
  await load();
  await run(`globalThis.ra=a.attachShadow({mode:'closed'});
    light.removeAttribute('id');
    ra.innerHTML='<style>:host-context(.accent) .state{color:purple}slot:has-slotted{color:red}::slotted([hidden]){opacity:.5}</style><slot></slot>';
    globalThis.rb=b.attachShadow({mode:'closed'});
    rb.innerHTML='<style>:host-context(section:has([hidden])) i{color:blue}</style><i>Other</i>';
    globalThis.extra=document.createElement('x-badge');outer.append(extra);
    getComputedStyle(light).color`);
  await renderer.screenshot();
  assert.deepEqual(await scoped(`globalThis.docSheet=document.createElement('style');
    docSheet.textContent='section span{font-size:21px}';document.head.append(docSheet);
    globalThis.badge=extra.attachShadow({mode:'closed'});badge.innerHTML='<span>badge</span>';
    globalThis.indicator=document.createElement('span');indicator.className='state';ra.append(indicator);
    light.hidden=true;
    [getComputedStyle(light).fontSize,getComputedStyle(light).opacity,getComputedStyle(rb.querySelector('i')).color]`,
    'a new sheet and component keep unrelated styles but update projected and relational subjects',0),
    ['21px','0.5','rgb(0, 0, 255)']);
  assert.deepEqual(await scoped(`light.hidden=false;indicator.append(document.createElement('b'));
    [getComputedStyle(light).opacity,getComputedStyle(rb.querySelector('i')).color]`,
    'existing shadow structure and a reflected attribute recheck the other observing host',0),
    ['1','rgb(0, 0, 0)']);
  assert.equal(await scoped(`light.remove();getComputedStyle(ra.querySelector('slot')).color`,
    'removing the last projected child updates :has-slotted',0),'rgb(0, 0, 0)');
  assert.equal(await scoped(`a.append(light);getComputedStyle(ra.querySelector('slot')).color`,
    'adding a projected child updates :has-slotted',0),'rgb(255, 0, 0)');
  assert.equal(await scoped(`outer.className='accent';getComputedStyle(indicator).color`,
    'a class change reaches a descendant host-context rule',0),'rgb(128, 0, 128)');
  await run(`globalThis.panel=document.createElement('aside');
    panel.innerHTML='<article id="entry"><h3>News</h3><ul><li><a href="/">Title</a></li></ul><div hidden></div></article>';
    docSheet.textContent+='aside #entry h3{color:teal}';
    getComputedStyle(a).color`);
  await renderer.screenshot();
  assert.deepEqual(await scoped(`outer.append(panel);
    [getComputedStyle(panel.querySelector('h3')).color,getComputedStyle(rb.querySelector('i')).color]`,
    'inserting a named content subtree updates document rules and observing hosts',0),
    ['rgb(0, 128, 128)','rgb(0, 0, 255)']);
  assert.equal(await scoped(`panel.remove();getComputedStyle(rb.querySelector('i')).color`,
    'removing the subtree updates host-context without rechecking unrelated content',0),'rgb(0, 0, 0)');
  await run(`globalThis.owner=document.createElement('form');owner.id='order';
    globalThis.field=document.createElement('input');field.setAttribute('form','order');field.required=true;
    document.body.append(owner,field);
    docSheet.textContent+='form:invalid{color:red}';
    getComputedStyle(owner).color`);
  await renderer.screenshot();
  assert.equal(await run('field.form===owner'),true);
  assert.deepEqual(await unknown(`globalThis.duplicate=document.createElement('div');duplicate.id='order';
    document.body.prepend(duplicate);[field.form===null,getComputedStyle(owner).color]`,
    'an inserted id can steal a form association elsewhere'),[true,'rgb(0, 0, 0)']);
  assert.deepEqual(await unknown(`duplicate.remove();[field.form===owner,getComputedStyle(owner).color]`,
    'removing a duplicate id restores external form validity'),[true,'rgb(255, 0, 0)']);
  await run(`globalThis.direction=document.createElement('span');direction.dir='auto';
    direction.textContent='English';outer.append(direction);
    docSheet.textContent+='section span:dir(rtl){margin-left:16px}';
    getComputedStyle(direction).marginLeft`);
  await renderer.screenshot();
  assert.deepEqual(await scoped(`direction.textContent='مرحبا';
    [getComputedStyle(direction).direction,getComputedStyle(direction).marginLeft]`,
    'replacement text recomputes automatic direction and direction selectors',0),['rtl','16px']);
  await run(`docSheet.textContent+='x-transient:defined{color:blue}';
    globalThis.transient=document.createElement('x-transient');outer.append(transient);
    getComputedStyle(transient).color`);
  await renderer.screenshot();
  assert.equal(await scoped(`customElements.define('x-transient',class extends HTMLElement{});
    transient.remove();getComputedStyle(indicator).color`,
    'a component removed after its upgrade leaves only the document removal to process',0),'rgb(128, 0, 128)');
  await unknown(`a.normalize();indicator.append(document.createElement('b'));
    getComputedStyle(a).color`, 'opaque operations still invalidate the whole tree');

  // The body itself can be a shadow host. Its children then participate in
  // slot assignment, even if the newly appended box looks like a plain div.
  await load();
  assert.equal(await run(`globalThis.bodyRoot=document.body.attachShadow({mode:'closed'});
    bodyRoot.innerHTML='<style>::slotted(div){color:purple}</style><slot name="measure"><i>Fallback</i></slot>';
    bodyRoot.querySelector('i').offsetHeight>0`),true);
  assert.deepEqual(await run(`globalThis.projected=document.createElement('div');
    projected.slot='measure';document.body.append(projected);
    [bodyRoot.querySelector('i').offsetHeight,getComputedStyle(projected).color]`),[0,'rgb(128, 0, 128)']);
  assert.equal(await run(`projected.remove();bodyRoot.querySelector('i').offsetHeight>0`),true);
  await renderer.screenshot();assert.deepEqual(errors,[]);

  // A mutation inside a slotted host's closed tree belongs to the outer
  // document host, even while other components are attaching shadow roots.
  await setup();
  await run(`globalThis.inner=light.attachShadow({mode:'closed'});
    inner.innerHTML='<style>span:empty{color:red}</style><span id="label">Before</span>';
    document.querySelector('style').textContent+='article[data-flag] + article{background:blue}';
    getComputedStyle(b).backgroundColor`);
  await renderer.screenshot();
  assert.deepEqual(await scoped(`inner.getElementById('label').textContent='';
    for(let i=0;i<6;i++){
      const x=document.createElement('div');
      outer.appendChild(x);
      x.attachShadow({mode:'closed'}).innerHTML='<span>Other</span>';
    }
    a.setAttribute('data-flag','');
    [getComputedStyle(inner.getElementById('label')).color,getComputedStyle(b).backgroundColor]`,
    'projected and document mutations alongside new scopes'),['rgb(255, 0, 0)','rgb(0, 0, 255)']);
  assert.ok(passes.some(pass=>pass.hostIds.includes('a')&&!pass.hostIds.includes('light')));

  await load();
  await run(`document.querySelector('style').textContent+='x-doc:defined + i{color:red}x-new:defined{color:blue}';
    globalThis.ra=a.attachShadow({mode:'closed'});
    ra.innerHTML='<style>:host-context(.other) i{color:gray}x-inner:defined + i{color:green}</style><x-inner></x-inner><i>Inner</i>';
    b.innerHTML='<x-doc></x-doc><i>Outer</i><x-new>Upgrade</x-new><x-controls></x-controls>';
    getComputedStyle(ra.querySelector('i')).color`);
  await renderer.screenshot();
  assert.equal(await stable(`customElements.define('x-doc',class extends HTMLElement{});
    getComputedStyle(b.querySelector('i')).color`,'ordinary definition with local shadow rules'),'rgb(255, 0, 0)');
  assert.equal(await stable(`customElements.define('x-inner',class extends HTMLElement{});
    getComputedStyle(ra.querySelector('i')).color`,'a closed-root definition updates sibling selectors'),'rgb(0, 128, 0)');
  assert.deepEqual(await scoped(`customElements.define('x-new',class extends HTMLElement{
    constructor(){super();this.attachShadow({mode:'open'}).innerHTML='<slot></slot>'}
  });[getComputedStyle(b.querySelector('x-new')).color,b.querySelector('x-new').offsetWidth>0]`,
    'a newly attached root preserves unrelated outside selector inputs',0),['rgb(0, 0, 255)',true]);
  assert.deepEqual(await scoped(`customElements.define('x-controls',class extends HTMLElement{
    constructor(){
      super();
      const pending=document.createElement('input');
      pending.style.width='26px';pending.value='unattached';
      const root=this.attachShadow({mode:'open'});
      root.innerHTML='<style>:host([ready]) button{opacity:.7}</style><button>New</button>';
      root.querySelector('button').style.cssText='box-sizing:border-box;width:43px;color:green';
    }
    connectedCallback(){this.setAttribute('ready','')}
  });
  globalThis.control=b.querySelector('x-controls').shadowRoot.querySelector('button');
  [control.offsetWidth,getComputedStyle(control).color,getComputedStyle(control).opacity]`,
    'initial host attributes and detached inputs preserve unrelated scopes',0),[43,'rgb(0, 128, 0)','0.7']);
  await run(`ra.innerHTML='<style>:host-context(section:has(x-other:defined)) i{color:blue}</style><i>Observe</i>';
    b.innerHTML='<x-other></x-other>';getComputedStyle(ra.querySelector('i')).color`);
  await renderer.screenshot();
  assert.equal(await unknown(`customElements.define('x-other',class extends HTMLElement{});
    getComputedStyle(ra.querySelector('i')).color`,'a cross-scope definition reaches an unrelated component'),'rgb(0, 0, 255)');

  // The first scope did not exist when the unknown operation happened.
  await load();
  await unknown(`outer.normalize();globalThis.first=a.attachShadow({mode:'closed'});first.innerHTML='<span>First</span>';
    getComputedStyle(a).color`,'unknown before attaching the first scope');
  assert.deepEqual(errors,[]);
}finally{renderer.dispose();}

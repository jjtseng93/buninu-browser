import {afterAll,beforeAll,expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

let host;
beforeAll(()=>{ host=new RendererHost({timeout:15000}); });
afterAll(()=>host.close());
async function page(source) {
  await host.call('loadDocument',{url:'https://navigation.test/start',source:'<!doctype html><body><a href="#click">click</a>'});
  await host.call('whenLoaded');
  return host.call('evaluate','(async()=>{'+source+'})()');
}

test('Navigation and History share positions but keep independent state snapshots and disposal',async()=>{
  expect(await page(`
    const n=navigation, original=n.currentEntry, out=[];
    const init={items:[1]};
    n.oncurrententrychange=e=>out.push([e.navigationType,e.from.index,e.isTrusted]);
    original.ondispose=()=>out.push("dispose");
    n.updateCurrentEntry({state:init});
    init.items[0]=2;
    original.getState().items[0]=3;
    out.push(original.getState().items[0],history.state);
    history.replaceState("classic","","#replaced");
    const replaced=n.currentEntry;
    out.push(replaced.key===original.key,replaced.id!==original.id,replaced.getState()===undefined,history.state);
    await n.navigate("#next",{state:4}).finished;
    const removed=n.currentEntry;
    removed.ondispose=()=>out.push("pruned");
    await n.back().finished;
    out.push(n.currentEntry===replaced,history.state,n.canGoForward);
    history.pushState(null,"","/third");
    out.push(n.entries().length,removed.index,n.canGoForward,location.pathname);
    return out;
  `)).toEqual([[null,0,true],1,null,['replace',-1,true],'dispose',true,true,true,'classic',
    ['push',0,true],['traverse',1,true],true,'classic',true,['push',0,true],'pruned',2,-1,false,'/third']);
},20000);

test('Navigation interception exposes a transition while handlers settle and rejects with the original reason',async()=>{
  expect(await page(`
    const n=navigation, out=[], reason={why:1};
    let navigated,transition;
    n.onnavigate=e=>{
      navigated=e;
      out.push(e.canIntercept,e.destination.sameDocument,e.destination.getState().x,e.info===reason);
      e.signal.onabort=()=>out.push(e.signal.reason===reason);
      e.intercept({handler(){out.push("handler");return Promise.reject(reason)}});
    };
    n.oncurrententrychange=()=>{transition=n.transition;out.push(location.hash,transition.to===navigated.destination)};
    n.onnavigateerror=e=>out.push(e.error===reason,n.transition===transition);
    const result=n.navigate("#new",{state:{x:7},info:reason});
    out.push(await result.committed===n.currentEntry);
    try{await result.finished}catch(error){out.push(error===reason)}
    try{await transition.finished}catch(error){out.push(error===reason)}
    out.push(n.transition===null);
    return out;
  `)).toEqual([true,true,7,true,'#new',true,'handler',true,true,true,true,true,true,true]);
},20000);

test('Navigation cancellation leaves location unchanged and precommit redirection updates the destination',async()=>{
  expect(await page(`
    const n=navigation, out=[];
    n.onnavigate=e=>{e.preventDefault();out.push(e.sourceElement===document.querySelector('a'))};
    document.querySelector('a').click();
    out.push(location.hash);
    const canceled=n.navigate('/prevented');
    for(const p of [canceled.committed,canceled.finished])try{await p}catch(e){out.push(e.name)}
    n.onnavigate=e=>e.intercept({precommitHandler(controller){
      controller.redirect('/done',{state:'changed',history:'replace'});
      controller.addHandler(()=>out.push(location.pathname));
    }});
    const result=n.navigate('/intercept');
    out.push(location.pathname);
    const entry=await result.finished;
    out.push(entry.getState(),entry.index,document.URL);
    return out;
  `)).toEqual([true,'',false,'AbortError','AbortError','/start','/done','changed',0,'https://navigation.test/done']);
},20000);

test('Canceled form navigations expose the submitter and a separate POST entry list',async()=>{
  expect(await page(`
    const form=document.createElement('form'), out=[];
    form.innerHTML='<input name="x" value="one"><button name="s" value="yes"></button>';
    form.action='/save';
    document.body.append(form);
    const button=form.querySelector('button');
    navigation.onnavigate=e=>{
      e.preventDefault();
      out.push([e.sourceElement===button,e.destination.url,e.formData && [...e.formData]]);
      e.formData?.set('x','changed');
    };
    form.method='post';
    form.requestSubmit(button);
    form.method='get';
    form.submit();
    return [out,form.firstElementChild.value,location.pathname];
  `)).toEqual([[
    [true,'https://navigation.test/save',[['x','one'],['s','yes']]],
    [false,'https://navigation.test/save?x=one',null],
  ],'one','/start']);
},20000);

test('A local iframe restores document groups, realm-local state, keys and activation on traversal',async()=>{
  const renderer=new RendererHost({timeout:20000,fetch:async()=>new Response('<!doctype html><body>',
    {headers:{'content-type':'text/html'}})});
  try {
    await renderer.call('loadDocument',{url:'https://navigation.test/parent',source:'<!doctype html><body>'});
    expect(await renderer.call('evaluate',`(async()=>{
      const f=document.createElement('iframe');
      const load=fn=>new Promise(resolve=>{f.onload=()=>resolve();fn()});
      f.src='/one';
      await load(()=>document.body.append(f));
      const w=f.contentWindow;
      w.history.pushState({message:'hello'},'','#two');
      w.navigation.updateCurrentEntry({state:{values:[1,2]}});
      const saved=w.navigation.currentEntry, id=saved.id, key=saved.key;
      w.document.head.innerHTML='<meta name="referrer" content="no-referrer">';
      await load(()=>w.navigation.navigate('/three',{state:{page:3}}));
      const n=w.navigation, last=n.currentEntry;
      const out=[n.activation.navigationType,n.activation.from===n.entries()[1],last.getState().page,
        n.entries().map(e=>e.sameDocument),n.entries()[1].key===key,n.entries()[1].id===id,
        n.entries()[1].getState().values instanceof w.Array,saved.index,n.entries()[1].url,n.activation.from.url];
      await load(()=>w.navigation.back());
      out.push(w.navigation.activation.navigationType,w.navigation.currentEntry.index,
        w.navigation.entries().map(e=>e.sameDocument),w.history.state.message,
        w.navigation.currentEntry.getState().values.join(),w.navigation.currentEntry.url);
      await load(()=>w.location.reload());
      out.push(w.navigation.activation.navigationType,w.navigation.currentEntry.id===id,
        w.navigation.currentEntry.key===key,w.history.length);
      return out;
    })()`)).toEqual(['push',true,3,[false,false,true],true,true,true,-1,null,null,
      'traverse',1,[true,true,false],'hello','1,2','https://navigation.test/one#two','reload',true,true,3]);
  } finally { await renderer.close(); }
},25000);

test('Fragment scroll reaches an empty element, restores the entry and moves :target at scroll time',async()=>{
  expect(await page(`
    document.body.innerHTML='<div style="height:300vh"></div><div id="空"></div><div style="height:200vh"></div>';
    const target=document.getElementById('空');
    const out=[];
    window.scrollTo(0,123);
    await navigation.navigate('#空').finished;
    out.push(scrollY>123,document.querySelector(':target')===target);
    navigation.onnavigate=e=>e.intercept();
    await navigation.back().finished;
    out.push(scrollY,document.querySelector(':target'));
    await navigation.forward().finished;
    navigation.onnavigate=e=>e.intercept({scroll:'manual',handler(){
      out.push(document.querySelector(':target')===target);
      e.scroll();
      out.push(document.querySelector(':target'),scrollY);
    }});
    await navigation.navigate('#missing').finished;
    return out;
  `)).toEqual([true,true,123,null,true,null,0]);
},20000);

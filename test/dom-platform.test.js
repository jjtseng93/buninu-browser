import { afterAll, beforeAll, expect, test } from "bun:test";
import { RendererHost } from "../lib/renderer/host.js";

let renderer;
beforeAll(async () => {
  renderer = new RendererHost({ timeout: 20_000 });
  await renderer.start();
  await renderer.call("resize", 400, 300, 1);
});
afterAll(() => renderer?.close());

const load = async (body) => {
  await renderer.call("loadDocument", {
    url: "https://page.test/",
    source: `<!doctype html><html><head></head><body>${body}</body></html>`,
    contentType: "text/html", status: 200,
  });
  await renderer.call("whenLoaded");
};
const evaluate = (source) => renderer.call("evaluate", source);
const eventually = async (expression, expected) => {
  let value;
  for (let attempt = 0; attempt < 100; attempt++) {
    value = await evaluate(expression);
    if (value === expected) return;
    await Bun.sleep(20);
  }
  expect(value).toBe(expected);
};

test("dataset is a DOMStringMap with live named properties and a mutable page prototype", async () => {
  await load('<div id="test" data-async-css="1" data-name="before"></div>');
  expect(await evaluate(`JSON.stringify((() => {
    const element = document.getElementById('test');
    const data = element.dataset;
    const result = [data instanceof DOMStringMap, Object.prototype.toString.call(data), data === element.dataset,
      Object.getPrototypeOf(data) === DOMStringMap.prototype, data.asyncCss, data['async-css'], Object.keys(data)];
    data.name = 'after';
    result.push(element.getAttribute('data-name'));
    element.setAttribute('data-new-value', 'live');
    result.push(data.newValue);
    delete data.name;
    result.push(element.hasAttribute('data-name'));
    try { data['bad-name'] = 'x'; } catch (error) { result.push(error.name); }
    try { new DOMStringMap(); } catch (error) { result.push(error.name); }
    DOMStringMap.prototype.extension = 7;
    result.push(data.extension, 'extension' in data, Object.hasOwn(data, 'extension'));
    data.constructor = 'data attribute';
    result.push(data.constructor, element.getAttribute('data-constructor'));
    delete data.constructor;
    result.push(data.constructor === DOMStringMap);
    return result;
  })())`)).toBe(JSON.stringify([true, "[object DOMStringMap]", true, true, "1", undefined, ["asyncCss", "name"],
    "after", "live", false, "SyntaxError", "TypeError", 7, true, false, "data attribute", "data attribute", true]));
});

test("dataset reports repeated writes and excludes uppercase attribute names from enumeration", async () => {
  await load('<div data-name="same"></div>');
  expect(await evaluate(`JSON.stringify((() => {
    const element = document.querySelector('div');
    element.setAttributeNS(null, 'data-X', 'ignored');
    const observer = new MutationObserver(() => {});
    observer.observe(element, {attributes:true, attributeOldValue:true});
    element.dataset.name = 'same';
    return [Reflect.ownKeys(element.dataset), observer.takeRecords().map(r => [r.attributeName, r.oldValue])];
  })())`)).toBe(JSON.stringify([['name'], [['data-name', 'same']]]));
});

test("IntersectionObserver batches targets and updates as scrolling crosses thresholds", async () => {
  await load(`<div id="first" style="position:absolute;left:0;top:400px;width:100px;height:100px"></div>
    <div id="second" style="position:absolute;left:120px;top:400px;width:100px;height:100px"></div>
    <div style="height:1200px"></div>`);
  await evaluate(`window.observations = []; window.observer = new IntersectionObserver(entries => {
    observations.push(entries.map(e => [e.target.id, e.isIntersecting, e.intersectionRatio]));
  }, {threshold: [0, 0.5, 1]});
  observer.observe(document.getElementById('first')); observer.observe(document.getElementById('second'));`);
  await eventually("observations.length", 1);
  expect(await evaluate("JSON.stringify(observations[0])")).toBe(JSON.stringify([["first", false, 0], ["second", false, 0]]));
  await renderer.call("scrollTo", 0, 150);
  await eventually("observations.length", 2);
  expect(await evaluate("JSON.stringify(observations[1])")).toBe(JSON.stringify([["first", true, 0.5], ["second", true, 0.5]]));
  await renderer.call("scrollTo", 0, 200);
  await eventually("observations.length", 3);
  expect(await evaluate("JSON.stringify(observations[2])")).toBe(JSON.stringify([["first", true, 1], ["second", true, 1]]));
  await renderer.call("scrollTo", 0, 220);
  await Bun.sleep(60);
  expect(await evaluate("observations.length")).toBe(3);
  await evaluate("observer.disconnect()");
  await renderer.call("scrollTo", 0, 0);
  await Bun.sleep(60);
  expect(await evaluate("observations.length")).toBe(3);
});

test("ResizeObserver reports content and border boxes again after size changes", async () => {
  await load('<div id="box" style="width:100px;height:50px;padding:10px;border:2px solid"></div>');
  await evaluate(`window.sizes = []; window.observer = new ResizeObserver(entries => {
    sizes.push(entries.map(e => [e.contentRect.width,e.contentRect.height,e.borderBoxSize[0].inlineSize,e.borderBoxSize[0].blockSize]));
  }); observer.observe(document.getElementById('box'));`);
  await eventually("sizes.length", 1);
  expect(await evaluate("JSON.stringify(sizes[0])")).toBe("[[100,50,124,74]]");
  await evaluate("document.getElementById('box').style.width='150px'");
  await eventually("sizes.length", 2);
  expect(await evaluate("JSON.stringify(sizes[1])")).toBe("[[150,50,174,74]]");
  await evaluate("document.getElementById('box').style.color='red'");
  await Bun.sleep(60);
  expect(await evaluate("sizes.length")).toBe(2);
  await evaluate("document.getElementById('box').style.display='none'");
  await eventually("sizes.length", 3);
  expect(await evaluate("JSON.stringify(sizes[2])")).toBe("[[0,0,0,0]]");
});

test("IntersectionObserver validates options and applies explicit root margins", async () => {
  await load(`<div id="root" style="position:absolute;top:20px;left:20px;width:100px;height:100px;overflow:hidden">
    <div id="target" style="position:absolute;top:150px;left:0;width:100px;height:100px"></div></div>`);
  expect(await evaluate(`JSON.stringify((() => {
    const result=[];
    for(const options of [{threshold:2},{threshold:NaN},{rootMargin:'1em'},{root:{} }]) {
      try { new IntersectionObserver(()=>{},options); } catch(e) { result.push(e.name); }
    }
    window.observations=[];
    window.observer=new IntersectionObserver(e=>observations.push(e[0].intersectionRatio),{
      root:document.getElementById('root'),rootMargin:'0px 0px 100%',threshold:[1,0.5,0]});
    observer.observe(document.getElementById('target'));
    result.push(observer instanceof IntersectionObserver,observer.root.id,observer.rootMargin,observer.thresholds.join(','));
    return result;
  })())`)).toBe(JSON.stringify(["RangeError", "TypeError", "SyntaxError", "TypeError", true, "root", "0px 0px 100% 0px", "0,0.5,1"]));
  await eventually("observations.length", 1);
  expect(await evaluate("observations[0]")).toBe(0.5);
});

test("innerText collects visible text and line boundaries instead of scripts and hidden content", async () => {
  await load(`<div id="text">  hello <span> world </span> !<script type="application/json">secret</script>
    <style>#text b { display:none }</style><b>hidden</b><div>block <i> words </i></div><p>paragraph</p>
    <span style="visibility:hidden">invisible<span style="visibility:visible">visible</span></span><br>end<br></div>
    <div id="hidden" style="display:none">raw <b>hidden</b><script type="application/json">data</script></div>
    <pre id="pre">  pre\n text  </pre>`);
  expect(await evaluate("document.getElementById('text').innerText")).toBe("hello world !\nblock words\n\nparagraph\n\nvisible\nend\n");
  expect(await evaluate("document.getElementById('hidden').innerText")).toBe("raw hiddendata");
  expect(await evaluate("document.getElementById('pre').innerText")).toBe("  pre\n text  ");
  expect(await evaluate(`(()=>{const e=document.createElement('div');e.innerHTML='<b>a</b><br><i>b</i>';return e.innerText})()`)).toBe("ab");
  expect(await evaluate(String.raw`(()=>{const e=document.getElementById('text');e.innerText='a\r\nb\rc\n';return e.innerHTML})()`)).toBe("a<br>b<br>c<br>");
  expect(await evaluate(`(()=>{const e=document.getElementById('text');e.innerText=null;return e.innerHTML})()`)).toBe("");
});

test("Headers instrumentation is page-local and reaches Request and Response headers", async () => {
  await load('<p>fetch interfaces</p>');
  expect(await evaluate(`JSON.stringify((() => {
    const original=Headers.prototype.set;
    window.calls=[];
    Headers.prototype.set=function(name,value){ calls.push(name); return original.call(this,name,value); };
    const headers=new Headers(); headers.set('x-direct','1');
    const request=new Request('/api'); request.headers.set('x-request','2');
    const response=new Response('body'); response.headers.set('x-response','3');
    return [calls,headers instanceof Headers,request.headers instanceof Headers,response.headers instanceof Headers,
      request.clone() instanceof Request,response.clone() instanceof Response,
      Response.error() instanceof Response,Response.json({ok:true}).headers instanceof Headers,
      new Request('/post',{method:'POST',body:'hello'}).headers.get('content-type')];
  })())`)).toBe(JSON.stringify([["x-direct", "x-request", "x-response"], true, true, true, true, true, true, true, "text/plain;charset=UTF-8"]));
  await load('<p>new realm</p>');
  expect(await evaluate("Headers.prototype.set.toString().includes('[native code]')")).toBe(true);
  await evaluate("window.fetchHeaders = null; fetch('data:text/plain,hello').then(response => fetchHeaders = response.headers instanceof Headers)");
  await eventually("fetchHeaders", true);
});

test("fetch and response cloning read internal headers without invoking page instrumentation", async () => {
  await load('<p>internal fetch headers</p>');
  expect(await evaluate(`(async () => {
    const original = Headers.prototype.get;
    let calls = 0;
    Headers.prototype.get = function () { calls++; throw new Error('page header hook'); };
    try {
      const response = await fetch('data:application/octet-stream,media-chunk');
      const copy = response.clone();
      const [blob, copiedText] = await Promise.all([response.blob(), copy.text()]);
      const result = [calls, response.headers instanceof Headers, blob.type, await blob.text(), copiedText];
      try { response.headers.get('content-type'); } catch {}
      result.push(calls);
      return result;
    } finally {
      Headers.prototype.get = original;
    }
  })()`)).toEqual([0, true, 'application/octet-stream', 'media-chunk', 'media-chunk', 1]);
});

test("DOMParser returns separate inert documents with page interfaces and XML namespaces", async () => {
  await load('<main id="main">active page</main>');
  expect(await evaluate(`JSON.stringify((() => {
    window.parsedRan=false; window.customRan=0;
    customElements.define('parser-test',class extends HTMLElement {constructor(){super();customRan++;}});
    const parser=new DOMParser();
    const parsed=parser.parseFromString('<!doctype html><html><head><title>parsed</title></head><body><p id="copy">copy</p><parser-test></parser-test><script>parsedRan=true<\/script></body></html>','text/html');
    const xml=parser.parseFromString('<root xmlns="urn:test"><child data-key="value"/></root>','application/xml');
    const other=document.implementation.createHTMLDocument('other');
    const result=[parsed instanceof Document,parsed.body!==document.body,parsed.body.ownerDocument===parsed,
      parsed.title,parsed.defaultView,parsed.location,parsed.currentScript,parsed.readyState,parsed.contentType,
      document.getElementById('main').textContent,parsedRan,customRan,other.body!==document.body,other.title,
      xml.contentType,xml.documentElement.namespaceURI,xml.documentElement.localName,
      new XMLSerializer().serializeToString(xml)];
    document.body.appendChild(document.importNode(parsed.getElementById('copy'),true));
    result.push(document.getElementById('copy').ownerDocument===document);
    try {parser.parseFromString('x','text/plain');} catch(e){result.push(e.name);}
    return result;
  })())`)).toBe(JSON.stringify([true,true,true,"parsed",null,null,null,"complete","text/html","active page",false,0,true,"other",
    "application/xml","urn:test","root",'<root xmlns="urn:test"><child data-key="value"/></root>',true,"TypeError"]));
});

test("details activates only its main summary after click cancellation is settled", async () => {
  await load('<details><summary><span>More</span><button>Control</button></summary><summary>Other</summary><div style="height:42px"></div></details>');
  expect(await evaluate(`JSON.stringify((()=>{
    const d=document.querySelector('details'), s=d.firstElementChild, span=s.firstElementChild;
    const states=[];
    const check=()=>states.push([d.open,d.lastElementChild.getBoundingClientRect().height]);
    document.addEventListener('click',e=>e.preventDefault(),{once:true});
    s.click(); check();
    span.addEventListener('click',e=>e.stopPropagation(),{once:true});
    span.click(); check();
    s.lastElementChild.click(); check();
    s.nextElementSibling.click(); check();
    s.dispatchEvent(new MouseEvent('click')); check();
    return states;
  })())`)).toBe(JSON.stringify([[false,42],[true,42],[true,42],[true,42],[false,42]]));
});

test("details disclosure is clickable and keyboard accessible, including the generated label", async () => {
  await load('<details id="explicit"><summary id="summary">More options</summary><button id="inside">Inside</button></details><details id="implicit">Hidden content</details><div style="height:1200px"></div>');
  const click = async (id) => {
    const [x,y] = JSON.parse(await evaluate(`JSON.stringify((()=>{const r=document.getElementById('${id}').getBoundingClientRect();return [r.left+10,r.top+5]})())`));
    await renderer.call("click",x,y);
  };
  expect(await evaluate("document.getElementById('inside').checkVisibility()")).toBe(false);
  await click('summary');
  expect(await evaluate("document.getElementById('explicit').open && document.activeElement.id === 'summary'")).toBe(true);
  expect(await evaluate("document.getElementById('inside').getBoundingClientRect().height")).toBeGreaterThan(0);
  await renderer.call('press','Enter');
  expect(await evaluate("document.getElementById('explicit').open")).toBe(false);
  expect(await evaluate("document.getElementById('inside').checkVisibility()")).toBe(false);
  await renderer.call('press',' ');
  expect(await evaluate("document.getElementById('explicit').open")).toBe(true);
  expect(await evaluate('window.scrollY')).toBe(0);
  await evaluate("document.getElementById('summary').addEventListener('click',e=>e.preventDefault(),{once:true})");
  await renderer.call('press','Enter');
  expect(await evaluate("document.getElementById('explicit').open")).toBe(true);
  await click('implicit');
  expect(await evaluate("document.getElementById('implicit').open && document.activeElement.id === 'implicit'")).toBe(true);
  await renderer.call('press',' ');
  expect(await evaluate("document.getElementById('implicit').open")).toBe(false);
});

test("shadow slots assign live named children, flatten fallback content and replace manual assignments", async () => {
  await load('<div id="host">text<!--ignore--><b id="named" slot="name">named</b><i id="default">default</i></div><div id="manual"><b id="one">one</b><i id="two">two</i></div>');
  expect(await evaluate(`JSON.stringify((() => {
    const host=document.getElementById('host');
    const root=host.attachShadow({mode:'open'});
    root.innerHTML='<slot id="default"></slot><slot name="name" id="named"></slot><slot name="name" id="duplicate"></slot><slot name="absent" id="fallback"><em>fallback</em></slot>';
    const slots=[...root.querySelectorAll('slot')];
    const result=[slots[0] instanceof HTMLSlotElement,typeof document.body.assignedNodes,
      slots[0].assignedNodes().map(n=>n.nodeType===3?n.data:n.id),slots[0].assignedElements().map(n=>n.id),
      slots[1].assignedNodes().map(n=>n.id),slots[2].assignedNodes().length,
      slots[3].assignedNodes().length,slots[3].assignedElements({flatten:true}).map(n=>n.textContent),
      host.firstChild.assignedSlot===slots[0],document.getElementById('named').assignedSlot===slots[1]];
    document.getElementById('named').slot='';
    result.push(slots[1].assignedNodes().length,slots[0].assignedElements().map(n=>n.id));
    const manual=document.getElementById('manual'),one=document.getElementById('one'),two=document.getElementById('two');
    const manualRoot=manual.attachShadow({mode:'open',slotAssignment:'manual',delegatesFocus:true});
    manualRoot.innerHTML='<slot></slot><slot></slot>';
    const [a,b]=manualRoot.querySelectorAll('slot');
    a.assign(one,two,one); result.push(a.assignedNodes().map(n=>n.id),one.assignedSlot===a);
    b.assign(one); result.push(a.assignedNodes().map(n=>n.id),b.assignedNodes().map(n=>n.id),one.assignedSlot===b);
    a.assign(); result.push(a.assignedNodes().length,two.assignedSlot,manualRoot.slotAssignment,manualRoot.delegatesFocus);
    try {a.assign(document.createComment('bad'));} catch(e) {result.push(e.name);}
    return result;
  })())`)).toBe(JSON.stringify([true,'undefined',['text','default'],['default'],['named'],0,0,['fallback'],true,true,
    0,['named','default'],['one','two'],true,['two'],['one'],true,0,null,'manual',true,'TypeError']));
});

test("HTML parsing adjusts SVG attribute names while XML and DOM setters preserve case", async () => {
  await load('<svg id="svg" viewbox="0 0 10 10" data-Camel="Keep VALUE" DATA-CAMEL="duplicate" preserveaspectratio="none"></svg>');
  expect(await evaluate(`JSON.stringify((() => {
    const svg=document.getElementById('svg');
    const template=document.createElement('template');
    template.innerHTML='<svg data-nextAction$lit$="Lit VALUE" viewBox$lit$="Marker" viewbox="0 0 2 2"></svg>';
    const inner=template.content.firstChild;
    const xml=new DOMParser().parseFromString('<svg xmlns="http://www.w3.org/2000/svg" data-Camel="XML"/>','image/svg+xml');
    svg.setAttribute('data-Other','DOM');
    return [svg.getAttributeNames(),svg.getAttribute('data-camel'),svg.getAttribute('viewBox'),
      inner.getAttributeNames(),inner.getAttribute('data-nextaction$lit$'),inner.getAttribute('viewbox$lit$'),
      xml.documentElement.getAttribute('data-Camel'),xml.documentElement.getAttribute('data-camel'),
      svg.getAttribute('data-Other'),svg.getAttribute('data-other')];
  })())`)).toBe(JSON.stringify([['id','viewBox','data-camel','preserveAspectRatio','data-Other'],'Keep VALUE','0 0 10 10',
    ['data-nextaction$lit$','viewbox$lit$','viewBox'],'Lit VALUE','Marker','XML',null,'DOM',null]));
});

test("constraint validation exposes live state and honors canceled submissions and novalidate", async () => {
  await load('<form id="form"><input id="input" required><button id="submit">Send</button><button id="plain" type="button">Plain</button></form>');
  expect(await evaluate(`JSON.stringify((()=>{
    const input=document.getElementById('input'),form=document.getElementById('form');
    const state=input.validity;
    const result=[state instanceof ValidityState,state===input.validity,state.valueMissing,state.valid,input.willValidate,form.checkValidity()];
    input.value='ready';result.push(state.valid,input.checkValidity());
    input.setCustomValidity('Please correct');result.push(state.customError,state.valid,input.validationMessage,input.reportValidity());
    input.disabled=true;result.push(input.checkValidity(),input.willValidate);input.disabled=false;
    let submissions=[];form.addEventListener('submit',event=>{submissions.push(event.submitter?.id??null);event.preventDefault()});
    form.requestSubmit();result.push(submissions.length);
    form.noValidate=true;form.requestSubmit();form.requestSubmit(document.getElementById('submit'));
    result.push(submissions);
    try{form.requestSubmit(document.getElementById('plain'));}catch(error){result.push(error.name)}
    input.setCustomValidity('');result.push(state.valid,input.validationMessage);
    return result;
  })())`)).toBe(JSON.stringify([true,true,true,false,true,false,true,true,true,false,'Please correct',false,true,false,0,[null,'submit'],'TypeError',true,'']));
});

test("Error keeps native branding and a page-local extensible constructor after SES lockdown", async () => {
  await load('<p>errors</p>');
  expect(await evaluate(`JSON.stringify((()=>{
    const error=Error('message',{cause:'reason'});
    class CustomError extends Error {}
    const custom=new CustomError('custom');
    let native;try{null.missing}catch(e){native=e}
    Object.defineProperty(Error,'extension',{value:1,configurable:true});
    return [typeof Error.isError,error instanceof Error,error.constructor===Error,error.cause,
      custom instanceof CustomError,custom instanceof Error,native instanceof Error,Error.isError(native),
      Error.isError(error),Error.isError(new Proxy(error,{})),Error.isError({[Symbol.toStringTag]:'Error'}),
      Error.isError(Object.create(Error.prototype)),Error.extension];
  })())`)).toBe(JSON.stringify(['function',true,true,'reason',true,true,true,true,true,false,false,false,1]));
  await load('<p>new realm</p>');
  expect(await evaluate('Error.extension')).toBeUndefined();
});

test("BroadcastChannel delivers cloned asynchronous messages and closes without echoing to itself", async () => {
  await load('<p>broadcast</p>');
  await evaluate(`window.received=[];window.echo=0;window.sender=new BroadcastChannel('platform-test');window.receiver=new BroadcastChannel('platform-test');
    sender.onmessage=()=>echo++;
    receiver.onmessage=e=>received.push([e.data.value,e.origin,e.target===receiver,e.isTrusted,e instanceof MessageEvent]);
    const message={value:'before'};sender.postMessage(message);message.value='after';`);
  await eventually('received.length',1);
  expect(await evaluate('JSON.stringify([received,echo,receiver instanceof BroadcastChannel,receiver instanceof EventTarget,receiver.name])'))
    .toBe(JSON.stringify([[['before','https://page.test',true,true,true]],0,true,true,'platform-test']));
  expect(await evaluate(`JSON.stringify((()=>{const errors=[];try{sender.postMessage(()=>{})}catch(e){errors.push(e.name)}receiver.close();try{receiver.postMessage('closed')}catch(e){errors.push(e.name)}sender.postMessage('ignored');sender.close();return errors})())`))
    .toBe(JSON.stringify(['DataCloneError','InvalidStateError']));
  await Bun.sleep(30);
  expect(await evaluate('received.length')).toBe(1);
});

test("developer diagnostics retain error stacks without exposing privileged stack access to pages", async () => {
  await load('<p>diagnostics</p>');
  const [helper,stack]=JSON.parse(await evaluate(`JSON.stringify((()=>{
    function diagnosticMarker(){try{null.missing}catch(error){console.error(error);return error.stack}}
    return [typeof getStackString,diagnosticMarker()];
  })())`));
  expect(helper).toBe('undefined');
  expect(stack).toContain('TypeError');
  expect(stack).toContain('diagnosticMarker');
  expect(stack).toContain('https://page.test/');
  expect(stack).not.toMatch(/file:\/\/|\/lib\/renderer\/|\/vendor\/|getStackString/);
  const entries = await renderer.call('consoleMessages');
  expect(entries.some(entry => entry.text.includes('TypeError') && entry.text.includes('diagnosticMarker'))).toBe(true);
});

test("plain Events allow UI-named expandos without inheriting readonly subclass attributes", async () => {
  await load('<button id="button">Focus</button>');
  expect(await evaluate(`JSON.stringify((()=>{'use strict';
    const event=document.createEvent('Event'),target=document.getElementById('button');
    event.initEvent('afterblur',true,false);
    const result=['relatedTarget' in event,'clientX' in event,Object.getPrototypeOf(Event.prototype)===Object.prototype];
    event.relatedTarget=target;event.clientX=25;event.detail='custom';
    document.addEventListener('afterblur',e=>result.push(e.relatedTarget===target,e.clientX,e.detail));
    document.dispatchEvent(event);
    const mouse=new MouseEvent('click');
    result.push(mouse.relatedTarget,mouse.clientX,Object.hasOwn(MouseEvent.prototype,'relatedTarget'));
    const custom=new CustomEvent('example',{detail:7});
    try{custom.detail=8}catch(error){result.push(error.name)}
    result.push(custom.detail);
    return result;
  })())`)).toBe(JSON.stringify([false,false,true,true,25,'custom',null,0,true,'TypeError',7]));
});

test("innerText excludes SVG accessible descriptions and unpainted resource subtrees", async () => {
  await load('<div id="text">Before<svg><title>Label</title><desc>Description</desc><defs><text>Definition</text></defs><path d="M0 0L10 10"/></svg>After</div>');
  expect(await evaluate("document.getElementById('text').innerText")).toBe('BeforeAfter');
  expect(await evaluate("document.getElementById('text').textContent")).toBe('BeforeLabelDescriptionDefinitionAfter');
});

test("closed disclosure contents retain client rectangles but are omitted from innerText", async () => {
  await load('<div id="root"><details id="disclosure"><summary>Title</summary><p id="content">Hidden</p><summary>Other</summary></details><details id="bare"><p>Secret</p></details></div><div id="none" style="display:none">Hidden</div><div id="contents" style="display:contents"><span>Visible</span></div><div id="zero" style="width:0;height:0"></div>');
  expect(await evaluate(`JSON.stringify((()=>{
    const ids=['root','disclosure','content','bare','none','contents','zero'],elements=ids.map(id=>document.getElementById(id));
    const result=elements.map(e=>[e.innerText,e.getClientRects().length]);
    result.push(document.createElement('div').getClientRects().length);
    document.getElementById('disclosure').open=true;
    result.push(document.getElementById('disclosure').innerText,document.getElementById('content').getClientRects().length);
    return result;
  })())`)).toBe(JSON.stringify([['Title',1],['Title',1],['',1],['',1],['Hidden',0],['Visible',0],['',1],0,'Title\n\nHidden\n\nOther',1]));
});

test("scrollIntoView honors nearest, center, end, boolean overloads and fixed-position targets", async () => {
  await load(`<style>body{margin:0}</style><div style="position:relative;width:1000px;height:1000px">
    <div id="visible" style="position:absolute;left:70px;top:60px;width:80px;height:30px"></div>
    <div id="target" style="position:absolute;left:480px;top:420px;width:50px;height:40px"></div>
    <div id="large" style="position:absolute;left:50px;top:40px;width:500px;height:400px"></div>
    <div id="fixed" style="position:fixed;left:10px;top:10px;width:20px;height:20px"></div></div>`);
  expect(await evaluate(`JSON.stringify((()=>{
    const position=()=>[scrollX,scrollY],result=[],target=document.getElementById('target');
    document.getElementById('visible').scrollIntoView({block:'nearest',inline:'nearest'});result.push(position());
    target.scrollIntoView({block:'nearest',inline:'nearest'});result.push(position());
    target.scrollIntoView({block:'nearest',inline:'nearest'});result.push(position());
    target.scrollIntoView({block:'center',inline:'center'});result.push(position());
    scrollTo(0,0);target.scrollIntoView(false);result.push(position());
    scrollTo(0,0);target.scrollIntoView();result.push(position());
    scrollTo(100,100);document.getElementById('large').scrollIntoView({block:'nearest',inline:'nearest'});result.push(position());
    document.getElementById('fixed').scrollIntoView();result.push(position());
    try{target.scrollIntoView({block:'invalid'})}catch(error){result.push(error.name)}
    try{target.scrollIntoView({inline:null})}catch(error){result.push(error.name)}
    return result;
  })())`)).toBe(JSON.stringify([[0,0],[130,160],[130,160],[305,290],[130,160],[130,420],[100,100],[100,100],'TypeError','TypeError']));
});

test("link activation retains its target when click handlers replace the clicked descendants", async () => {
  await load('<a id="link" href="/before"><span id="label" style="display:block;width:120px;height:40px">Open</span></a>');
  await evaluate(`document.getElementById('link').addEventListener('click',event=>{event.currentTarget.href='/after';event.currentTarget.textContent='Changed'})`);
  expect(await renderer.call('click', 25, 25)).toBe('https://page.test/after');
  await load('<a id="link" href="/before"><span style="display:block;width:120px;height:40px">Open</span></a>');
  await evaluate(`document.getElementById('link').addEventListener('click',event=>{event.currentTarget.textContent='Changed';event.preventDefault()})`);
  expect(await renderer.call('click', 25, 25)).toBe(null);
});

test("scripted click is composed, suppresses recursive activation and keeps its original link", async () => {
  await load('<div id="host"></div><button id="disabled" disabled>Disabled</button><a id="link" href="#after"><span id="label">Open</span></a>');
  expect(await evaluate(`JSON.stringify((()=>{
    const result=[],host=document.getElementById('host'),root=host.attachShadow({mode:'open'});
    const button=document.createElement('button');root.append(button);
    button.addEventListener('click',event=>{result.push([event.composed,event.isTrusted]);button.click()});
    host.addEventListener('click',()=>result.push('host'));
    button.click();
    document.getElementById('disabled').addEventListener('click',()=>result.push('disabled'));
    document.getElementById('disabled').click();
    document.getElementById('link').addEventListener('click',event=>event.currentTarget.textContent='Changed');
    document.getElementById('label').click();
    result.push(location.hash);
    return result;
  })())`)).toBe(JSON.stringify([[true,false],'host','#after']));
});

test("upgrading declarative custom elements initializes observed properties before connecting", async () => {
  await load('<date-label ts="2026-10-16" ignored="x"></date-label>');
  expect(await evaluate(`JSON.stringify((()=>{
    const reactions=[],original=document.querySelector('date-label');
    let observedReads=0;
    class DateLabel extends HTMLElement {
      static get observedAttributes(){observedReads++;return ['ts']}
      constructor(){super();this.date='';reactions.push(['constructor',this.getAttribute('ts'),customElements.get('date-label')===DateLabel])}
      attributeChangedCallback(name,before,after,namespace){this.date=after;reactions.push(['attribute',name,before,after,namespace])}
      connectedCallback(){reactions.push(['connected',this.date]);this.textContent=this.date}
    }
    customElements.define('date-label',DateLabel);
    reactions.push(['identity',original===document.querySelector('date-label'),original instanceof DateLabel,observedReads]);
    const created=document.createElement('date-label');created.setAttribute('ts','later');document.body.append(created);
    return reactions;
  })())`)).toBe(JSON.stringify([
    ['constructor','2026-10-16',true],['attribute','ts',null,'2026-10-16',null],['connected','2026-10-16'],['identity',true,true,1],
    ['constructor',null,true],['attribute','ts',null,'later',null],['connected','later'],
  ]));
});

test("custom element connection callbacks retain their registered methods", async () => {
  await load('<main></main>');
  const result=await evaluate(`JSON.stringify((()=>{
    const events=[];
    class Item extends HTMLElement {
      get connectedCallback(){events.push('read connect');return function(){events.push('connect '+this.id)}}
      get disconnectedCallback(){events.push('read disconnect');return function(){events.push('disconnect '+this.id)}}
    }
    customElements.define('registered-item',Item);
    const item=document.createElement('registered-item');
    item.id='a';
    Object.defineProperty(item,'connectedCallback',{value(){events.push('unexpected instance method')}});
    Object.defineProperty(Item.prototype,'disconnectedCallback',{value(){events.push('unexpected prototype method')}});
    document.body.appendChild(item);item.remove();
    return events;
  })())`);
  expect(JSON.parse(result)).toEqual(['read connect','read disconnect','connect a','disconnect a']);
});

test("upgrades snapshot initial values and only enqueue new reactions after construction", async () => {
  await load('<mutable-label count="1"></mutable-label><failed-label count="1"></failed-label>');
  expect(await evaluate(`JSON.stringify((()=>{
    const reactions=[];
    class MutableLabel extends HTMLElement {
      static observedAttributes=['count'];
      constructor(){super();this.setAttribute('count','2');reactions.push('constructor')}
      attributeChangedCallback(name,before,after){
        reactions.push([before,after]);
        if(after==='1'){this.setAttribute('count','3');reactions.push('after set')}
      }
      connectedCallback(){reactions.push('connected')}
    }
    customElements.define('mutable-label',MutableLabel);
    class FailedLabel extends HTMLElement {
      static observedAttributes=['count'];
      constructor(){super();this.setAttribute('count','2');throw Error('failed constructor')}
      attributeChangedCallback(){reactions.push('failed attribute')}
      connectedCallback(){reactions.push('failed connected')}
    }
    try{customElements.define('failed-label',FailedLabel)}catch{}
    return reactions;
  })())`)).toBe(JSON.stringify(['constructor',[null,'1'],'connected',['2','3'],'after set']));
});

test("nested reflection drains the upgrade queue before the attribute setter returns", async () => {
  await load('<reflect-item a="0" b="1"></reflect-item>');
  expect(await evaluate(`(() => {
    const log=[];
    let writes=0;
    class Item extends HTMLElement {
      static observedAttributes=['a','b'];
      attributeChangedCallback(name,old,value) {
        log.push([name,old,value,!!this.reflecting]);
        // Bound the failure too: deferring this reaction until the guard
        // has cleared would otherwise continue writing the same value.
        if (name==='a' && !this.reflecting && ++writes<=4) {
          this.reflecting=true;
          this.setAttribute(name,value);
          this.reflecting=false;
          log.push('returned');
        }
      }
      connectedCallback(){log.push('connected')}
      disconnectedCallback(){log.push('disconnected')}
    }
    customElements.define('reflect-item',Item);
    const first=document.querySelector('reflect-item');
    first.remove();document.body.append(first);
    const fragment=document.createDocumentFragment();
    const part=document.createElement('template');
    part.innerHTML='<reflect-item a="2"></reflect-item>';
    fragment.append(document.adoptNode(part.content.firstChild));
    customElements.upgrade(fragment);
    log.push('upgraded');
    document.body.append(fragment);
    return log;
  })()`)).toEqual([
    ['a',null,'0',false],['b',null,'1',true],'connected',['a','0','0',true],'returned',
    'disconnected','connected',['a',null,'2',false],['a','2','2',true],'returned','upgraded','connected',
  ]);
});

test("connection during upgrade is determined before the constructor edits the tree", async () => {
  await load('<move-on-upgrade id="inside"></move-on-upgrade>');
  expect(await evaluate(`(() => {
    const log=[], outside=document.createElement('move-on-upgrade');
    outside.id='outside';
    customElements.define('move-on-upgrade',class extends HTMLElement {
      constructor(){
        super();
        if(this.isConnected)this.remove();else document.body.append(this);
        log.push('construct '+this.id);
      }
      connectedCallback(){log.push('connect '+this.id)}
      disconnectedCallback(){log.push('disconnect '+this.id)}
    });
    customElements.upgrade(outside);
    outside.remove();document.body.append(outside);
    return log;
  })()`)).toEqual(['construct inside','connect inside','construct outside','disconnect outside','connect outside']);
});

test("scrollIntoView aligns nested scrollports and container nearest leaves outer scrolling untouched", async () => {
  await load(`<style>body{margin:0}</style><div style="height:1100px;position:relative">
    <div id="scroll" style="position:absolute;left:20px;top:600px;width:200px;height:100px;overflow:auto;border:2px solid">
      <div style="height:400px;position:relative"><div id="target" style="position:absolute;top:160px;left:0;width:30px;height:20px"></div></div>
    </div></div>`);
  expect(await evaluate(`JSON.stringify((()=>{
    const scroller=document.getElementById('scroll'),target=document.getElementById('target'),result=[];
    target.scrollIntoView({block:'nearest',container:'nearest'});result.push([scroller.scrollTop,scrollY]);
    scroller.scrollTop=0;target.scrollIntoView({block:'start'});result.push([scroller.scrollTop,scrollY,target.getBoundingClientRect().top]);
    return result;
  })())`)).toBe(JSON.stringify([[80,0],[160,602,0]]));
});

test("audio and video expose a live controlsList on the shared media prototype", async () => {
  await load("<audio></audio><video></video>");
  expect(await evaluate(`(() => {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "controlsList");
    return ["audio", "video"].every(tag => {
      const media = document.querySelector(tag);
      const list = descriptor.get.call(media);
      media.controlsList = "nodownload";
      list.add("nofullscreen");
      if (media.getAttribute("controlslist") !== "nodownload nofullscreen") return false;
      media.setAttribute("controlslist", "noremoteplayback");
      return list === media.controlsList && list instanceof DOMTokenList &&
        list.length === 1 && list[0] === "noremoteplayback" &&
        list.supports("nofullscreen") && !list.supports("unknown");
    });
  })()`)).toBe(true);
});

test("anchor and area stringifiers read the current hyperlink URL", async () => {
  await load('<base href="https://links.test/docs/">');
  for (const tag of ["a", "area"]) {
    expect(await evaluate(`(() => {
      const link = document.createElement(${JSON.stringify(tag)});
      const empty = String(link);
      link.href = "../first";
      const first = String(link);
      link.setAttribute("href", "second#here");
      return JSON.stringify([empty, first, String(link)]);
    })()`)).toBe(JSON.stringify(["", "https://links.test/first", "https://links.test/docs/second#here"]));
  }
});

test("SVG script type reflects the attribute in both directions", async () => {
  await load("<svg><script></script></svg>");
  expect(await evaluate(`(() => {
    const script = document.querySelector("svg script");
    const initial = script.type;
    script.type = "application/json";
    const assigned = script.getAttribute("type");
    script.setAttribute("type", "text/plain");
    return JSON.stringify([initial, assigned, script.type]);
  })()`)).toBe(JSON.stringify(["", "application/json", "text/plain"]));
});

test("SVG filter input and result strings retain identity and reflect their own attribute", async () => {
  await load("<svg><filter><feBlend/><feOffset/></filter></svg>");
  expect(await evaluate(`(() => {
    const blend = document.querySelector("feBlend"), offset = document.querySelector("feOffset");
    return [[blend,"in1","in"],[blend,"in2","in2"],[offset,"result","result"]].every(([node,key,attr]) => {
      const value = node[key];
      if (!(value instanceof SVGAnimatedString) || value.baseVal !== "") return false;
      value.baseVal = 123;
      if (node.getAttribute(attr) !== "123") return false;
      node.setAttribute(attr, "SourceGraphic");
      return node[key] === value && value.animVal === "SourceGraphic";
    });
  })()`)).toBe(true);
});

test("convolution preserveAlpha exposes a live, branded SVGAnimatedBoolean", async () => {
  await load("<svg><filter><feConvolveMatrix/></filter></svg>");
  expect(await evaluate(`(() => {
    const e = document.querySelector("feConvolveMatrix"), flag = e.preserveAlpha;
    if (!(flag instanceof SVGAnimatedBoolean) || flag.baseVal !== false) return false;
    flag.baseVal = "false";
    if (e.getAttribute("preserveAlpha") !== "true" || flag.animVal !== true) return false;
    e.setAttribute("preserveAlpha", "false");
    if (flag !== e.preserveAlpha || flag.baseVal !== false) return false;
    try { Object.getOwnPropertyDescriptor(SVGAnimatedString.prototype,"baseVal").get.call(flag); }
    catch (error) { return error instanceof TypeError; }
    return false;
  })()`)).toBe(true);
});

test("synthetic popstate bubbles with its original page state and EventInit flags", async () => {
  await load("<main><button></button></main>");
  expect(await evaluate(`(() => {
    const state = {}, button = document.querySelector("button");
    const event = new PopStateEvent("popstate", {bubbles:true, cancelable:true, composed:true, state});
    let seen;
    button.parentNode.addEventListener("popstate", e => { seen = e; e.preventDefault(); });
    return !button.dispatchEvent(event) && seen === event && seen.state === state &&
      event instanceof PopStateEvent && event instanceof Event && event.composed;
  })()`)).toBe(true);
});

test("takeRecords exposes read-only records with stable static NodeLists", async () => {
  await load("<main></main>");
  expect(await evaluate(`(() => {
    const target = document.querySelector("main"), child = document.createElement("p");
    const observer = new MutationObserver(() => {});
    observer.observe(target, {childList:true});
    target.appendChild(child);
    const [record] = observer.takeRecords();
    child.remove();
    observer.disconnect();
    return record instanceof MutationRecord && record.target === target &&
      !Reflect.set(record, "target", child) && record.addedNodes instanceof NodeList &&
      record.addedNodes === record.addedNodes && record.addedNodes.item(0) === child &&
      record.removedNodes instanceof NodeList && record.removedNodes.length === 0;
  })()`)).toBe(true);
});

test("MutationObserver prototype methods work on observer subclasses and reject unrelated receivers", async () => {
  await load("<main></main>");
  expect(await evaluate(`(() => {
    class Observer extends MutationObserver {}
    const observer = new Observer(() => {}), proto = MutationObserver.prototype;
    if (!(observer instanceof Observer) || observer.observe !== proto.observe) return false;
    const target = document.querySelector("main");
    proto.observe.call(observer, target, {attributes:true});
    target.id = "changed";
    if (proto.takeRecords.call(observer)[0]?.target !== target) return false;
    proto.disconnect.call(observer);
    try { proto.takeRecords.call(Object.create(proto)); }
    catch (error) { return error instanceof TypeError; }
    return false;
  })()`)).toBe(true);
});

test("client rect collections expose indexed snapshots of page DOMRects", async () => {
  await load("<div>rect</div>");
  expect(await evaluate(`(() => {
    const div = document.querySelector("div"), list = div.getClientRects(), range = document.createRange();
    range.selectNode(div);
    return [list instanceof DOMRectList, Array.isArray(list), list.item(0) instanceof DOMRect,
      list.item(0) === list[0], [...list][0] === list[0], list.item(1),
      document.createElement("div").getClientRects().length, range.getClientRects() instanceof DOMRectList];
  })()`)).toEqual([true,false,true,true,true,null,0,true]);
});

test("bounding rectangles are mutable page DOMRect snapshots", async () => {
  await load('<div style="width:24px">rect</div>');
  expect(await evaluate(`(() => {
    const div = document.querySelector("div"), range = document.createRange();
    range.selectNodeContents(div);
    const rect = div.getBoundingClientRect();
    rect.x = 12;
    rect.width = -4;
    return [rect instanceof DOMRect, rect.left, rect.right, rect.toJSON().width,
      div.getBoundingClientRect().width, range.getBoundingClientRect() instanceof DOMRect];
  })()`)).toEqual([true,8,12,-4,24,true]);
});

test("Selection methods operate on the document selection through its public prototype", async () => {
  await load("<p>selected</p>");
  expect(await evaluate(`(() => {
    const selection = document.getSelection(), proto = Selection.prototype;
    if (!(selection instanceof Selection) || selection !== window.getSelection()) return false;
    const text = document.querySelector("p").firstChild;
    if (selection.baseNode !== null || selection.extentNode !== null) return false;
    selection.setBaseAndExtent(text, 6, text, 2);
    if (selection.baseNode !== text || selection.extentNode !== text ||
        selection.baseOffset !== 6 || selection.extentOffset !== 2) return false;
    proto.selectAllChildren.call(selection, document.querySelector("p"));
    if (proto.toString.call(selection) !== "selected" || selection.rangeCount !== 1) return false;
    try { proto.removeAllRanges.call(Object.create(proto)); }
    catch (error) { return error instanceof TypeError && selection.rangeCount === 1; }
    return false;
  })()`)).toBe(true);
});

test("MediaQueryListEvent reflects its init dictionary and dispatches as an Event", async () => {
  await load("<main></main>");
  expect(await evaluate(`(() => {
    const initial = new MediaQueryListEvent("other");
    if (initial.media !== "" || initial.matches || initial.type !== "other") return false;
    const event = new MediaQueryListEvent("change", {media:42, matches:1, cancelable:true});
    let seen;
    document.addEventListener("change", e => { seen = e; e.preventDefault(); });
    return !document.dispatchEvent(event) && seen === event && seen instanceof Event &&
      seen instanceof MediaQueryListEvent && seen.media === "42" && seen.matches === true;
  })()`)).toBe(true);
});

test("window and document expose the same branded Location with an illegal constructor", async () => {
  await load("<p>location</p>");
  expect(await evaluate(`(() => {
    if (document.location !== location || Object.getPrototypeOf(location) !== Location.prototype ||
        !(location instanceof Location) || Object.prototype.toString.call(location) !== "[object Location]" ||
        String(location) !== document.URL) return false;
    try { new Location(); }
    catch (error) { return error instanceof TypeError; }
    return false;
  })()`)).toBe(true);
});

test("document.location forwards writes to href and is unforgeable on each document",async()=>{
  await load("<p>location</p>");
  expect(await evaluate(`(() => {
    const detached=new Document(), desc=Object.getOwnPropertyDescriptor(document,'location');
    let error;
    try { detached.location='#other'; } catch (e) { error=e instanceof TypeError; }
    document.location='#here';
    return [desc.enumerable,desc.configurable,Object.hasOwn(Document.prototype,'location'),
      Object.hasOwn(detached,'location'),detached.location,error];
  })()`)).toEqual([true,false,false,true,null,true]);
  await eventually("location.hash","#here");
});

test("window numeric indices return the same child windows as frames and contentWindow", async () => {
  await load('<iframe srcdoc="<p>first</p>"></iframe><iframe src="data:text/html,second"></iframe>');
  expect(await evaluate(`(() => {
    const list = document.querySelectorAll("iframe");
    return self[0] === list[0].contentWindow && self[1] === frames[1] &&
      self[1] === list[1].contentWindow && typeof self[1].postMessage === "function" &&
      0 in self && self[2] === undefined;
  })()`)).toBe(true);
});

test("HTML boolean attributes reflect on their element interfaces", async () => {
  await load("");
  expect(await evaluate(`[
    ["ol","reversed"], ["img","isMap"], ["form","noValidate"],
    ["script","noModule"], ["script","defer"]
  ].every(([tag, key]) => {
    const el = document.createElement(tag);
    const descriptor = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), key);
    if (!descriptor || el[key] !== false) return false;
    el[key] = "false";
    if (el.getAttribute(key) !== "" || !el[key]) return false;
    el[key] = 0;
    if (el.hasAttribute(key)) return false;
    el.setAttribute(key, "false");
    if (!el[key]) return false;
    try { descriptor.get.call(document.body); } catch (e) { return e instanceof TypeError; }
    return false;
  })`)).toBe(true);
});

test("requestSubmit reads formNoValidate from the chosen submit control", async () => {
  await load('<form><input required><button></button><input type="submit"></form>');
  expect(await evaluate(`(() => {
    const form = document.querySelector("form"), submissions = [];
    form.addEventListener("submit", event => {
      event.preventDefault();
      submissions.push(event.submitter.localName);
    });
    for (const control of form.querySelectorAll('button, input[type=submit]')) {
      if (!Object.hasOwn(Object.getPrototypeOf(control), "formNoValidate")) return ["missing interface"];
      control.formNoValidate = { toString() { throw new Error("Boolean conversion invoked toString"); } };
      form.requestSubmit(control);
      control.formNoValidate = false;
      form.requestSubmit(control);
    }
    return submissions;
  })()`)).toEqual(["button", "input"]);
});

test("SVG filter light sources expose live animated numbers", async () => {
  await load("<svg><fePointLight/><feDistantLight/><feSpotLight/></svg>");
  expect(await evaluate(`(() => {
    for (const [tag, keys] of [["fePointLight", ["x","y","z"]], ["feDistantLight", ["azimuth","elevation"]],
      ["feSpotLight", ["x","y","z","pointsAtX","pointsAtY","pointsAtZ","specularExponent","limitingConeAngle"]]]) {
      const el = document.querySelector(tag);
      for (const key of keys) {
        const value = el[key];
        if (!(value instanceof SVGAnimatedNumber) || value !== el[key]) return false;
        el.setAttribute(key, "2.5");
        if (value.animVal !== 2.5) return false;
        value.baseVal = -3;
        if (value.baseVal !== -3 || el.getAttribute(key) !== "-3") return false;
        try { value.baseVal = Infinity; return false; } catch (e) { if (!(e instanceof TypeError)) return false; }
      }
    }
    return true;
  })()`)).toBe(true);
});

test("SVG filter numeric parameters coexist with animated input and result strings", async () => {
  await load("<svg><feOffset/><feDisplacementMap/><feSpecularLighting/></svg>");
  expect(await evaluate(`(() => {
    for (const [tag, keys, initial] of [["feOffset", ["dx","dy"], 0],
      ["feDisplacementMap", ["scale"], 0], ["feSpecularLighting", ["specularConstant","specularExponent","surfaceScale"], 1]]) {
      const el = document.querySelector(tag);
      if (!(el.in1 instanceof SVGAnimatedString) || !(el.result instanceof SVGAnimatedString)) return false;
      for (const key of keys) {
        const value = el[key];
        if (!(value instanceof SVGAnimatedNumber) || value.baseVal !== initial) return false;
        value.baseVal = 2.5;
        if (el.getAttribute(key) !== "2.5") return false;
        el.removeAttribute(key);
        if (el[key] !== value || value.animVal !== initial) return false;
      }
    }
    return true;
  })()`)).toBe(true);
});

test("media volume converts finite values and emits volumechange once per change", async () => {
  await load('<video></video>');
  expect(await evaluate(`(() => {
    const video = document.querySelector("video"), failures = [];
    window.volumeEvents = 0;
    video.onvolumechange = () => volumeEvents++;
    video.volume = "0.5";
    video.volume = 0.5;
    for (const value of [-0.1, 1.1, Infinity, NaN, 1n]) {
      try { video.volume = value; } catch (error) { failures.push(error.name); }
    }
    return [video.volume, volumeEvents, failures];
  })()`)).toEqual([0.5, 0, ["IndexSizeError","IndexSizeError","TypeError","TypeError","TypeError"]]);
  await eventually('volumeEvents', 1);
});

test("changing playback mute preserves the markup default and queues volumechange only on transitions", async () => {
  await load('<video muted></video><audio></audio>');
  expect(await evaluate(`(() => {
    const video = document.querySelector("video"), audio = document.querySelector("audio");
    window.volumeChanges = [];
    for (const el of [video,audio]) el.addEventListener("volumechange", e =>
      volumeChanges.push(e.target.localName));
    video.muted = false;
    video.muted = false;
    audio.muted = true;
    return [video.muted, video.defaultMuted, video.cloneNode().muted,
      audio.muted, audio.defaultMuted, volumeChanges.length];
  })()`)).toEqual([false,true,true,true,false,0]);
  await eventually('volumeChanges.join(",")', 'video,audio');
});

test("audio and video reflect defaultMuted and disableRemotePlayback", async () => {
  await load('<video muted></video><audio></audio>');
  expect(await evaluate(`(() => {
    for (const el of document.querySelectorAll("audio,video")) {
      if (el.defaultMuted !== el.hasAttribute("muted")) return false;
      for (const [key, attr] of [["defaultMuted","muted"],["disableRemotePlayback","disableremoteplayback"]]) {
        el[key] = true;
        if (!el.hasAttribute(attr)) return false;
        el.removeAttribute(attr);
        if (el[key] !== false) return false;
        el.setAttribute(attr, "false");
        if (!el[key]) return false;
        el[key] = false;
        if (el.hasAttribute(attr)) return false;
      }
    }
    return true;
  })()`)).toBe(true);
});

test("video poster and playsInline reflect markup and follow document base changes", async () => {
  await load('<base href="/first/"><video poster="cover.jpg" playsinline></video>');
  expect(await evaluate(`(() => {
    const v = document.querySelector("video"), base = document.querySelector("base");
    if (v.poster !== "https://page.test/first/cover.jpg" || v.playsInline !== true) return false;
    v.playsInline = false;
    v.poster = "next cover.jpg";
    base.href = "/second/";
    if (v.hasAttribute("playsinline") || v.getAttribute("poster") !== "next cover.jpg" ||
        v.poster !== "https://page.test/second/next%20cover.jpg") return false;
    v.removeAttribute("poster");
    return v.poster === "" && !("poster" in document.createElement("audio")) &&
      !("playsInline" in document.createElement("div"));
  })()`)).toBe(true);
});

test("video layout dimensions reflect HTML integers independently of decoded dimensions", async () => {
  await load('<video width=" +320px" height="&#160;240"></video>');
  expect(await evaluate(`(() => {
    const v = document.querySelector("video");
    const result = [v.width, v.height, v.videoWidth, v.videoHeight];
    v.width = -1;
    v.height = 4294967303;
    result.push(v.getAttribute("width"), v.getAttribute("height"));
    try { v.height = 2n; } catch (error) { result.push(error instanceof TypeError); }
    return result;
  })()`)).toEqual([320, 0, 0, 0, "0", "7", true]);
});

test("intrinsic video dimension getters require an HTML video receiver", async () => {
  await load("<video></video><audio></audio>");
  expect(await evaluate(`(() => {
    const receivers = [document.querySelector("audio"), document.createElementNS("urn:test", "video"), {}];
    return ["videoWidth", "videoHeight"].every(key => {
      const {get} = Object.getOwnPropertyDescriptor(HTMLVideoElement.prototype, key);
      return get.call(document.querySelector("video")) === 0 && receivers.every(receiver => {
        try { get.call(receiver); } catch (error) { return error instanceof TypeError; }
        return false;
      });
    });
  })()`)).toBe(true);
});

test("media state and srcObject accessors reject non-media receivers", async () => {
  await load("<video></video><audio></audio>");
  expect(await evaluate(`(() => {
    const invalid = [document.body, document.createElementNS("urn:test", "audio"), {}];
    const failures = [];
    for (const key of ["readyState", "networkState", "error", "seekable", "played", "buffered", "srcObject"]) {
      const {get, set} = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, key);
      for (const accessor of set ? [get, set] : [get]) {
        for (const receiver of invalid) {
          try { accessor.call(receiver, null); } catch (e) { if (e instanceof TypeError) continue; }
          failures.push(key);
        }
      }
    }
    return failures;
  })()`)).toEqual([]);
});

test("canPlayType validates the receiver and converts its required MIME string once", async () => {
  await load("<video></video><audio></audio>");
  expect(await evaluate(`(() => {
    const video = document.querySelector("video"), method = video.canPlayType;
    let conversions = 0;
    const type = {toString() { conversions++; return "video/mp4"; }};
    const errors = [() => method.call(document.body, type), () => method.call(video),
      () => method.call(video, Symbol())].map(call => {
      try { call(); } catch (error) { return error instanceof TypeError; }
      return false;
    });
    return [...errors, method.call(document.querySelector("audio"), type), conversions,
      method.call(video, undefined)];
  })()`)).toEqual([true, true, true, "maybe", 1, ""]);
});

test("audio and video share reflected playback attributes on HTMLMediaElement", async () => {
  await load("<video></video><audio></audio>");
  expect(await evaluate(`(() => {
    for (const tag of ["video", "audio"]) {
      const el = document.querySelector(tag);
      for (const key of ["autoplay", "controls", "loop", "disableRemotePlayback"]) {
        if (!Object.hasOwn(HTMLMediaElement.prototype, key) || key in document.body) return false;
        el[key] = {};
        if (!el.hasAttribute(key) || !el[key]) return false;
        el[key] = false;
        if (el.hasAttribute(key)) return false;
      }
      el.preload = "MeTaDaTa";
      if (el.preload !== "metadata" || el.getAttribute("preload") !== "MeTaDaTa") return false;
      el.preload = "unknown";
      if (el.preload !== "auto" || "preload" in document.body) return false;
    }
    return true;
  })()`)).toBe(true);
});

test("crossOrigin reflects nullable CORS keywords on resource elements", async () => {
  await load("");
  expect(await evaluate(`(() => {
    const elements = ["audio", "video", "img", "script", "link"].map(tag => document.createElement(tag));
    for (const tag of ["image", "script", "feImage"]) elements.push(document.createElementNS("http://www.w3.org/2000/svg", tag));
    for (const el of elements) {
      if (el.crossOrigin !== null) return false;
      for (const raw of ["UsE-CredentiaLs", "", "unknown", "Anonymous"]) {
        el.crossOrigin = raw;
        if (el.getAttribute("crossorigin") !== raw ||
            el.crossOrigin !== (raw === "UsE-CredentiaLs" ? "use-credentials" : "anonymous")) return false;
      }
      el.crossOrigin = undefined;
      if (el.hasAttribute("crossorigin") || el.crossOrigin !== null) return false;
      el.setAttribute("crossorigin", "");
      el.crossOrigin = null;
      if (el.hasAttribute("crossorigin")) return false;
      try { el.crossOrigin = Symbol(); return false; } catch (e) { if (!(e instanceof TypeError)) return false; }
    }
    return true;
  })()`)).toBe(true);
});

test("window lifecycle handlers receive dispatched events and can be cleared", async () => {
  await load("");
  expect(await evaluate(`(() => {
    const failures = [];
    for (const type of ["afterprint", "beforeprint",
      "languagechange", "messageerror", "pagehide", "pageshow", "storage"]) {
      const key = "on" + type;
      let called = 0;
      if (window[key] !== null) failures.push(key);
      window[key] = function(event) { if (this === window && event.type === type) called++; };
      window.dispatchEvent(new Event(type));
      window[key] = null;
      window.dispatchEvent(new Event(type));
      if (called !== 1) failures.push(type);
    }
    return failures;
  })()`)).toEqual([]);
});

test("body and frameset share the owner window's hashchange handler", async () => {
  await load("");
  expect(await evaluate(`(() => {
    const body = document.body, other = document.createElement("body");
    const frameset = document.createElement("frameset");
    const inert = document.implementation.createHTMLDocument("").body;
    let calls = 0;
    function listener() { if (this === window) calls++; }
    other.onhashchange = listener;
    const shared = body.onhashchange === listener && frameset.onhashchange === listener &&
      window.onhashchange === listener;
    inert.onhashchange = listener;
    window.dispatchEvent(new Event("hashchange"));
    frameset.onhashchange = null;
    window.dispatchEvent(new Event("hashchange"));
    return [shared, inert.onhashchange === null, other.onhashchange === null, calls];
  })()`)).toEqual([true, true, true, 1]);
});

test("inline body window handlers follow attribute replacement and removal", async () => {
  await renderer.call("loadDocument", {url:"https://page.test/", contentType:"text/html",
    source:'<body onhashchange="window.calls=(window.calls||0)+1"></body>'});
  await renderer.call("whenLoaded");
  expect(await evaluate(`(() => {
    const fire = () => window.dispatchEvent(new Event("hashchange"));
    fire();
    const other = document.createElement("body");
    const code = "window.calls+=10";
    other.setAttribute("onhashchange", code);
    fire();
    window.onhashchange = () => window.calls += 100;
    other.setAttribute("onhashchange", code);
    fire();
    other.removeAttribute("onhashchange");
    fire();
    return [window.calls, window.onhashchange === null];
  })()`)).toEqual([21, true]);
});

test("media event content attributes run on their element and follow DOM edits", async () => {
  await load('<video onloadedmetadata="this.dataset.seen=event.type"></video><audio></audio>');
  expect(await evaluate(`(() => {
    const video = document.querySelector("video"), audio = document.querySelector("audio");
    video.dispatchEvent(new Event("loadedmetadata"));
    const source = "this.dataset.seen=event.type";
    audio.setAttribute("onplaying", source);
    audio.onplaying = () => { audio.dataset.seen = "replacement"; };
    audio.setAttribute("onplaying", source);
    audio.dispatchEvent(new Event("playing"));
    audio.removeAttribute("onplaying");
    return [video.dataset.seen, audio.dataset.seen, audio.onplaying === null];
  })()`)).toEqual(["loadedmetadata", "playing", true]);
});

test("global input and pointer handlers on window receive bubbling element events", async () => {
  await load("<input>");
  expect(await evaluate(`(() => {
    const input = document.querySelector("input"), failures = [];
    for (const type of ["input", "beforeinput", "pointerdown", "mousedown", "contextmenu", "wheel", "submit"]) {
      const key = "on" + type;
      let calls = 0;
      window[key] = function(event) {
        if (this === window && event.target === input && event.currentTarget === window) calls++;
      };
      input.dispatchEvent(new Event(type, {bubbles:true}));
      window[key] = null;
      input.dispatchEvent(new Event(type, {bubbles:true}));
      if (calls !== 1) failures.push(type);
    }
    return failures;
  })()`)).toEqual([]);
});

test("command handlers receive the event as it bubbles through element, document and window", async () => {
  await load('<div oncommand="window.calls.push(this===event.target)"></div>');
  expect(await evaluate(`(() => {
    window.calls = [];
    const target = document.querySelector("div");
    document.oncommand = function(event) { calls.push(this === document && event.target === target); };
    window.oncommand = function(event) { calls.push(this === window && event.target === target); };
    target.dispatchEvent(new Event("command", {bubbles:true}));
    return calls;
  })()`)).toEqual([true, true, true]);
});

test("gamepad connection handlers share the window listener through body and frameset", async () => {
  await load("");
  expect(await evaluate(`(() => {
    const frameset = document.createElement("frameset"), seen = [];
    for (const type of ["gamepadconnected", "gamepaddisconnected"]) {
      const key = "on" + type;
      document.body[key] = function(event) { seen.push(event.type, this === window); };
      if (frameset[key] !== window[key] || window[key] !== document.body[key]) return [];
      window.dispatchEvent(new Event(type));
      frameset[key] = null;
      window.dispatchEvent(new Event(type));
    }
    return seen;
  })()`)).toEqual(["gamepadconnected", true, "gamepaddisconnected", true]);
});

test("motion and orientation handlers are window-only in secure contexts", async () => {
  for (const protocol of ["https", "http"]) {
    await renderer.call("loadDocument", {url: protocol + "://device.test/", contentType: "text/html", source: "<body>"});
    await renderer.call("whenLoaded");
    expect(await evaluate(`(() => {
      const failures = [];
      for (const type of ["devicemotion", "deviceorientation", "deviceorientationabsolute"]) {
        const key = "on" + type;
        if ((key in window) !== isSecureContext || key in document.body) failures.push(key);
        if (!isSecureContext) continue;
        let count = 0;
        window[key] = function(event) { if (event.target === window && this === window) count++; };
        window.dispatchEvent(new Event(type));
        window[key] = null;
        window.dispatchEvent(new Event(type));
        if (count !== 1) failures.push(type);
      }
      return failures;
    })()`)).toEqual([]);
  }
});

test("extended global handlers bubble while installation handlers belong to window", async () => {
  await load("<div></div>");
  expect(await evaluate(`(() => {
    const element = document.querySelector("div"), failures = [];
    for (const type of ["contentvisibilityautostatechange", "scrollsnapchange", "scrollsnapchanging",
      "mousewheel", "beforexrselect", "appinstalled", "beforeinstallprompt"]) {
      const key = "on" + type, windowOnly = type === "appinstalled" || type === "beforeinstallprompt";
      const targets = windowOnly ? [window] : [element, document, window];
      if (windowOnly && (key in element || key in document)) failures.push(key);
      const seen = [];
      for (const target of targets) {
        if (target[key] !== null) failures.push(key);
        target[key] = function() { seen.push(this); };
      }
      targets[0].dispatchEvent(new Event(type, {bubbles:true}));
      if (seen.length !== targets.length || seen.some((target, i) => target !== targets[i])) failures.push(type);
      for (const target of targets) target[key] = null;
    }
    return failures;
  })()`)).toEqual([]);
});

test("legacy clipboard and fullscreen handlers receive and release listeners", async () => {
  await load("<div></div>");
  expect(await evaluate(`(() => {
    const failures = [];
    for (const type of ["beforecopy", "beforecut", "beforepaste", "webkitfullscreenchange", "webkitfullscreenerror"]) {
      const targets = type.startsWith("webkit") ? [document] : [document.createElementNS("urn:test", "x"), document];
      for (const target of targets) {
        const key = "on" + type;
        let hits = 0;
        if (target[key] !== null) failures.push(key);
        target[key] = function() { if (this === target) hits++; };
        target.dispatchEvent(new Event(type));
        target[key] = null;
        target.dispatchEvent(new Event(type));
        if (hits !== 1) failures.push(type);
      }
    }
    return failures;
  })()`)).toEqual([]);
});

test("search and secure raw pointer handlers follow their interface and context", async () => {
  for (const protocol of ["http", "https"]) {
    await renderer.call("loadDocument", {url: protocol + "://input.test/", contentType:"text/html",
      source:'<div onpointerrawupdate="window.rawHits++"></div>'});
    await renderer.call("whenLoaded");
    expect(await evaluate(`(() => {
      window.rawHits = 0;
      const html = document.querySelector("div"), foreign = document.createElementNS("urn:test", "x");
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      const math = document.createElementNS("http://www.w3.org/1998/Math/MathML", "math");
      const exposed = [window, document, html, svg, math].every(o => ("onpointerrawupdate" in o) === isSecureContext);
      html.dispatchEvent(new Event("pointerrawupdate"));
      let hits = 0;
      for (const target of [foreign, document, window]) target.onsearch = () => hits++;
      document.body.appendChild(foreign);
      foreign.dispatchEvent(new Event("search", {bubbles:true}));
      return [exposed, "onpointerrawupdate" in foreign, rawHits, hits];
    })()`)).toEqual([true, false, protocol === "https" ? 1 : 0, 3]);
  }
});

test("videos preserve zero dimensions from HTML attributes and CSS", async () => {
  await load('<video width="0"></video><video height="0"></video><video style="width:0;height:0"></video>');
  expect(await evaluate('Array.from(document.querySelectorAll("video"), v => [v.clientWidth, v.clientHeight])'))
    .toEqual([[0, 150], [300, 0], [0, 0]]);
});

test("videos overflow narrow containers unless CSS constrains their width", async () => {
  await load('<div style="width:100px"><video width="200" height="80"></video>' +
    '<video width="200" height="80" style="max-width:100%"></video></div>');
  expect(await evaluate('Array.from(document.querySelectorAll("video"), v => [v.clientWidth, v.clientHeight])'))
    .toEqual([[200, 80], [100, 80]]);
});

test("video percentage height constraints use the containing height", async () => {
  await load('<div style="width:400px;height:120px"><video style="height:100px;max-height:50%"></video>' +
    '<video style="height:20px;min-height:50%"></video></div>');
  expect(await evaluate('Array.from(document.querySelectorAll("video"), v => v.clientHeight)'))
    .toEqual([60, 60]);
});

test("a video maximum preserves a definite opposite dimension", async () => {
  await load('<video style="width:200px;height:100px;aspect-ratio:2;max-height:50px"></video>' +
    '<video style="width:200px;height:100px;aspect-ratio:2;max-width:80px"></video>');
  expect(await evaluate('Array.from(document.querySelectorAll("video"), v => [v.clientWidth, v.clientHeight])'))
    .toEqual([[200, 50], [80, 100]]);
});

test("SVG viewportElement follows the nearest viewport through reparenting", async () => {
  await load('<svg id="outer"><symbol id="symbol"><g><path id="path"/></g></symbol><image id="image"/></svg>');
  expect(await evaluate(`(() => {
    const outer = document.getElementById("outer"), symbol = document.getElementById("symbol");
    const image = document.getElementById("image"), path = document.getElementById("path");
    const initial = path.viewportElement === symbol && path.ownerSVGElement === outer;
    image.appendChild(path);
    const moved = path.viewportElement === image && image.viewportElement === outer;
    path.remove();
    return [initial, moved, path.viewportElement === null, outer.viewportElement === null];
  })()`)).toEqual([true, true, true, true]);
});

test("HTML and SVG images reflect decoding keywords without rewriting attribute text", async () => {
  await load('<img><svg><image/></svg>');
  expect(await evaluate(`(() => {
    const failures = [];
    for (const image of document.querySelectorAll("img, image")) {
      if (image.decoding !== "auto") failures.push("default");
      for (const raw of ["AsYnC", "SYNC", "auto", "", "unrecognized"]) {
        image.decoding = raw;
        const keyword = raw.toLowerCase();
        if (image.getAttribute("decoding") !== raw ||
            image.decoding !== (keyword === "async" || keyword === "sync" ? keyword : "auto")) failures.push(raw);
      }
    }
    return failures;
  })()`)).toEqual([]);
});

test("SVG href wrappers stay live across plain and XLink attribute changes", async () => {
  await load("<svg></svg>");
  expect(await evaluate(`(() => {
    const ns = "http://www.w3.org/1999/xlink";
    return ["use","image","script","pattern","mpath","textPath","linearGradient","radialGradient","feImage","filter"].every(tag => {
      const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
      const href = node.href;
      if (!(href instanceof SVGAnimatedString) || href.baseVal !== "") return false;
      node.setAttributeNS(ns, "xlink:href", "#old");
      if (href.animVal !== "#old") return false;
      href.baseVal = "#updated";
      if (node.hasAttribute("href") || node.getAttributeNS(ns, "href") !== "#updated") return false;
      node.setAttribute("href", "");
      if (href !== node.href || href.baseVal !== "") return false;
      href.baseVal = "#plain";
      node.removeAttribute("href");
      return href.animVal === "#updated";
    });
  })()`)).toBe(true);
});

test("component transfer functions share live animated numbers across color channels", async () => {
  await load("<svg></svg>");
  expect(await evaluate(`(() => {
    for (const tag of ["feFuncR", "feFuncG", "feFuncB", "feFuncA"]) {
      const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
      for (const [key, initial] of Object.entries({slope:1, intercept:0, amplitude:1, exponent:1, offset:0})) {
        const number = el[key];
        if (!(number instanceof SVGAnimatedNumber) || number.baseVal !== initial) return false;
        number.baseVal = 0.25;
        if (el.getAttribute(key) !== "0.25" || number.animVal !== 0.25) return false;
        el.removeAttribute(key);
        if (el[key] !== number || number.animVal !== initial) return false;
      }
    }
    return true;
  })()`)).toBe(true);
});

test("filter primitive numbers reflect attributes and restore their defaults", async () => {
  await load("<svg></svg>");
  expect(await evaluate(`(() => {
    const defaults = {feDropShadow:{dx:2, dy:2}, feTurbulence:{seed:0},
      feConvolveMatrix:{bias:0, divisor:1}, feDiffuseLighting:{surfaceScale:1, diffuseConstant:1}};
    const failures = [];
    for (const [tag, values] of Object.entries(defaults)) {
      const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
      for (const [key, initial] of Object.entries(values)) {
        const number = node[key];
        if (!(number instanceof SVGAnimatedNumber) || number.baseVal !== initial) { failures.push(key); continue; }
        number.baseVal = 0;
        if (node.getAttribute(key) !== "0" || number.animVal !== 0) failures.push(key);
        node.setAttribute(key, "1.5");
        if (number.baseVal !== 1.5) failures.push(key);
        node.removeAttribute(key);
        if (node[key] !== number || number.animVal !== initial) failures.push(key);
      }
    }
    return failures;
  })()`)).toEqual([]);
});

test("turbulence octave count reflects signed integers and defaults to one", async () => {
  await load("<svg></svg>");
  expect(await evaluate(`(() => {
    const node = document.createElementNS("http://www.w3.org/2000/svg", "feTurbulence");
    const count = node.numOctaves;
    const result = [count instanceof SVGAnimatedInteger, count.baseVal];
    for (const raw of [" +4 ", "-2", "3x", "2147483648"]) {
      node.setAttribute("numOctaves", raw);
      result.push(count.animVal);
    }
    count.baseVal = 4294967299.5;
    result.push(node.getAttribute("numOctaves"));
    node.removeAttribute("numOctaves");
    return [...result, count === node.numOctaves, count.baseVal];
  })()`)).toEqual([true, 1, 4, -2, 1, 1, "3", true, 1]);
});

test("convolution targets are independent live integers even with an explicit kernel order", async () => {
  await load("<svg></svg>");
  expect(await evaluate(`(() => {
    const filter = document.createElementNS("http://www.w3.org/2000/svg", "feConvolveMatrix");
    filter.setAttribute("order", "5 7");
    const x = filter.targetX, y = filter.targetY;
    const defaults = [x.baseVal, y.baseVal];
    x.baseVal = 3.8;
    filter.setAttribute("targetY", "2");
    const values = [filter.getAttribute("targetX"), y.animVal];
    filter.removeAttribute("targetY");
    return [...defaults, ...values, y.baseVal, x.animVal, x === filter.targetX, y instanceof SVGAnimatedInteger];
  })()`)).toEqual([0, 0, "3", 2, 0, 3, true, true]);
});

test("gradient stop offset reflects numbers and percentages through a live scalar", async () => {
  await load("<svg></svg>");
  expect(await evaluate(`(() => {
    const stop = document.createElementNS("http://www.w3.org/2000/svg", "stop");
    const offset = stop.offset, values = [offset instanceof SVGAnimatedNumber, offset.baseVal];
    for (const raw of [" 25% ", "250%", "-0.5", "5e1%", "2.", "2x", "3 %", "1e99"]) {
      stop.setAttribute("offset", raw);
      values.push(offset.animVal);
    }
    offset.baseVal = 0.75;
    values.push(stop.getAttribute("offset"));
    stop.removeAttribute("offset");
    return [...values, stop.offset === offset, offset.baseVal];
  })()`)).toEqual([true, 0, 0.25, 2.5, -0.5, 0.5, 0, 0, 0, 0, "0.75", true, 0]);
});

test("ShadowRoot onslotchange receives slot assignment events and preserves listener order", async () => {
  await load('<div id="host"></div>');
  await evaluate(`(() => {
    const host = document.querySelector("#host"), root = host.attachShadow({mode:"open"});
    const slot = document.createElement("slot");
    root.appendChild(slot);
    window.slotEvents = [];
    if (Object.getPrototypeOf(root) !== ShadowRoot.prototype || root.onslotchange !== null) throw Error("prototype");
    root.onslotchange = () => slotEvents.push("old");
    root.addEventListener("slotchange", () => slotEvents.push("listener"));
    root.onslotchange = function(event) { slotEvents.push(this === root && event.target === slot ? "new" : "wrong target"); };
    host.appendChild(document.createElement("span"));
  })()`);
  await eventually('slotEvents.join(",")', "new,listener");
  await evaluate('document.querySelector("#host").shadowRoot.onslotchange = null; document.querySelector("#host").firstChild.remove()');
  await eventually('slotEvents.join(",")', "new,listener,listener");
});

test("window screen coordinates expose the virtual origin and independently replaceable aliases", async () => {
  await load("");
  expect(await evaluate(`(() => {
    const initial = [screenX, screenLeft, screenY, screenTop];
    window.scrollTo(0, 50);
    window.screenX = 11;
    window.screenTop = 23;
    return [...initial, screenX, screenLeft, screenY, screenTop];
  })()`)).toEqual([0, 0, 0, 0, 11, 0, 0, 23]);
});

test("video picture-in-picture preference reflects markup and its handlers are video-specific", async () => {
  await load("<video disablepictureinpicture></video><audio></audio>");
  expect(await evaluate(`(() => {
    const video = document.querySelector("video"), audio = document.querySelector("audio");
    const results = [video.disablePictureInPicture, "disablePictureInPicture" in audio];
    video.disablePictureInPicture = false;
    results.push(video.hasAttribute("disablepictureinpicture"));
    video.disablePictureInPicture = "false";
    results.push(video.getAttribute("disablepictureinpicture"));
    for (const type of ["enterpictureinpicture", "leavepictureinpicture"]) {
      const key = "on" + type;
      results.push(video[key], key in audio);
      video[key] = function(e) { results.push(this === video && e.target === video); };
      video.dispatchEvent(new Event(type));
      video[key] = null;
      video.dispatchEvent(new Event(type));
    }
    return results;
  })()`)).toEqual([true, false, false, "", null, false, true, null, false, true]);
});

test("documents and shadow roots report the unavailable picture-in-picture backend", async () => {
  await load("<div></div>");
  expect(await evaluate(`(() => {
    const root = document.querySelector("div").attachShadow({mode:"closed"});
    const results = [document.pictureInPictureEnabled, document.pictureInPictureElement, root.pictureInPictureElement];
    for (const [prototype, key, other] of [
      [Document.prototype, "pictureInPictureEnabled", root],
      [Document.prototype, "pictureInPictureElement", root],
      [ShadowRoot.prototype, "pictureInPictureElement", document],
    ]) {
      const descriptor = Object.getOwnPropertyDescriptor(prototype, key);
      results.push(descriptor.set === undefined);
      try { descriptor.get.call(other); results.push(false); } catch(e) { results.push(e instanceof TypeError); }
    }
    return results;
  })()`)).toEqual([false, null, null, true, true, true, true, true, true]);
});

test("SVG animation targets follow parent, local fragments, and changes of tree scope", async () => {
  await load('<svg><g><animate/></g><rect id="x y"/></svg><div id="host"></div>');
  expect(await evaluate(`(() => {
    const a = document.querySelector("animate"), group = a.parentElement, rect = document.querySelector("rect");
    const result = [a.targetElement === group];
    a.setAttributeNS("http://www.w3.org/1999/xlink", "xlink:href", "#x%20y");
    result.push(a.targetElement === rect);
    a.setAttribute("href", "https://other.test/#x%20y");
    result.push(a.targetElement === null);
    a.setAttribute("href", "#host");
    result.push(a.targetElement === null);
    a.setAttribute("href", "");
    result.push(a.targetElement === group);
    const root = document.querySelector("#host").attachShadow({mode:"closed"});
    root.appendChild(group); a.removeAttribute("href");
    result.push(a.targetElement === null);
    root.appendChild(rect); result.push(a.targetElement === rect);
    group.remove(); result.push(a.targetElement === null);
    return result;
  })()`)).toEqual(Array(8).fill(true));
});

test("SVG animation handler properties listen to the corresponding SMIL event names", async () => {
  await load("<svg><animate/></svg>");
  expect(await evaluate(`(() => {
    const node = document.querySelector("animate"), calls = [];
    for (const name of ["begin", "repeat", "end"]) {
      const prop = "on" + name, type = name + "Event";
      if (node[prop] !== null) return false;
      node[prop] = () => calls.push("old");
      node.addEventListener(type, () => calls.push("listener"));
      node[prop] = function(e) { calls.push(this === node ? e.type : "wrong target"); };
      node.dispatchEvent(new Event(name));
      node.dispatchEvent(new Event(type));
      node[prop] = null;
      node.dispatchEvent(new Event(type));
    }
    return calls;
  })()`)).toEqual(["beginEvent","listener","listener","repeatEvent","listener","listener","endEvent","listener","listener"]);
});

test("SVG geometry elements inherit a live pathLength with strict number parsing", async () => {
  await load("");
  expect(await evaluate(`(() => {
    const failures = [];
    for (const tag of ["path","line","rect","circle","ellipse","polygon","polyline"]) {
      const shape = document.createElementNS("http://www.w3.org/2000/svg", tag);
      const length = shape.pathLength;
      if (!(length instanceof SVGAnimatedNumber) || length.baseVal !== 0) failures.push(tag);
      for (const [raw, value] of [[" -4 ",-4],["3e1",30],["10%",0],["2x",0],["1e99",0]]) {
        shape.setAttribute("pathLength", raw);
        if (length.animVal !== value) failures.push(raw);
      }
      length.baseVal = 2.5;
      if (shape.getAttribute("pathLength") !== "2.5" || shape.pathLength !== length) failures.push(tag);
    }
    return failures;
  })()`)).toEqual([]);
});

test("subtitle lists convert lookup IDs once before searching and distinguish empty cue IDs", async () => {
  await load("<video></video>");
  expect(await evaluate(`(() => {
    const video = document.querySelector("video"), list = video.textTracks, results = [];
    const track = video.addTextTrack("subtitles"), cue = new VTTCue(0,1,"caption");
    track.addCue(cue);
    const el = document.createElement("track");
    let reads = 0;
    const key = {toString() { reads++; el.id = "next"; video.appendChild(el); return "next"; }};
    results.push(list.getTrackById(key) === el.track, reads, list[0] === el.track, list.getTrackById("") === track);
    results.push(track.cues.getCueById("") === null);
    cue.id = "same";
    results.push(track.cues.getCueById("same") === cue);
    for (const bad of [()=>list.getTrackById(), ()=>track.cues.getCueById(Symbol()), ()=>list.getTrackById.call(track.cues,"same")]) {
      try { bad(); results.push(false); } catch(e) { results.push(e instanceof TypeError); }
    }
    return results;
  })()`)).toEqual([true,1,true,true,true,true,true,true,true]);
});

test("addTextTrack validates its receiver and converts arguments before adding a track", async () => {
  await load("<video></video>");
  expect(await evaluate(`(() => {
    const video = document.querySelector("video"), reads = [], errors = [];
    const value = text => ({ toString() { reads.push(text); return text; } });
    for (const run of [()=>video.addTextTrack(), ()=>video.addTextTrack.call(document.body,value("invalid receiver")),
      ()=>video.addTextTrack("other",value("invalid kind")), ()=>video.addTextTrack("metadata",Symbol(),value("invalid label"))]) {
      try { run(); errors.push(false); } catch(e) { errors.push(e instanceof TypeError); }
    }
    const before = video.textTracks.length;
    const track = video.addTextTrack(value("subtitles"),value("Subs"),value("en"));
    const other = video.addTextTrack("metadata",null,undefined);
    return [errors, before, reads, track.kind, track.label, track.language, other.label, other.language];
  })()`)).toEqual([[true,true,true,true],0,["subtitles","Subs","en"],"subtitles","Subs","en","null",""]);
});

test("WebVTT accepts open-ended cues and preserves the end time on failed writes", async () => {
  await load("<video></video>");
  expect(await evaluate(`(() => {
    const cue = new VTTCue(0, Infinity, "caption");
    const track = document.querySelector("video").addTextTrack("subtitles");
    track.addCue(cue);
    const results = [cue.endTime === Infinity, track.activeCues[0] === cue];
    cue.endTime = 2;
    cue.endTime = {valueOf() { return Infinity; }};
    for (const change of [()=>{cue.endTime = NaN}, ()=>{cue.endTime = -Infinity}, ()=>{cue.startTime = Infinity},
      ()=>new VTTCue(0, 1n, "x"), ()=>new VTTCue(0, 1, Symbol())]) {
      try { change(); results.push(false); } catch(e) { results.push(e instanceof TypeError); }
    }
    return [...results, cue.endTime === Infinity, cue.startTime === 0];
  })()`)).toEqual(Array(9).fill(true));
});

test("ClipboardItem snapshots representation names and resolves page Blobs", async () => {
  await load('');
  expect(await evaluate(`(async () => {
    const blob = new Blob(["hello"], {type:"application/custom"});
    const source = {"text/plain":"", "application/custom":Promise.resolve(blob)};
    const item = new ClipboardItem(source, {presentationStyle:"inline"});
    delete source["text/plain"];
    const empty = await item.getType("text/plain");
    let missing;
    try { await item.getType("unknown"); } catch (e) { missing = e.name; }
    return [item.types.join(","), item.types instanceof Array, Object.isFrozen(item.types),
      item.presentationStyle, empty instanceof Blob, empty.type, await empty.text(),
      await item.getType("application/custom") === blob, missing];
  })()`)).toEqual(["text/plain,application/custom",true,true,"inline",true,"text/plain","",true,"NotFoundError"]);
});

test("SVG conditional processing lists are live, indexed and preserve their attribute delimiters", async () => {
  await load('<svg><g systemLanguage="en, zh-TW" requiredExtensions="a b"></g></svg>');
  expect(await evaluate(`(() => {
    const g=document.querySelector("g"), langs=g.systemLanguage, ext=g.requiredExtensions;
    langs[0]="fr";
    ext.insertItemBefore("c",99);
    const result=[langs instanceof SVGStringList, langs===g.systemLanguage,
      langs.getItem(1), g.getAttribute("systemLanguage"), g.getAttribute("requiredExtensions")];
    g.setAttribute("systemLanguage","de");
    result.push(langs.length,langs.removeItem(0),Object.keys(ext).join(","));
    for (const tag of ["pattern","mask","animate"]) {
      const node=document.createElementNS("http://www.w3.org/2000/svg",tag);
      result.push(node.systemLanguage.initialize("en"),node.getAttribute("systemLanguage"));
    }
    try { langs[0]="bad"; } catch(e) { result.push(e.name); }
    return result;
  })()`)).toEqual([true,true,"zh-TW","fr,zh-TW","a b c",1,"de","0,1,2","en","en","en","en","en","en","IndexSizeError"]);
});

test("SVG preserveAspectRatio exposes stable live base and readonly animated values", async () => {
  await load('<svg></svg>');
  expect(await evaluate(`(() => {
    for (const tag of ["svg","image","feImage","view","symbol","marker","pattern"]) {
      const el=document.createElementNS("http://www.w3.org/2000/svg",tag);
      const pair=el.preserveAspectRatio, base=pair.baseVal, anim=pair.animVal;
      if (!(pair instanceof SVGAnimatedPreserveAspectRatio) || !(base instanceof SVGPreserveAspectRatio) ||
        pair!==el.preserveAspectRatio || base===anim || base.align!==6 || base.meetOrSlice!==1) return tag;
      base.align=base.SVG_PRESERVEASPECTRATIO_XMAXYMIN;
      base.meetOrSlice=base.SVG_MEETORSLICE_SLICE;
      if (el.getAttribute("preserveAspectRatio")!=="xMaxYMin slice" || anim.align!==4 || anim.meetOrSlice!==2) return tag;
      el.setAttribute("preserveAspectRatio","none");
      if (base.align!==1 || anim.meetOrSlice!==1) return tag;
      try { anim.align=2; return tag; } catch(e) { if(e.name!=="NoModificationAllowedError") return tag; }
      try { base.align=0; return tag; } catch(e) { if(e.name!=="NotSupportedError") return tag; }
    }
    return true;
  })()`)).toBe(true);
});

test("SVG viewBox retains live base and readonly animated rectangles across attribute changes", async () => {
  await load('<svg></svg>');
  expect(await evaluate(`(() => {
    for (const tag of ["svg","view","symbol","pattern","marker"]) {
      const el=document.createElementNS("http://www.w3.org/2000/svg",tag);
      const pair=el.viewBox, base=pair.baseVal, animated=pair.animVal;
      if (!(pair instanceof SVGAnimatedRect) || !(base instanceof DOMRect) || base===animated) return tag;
      el.setAttribute("viewBox","1,2 3e1 40");
      if (animated.right!==31 || base.toJSON().bottom!==42) return tag;
      base.width={valueOf(){el.setAttribute("viewBox","3 4 5 6"); return 12;}};
      if (el.getAttribute("viewBox")!=="3 4 12 6" || animated.width!==12) return tag;
      try { animated.height=9; return tag; } catch(e) { if(e.name!=="NoModificationAllowedError") return tag; }
      el.removeAttribute("viewBox");
      if (el.viewBox!==pair || pair.baseVal!==base || base.width!==0) return tag;
    }
    return true;
  })()`)).toBe(true);
});

test("changing viewBox.baseVal moves the painted SVG viewport", async () => {
  await load('<svg width="100" height="100" viewBox="0 0 100 100"><rect width="50" height="100" fill="red"/></svg>');
  const before = await renderer.call("screenshot");
  await evaluate('document.querySelector("svg").viewBox.baseVal.x = 50');
  expect(await renderer.call("screenshot")).not.toBe(before);
  await evaluate('document.querySelector("svg").setAttribute("viewBox","0 0 100 100")');
  expect(await renderer.call("screenshot")).toBe(before);
});

test("SVG point lists repaint after point edits and detach removed coordinates", async () => {
  await load('<svg width="100" height="100"><polygon points="0,0 80,0 0,80"/></svg>');
  const before=await renderer.call("screenshot");
  expect(await evaluate(`(() => {
    const el=document.querySelector("polygon"), list=el.points, animated=el.animatedPoints;
    const p=list.getItem(1); p.x=20;
    return [list instanceof SVGPointList,list[1]===p,animated[1].x,el.getAttribute("points")];
  })()`)).toEqual([true,true,20,"0,0 20,0 0,80"]);
  expect(await renderer.call("screenshot")).not.toBe(before);
  expect(await evaluate(`(() => {
    const el=document.querySelector("polygon"),list=el.points;
    const p=list.removeItem(1); p.x=80;list.insertItemBefore(p,1);
    const copy=list.appendItem(p);list.removeItem(3);
    let err;try {el.animatedPoints[0].x=1} catch(e){err=e.name}
    return [list.length,list[1]===p,copy!==p,err];
  })()`)).toEqual([3,true,true,"NoModificationAllowedError"]);
  expect(await renderer.call("screenshot")).toBe(before);
});

test("Happy DOM image accessors require an HTML image before converting input", async () => {
  await load('<img usemap="#first">');
  expect(await evaluate(`(() => {
    const image=document.querySelector("img"), {get,set}=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,"useMap");
    const result=[get.call(image)];
    set.call(image,"#second");
    result.push(image.getAttribute("usemap"));
    let conversions=0;
    for(const wrong of [document.body,document.createElementNS("urn:test","img")]){
      for(const fn of [get,set]){
        try { fn.call(wrong,{toString(){conversions++;return "#bad"}});result.push(false) }
        catch(e){ result.push(e instanceof TypeError) }
      }
      result.push(wrong.hasAttribute("usemap"));
    }
    return [...result,conversions];
  })()`)).toEqual(["#first","#second",true,true,false,true,true,false,0]);
});

test("reflected element attributes validate their receiver before converting the value", async () => {
  await load('<video></video><h6></h6>');
  expect(await evaluate(`(() => {
    const audio=document.createElement("audio"), video=document.querySelector("video");
    const width=Object.getOwnPropertyDescriptor(HTMLVideoElement.prototype,"width");
    width.set.call(video,321);
    let conversions=0;
    const errors=[];
    for(const fn of [width.get,width.set]){
      try {fn.call(audio,{valueOf(){conversions++;return 123}});errors.push(false)}
      catch(e){errors.push(e instanceof TypeError)}
    }
    const heading=document.querySelector("h6");
    heading.align="center";
    return [width.get.call(video),audio.getAttribute("width"),conversions,errors,heading.align];
  })()`)).toEqual([321,null,0,[true,true],"center"]);
});

test("preservesPitch uses per-media state and validates borrowed accessors", async () => {
  await load('<video></video><audio></audio>');
  expect(await evaluate(`(() => {
    const video=document.querySelector("video"), audio=document.querySelector("audio");
    const {get,set}=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,"preservesPitch");
    const results=[video.preservesPitch];
    video.preservesPitch=0;
    results.push(video.preservesPitch,audio.preservesPitch);
    video.preservesPitch={valueOf(){throw 1}};
    results.push(video.preservesPitch,video.hasAttribute("preservespitch"));
    for(const fn of [get,set]) {
      try {fn.call(document.body,true);results.push(false)} catch(e){results.push(e instanceof TypeError)}
    }
    return results;
  })()`)).toEqual([true,false,true,true,false,true,true]);
});

test("media rate setters preserve values on failed conversion and queue one event per change", async () => {
  await load('<video></video>');
  expect(await evaluate(`(() => {
    const video=document.querySelector("video");
    window.rateEvents=0;
    video.onratechange=() => rateEvents++;
    for(const key of ["defaultPlaybackRate","playbackRate"]) {
      video[key]="2";
      video[key]=2;
      for(const value of [NaN,Infinity,1n]) {
        try { video[key]=value; return false; } catch(e) { if(!(e instanceof TypeError)) return false; }
      }
      if(video[key]!==2) return false;
    }
    return rateEvents===0;
  })()`)).toBe(true);
  await eventually('rateEvents',2);
});

test("SVG shape lengths resolve percentages against the viewBox and write through to geometry", async () => {
  await load('<svg width="100" height="100" viewBox="0 0 200 100"><rect width="50%" height="50%"/></svg>');
  const before=await renderer.call("screenshot");
  expect(await evaluate(`(() => {
    const rect=document.querySelector("rect"), w=rect.width, h=rect.height;
    const result=[w instanceof SVGAnimatedLength,w===rect.width,w.baseVal.value,h.animVal.value];
    w.baseVal.value=40;
    result.push(rect.getAttribute("width"),w.animVal.value);
    rect.setAttribute("height","1IN");
    result.push(h.baseVal.value);
    try { w.animVal.value=10; } catch(e) { result.push(e.name); }
    return result;
  })()`)).toEqual([true,true,100,50,"20%",40,96,"NoModificationAllowedError"]);
  expect(await renderer.call("screenshot")).not.toBe(before);
});

test("SVG image, use and foreignObject expose live viewport-relative lengths", async () => {
  await load('<svg viewBox="0 0 240 80"><image/><use/><foreignObject/></svg>');
  expect(await evaluate(`Array.from(document.querySelector("svg").children).every(element =>
    ["x","y","width","height"].every(key => {
      const pair = element[key];
      if (!(pair instanceof SVGAnimatedLength) || pair !== element[key]) return false;
      element.setAttribute(key, "25%");
      if (pair.animVal.value !== (key === "x" || key === "width" ? 60 : 20)) return false;
      pair.baseVal.valueAsString = "12px";
      return element.getAttribute(key) === "12px" && pair.animVal.value === 12;
    }))`)).toBe(true);
});

test("SVG filter and mask regions restore percentage defaults after attribute removal", async () => {
  await load('<svg viewBox="0 0 240 80"><filter><feFlood/><feMerge><feMergeNode/></feMerge></filter><mask/></svg>');
  expect(await evaluate(`(() => {
    const svg = document.querySelector("svg");
    for (const el of svg.querySelectorAll("filter, mask, feFlood, feMerge")) {
      const outer = el.localName === "filter" || el.localName === "mask";
      for (const [i,key] of ["x","y","width","height"].entries()) {
        const pair = el[key], pct = i < 2 ? (outer ? -10 : 0) : (outer ? 120 : 100);
        if (pair.baseVal.valueAsString !== pct + "%" || el.hasAttribute(key)) return false;
        pair.baseVal.valueAsString = "7px";
        if (el.getAttribute(key) !== "7px" || pair.animVal.value !== 7) return false;
        el.removeAttribute(key);
        if (pair.animVal.value !== pct * (i % 2 ? 80 : 240) / 100) return false;
      }
    }
    return !("width" in svg.querySelector("feMergeNode"));
  })()`)).toBe(true);
});

test("SVG root and nested viewport lengths use the correct coordinate system", async () => {
  await load('<svg style="width:400px;height:160px" viewBox="0 0 240 80"><svg viewBox="0 0 30 50"/></svg>');
  expect(await evaluate(`(() => {
    const [outer,inner] = document.querySelectorAll("svg");
    const result = [outer.width.baseVal.valueAsString,outer.width.baseVal.value,outer.height.animVal.value,
      inner.width.baseVal.value,inner.height.baseVal.value];
    outer.removeAttribute("viewBox");
    result.push(inner.width.baseVal.value,inner.height.baseVal.value);
    inner.remove();
    try { inner.height.baseVal.value; } catch(e) { result.push(e.name); }
    return result;
  })()`)).toEqual(["100%",400,160,240,80,400,160,"NotSupportedError"]);
});

test("SVG paint server and marker lengths use their DOM defaults and viewport axes", async () => {
  await load('<svg viewBox="0 0 240 80"><linearGradient/><radialGradient cx="20%"/><pattern/><marker/></svg>');
  expect(await evaluate(`(() => {
    const [linear,radial,pattern,marker] = document.querySelector("svg").children;
    const result = [linear.x2.baseVal.value, radial.fx.baseVal.value, radial.fr.baseVal.valueAsString,
      pattern.width.baseVal.value, marker.markerWidth.baseVal.value];
    for (const key of ["refX","refY","markerWidth","markerHeight"]) {
      marker[key].baseVal.valueAsString = "25%";
      result.push(marker[key].animVal.value);
    }
    radial.fr.baseVal.valueAsString = "50%";
    return [...result, radial.fr.animVal.value === radial.r.baseVal.value];
  })()`)).toEqual([240,120,"0%",0,3,60,20,60,20,true]);
});

test("SVG textPath startOffset resolves percentages against viewport width", async () => {
  await load('<svg viewBox="0 0 240 80"><text><textPath/></text></svg>');
  expect(await evaluate(`(() => {
    const path = document.querySelector("textPath"), pair = path.startOffset;
    const result = [pair.baseVal.valueAsString];
    path.setAttribute("startOffset", "50%");
    result.push(pair.animVal.value);
    pair.baseVal.value = 60;
    return [...result, path.getAttribute("startOffset"), path.startOffset === pair];
  })()`)).toEqual(["0",120,"25%",true]);
});

test("SVG filter component pairs read and update a shared attribute", async () => {
  await load('<svg><filter><feDropShadow/><feGaussianBlur/></filter></svg>');
  expect(await evaluate(`(() => {
    const [drop,blur]=document.querySelector("filter").children;
    const x=drop.stdDeviationX,y=drop.stdDeviationY,result=[x.baseVal,blur.stdDeviationX.baseVal];
    drop.setAttribute("stdDeviation","3, 6");
    result.push(y.animVal);
    x.baseVal=6;
    result.push(drop.getAttribute("stdDeviation"));
    y.baseVal=8;
    result.push(drop.getAttribute("stdDeviation"),x===drop.stdDeviationX);
    drop.setAttribute("stdDeviation","3bad");
    return [...result,x.baseVal,y.animVal];
  })()`)).toEqual([2,0,6,"6","6 8",true,2,2]);
});

test("SVG setStdDeviation updates both live values without rewriting markup", async () => {
  await load('<svg><filter><feGaussianBlur/><feDropShadow stdDeviation="2"/></filter></svg>');
  expect(await evaluate(`Array.from(document.querySelector("filter").children).every(el => {
    const attr = el.getAttribute("stdDeviation"), x = el.stdDeviationX, y = el.stdDeviationY;
    el.setStdDeviation(3,8);
    try { el.setStdDeviation(1,Infinity); return false; } catch(e) { if (!(e instanceof TypeError)) return false; }
    if (el.getAttribute("stdDeviation") !== attr || x.baseVal !== 3 || y.animVal !== 8) return false;
    x.baseVal = 4;
    if (el.getAttribute("stdDeviation") !== "4 8") return false;
    el.setStdDeviation(1,2);
    el.setAttribute("stdDeviation","4 8");
    return x.animVal === 4 && y.baseVal === 8;
  })`)).toBe(true);
});

test("SVG convolution order separates attribute parsing from signed-long writes", async () => {
  await load('<svg><filter><feConvolveMatrix/></filter></svg>');
  expect(await evaluate(`(() => {
    const el=document.querySelector("feConvolveMatrix"), x=el.orderX, y=el.orderY;
    const result=[x instanceof SVGAnimatedInteger,x.baseVal,y.animVal];
    el.setAttribute("order","5.9+7,");
    result.push(x.baseVal,y.baseVal);
    x.baseVal=-2;
    result.push(el.getAttribute("order"),x.animVal);
    el.setAttribute("order",el.getAttribute("order"));
    result.push(x.baseVal,y.baseVal);
    y.baseVal=16777217;
    result.push(y.animVal);
    return result;
  })()`)).toEqual([true,3,3,5,7,"-2 7",-2,3,3,16777217]);
});

test("SVG filter number lists update from markup and detach removed items", async () => {
  await load('<svg><filter><feColorMatrix values="1 2,3"/></filter></svg>');
  expect(await evaluate(`(() => {
    const el=document.querySelector('feColorMatrix'), pair=el.values, list=pair.baseVal, animated=pair.animVal;
    const result=[pair instanceof SVGAnimatedNumberList,list instanceof SVGNumberList,animated[2].value];
    list[1].value=5; result.push(el.getAttribute('values'),animated[1].value);
    const removed=list.removeItem(1);removed.value=9;
    result.push(el.getAttribute('values'),list.appendItem(removed)===removed);
    el.setAttribute('values','10 11');removed.value=42;
    result.push(list.length,list[0].value,el.getAttribute('values'));
    try{animated[1].value=12}catch(e){result.push(e.name)}
    return result;
  })()`)).toEqual([true,true,3,"1 5 3",5,"1 3",true,2,10,"10 11","NoModificationAllowedError"]);
});

test("SVGTransform factories keep a live matrix and copy input matrix values", async () => {
  await load('<svg></svg>');
  expect(await evaluate(`(() => {
    const svg=document.querySelector("svg"), t=svg.createSVGTransform(), m=t.matrix;
    t.setRotate(90, 5, 2);
    const values=[t instanceof SVGTransform,t.type,t.angle,m===t.matrix,
      Math.round(m.e),Math.round(m.f)];
    const copy=svg.createSVGTransformFromMatrix(m);
    m.e=11;
    values.push(t.type,t.angle,copy.matrix.e!==11);
    t.setScale(2,3);t.setTranslate(4,5);
    try{t.setRotate(30,0,Infinity)}catch(e){values.push(e.name)}
    values.push(m.a,m.d,m.e,m.f,t.type);
    return values;
  })()`)).toEqual([true,4,90,true,7,-3,1,0,true,"TypeError",1,1,4,5,2]);
});

test("SVG transform list item edits update the painted element and protect animated matrices", async () => {
  await load('<svg width="100" height="50"><rect width="10" height="10" transform="translate(10 5)"/></svg>');
  const before=await renderer.call("screenshot");
  expect(await evaluate(`(() => {
    const el=document.querySelector("rect"),list=el.transform.baseVal,animated=el.transform.animVal[0];
    list[0].setTranslate(50,5);
    let error;try{animated.matrix.e=12}catch(e){error=e.name}
    return [list instanceof SVGTransformList, el.transform instanceof SVGAnimatedTransformList,
      animated.matrix.e,error,el.getAttribute("transform")];
  })()`)).toEqual([true,true,50,"NoModificationAllowedError","translate(50 5)"]);
  expect(await renderer.call("screenshot")).not.toBe(before);
  await evaluate('document.querySelector("rect").transform.baseVal[0].matrix.e=10');
  expect(await renderer.call("screenshot")).toBe(before);
});

test("window resize requests convert arguments and preserve frontend-owned tab and iframe sizes", async () => {
  await load('<iframe></iframe>');
  expect(await evaluate(`(() => {
    for (const target of [window, document.querySelector("iframe").contentWindow]) {
      const before=[target.innerWidth,target.innerHeight];
      for (const name of ["resizeTo","resizeBy"]) {
        const order=[];
        target[name]({valueOf(){order.push(1);return 0;}},{valueOf(){order.push(2);return 123;}});
        if(order.join()!=="1,2") return false;
        try { target[name](1); return false; } catch(e) { if(e.name!=="TypeError") return false; }
        try { target[name](1,1n); return false; } catch(e) { if(e.name!=="TypeError") return false; }
      }
      if(before[0]!==target.innerWidth || before[1]!==target.innerHeight) return false;
    }
    return true;
  })()`)).toBe(true);
});

test("OverconstrainedError retains its DOMException brand and read-only constraint", async () => {
  await load("<iframe></iframe>");
  expect(await evaluate(`(() => {
    const e=new OverconstrainedError("width","unsupported"), other=document.querySelector("iframe").contentWindow;
    const get=Object.getOwnPropertyDescriptor(other.OverconstrainedError.prototype,"constraint").get;
    const result=[e instanceof DOMException,e.name,e.message,e.code,get.call(e),new OverconstrainedError("height").message];
    for(const make of [()=>new OverconstrainedError(),()=>new OverconstrainedError(Symbol()),()=>get.call({})]){
      try{make();result.push("accepted");}catch(error){result.push(error.name);}
    }
    return result;
  })()`)).toEqual([true,"OverconstrainedError","unsupported",0,"width","","TypeError","TypeError","TypeError"]);
});

test("SVG text length lists use the viewport axis and keep item edits live", async () => {
  await load('<svg viewBox="0 0 200 100"><text dx="25% 3" dy="25%"></text></svg>');
  expect(await evaluate(`(() => {
    const text=document.querySelector("text"), list=text.dx.baseVal;
    const old=list[0], animated=text.dx.animVal[0];
    const result=[old.value,text.dy.baseVal[0].value];
    old.valueAsString="10%";
    result.push(text.getAttribute("dx"),animated.value);
    try { animated.value=5 } catch (e) { result.push(e.name) }
    text.setAttribute("dx","7");
    // SVG 2 synchronizes retained objects at the surviving indices.
    result.push(old===list[0],old.value);
    old.valueAsString="9";
    return [...result,list[0].value,text.getAttribute("dx")];
  })()`)).toEqual([50,25,"10% 3",20,"NoModificationAllowedError",true,7,9,"9"]);
});

test("picture-in-picture requests and exits reject asynchronously without a display backend", async () => {
  await load("<video></video>");
  await evaluate(`(async () => {
    const video = document.querySelector("video");
    const request = video.requestPictureInPicture();
    const again = video.requestPictureInPicture();
    const calls = [request, again, document.exitPictureInPicture(),
      video.requestPictureInPicture.call(document), document.exitPictureInPicture.call(video)];
    const outcomes = await Promise.allSettled(calls);
    globalThis.pipResult = JSON.stringify([request !== again, ...outcomes.map(r => r.reason?.name)]);
  })(); void 0`);
  await eventually("globalThis.pipResult", JSON.stringify([true, "NotSupportedError", "NotSupportedError",
    "InvalidStateError", "TypeError", "TypeError"]));
});

test("remote playback reports unavailable devices after the promise settles", async () => {
  await load("<video></video><audio></audio>");
  await evaluate(`(async () => {
    const v=document.querySelector("video"), remote=v.remote, order=[];
    const done = new Promise(resolve => {
      remote.watchAvailability(available => { order.push(available); resolve(); })
        .then(() => order.push("settled"));
    });
    await done;
    await remote.cancelWatchAvailability();
    const errors = await Promise.allSettled([remote.prompt(), remote.cancelWatchAvailability(12)]);
    v.disableRemotePlayback=true;
    errors.push(...await Promise.allSettled([remote.prompt(), remote.watchAvailability(()=>{}),
      remote.cancelWatchAvailability()]));
    globalThis.remoteResult=JSON.stringify([remote===v.remote, remote instanceof RemotePlayback,
      remote!==document.querySelector("audio").remote, remote.state,...order,...errors.map(r=>r.reason.name)]);
  })(); void 0`);
  await eventually("globalThis.remoteResult", JSON.stringify([true,true,true,"disconnected","settled",false,
    "InvalidAccessError","NotFoundError","InvalidStateError","InvalidStateError","InvalidStateError"]));
});

test("media key detachment and encrypted media event handlers respect their exposure", async () => {
  for (const secure of [true, false]) {
    await renderer.call("loadDocument", {url:(secure ? "https" : "http") + "://page.test/",
      source:"<video></video><audio></audio>", contentType:"text/html", status:200});
    await renderer.call("whenLoaded");
    expect(await evaluate(`(() => {
      const video=document.querySelector("video"), audio=document.querySelector("audio"), events=[];
      video.onencrypted=e=>events.push(e.type);
      audio.onwaitingforkey=e=>events.push(e.type);
      video.dispatchEvent(new Event("encrypted"));
      audio.dispatchEvent(new Event("waitingforkey"));
      return ["mediaKeys" in video,"setMediaKeys" in audio,...events];
    })()`)).toEqual([secure,secure,"encrypted","waitingforkey"]);
    if (secure) {
      await evaluate(`(async () => {
        const v=document.querySelector("video");
        const results=await Promise.allSettled([v.setMediaKeys(null),v.setMediaKeys(undefined),
          v.setMediaKeys(),v.setMediaKeys({}),v.setMediaKeys.call(document,null)]);
        globalThis.keyResult=JSON.stringify([v.mediaKeys,...results.map(r=>r.reason?.name ?? r.status)]);
      })(); void 0`);
      await eventually("globalThis.keyResult", JSON.stringify([null,"fulfilled","fulfilled",
        "TypeError","TypeError","TypeError"]));
    }
  }
});

test("encrypted events preserve initialization data across video event dispatch", async () => {
  await load("<video></video>");
  expect(await evaluate(`(() => {
    const data = new ArrayBuffer(4), video = document.querySelector("video");
    const e = new MediaEncryptedEvent("encrypted", {initDataType:"cenc", initData:data});
    const defaults = new MediaEncryptedEvent("encrypted");
    const results = [defaults.initData, defaults.initDataType];
    video.onencrypted = event => results.push(event === e, event.initData === data, event.initDataType);
    video.dispatchEvent(e);
    for (const initData of [new Uint8Array(4), {}, new ArrayBuffer(4,{maxByteLength:8})]) {
      try { new MediaEncryptedEvent("encrypted",{initData}); results.push(false); }
      catch(error) { results.push(error instanceof TypeError); }
    }
    return results;
  })()`)).toEqual([null,"",true,true,"cenc",true,true,true]);
});

test("empty MediaStreams have independent IDs, track snapshots and event targets", async () => {
  await load("");
  expect(await evaluate(`(() => {
    const s=new MediaStream(), copy=new MediaStream(s), clone=s.clone();
    const tracks=s.getTracks(); tracks.push(1);
    const r=[s instanceof EventTarget, s.active, new Set([s.id,copy.id,clone.id]).size,
      tracks instanceof Array,s.getAudioTracks().length,s.getVideoTracks().length,s.getTracks().length,
      s.getTrackById('missing'),new MediaStream(new Set()).active];
    s.onaddtrack=e=>r.push(e.target===s);s.dispatchEvent(new Event('addtrack'));
    for(const call of [()=>new MediaStream([{}]),()=>s.addTrack({}),()=>s.getTrackById(Symbol())]){
      try{call();r.push(false)}catch(e){r.push(e instanceof TypeError)}
    }
    return r;
  })()`)).toEqual([true,false,3,true,0,0,0,null,false,true,true,true,true]);
});

test("media stream track events require a genuine track", async () => {
  await load("");
  expect(await evaluate(`(() => {
    const result=[MediaStreamTrackEvent.length,MediaStreamTrackEvent.prototype instanceof Event];
    for (const options of [undefined, {}, {track:null}, {track:Object.create(MediaStreamTrack.prototype)}]) {
      try { new MediaStreamTrackEvent("addtrack",options); result.push(false); }
      catch(error) { result.push(error instanceof TypeError); }
    }
    return result;
  })()`)).toEqual([2,true,true,true,true,true]);
});

test("subtitle track and cue lists expose live enumerable read-only indices", async () => {
  await load("<video></video>");
  expect(await evaluate(`(() => {
    const v = document.querySelector("video"), tracks = v.textTracks;
    const track = v.addTextTrack("metadata");
    track.mode = "hidden";
    const cue = new VTTCue(0, 1, "caption"), cues = track.cues;
    track.addCue(cue);
    const flags = [tracks,cues].map(list => {
      const d = Object.getOwnPropertyDescriptor(list, "0");
      return [Object.keys(list), d?.value === list[0], d?.writable, d?.configurable];
    });
    track.removeCue(cue);
    return [flags, Object.hasOwn(cues,"0"), Object.keys(cues)];
  })()`)).toEqual([[[["0"],true,false,true],[["0"],true,false,true]],false,[]]);
});

test("media controlsList converts tokens with the string hint before reading membership", async () => {
  await load("<video></video>");
  expect(await evaluate(`(() => {
    const media = document.querySelector("video"), list = media.controlsList, hints = [];
    const token = { [Symbol.toPrimitive](hint) { hints.push(hint); list.value = "nodownload"; return "nodownload"; } };
    const found = list.contains(token);
    list.add(token);
    const supported = list.supports(token);
    list.replace(token, { toString() { return "nofullscreen"; }, valueOf() { return "wrong"; } });
    const replaced = list.value;
    media.controlsList = token;
    return [found, supported, replaced, list.value, hints];
  })()`)).toEqual([true,true,"nofullscreen","nodownload",["string","string","string","string","string"]]);
});

test("controlsList.item converts the index before reading the current tokens", async () => {
  await load('<video controlslist="old"></video>');
  expect(await evaluate(`(() => {
    const list = document.querySelector("video").controlsList;
    const token = list.item({valueOf() { list.value = "new"; return 0; }});
    let rejected = false;
    try { list.item(0n); } catch (error) { rejected = error instanceof TypeError; }
    return [token, list.item(2 ** 32), rejected];
  })()`)).toEqual(["new", "new", true]);
});

test("stylesheet and rule lists expose branded prototypes and live indexed getters", async () => {
  await load("<style>p { color:red }</style>");
  expect(await evaluate(`(() => {
    const sheets=document.styleSheets, rules=sheets[0].cssRules;
    const checks=[ [sheets,StyleSheetList], [rules,CSSRuleList] ].map(([list,C]) => {
      let wrong=false;
      try { C.prototype.item.call({},0); } catch(error) { wrong=error instanceof TypeError; }
      return list instanceof C && list.item===C.prototype.item && list.item(0)===list[0]
        && list.item(100)===null && Object.keys(list).includes("0") && wrong;
    });
    sheets[0].insertRule("a { color:blue }", 1);
    return [...checks,rules.length,rules[1]===rules.item(1)];
  })()`)).toEqual([true,true,2,true]);
});

test('ResizeObserver measures layout before transforms and delivers initial zero sizes', async () => {
  await load(`<section style="transform:scale(2);transform-origin:0 0">
    <div id="b" style="width:50.25px;height:20px;padding:3px;border:2px solid;transform:scale(2)"></div>
    <span id="s">inline</span><div id="h" hidden></div><i id="n" style="display:contents">hi</i>
    <div id="control" style="width:10px;height:1px"></div></section>`);
  await evaluate(`window.sizes = []; window.observer = new ResizeObserver(entries => {
    sizes.push(entries.map(e => [e.target.id,e.contentRect.width,e.contentRect.height,e.borderBoxSize[0].inlineSize]));
  });
  for (const id of ['b','s','h','n','control']) observer.observe(document.getElementById(id));`);
  await eventually('sizes.length', 1);
  expect(await evaluate('sizes[0]')).toEqual([
    ['b',50.25,20,60.25],['s',0,0,0],['h',0,0,0],['n',0,0,0],['control',10,1,10],
  ]);
  await evaluate(`document.querySelector('section').style.transform='scale(3)';
    document.getElementById('control').style.width='15px'`);
  await eventually('sizes.length', 2);
  expect(await evaluate('sizes[1]')).toEqual([['control',15,1,15]]);
  expect(await evaluate("document.getElementById('b').getBoundingClientRect().width")).toBe(361.5);
});

test('layout observers deliver document arrays and independent frozen threshold lists', async () => {
  await load('<div id="target" style="width:40px;height:60px"></div>');
  expect(await evaluate(`(async () => {
    const check = a => [Object.getPrototypeOf(a)===Array.prototype,a.constructor===Array,Object.isFrozen(a)];
    const result = await Promise.all([ResizeObserver,IntersectionObserver].map(C => new Promise(resolve => {
      const o = new C(entries => {o.disconnect();resolve(check(entries))});
      o.observe(document.getElementById('target'));
    })));
    const o = new IntersectionObserver(()=>{},{threshold:[.2,.3]});
    result.push(check(o.thresholds),check(o.takeRecords()),o.thresholds===o.thresholds,
      o.takeRecords()===o.takeRecords(),o.thresholds[0]);
    return result;
  })()`)).toEqual([[true,true,false],[true,true,false],[true,true,true],[true,true,false],false,false,Math.fround(.2)]);
});

test('IntersectionObserver converts threshold iterables once and distinguishes invalid numbers from range errors', async () => {
  await load('<div></div>');
  expect(await evaluate(`(() => {
    let reads = 0;
    const values = {get [Symbol.iterator]() { reads++; return function*(){ yield .3; yield .2; yield .2; }; }};
    const thresholds = threshold => new IntersectionObserver(()=>{}, {threshold}).thresholds;
    const result = [thresholds(values), reads, thresholds([]), thresholds(1.000000001)];
    for (const value of [NaN,Infinity,{},1n,Symbol(),-1,[2]]) {
      try { thresholds(value); } catch(e) { result.push([e.name, e instanceof window[e.name]]); }
    }
    return result;
  })()`)).toEqual([[Math.fround(.2),Math.fround(.2),Math.fround(.3)], 1, [0], [1],
    ...Array(5).fill(['TypeError',true]), ['RangeError',true], ['RangeError',true]]);
});

test("IntersectionObserver scrollMargin expands scroll clips separately from reported rootBounds", async () => {
  await load(`<div id="root" style="width:100px;height:80px;overflow:auto;position:relative">
    <div id="item" style="position:absolute;top:90px;left:0;width:40px;height:40px"></div></div>`);
  const probe = `(async () => {
    document.body.style.margin = '0';
    const root = document.getElementById('root'), item = document.getElementById('item');
    return Promise.all([{scrollMargin:'30px'}, {root, scrollMargin:'25%'},
      {root,scrollMargin:'10px',rootMargin:'5px'}, {root,scrollMargin:'-1.1px 2pt'},
      {root,scrollMargin:'1em'}].map(options => new Promise(resolve => {
        try {
          const observer = new IntersectionObserver(([e]) => {
            observer.disconnect();
            resolve([observer.scrollMargin,e.isIntersecting,e.intersectionRatio,e.rootBounds.y,e.rootBounds.height]);
          }, options);
          observer.observe(item);
        } catch (e) {resolve([e.name,e instanceof DOMException]);}
      })));
  })()`;
  expect(await evaluate(probe)).toEqual([
    ['30px 30px 30px 30px',true,.5,0,300],['25% 25% 25% 25%',true,.25,0,80],
    ['10px 10px 10px 10px',true,.125,-5,90],['-2px 2px -2px 2px',false,0,0,80],['SyntaxError',true],
  ]);
  await evaluate("document.getElementById('root').style.overflow = 'clip'");
  expect((await evaluate(probe)).slice(0,2)).toEqual([
    ['30px 30px 30px 30px',false,0,0,300],['25% 25% 25% 25%',false,0,0,80],
  ]);
});

test('layout observer option dictionaries reject invalid boxes and preserve conversion errors', async () => {
  await load('<div></div>');
  expect(await evaluate(`(() => {
    const target = document.querySelector('div'), ro = new ResizeObserver(()=>{}), result = [];
    const reason = {};
    for (const options of [null,1,'box',{}, {box:null},{box:undefined},{box:Symbol()},
      {box:{toString(){return 'content-box'}}}, {get box(){throw reason}}]) {
      try { ro.observe(target,options); result.push('ok'); }
      catch (e) { result.push(e === reason ? 'author' : e instanceof TypeError); }
    }
    ro.disconnect();
    try { new IntersectionObserver(()=>{}, 1); } catch (e) { result.push(e instanceof TypeError); }
    return result;
  })()`)).toEqual(['ok',true,true,'ok',true,'ok',true,'ok','author',true]);
});

test('layout observer Web IDL prototype attributes and operations are enumerable in interface order',async()=>{
  await load('<div></div>');
  expect(await evaluate(`[ResizeObserver,ResizeObserverEntry,ResizeObserverSize,IntersectionObserver,IntersectionObserverEntry]
    .map(C => Object.keys(C.prototype))`)).toEqual([
    ['disconnect','observe','unobserve'],
    ['target','contentRect','contentBoxSize','borderBoxSize','devicePixelContentBoxSize'],
    ['inlineSize','blockSize'],
    ['root','rootMargin','scrollMargin','thresholds','delay','trackVisibility','disconnect','observe','takeRecords','unobserve'],
    ['time','rootBounds','boundingClientRect','intersectionRect','isIntersecting','isVisible','intersectionRatio','target'],
  ]);
});

test("SVG lengths use live CSS units, keep non-legacy units and reject unknown enum values",async()=>{
  await load('<style>html{font-size:12px}</style><svg><text x="2rem" style="font:20px/30px sans-serif"></text></svg>');
  expect(await evaluate(`(()=>{
    const node=document.querySelector('text'),item=node.x.baseVal[0];
    const values=[item.unitType,item.valueAsString,item.value];
    document.documentElement.style.fontSize='18px';
    values.push(item.value);
    item.valueAsString='2lh';
    values.push(item.value,item.valueInSpecifiedUnits);
    item.convertToSpecifiedUnits(SVGLength.SVG_LENGTHTYPE_EMS);
    values.push(item.valueAsString);
    node.style.fontSize='10px';item.value=20;
    values.push(item.valueAsString);
    try{item.convertToSpecifiedUnits(11)}catch(e){values.push(e instanceof DOMException,e.name)}
    return values;
  })()`)).toEqual([0,'2rem',24,36,60,2,'3em','2em',true,'NotSupportedError']);
});

test("SVG list bounds and read-only failures use the document DOMException",async()=>{
  await load('<svg><polyline points="10,20"/><text x="1" rotate="2"/><g transform="translate(2)"/></svg>');
  expect(await evaluate(`(()=>{
    const [p,t,g]=document.querySelector('svg').children;
    const lists=[p.points,t.x.baseVal,t.rotate.baseVal,g.transform.baseVal,g.systemLanguage];
    return lists.map(list=>{try{list.getItem(-1)}catch(e){return e instanceof DOMException&&e.name==='IndexSizeError'}})
      .concat([t.x.animVal,t.rotate.animVal,g.transform.animVal].map(list=>{
        try{list.clear()}catch(e){return e instanceof DOMException&&e.name==='NoModificationAllowedError'}
      }));
  })()`)).toEqual(Array(8).fill(true));
});

test("SVG class and arithmetic coefficients reflect live attributes and invalid lengths recover defaults",async()=>{
  await load('<svg class="one"><filter><feComposite k2="3"/></filter></svg>');
  expect(await evaluate(`(()=>{
    const svg=document.querySelector('svg'), filter=svg.querySelector('filter'),fe=filter.firstElementChild;
    const name=svg.className,k=fe.k2,width=filter.width;
    const values=[name instanceof SVGAnimatedString,name.baseVal,k.baseVal];
    name.baseVal='two three';svg.classList.remove('three');
    k.baseVal=-.5;
    values.push(svg.classList.contains('two'),name.animVal,fe.getAttribute('k2'));
    fe.setAttribute('k2','5.');filter.setAttribute('width','broken');
    return values.concat(k.animVal,width.baseVal.valueAsString,width.animVal.valueAsString);
  })()`)).toEqual([true,'one',3,true,'two','-0.5',0,'120%','120%']);
});

test("SVG list attribute changes keep item, animated item and matrix identities at surviving indices",async()=>{
  await load('<svg><text x="10px 20px" rotate="10 20"/><g transform="translate(5)"/><polyline points="1,2 3,4"/></svg>');
  expect(await evaluate(`(()=>{
    const [t,g,p]=document.querySelector('svg').children;
    const item=t.x.baseVal[0],removed=t.x.baseVal[1],angle=t.rotate.animVal[0];
    const matrix=g.transform.baseVal[0].matrix,point=p.points[0],animated=p.animatedPoints[0];
    t.setAttribute('x','2em');
    t.setAttribute('x','3em 6em');
    t.setAttribute('rotate','80 40');
    g.setAttribute('transform','scale(4)');
    p.setAttribute('points','8,6');
    const result=[item.valueAsString,item===t.x.baseVal[0],angle.value,
      matrix===g.transform.baseVal[0].matrix,matrix.a,matrix.e,point.x,animated.y];
    removed.value=12;item.valueInSpecifiedUnits=4;
    result.push(removed.valueAsString,t.getAttribute('x'));
    p.setAttribute('points','1,2 BAD');g.setAttribute('transform','scale(2) BAD');
    return result.concat(p.points.length,g.transform.baseVal.length,point.x,matrix.a);
  })()`)).toEqual(['3em',true,80,true,4,0,8,6,'12px','4em 6em',0,0,8,4]);
});

import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {NetworkService} from '../lib/network/network-service.js';

const setup=String.raw`
 class SubmitControl extends HTMLElement {
  static formAssociated=true;
  constructor(){super();this.b=new HTMLSubmitButtonBehavior();this.i=this.attachInternals({behaviors:[this.b]})}
 }
 customElements.define('x-submit',SubmitControl);
`;
async function run(source){
 const host=new RendererHost({timeout:20000});
 try{await host.call('loadDocument',{url:'https://behavior.test/page',source:'<!doctype html><body></body>'});return await host.call('evaluate',setup+source)}
 finally{await host.close()}
}

test('behavior click activation uses the first eligible target, cancellation and live disabled state',async()=>{
 expect(await run(String.raw`(()=>{
  document.body.innerHTML='<form><x-submit id=s><span id=child>icon</span><button id=native>native</button></x-submit><fieldset disabled><legend><x-submit id=legend></x-submit></legend><x-submit id=barred></x-submit></fieldset></form>';
  const f=document.querySelector('form'),s=document.getElementById('s'),child=document.getElementById('child'),events=[];
  f.addEventListener('submit',e=>{events.push(e.submitter.id);e.preventDefault()});
  s.click();child.click();document.getElementById('native').click();
  s.addEventListener('click',e=>e.preventDefault(),{once:true});child.click();
  s.b.disabled=true;s.click();s.b.disabled=false;s.setAttribute('disabled','');s.click();s.removeAttribute('disabled');
  document.getElementById('legend').click();document.getElementById('barred').click();
  s.addEventListener('click',()=>{s.b.disabled=true},{once:true});s.click();s.b.disabled=false;
  s.dispatchEvent(new Event('click',{bubbles:true}));
  child.dispatchEvent(new MouseEvent('click',{bubbles:false}));
  s.dispatchEvent(new MouseEvent('click',{bubbles:false}));
  const shadow=s.attachShadow({mode:'open'}),icon=document.createElement('span');shadow.append(icon);
  icon.dispatchEvent(new MouseEvent('click',{bubbles:true,composed:false}));icon.click();
  s.remove();s.click();return events;
 })()`)).toEqual(['s','s','native','legend','s','s']);
},30000);

test('behavior is an explicit FormData submitter with private name/value, not host attributes or setFormValue',async()=>{
 expect(await run(String.raw`(()=>{
  document.body.innerHTML='<form id=f><input name=ordinary value=ok><label for=s>Button</label><x-submit id=s name=host value=host-value></x-submit><x-submit id=other></x-submit></form><form id=second></form>';
  const f=document.getElementById('f'),s=document.getElementById('s'),other=document.getElementById('other'),labels=s.b.labels;
  s.b.name='submit';s.b.value='chosen';s.i.setFormValue('ignored');other.b.name='other';other.b.value='not-chosen';other.i.setFormValue('also-ignored');
  Object.defineProperty(s.b,'name',{get(){throw Error('author name getter')}});
  Object.defineProperty(s.b,'value',{get(){throw Error('author value getter')}});
  const ordinary=[...new FormData(f)],explicit=[...new FormData(f,s)],label=[labels.length,labels[0]===f.querySelector('label'),s.b.form===f];
  const errors=[];for(const value of [other,document.createElement('div')]){try{new FormData(document.getElementById('second'),value);errors.push('none')}catch(e){errors.push(e.name)}}
  f.querySelector('label').remove();s.remove();const detached=[s.b.form===null,labels.length];
  return {ordinary,explicit,label,errors,detached};
 })()`)).toEqual({ordinary:[['ordinary','ok']],explicit:[['ordinary','ok'],['submit','chosen']],label:[1,true,true],errors:['NotFoundError','TypeError'],detached:[true,0]});
},30000);

test('behavior activation and requestSubmit honor validation, formNoValidate and click-time form reassociation',async()=>{
 expect(await run(String.raw`(()=>{
  document.body.innerHTML='<form id=first><input required><x-submit id=s></x-submit></form><form id=second></form>';
  const first=document.getElementById('first'),second=document.getElementById('second'),s=document.getElementById('s'),events=[],invalid=[];
  first.querySelector('input').addEventListener('invalid',e=>{invalid.push(e.type);e.preventDefault()});
  for(const f of [first,second])f.addEventListener('submit',e=>{events.push([f.id,e.submitter===s,e.bubbles,e.cancelable]);e.preventDefault()});
  s.click();first.requestSubmit(s);s.b.formNoValidate=true;s.click();first.requestSubmit(s);
  s.b.formNoValidate=false;first.noValidate=true;s.click();first.noValidate=false;
  s.addEventListener('click',()=>second.append(s),{once:true});s.click();
  return {invalid:invalid.length,events,owner:s.b.form===second};
 })()`)).toEqual({invalid:2,events:[['first',true,true,true],['first',true,true,true],['first',true,true,true],['second',true,true,true]],owner:true});
},30000);

test('behavior and native dialog submissions close internally without constructing form data',async()=>{
 expect(await run(String.raw`(()=>{
  document.body.innerHTML='<dialog><form method=dialog><x-submit id=s></x-submit><button id=native value=native-result>native</button></form></dialog>';
  const d=document.querySelector('dialog'),f=document.querySelector('form'),s=document.getElementById('s');let formdata=0,overrides=0;
  f.addEventListener('formdata',()=>formdata++);d.close=()=>{overrides++};
  s.b.value='behavior-result';d.showModal();s.click();const first=[d.open,d.returnValue];
  f.method='get';s.b.formMethod='dialog';s.b.value='overridden';d.showModal();s.click();const second=[d.open,d.returnValue];
  d.showModal();s.b.disabled=true;s.click();const blocked=d.open;
  s.b.disabled=false;f.method='dialog';document.getElementById('native').click();
  return {first,second,blocked,last:[d.open,d.returnValue],formdata,overrides};
 })()`)).toEqual({first:[false,'behavior-result'],second:[false,'overridden'],blocked:true,last:[false,'native-result'],formdata:0,overrides:0});
},30000);

test('behavior dictionary conversion is observable before attachment and preserves reentrant ownership',async()=>{
 expect(await run(String.raw`(()=>{
  class Bare extends HTMLElement{}customElements.define('x-bare',Bare);
  const host=new Bare(),b=new HTMLSubmitButtonBehavior(),calls=[];let inner,outer;
  try{host.attachInternals({get behaviors(){calls.push('behaviors');inner=host.attachInternals({behaviors:[b]});return []}})}catch(e){outer=e.name}
  const result={calls,outer,attached:inner.behaviors[0]===b,frozen:Object.isFrozen(inner.behaviors),same:inner.behaviors===inner.behaviors};
  let other;try{new Bare().attachInternals({behaviors:[b]})}catch(e){other=e.name}return {...result,other};
 })()`)).toEqual({calls:['behaviors'],outer:'NotSupportedError',attached:true,frozen:true,same:true,other:'TypeError'});
},30000);

for(const method of ['GET','POST'])test(`behavior ${method} submission routes to its live target and uses private overrides and body`,async()=>{
 const requests=[];let resolveRequest=null;
 const host=new RendererHost({timeout:20000,network:new NetworkService({fetch:async(url,init)=>{
  const request={url:String(url),method:init.method,body:init.body,headers:new Headers(init.headers)};
  requests.push(request);resolveRequest?.(request);return new Response('<p>received</p>',{headers:{'content-type':'text/html'}});
 }})});
 try{
  await host.call('loadDocument',{url:'https://behavior.test/page',source:'<!doctype html><iframe name=destination srcdoc="ready"></iframe><form id=f action=/wrong method=post><input name=q value="hello world"><x-submit id=s name=host></x-submit></form>'});
  await host.call('whenLoaded');
  await host.call('evaluate',setup+`const s=document.getElementById('s');s.b.formTarget='destination';s.b.formAction='/go';s.b.formMethod=${JSON.stringify(method)};s.b.formEnctype='application/x-www-form-urlencoded';s.b.name='submit';s.b.value='selected';s.i.setFormValue('ignored');
   s.setAttribute('formaction','/wrong-host');s.setAttribute('formmethod','dialog');s.setAttribute('formtarget','_self');
   for(const key of ['formAction','formTarget','formMethod','formEnctype','name','value'])Object.defineProperty(s.b,key,{get(){throw Error('author '+key)}});`);
  let timer;const request=new Promise((resolve,reject)=>{resolveRequest=resolve;timer=setTimeout(()=>reject(Error('No form request')),15000)});
  try{await host.call('evaluate','s.click()');const actual=await request,url=new URL(actual.url);
   expect(url.pathname).toBe('/go');expect(actual.method).toBe(method);expect(actual.headers.get('sec-fetch-dest')).toBe('iframe');expect(actual.headers.get('referer')).toBe('https://behavior.test/page');
   if(method==='GET'){expect(url.search).toBe('?q=hello+world&submit=selected');expect(actual.body==null||actual.body.byteLength===0).toBeTrue()}
   else{expect(url.search).toBe('');expect(Buffer.from(actual.body).toString()).toBe('q=hello+world&submit=selected');expect(actual.headers.get('content-type')).toStartWith('application/x-www-form-urlencoded');expect(actual.headers.get('origin')).toBe('https://behavior.test')}
   expect(requests.length).toBe(1);
  }finally{clearTimeout(timer);resolveRequest=null}
 }finally{await host.close()}
},30000);

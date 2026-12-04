import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function run(source) {
 const host=new RendererHost({timeout:20000});
 try{
  await host.call('loadDocument',{url:'https://internals.test/',source:'<p>internals</p>'});
  return await host.call('evaluate',source);
 }finally{await host.close();}
}

test('element internals attach once, capture disabled features, and keep defaults out of attributes',async()=>{
 const result=await run(`(()=>{
  const name=fn=>{try{fn();return 'none'}catch(error){return error.name}};
  class Sample extends HTMLElement {constructor(){super();this.internals=this.attachInternals();}}
  customElements.define('internals-sample',Sample);
  const element=new Sample(),internals=element.internals;
  const states=internals.states;states.add('ready');states.add('ready');states.add('');
  internals.ariaLabel='default';internals.role='button';element.setAttribute('aria-label','explicit');
  let reads=0;
  class Disabled extends HTMLElement {static get disabledFeatures(){reads++;return ['internals'];}}
  customElements.define('disabled-sample',Disabled);
  Object.defineProperty(Disabled,'disabledFeatures',{value:[]});
  class MixedCase extends HTMLElement {static disabledFeatures=['INTERNALS'];}
  customElements.define('mixed-sample',MixedCase);
  const invalidFeatures=[null,'internals',{0:'internals',length:1}].map((features,index)=>{
   class Invalid extends HTMLElement {static disabledFeatures=features;}
   try{customElements.define('invalid-features-'+index,Invalid);return false;}
   catch(error){return error.constructor===TypeError;}
  });
  return {brand:internals instanceof ElementInternals,stable:states===internals.states,
   states:[...states],defaults:[internals.ariaLabel,internals.role],attributes:[element.getAttribute('aria-label'),element.getAttribute('role')],
   errors:[name(()=>element.attachInternals()),name(()=>document.createElement('div').attachInternals()),
    name(()=>new Disabled().attachInternals()),name(()=>new ElementInternals())],reads,invalidFeatures,
   caseSensitive:new MixedCase().attachInternals() instanceof ElementInternals};
 })()`);
 expect(result).toEqual({brand:true,stable:true,states:['ready',''],defaults:['default','button'],
  attributes:['explicit',null],errors:['NotSupportedError','NotSupportedError','NotSupportedError','TypeError'],reads:1,invalidFeatures:[true,true,true],caseSensitive:true});
},30000);

test('explicit upgrades preserve existing nodes and expose only available shadow roots to internals',async()=>{
 const result=await run(`(()=>{
  const host=document.createElement('late-host'),before=host.attachShadow({mode:'closed'});
  before.innerHTML='<span>retained</span>';
  const calls=[];
  class Late extends HTMLElement {constructor(){super();calls.push(this===host);this.internals=this.attachInternals();}}
  customElements.define('late-host',Late);
  let early;
  try{host.attachInternals()}catch(error){early=error.name}
  customElements.upgrade(host);customElements.upgrade(host);
  class Fresh extends HTMLElement {constructor(){super();this.internals=this.attachInternals();this.root=this.attachShadow({mode:'closed'});}}
  customElements.define('fresh-host',Fresh);
  const fresh=new Fresh();
  class NoShadow extends HTMLElement {static disabledFeatures=['shadow'];}
  customElements.define('no-shadow',NoShadow);
  let disabled;
  try{new NoShadow().attachShadow({mode:'open'})}catch(error){disabled=error.name}
  return {early,calls,identity:host instanceof Late,hidden:host.internals.shadowRoot===null,
   retained:before.textContent,visibleToInternals:fresh.internals.shadowRoot===fresh.root,
   closed:fresh.shadowRoot===null,disabled};
 })()`);
 expect(result).toEqual({early:'NotSupportedError',calls:[true],identity:true,hidden:true,
  retained:'retained',visibleToInternals:true,closed:true,disabled:'NotSupportedError'});
},30000);

import {test, expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function page(source) {
  const host = new RendererHost({timeout: 20000});
  try {
    await host.call('loadDocument', {url:'https://reactions.test/', source:'<!doctype html><body>'});
    return await host.call('evaluate', '(() => {' + source + '})()');
  } finally { await host.close(); }
}

test('inherited translate and spellcheck use different shadow rules and react synchronously', async () => {
  expect(await page(`
    const log=[];
    class Item extends HTMLElement {
      static observedAttributes=['translate','spellcheck'];
      attributeChangedCallback(...args){log.push(args)}
      setAttributeNS(){throw Error('author override')}
    }
    customElements.define('text-item', Item);
    const item=new Item(), host=document.createElement('div');
    const state=()=>[item.translate,item.spellcheck];
    host.translate=false;
    host.spellcheck=false;
    host.append(item);
    const light=state();
    host.attachShadow({mode:'open'}).append(item);
    const shadow=state();
    item.translate=true;
    item.spellcheck=false;
    item.translate=false;
    item.spellcheck='';
    const explicit=state();
    const observed=log.splice(0);
    item.setAttribute('translate','YeS');
    item.setAttribute('spellcheck','');
    const password=document.createElement('input');
    password.type='password';
    return [light,shadow,explicit,observed,state(),password.spellcheck];
  `)).toEqual([[false,false],[true,false],[false,false],[
    ['translate',null,'yes',null],['spellcheck',null,'false',null],
    ['translate','yes','no',null],['spellcheck','false','false',null],
  ],[true,true],false]);
},30000);

test('customized parameters and column spans reflect null-namespace content attributes', async () => {
  expect(await page(`
    const log=[];
    class Param extends HTMLParamElement {
      static observedAttributes=['name','value'];
      attributeChangedCallback(...args){log.push(args)}
    }
    class Col extends HTMLTableColElement {
      static observedAttributes=['span'];
      attributeChangedCallback(...args){log.push(args)}
    }
    customElements.define('custom-param',Param,{extends:'param'});
    customElements.define('custom-col',Col,{extends:'colgroup'});
    const p=new Param(), col=new Col();
    p.setAttributeNS('urn:other','name','prior');
    log.length=0;
    p.name='new';
    p.value=null;
    let typeError;
    try{p.value=Symbol()}catch(e){typeError=e instanceof TypeError}
    const values=[col.span];
    for(const v of [0,2,2000,-1]){col.span=v;values.push(col.span)}
    return [p.name,p.value,p.getAttributeNS('urn:other','name'),typeError,values,log];
  `)).toEqual(['new','null','prior',true,[1,1,2,1000,1],[
    ['name',null,'new',null],['value',null,'null',null],
    ['span',null,'0',null],['span','0','2',null],['span','2','2000',null],['span','2000','1',null],
  ]]);
},30000);

test('table section replacements complete before reactions and never remove a nested section', async () => {
  expect(await page(`
    const log=[], table=document.createElement('table');
    document.body.append(table);
    table.innerHTML='<caption>x</caption><colgroup></colgroup><tbody><tr><td><table><thead id=inner></thead></table></td></tr></tbody>';
    class Marker extends HTMLElement {
      connectedCallback(){log.push('in '+table.tHead.id)}
      disconnectedCallback(){log.push('out '+(table.tHead?.id ?? '-'))}
    }
    customElements.define('table-marker',Marker);
    const initial=table.tHead===null, first=document.createElement('thead');
    first.id='first';
    first.append(new Marker());
    table.tHead=first;
    const second=document.createElement('thead');
    second.id='second';
    second.append(new Marker());
    table.tHead=second;
    table.tFoot=document.createElement('tfoot');
    const errors=[];
    for(const tag of ['div','tbody']){
      try{table.tHead=document.createElement(tag)}catch(e){errors.push(e.name)}
    }
    const order=Array.from(table.children,x=>x.localName);
    table.tHead=null;
    return [initial,order,errors,log,table.tHead===null,!!document.getElementById('inner')];
  `)).toEqual([true,['caption','colgroup','thead','tbody','tfoot'],['TypeError','HierarchyRequestError'],
    ['in first','out second','in second','out -'],true,true]);
},30000);

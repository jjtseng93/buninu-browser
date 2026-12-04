import {test, expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function run(source) {
  const host = new RendererHost({timeout: 20000});
  try {
    await host.call('loadDocument', {url:'https://custom.test/',source:'<p>constructors</p>'});
    return await host.call('evaluate', source);
  } finally { await host.close(); }
}

test('registered HTML constructors allocate once and keep separate construction stacks', async () => {
  const result = await run(`(()=>{
    const calls=[];
    class Inner extends HTMLElement { constructor(){super();calls.push('inner');} }
    customElements.define('inner-part', Inner);
    class Outer extends HTMLElement {
      constructor(){super();calls.push('outer');this.inner=new Inner();}
    }
    customElements.define('outer-part', Outer);
    const direct=new Outer(), factory=document.createElement('outer-part');
    document.body.append(direct,factory);
    class Child extends Outer {}
    customElements.define('child-é-part', Child);
    const child=new Child();
    return {calls, names:[direct.localName,factory.localName,child.localName],
      independent:direct!==direct.inner && factory!==factory.inner && direct!==factory,
      identities:[direct instanceof Outer, child instanceof Outer,child instanceof Child,
        direct.inner instanceof Inner,document.querySelector('outer-part')===direct],
      document:direct.ownerDocument===document, namespace:direct.namespaceURI,
      nodeName:direct.nodeName,childNodeName:child.nodeName};
  })()`);
  expect(result).toEqual({calls:['outer','inner','outer','inner','outer','inner'],
    names:['outer-part','outer-part','child-é-part'],independent:true,
    identities:[true,true,true,true,true],document:true,
    namespace:'http://www.w3.org/1999/xhtml',nodeName:'OUTER-PART',childNodeName:'CHILD-é-PART'});
},30000);

test('HTMLConstructor validates registration before reading the new target prototype', async () => {
  const result=await run(`(()=>{
    let reads=0;
    class Item extends HTMLElement {}
    const Wrapped=new Proxy(Item,{get(target,key,receiver){if(key==='prototype')reads++;return Reflect.get(target,key,receiver)}});
    let unregistered;
    try{Reflect.construct(HTMLElement,[],Wrapped)}catch(error){unregistered=error.constructor===TypeError}
    const rejectedReads=reads;
    customElements.define('wrapped-item',Wrapped);reads=0;
    const item=new Wrapped(),directReads=reads;reads=0;
    const reflected=Reflect.construct(HTMLElement,[],Wrapped),reflectReads=reads;
    let duplicate,self;
    try{customElements.define('duplicate-item',Wrapped)}catch(error){duplicate=error.name}
    try{new HTMLElement()}catch(error){self=error.constructor===TypeError}
    return {unregistered,rejectedReads,directReads,reflectReads,duplicate,self,
      names:[item.localName,reflected.localName],identity:item instanceof Item};
  })()`);
  expect(result).toEqual({unregistered:true,rejectedReads:0,directReads:1,reflectReads:1,
    duplicate:'NotSupportedError',self:true,names:['wrapped-item','wrapped-item'],identity:true});
},30000);

test('customized built-ins use their own interface and preserve the native element behavior', async () => {
  const result=await run(`(()=>{
    class MyButton extends HTMLButtonElement {constructor(){super();this.value='ready';}}
    customElements.define('action-button',MyButton,{extends:'button'});
    const direct=new MyButton(),created=document.createElement('button',{is:'action-button'});
    class Wrong extends HTMLDivElement {}
    customElements.define('wrong-button',Wrong,{extends:'button'});
    let wrong;
    try{new Wrong()}catch(error){wrong=error.constructor===TypeError}
    return {names:[direct.localName,created.localName],values:[direct.value,created.value],
      types:[direct.type,created.type],identity:direct instanceof MyButton&&direct instanceof HTMLButtonElement,
      wrong};
  })()`);
  expect(result).toEqual({names:['button','button'],values:['ready','ready'],types:['submit','submit'],identity:true,wrong:true});
},30000);

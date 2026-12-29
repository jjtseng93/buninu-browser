import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {labelCollectionQuery} from '../lib/happy-dom/label-associations.js';
import {RendererHost} from '../lib/renderer/host.js';

test('nested reference targets put labels in tree order and resolve repeated IDs on demand',()=>{
  const {window,document}=parseHTMLDocument(`<label for=h>A</label><div id=h>
    <template shadowrootmode=open shadowrootreferencetarget=n>
      <label for=n>B</label><span id=n><template shadowrootmode=open shadowrootreferencetarget=i>
        <label for=i>C</label><input id=i>
      </template></span><label for=n>D</label>
    </template></div><label for=h>E</label>`);
  try{
    const root=document.getElementById('h').shadowRoot;
    const child=root.getElementById('n').shadowRoot;
    const input=child.getElementById('i');
    const query=labelCollectionQuery(input);
    const order=()=>query().map(label=>label.textContent).join('');
    expect(order()).toBe('ABCDE');
    const duplicate=document.createElement('input');
    duplicate.id='i';
    child.prepend(duplicate);
    expect(order()).toBe('');
    duplicate.remove();
    root.referenceTarget='';
    expect(order()).toBe('BCD');
    root.referenceTarget='n';
    child.referenceTarget=null;
    expect(order()).toBe('C');
    child.referenceTarget='i';
    expect(order()).toBe('ABCDE');
    const group=document.createElement('label');
    document.body.appendChild(group);
    group.appendChild(root.host);
    expect(query().includes(group)).toBe(true);
    group.remove();
    expect(query().includes(group)).toBe(false);
  }finally{window.happyDOM.abort();}
});

test('IDL reflects the host while commands and form controls use the internal target',async()=>{
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://example.test/',contentType:'text/html',source:`
      <label for=c>Choose</label><div id=c></div>
      <button type=reset form=f>Clear</button><div id=f></div>
      <input list=l><div id=l></div>`});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(()=>{
      const output=document.createElement('output'),tokens=output.htmlFor;
      output.htmlFor='a b a';
      tokens.add('c');
      return [tokens instanceof DOMTokenList,tokens===output.htmlFor,Array.from(tokens),output.getAttribute('for')];
    })()`)).toEqual([true,true,['a','b','c'],'a b c']);
    expect(await host.call('evaluate',`(()=>{
      const c=document.getElementById('c'),f=document.getElementById('f'),l=document.getElementById('l');
      const label=document.querySelector('label'),button=document.querySelector('button');
      const root=c.attachShadow({mode:'closed',referenceTarget:'x'});
      root.innerHTML='<input id=x type=checkbox>';
      label.click();
      const formRoot=f.attachShadow({mode:'open',referenceTarget:'form'});
      formRoot.innerHTML='<form id=form><input value=old></form>';
      const form=formRoot.firstChild,input=form.firstChild;
      input.value='new';
      button.click();
      const data=l.attachShadow({mode:'open',referenceTarget:'data'});
      data.innerHTML='<datalist id=data></datalist>';
      const result=[label.control===c,root.firstChild.checked,button.form===f,
        form.elements.length,form.elements[0]===button,input.value,document.querySelector('input').list===l];
      root.referenceTarget='missing';
      formRoot.referenceTarget=null;
      return [...result,label.control,button.form,form.elements.length];
    })()`)).toEqual([true,true,true,2,true,'old',true,null,null,1]);
    expect(await host.call('evaluate',`(()=>{
      const node=document.createElement('div');
      const root=node.attachShadow({mode:'open',clonable:true,referenceTarget:'a&b'});
      const copy=node.cloneNode(false);
      const template=document.createElement('template');
      template.shadowRootReferenceTarget='MIXED';
      const id=template.getAttribute('shadowrootreferencetarget');
      template.shadowRootReferenceTarget=null;
      return [copy.shadowRoot.referenceTarget,node.getHTML({shadowRoots:[root]}),id,
        template.hasAttribute('shadowrootreferencetarget'),template.shadowRootReferenceTarget];
    })()`)).toEqual(['a&b','<template shadowrootmode="open" shadowrootclonable="" shadowrootreferencetarget="a&amp;b"></template>','MIXED',false,null]);
  }finally{await host.close();}
},30000);

test('a sourced event crosses shadow boundaries only as far as the invoking tree',async()=>{
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://reference.test/',contentType:'text/html',source:'<!doctype html><div></div>'});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(async()=>{
      const root=document.querySelector('div').attachShadow({mode:'open'}),log=[];
      root.innerHTML='<button id=a popovertarget=p>A</button><button id=b form=f>B</button><div id=p></div><div id=f></div>';
      const panel=root.getElementById('p'),formHost=root.getElementById('f');
      const popoverRoot=panel.attachShadow({mode:'open',referenceTarget:'hint'});
      popoverRoot.innerHTML='<div id=hint popover></div>';
      const formRoot=formHost.attachShadow({mode:'open',referenceTarget:'form'});
      formRoot.innerHTML='<form id=form></form>';
      const sender=root.getElementById('a'),submitter=root.getElementById('b');
      for(const type of ['beforetoggle','toggle','submit']){
        document.addEventListener(type,()=>log.push('outside'),true);
        root.addEventListener(type,e=>{
          e.preventDefault();
          log.push([type,e.composed,e.target===formHost,e.submitter===submitter]);
        },type==='submit');
      }
      panel.addEventListener('beforetoggle',e=>log.push([e.type,e.composed,e.target===panel,e.source===sender]));
      const toggled=new Promise(resolve=>panel.addEventListener('toggle',e=>{
        log.push([e.type,e.composed,e.target===panel,e.source===sender]);resolve();
      }));
      sender.click();
      await Promise.race([toggled,new Promise(resolve=>setTimeout(resolve,100))]);
      submitter.click();
      formRoot.firstChild.requestSubmit(submitter);
      return log;
    })()`)).toEqual([['beforetoggle',true,true,true],['toggle',true,true,true],
      ['submit',true,true,true],['submit',true,true,true]]);
  }finally{await host.close();}
},30000);

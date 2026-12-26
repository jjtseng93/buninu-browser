import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('dynamic inline handlers compile for dispatch and reflect updates without replacing property handlers',async()=>{
 const host=new RendererHost();
 try {
  await host.call('loadDocument',{url:'https://example.test/',contentType:'text/html',source:'<body><script>window.hits=[]</script></body>'});
  await host.call('whenLoaded');
  expect(await host.call('evaluate',`(()=>{
    document.body.innerHTML='<div onclick="hits.push(2)"><button onclick="hits.push(1)">go</button></div>';
    const button=document.querySelector('button');
    button.dispatchEvent(new MouseEvent('click',{bubbles:true}));
    button.onclick=()=>hits.push(3);
    button.dispatchEvent(new MouseEvent('click'));
    button.setAttribute('onclick','hits.push(4)');
    button.dispatchEvent(new MouseEvent('click'));
    button.removeAttribute('onclick');
    button.dispatchEvent(new MouseEvent('click'));
    button.setAttribute('onclick','hits.push(5)');
    const reflected=typeof button.onclick;
    button.dispatchEvent(new MouseEvent('click'));
    return [hits,reflected];
  })()`)).toEqual([[1,2,3,4,5],'function']);
 } finally {host.close();}
},20000);

test('inline handler compilation is lazy, preserves registration order and reports syntax errors once',async()=>{
 const host=new RendererHost();
 try {
  await host.call('loadDocument',{url:'https://example.test/',source:'<body><button onclick="broken input"></button>'});
  await host.call('whenLoaded');
  expect(await host.call('evaluate',`(()=>{
    window.hits=[];
    window.onerror=()=>{hits.push('error');return true};
    const button=document.querySelector('button');
    button.setAttribute('onclick','not valid JavaScript');
    hits.push('assigned');
    hits.push(button.onclick,button.onclick);
    button.removeAttribute('onclick');
    button.addEventListener('click',()=>hits.push('first'));
    button.setAttribute('onclick','hits.push("second")');
    button.addEventListener('click',()=>hits.push('third'));
    button.click();
    button.setAttribute('onclick','invalid source');
    button.onclick=()=>hits.push('replaced');
    button.click();
    return [hits,'onreadystatechange' in button,'onreadystatechange' in document];
  })()`)).toEqual([['assigned','error',null,null,'first','second','third','first','replaced','third'],false,true]);
 } finally {await host.close()}
},20000);

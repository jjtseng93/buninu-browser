import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function run(source){
  const host=new RendererHost({timeout:15000,indexedDBDirectory:null});
  try {
    await host.call('loadDocument',{url:'https://write.test/',source:'<!doctype html>'+source});
    await host.call('whenLoaded');
    return await host.call('evaluate','out');
  }finally {host.close();}
}

test('head writes can start the body and complete tags or references in later calls',async()=>{
  expect(await run(`
    <script>
      window.out=[document.body===null];
      document.write('<title>meta</title>');
      out.push(document.body===null,document.head.querySelector('title').textContent);
      document.write('<bo');document.write('dy class="writer"><i data-x');
      const body=document.body;
      document.write('="x">one&am');document.write('p;two</i>');
      out.push(body.className,body.firstChild.dataset.x,body.firstChild.textContent);
    </script><script>
      out.push(document.body===body,document.currentScript.parentNode===body);
    </script><div>later</div>`)).toEqual([true,true,'meta','writer','x','one&two',true,true]);
},25000);

test('implicit body writes and body insertion points keep later siblings and table order',async()=>{
  expect(await run(`
    <script>document.write('<');document.write('i>inline</i>');window.out=[document.body.firstChild.localName]</script>
    <div id=before></div><script>
      const first=document.getElementById('before');
      document.write('<table><tr><td>cell</tr>tail</table>');
      out.push(document.currentScript.nextSibling.data,document.currentScript.nextElementSibling.querySelector('td').textContent);
      out.push(first===document.getElementById('before'));
    </script><span id=after></span>
    <script>out.push(document.getElementById('after').previousElementSibling.localName)</script>`))
    .toEqual(['i','tail','cell',true,'table']);
},25000);

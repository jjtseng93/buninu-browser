import {test,expect} from 'bun:test';
import {createInertWindow} from '../lib/happy-dom/parser.js';
import {fragmentInputStream} from '../lib/happy-dom/document-stream-parser.js';
import {RendererHost} from '../lib/renderer/host.js';

test('a streaming fragment retains table context, insertion position and token state',()=>{
  const window=createInertWindow();
  try{
    const table=window.document.createElement('table');
    const end=table.appendChild(window.document.createComment('end'));
    const stream=fragmentInputStream({context:table,target:table,reference:end},null,null,()=>true);
    stream.write('<tr><td id="c">A&am');
    const cell=table.querySelector('td');
    expect(cell.textContent).toBe('A');
    cell.id='edited';
    stream.write('p;B<tr><td>two');
    stream.close();
    expect(table.querySelector('td')).toBe(cell);
    expect(table.innerHTML).toBe('<tbody><tr><td id="edited">A&amp;B</td></tr><tr><td>two</td></tr></tbody><!--end-->');
  }finally{window.happyDOM.abort();}
});

test('blocking scripts hold the parser tail while later writes queue without replacing earlier nodes',async()=>{
  const window=createInertWindow();
  try{
    const context=window.document.createElement('main');
    const block=Promise.withResolvers();
    const stream=fragmentInputStream({context,target:context},null,()=>block.promise,()=>true);
    stream.write('<p>head</p><script src="s.js"></script><em>tail');
    const first=context.firstChild;
    stream.write('</em><b>end</b>');
    const closing=stream.close();
    expect(context.querySelector('em')).toBeNull();
    block.resolve();
    await closing;
    expect(context.firstChild).toBe(first);
    expect(context.innerHTML).toBe('<p>head</p><script src="s.js"></script><em>tail</em><b>end</b>');
  }finally{window.happyDOM.abort();}
});

test('HTML WritableStreams preserve policy snapshots, anchors, script activation and cancellation',async()=>{
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://parser.test/',contentType:'text/html',source:'<main>old</main>'});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(async()=>{
      const target=document.querySelector('main');
      const sanitizer=new Sanitizer({removeElements:['span']});
      const writable=target.streamHTML({sanitizer});
      const initial=[writable instanceof WritableStream,target.childNodes.length];
      sanitizer.allowElement('span');
      const writer=writable.getWriter();
      await writer.write('<span>drop</span><b>hello &am');
      const first=target.firstChild;
      await writer.write('p; bye</b><script>globalThis.failed=true</script>');
      await writer.close();
      const before=target.innerHTML;
      const prepend=first.streamBeforeHTMLUnsafe().getWriter();
      await prepend.write('<em>prefix</em>');
      first.remove();
      let error;
      try{await prepend.write('<i>lost</i>')}catch(e){error=e.name}
      globalThis.seen=[];
      const active=target.streamAppendHTMLUnsafe({runScripts:true}).getWriter();
      await active.write('<script>seen.push(1)');
      const count=seen.length;
      await active.write('</script><script>seen.push(2)');
      await active.abort();
      return [...initial,before,target.firstChild.outerHTML,error,count,seen,!!globalThis.failed];
    })()`)).toEqual([true,0,'<b>hello &amp; bye</b>','<em>prefix</em>','HierarchyRequestError',0,[1],false]);
  }finally{await host.close();}
},30000);

test('streaming uses document scripting flags, template contents and filtered custom element names',async()=>{
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://parser.test/',contentType:'text/html',source:'<main></main>'});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(async()=>{
      const doc=document.implementation.createHTMLDocument('');
      const target=doc.createElement('noscript');
      doc.body.appendChild(target);
      const writer=target.streamHTMLUnsafe().getWriter();
      await writer.write('<b>ok</b><div><template shadowrootmode="open">root</template></div>');
      await writer.close();
      const initial=[target.firstChild.localName,target.lastChild.shadowRoot.textContent];
      doc.open();
      doc.write('<div><template shadowrootmode="open">written</template></div>');
      doc.close();
      const template=document.createElement('template');
      const child=template.appendChild(document.createTextNode('direct'));
      let error;
      try{child.streamBeforeHTML()}catch(e){error=e.name}
      class CustomButton extends HTMLButtonElement {}
      customElements.define('custom-button',CustomButton,{extends:'button'});
      const filtered=template.streamHTML({sanitizer:{removeAttributes:['is']}}).getWriter();
      await filtered.write('<button is="custom-button"></button>');
      await filtered.close();
      const button=template.content.firstChild;
      return [...initial,doc.querySelector('div').shadowRoot,child.parentNode===template,error,
        button instanceof HTMLButtonElement,button instanceof CustomButton,button.hasAttribute('is')];
    })()`)).toEqual(['b','root',null,true,'HierarchyRequestError',true,false,false]);
  }finally{await host.close();}
},30000);

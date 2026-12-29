import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function edit(html, fn) {
  const host = new RendererHost({timeout:20000});
  try {
    await host.call('loadDocument', {url:'https://edit.test/',contentType:'text/html',
      source:'<!doctype html><div id="e" contenteditable>'+html+'</div><input id="field">'});
    await host.call('whenLoaded');
    const run = code => host.call('evaluate',code);
    await run(`window.ed=document.getElementById('e'); ed.focus(); window.sel=getSelection();
      window.events=[];
      for(const type of ['beforeinput','input']) ed.addEventListener(type,event=>{
        events.push([event.type,event.inputType,event.data,event.cancelable,event.bubbles,event.composed,event.isTrusted,event.target===ed]);
      });`);
    await fn(run, (...args)=>host.call('press',...args), text=>host.call('type',text));
  } finally { await host.close(); }
}

test('keyboard and committed text replace native selections and delete a grapheme at a time', async () => {
  await edit('ac',async (run,press,type)=>{
    await run('sel.collapse(ed.firstChild,1)');
    await type('中👩🏽‍💻');
    await press('Backspace');
    expect(await run('[ed.innerHTML,sel.anchorOffset,sel.isCollapsed]')).toEqual(['a中c',2,true]);
    expect(await run('events')).toEqual([
      ['beforeinput','insertText','中👩🏽‍💻',true,true,true,true,true],
      ['input','insertText','中👩🏽‍💻',false,true,true,true,true],
      ['beforeinput','deleteContentBackward',null,true,true,true,true,true],
      ['input','deleteContentBackward',null,false,true,true,true,true],
    ]);
    await run('sel.setBaseAndExtent(ed.firstChild,0,ed.firstChild,2)');
    await press('B');
    await press('Delete');
    expect(await run('[ed.innerHTML,sel.anchorOffset]')).toEqual(['B',1]);
  });
});
test('beforeinput can cancel, relocate the caret or end editing without stale writes', async () => {
  await edit('<span>abc</span><i contenteditable=false>locked</i>',async (run,press,type)=>{
    await run(`sel.collapse(ed.firstChild.firstChild,1);
      ed.addEventListener('beforeinput',e=>e.preventDefault(),{once:true})`);
    await type('x');
    expect(await run('[ed.textContent,events.length]')).toEqual(['abclocked',1]);
    await run("ed.addEventListener('beforeinput',()=>sel.collapse(ed.firstChild.firstChild,3),{once:true})");
    await press('y');
    await run('sel.collapse(ed.lastChild.firstChild,2)');
    await type('blocked');
    await run("sel.collapse(ed.firstChild.firstChild,1);ed.addEventListener('beforeinput',()=>document.getElementById('field').focus(),{once:true})");
    await type('z');
    expect(await run('[ed.textContent,events.length]')).toEqual(['abcylocked',4]);
  });
});
test('editing commands share native selection, typing styles and paragraph splitting', async () => {
  await edit('ab',async (run,press,type)=>{
    expect(await run(`sel.collapse(ed.firstChild,1);
      [document.execCommand('bold'),document.queryCommandState('Bold'),document.execCommand('insertText',false,'中'),ed.innerHTML]`))
      .toEqual([true,true,true,'a<b>中</b>b']);
    await run("document.execCommand('bold')");
    await type('c');
    expect(await run('[ed.innerHTML,events.map(e=>e[0])]')).toEqual(['a<b>中</b>cb',['input','beforeinput','input']]);
    expect(await run(`ed.innerHTML='<p id=p><i>xy</i>z</p>';sel.collapse(ed.firstChild.firstChild.firstChild,1);
      document.execCommand('insertParagraph');ed.innerHTML`)).toBe('<p id="p"><i>x</i></p><p><i>y</i>z</p>');
    await press('Enter',{modifiers:8});
    expect(await run('ed.innerHTML')).toBe('<p id="p"><i>x</i></p><p><i><br>y</i>z</p>');
    expect(await run(`ed.innerHTML='abc';sel.setBaseAndExtent(ed.firstChild,1,ed.firstChild,2);
      document.execCommand('bold');[ed.innerHTML,String(sel)]`)).toEqual(['a<b>b</b>c','b']);
  });
});

test('joining lines moves only the first line and preserves the source white-space and inline markup', async () => {
  await edit('',async (run,press)=>{
    const initial='<p style="white-space:nowrap">abc</p>\n<p style="white-space:pre"><b>def\nghi</b>jkl</p>';
    for (const method of ['Backspace','Delete','select']) {
      await run(`ed.innerHTML=${JSON.stringify(initial)};
        window.left=ed.firstChild.firstChild;window.right=ed.lastChild.firstChild.firstChild;
        ${method === 'select' ? 'sel.setBaseAndExtent(left,3,right,0)' :
          method === 'Backspace' ? 'sel.collapse(right,0)' : 'sel.collapse(left,3)'}`);
      await press(method === 'Backspace' ? method : 'Delete');
      expect(await run(`[ed.childNodes.length,ed.firstChild.textContent,ed.lastChild.innerHTML,
        ed.firstChild.lastChild.tagName,getComputedStyle(ed.firstChild.lastChild).whiteSpace,
        sel.isCollapsed,sel.anchorNode===left,sel.anchorOffset]`)).toEqual([2,'abcdef','<b>ghi</b>jkl','B','pre',true,true,3]);
    }
    await run(`ed.innerHTML='<p>one</p><p contenteditable=false>two</p>';sel.collapse(ed.firstChild.firstChild,3)`);
    await press('Delete');
    expect(await run('ed.innerHTML')).toBe('<p>one</p><p contenteditable="false">two</p>');
  });
},20000);

test('paragraph joins carry authored preformatted styles without copying the UA default',async()=>{
  await edit('',async(run,press)=>{
    for(const styled of [false,true]){
      if(styled)await run("document.head.appendChild(document.createElement('style')).textContent='pre{white-space:pre}'");
      await run("ed.innerHTML='<div>left</div><pre>right</pre>';sel.collapse(ed.lastChild.firstChild,0)");
      await press('Backspace');
      expect(await run('ed.innerHTML')).toBe(styled?'<div>left<span style="white-space: pre;">right</span></div>':'<div>leftright</div>');
    }
  });
},20000);

test('designMode edits outside the body preserve the HTML text model',async()=>{
  await edit('',async(run,press)=>{
    await run(`document.designMode='on';document.documentElement.focus();
      document.head.style.display='block';
      window.titleElement=document.head.appendChild(document.createElement('title'));
      titleElement.style.cssText='display:block;white-space:pre';
      sel.collapse(titleElement,0)`);
    await press('Enter');
    expect(await run('[titleElement.textContent,titleElement.childElementCount,document.querySelectorAll("title").length]'))
      .toEqual(['\n\n',0,1]);
    await run(`window.paragraph=document.documentElement.appendChild(document.createElement('div'));
      paragraph.textContent='ab';sel.collapse(paragraph.firstChild,1)`);
    await press('Enter');
    expect(await run('[paragraph.textContent,paragraph.nextSibling.outerHTML]')).toEqual(['a','<div>b</div>']);
  });
},20000);

test('new lines retain pending formats and preserve the structure of inline-styled paragraphs', async () => {
  await edit('ab',async (run,press,type)=>{
    await run("sel.collapse(ed.firstChild,2);document.execCommand('italic')");
    await press('Enter');
    await type('字');
    expect(await run('ed.innerHTML')).toBe('ab<div><i>字</i></div>');
    await run(`ed.innerHTML='<b>abc</b>';sel.collapse(ed.firstChild.firstChild,3)`);
    await press('Enter');
    await type('d');
    expect(await run('ed.innerHTML')).toBe('<b>abc</b><div><b>d</b></div>');
    await run(`document.execCommand('defaultParagraphSeparator',false,'p');
      ed.innerHTML='<p style="display:inline">xy</p>';sel.collapse(ed.firstChild.firstChild,2)`);
    await press('Enter');
    expect(await run('ed.innerHTML')).toBe('<p style="display:inline">xy</p><div><p style="display:inline"><br></p></div>');
  });
});

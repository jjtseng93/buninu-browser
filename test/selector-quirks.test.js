import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {inQuirksMode} from '../lib/happy-dom/document-mode.js';
import {documentStream} from '../lib/happy-dom/document-stream.js';
import {StyleEngine} from '../lib/style/computed-style.js';

test('HTML parser mode is fixed at parse time and reset by a new stream',()=>{
  for(const [doctype,quirks] of [
    ['',true],['<!doctype html>',false],['<!doctype foo>',true],
    ['<!DOCTYPE HTML PUBLIC "-//W3C//DTD HTML 4.01 Transitional//EN">',true],
    ['<!DOCTYPE HTML PUBLIC "-//W3C//DTD HTML 4.01 Transitional//EN" "http://www.w3.org/TR/html4/loose.dtd">',false]
  ]) {
    const {document,window}=parseHTMLDocument(doctype+'<p class=Foo></p>');
    try{
      expect(inQuirksMode(document)).toBe(quirks);
      if (document.doctype) document.removeChild(document.doctype);
      expect(!!document.querySelector('.foo')).toBe(quirks);
      document.open();
      const stream=documentStream(window,document,()=>{});
      expect(inQuirksMode(document)).toBe(false);
      stream.write((quirks?'<!doctype html>':'')+'<p class=Foo></p>');
      stream.close();
      expect(inQuirksMode(document)).toBe(!quirks);
      expect(!!document.querySelector('.foo')).toBe(!quirks);
    }finally{window.happyDOM.close();}
  }
});

test('the same rule index input works across quirks and standards documents',()=>{
  const engine=new StyleEngine(), sheets=['#Main.Box .Child{width:29px}'];
  for(const quirks of [false,true,false]){
    const {document,window}=parseHTMLDocument((quirks?'':'<!doctype html>')+
      '<main id=MAIN class=box><div class=child></div></main>');
    try{
      const style=engine.compute(document,sheets).get(document.querySelector('div'));
      expect(style.width).toBe(quirks?29:'auto');
    }finally{window.happyDOM.close();}
  }
});

test('quirks only folds ASCII in class and ID selectors, including invalidation and adoption',async()=>{
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://quirks.test/',source:`<style>
      .Wrap .Child{color:green} #UPPER + p {padding-left:6px}
      #Top:has(>.Wrap){margin-top:9px} [id=upper]{margin-left:10px}
    </style><main id=top><div id=UPPER class="WRAP Ä FOO-bar"><span class=child></span></div><p></p></main>`});
    expect(await host.call('evaluate',`(()=>{
      const main=document.querySelector('#TOP'),div=main.firstChild,child=div.firstChild,p=div.nextSibling;
      const read=()=>[getComputedStyle(child).color,getComputedStyle(p).paddingLeft,getComputedStyle(main).marginTop];
      const result=[document.compatMode,div.matches('.wrap#upper'),div.matches('.ä'),div.matches('.foo-*'),
        div.matches('.FOO-*'),div.matches('[id=upper]'),div.matches('[class~=wrap]'),div.classList.contains('wrap'),
        document.getElementById('upper')===null,getComputedStyle(div).marginLeft,...read()];
      div.className='removed';div.id='other';result.push(...read());
      div.className='wRap';div.id='Upper';result.push(...read());
      const parser=new DOMParser(),std=parser.parseFromString('<!doctype html><main></main>','text/html');
      std.body.appendChild(div);
      result.push(div.matches('.wrap'),div.matches('.wRap'),std.compatMode,parser.parseFromString('<p>','text/html').compatMode);
      return result;
    })()`)).toEqual(['BackCompat',true,false,true,false,false,false,false,true,'0px',
      'rgb(0, 128, 0)','6px','9px','rgb(0, 0, 0)','0px','0px','rgb(0, 128, 0)','6px','9px',
      false,true,'CSS1Compat','BackCompat']);
  }finally{host.close();}
},25000);

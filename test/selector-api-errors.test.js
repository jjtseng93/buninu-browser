import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
test('unknown pseudo-classes throw before matching, with forgiving is/where branches',async()=>{
 const host=new RendererHost({timeout:20000});
 try {
  await host.start();await host.call('loadDocument',{url:'https://test.local/',contentType:'text/html',source:'<!doctype html><div class="x" data-value=":visible"></div>'});await host.call('whenLoaded');
  expect(await host.call('evaluate',`(()=>{
   const el=document.querySelector('.x'),r=[];
   for(const selector of [':visible',':hidden',':first','.absent:unknown',':not(:unknown)',':has(:unknown)',':checked(1)','.x, ::bogus','::bogus, .x','::-apple-attachment-controls-container'])
    for(const [node,method] of [[el,'matches'],[el,'closest'],[el,'querySelector'],[document,'querySelectorAll'],[document.createDocumentFragment(),'querySelector']]){
     for(let attempt=0;attempt<2;attempt++)try{node[method](selector);r.push(false)}catch(e){r.push(e.name==='SyntaxError'&&e instanceof DOMException)}
    }
   return [r.every(Boolean),r.length,document.querySelectorAll(':is(:unknown,.x)').length,
    document.querySelectorAll(':is(::bogus,.x)').length,document.querySelectorAll('::selection, .x').length,
    document.querySelectorAll('::-webkit-thing001, .x').length,document.querySelectorAll('[title="::bogus"],.x').length,
    document.querySelectorAll(':where(:not(:unknown),.x)').length,document.querySelectorAll(':is(:unknown)').length,
    document.querySelectorAll('[data-value=":visible"]').length];
  })()`)).toEqual([true,100,1,1,1,1,1,1,0,1]);
 }finally {await host.close();}
});
test('selector APIs share the alias and expose standard parser and conversion exceptions',async()=>{
 const host=new RendererHost({timeout:20000});
 try {
  await host.start();await host.call('loadDocument',{url:'https://test.local/',contentType:'text/html',source:'<!doctype html><div class="x"></div>'});await host.call('whenLoaded');
  expect(await host.call('evaluate',`(()=>{
   const el=document.querySelector('.x'),r=[el.matches===el.webkitMatchesSelector,el.matches.name,el.webkitMatchesSelector('.x'),typeof document.webkitMatchesSelector];
   for(const [node,method] of [[el,'matches'],[el,'closest'],[el,'querySelector'],[document,'querySelectorAll'],[document.createDocumentFragment(),'querySelector']]){
    try{node[method]('[')}catch(e){r.push(e.name,e.code,e instanceof DOMException,e.constructor===DOMException)}
    try{node[method]()}catch(e){r.push(e.constructor===TypeError)}
    try{node[method](Symbol())}catch(e){r.push(e.constructor===TypeError)}
    const sent=new TypeError('page');try{node[method]({toString(){throw sent}})}catch(e){r.push(e===sent)}
   }
   return r;
  })()`)).toEqual([true,'matches',true,'undefined',...Array.from({length:5},()=>['SyntaxError',12,true,true,true,true,true]).flat()]);
 }finally {await host.close();}
});

test('selector objects convert once with the string hint before parsing', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://test.local/',source:'<!doctype html><body>'});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(() => {
      const seen = [];
      const selector = {[Symbol.toPrimitive](hint) { seen.push(hint); return 'body'; }};
      for (const [node, key] of [[document,'querySelector'],[document,'querySelectorAll'],
        [document.body,'matches'],[document.body,'closest'],[document.createDocumentFragment(),'querySelector']])
        node[key](selector);
      const match = document.querySelector({valueOf(){throw Error('unexpected valueOf')},toString(){return 'body'}});
      return [seen,match === document.body];
    })()`)).toEqual([Array(5).fill('string'),true]);
  } finally { host.close(); }
});

test('quoted parentheses in functional selectors preserve matching and style buckets', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://test.local/', source:`<!doctype html>
      <style>:is([data-x=") .trap"], .real) {color:rgb(1,2,3)}
      :where([title="(, )"],.real){width:123px}</style>
      <div class=real></div><p data-x=") .trap"></p>`});
    expect(await host.call('evaluate', `(() => {
      const s = getComputedStyle(document.querySelector('.real'));
      return [s.color, s.width, document.querySelectorAll(':is([data-x=") .trap"], .real)').length];
    })()`)).toEqual(['rgb(1, 2, 3)','123px',2]);
  } finally { host.close(); }
});

test('CSS identifiers, namespace qualifiers and attribute value flags survive selector list validation',async()=>{
 const host=new RendererHost({timeout:20000});
 try {
  await host.call('loadDocument',{url:'https://attrs.test/',source:'<!doctype html><style>'+
    'div[data-name=value i],.no{margin-left:11px} .yes,#-3{margin-right:10px}'+
    '.yes, [data-name=value z]{padding-left:9px}</style>'+
    '<div class=yes data-name=VaLuE data-中文=ok title="Ä" empty="" words="a b"></div>'});
  expect(await host.call('evaluate',String.raw`(()=>{
    const x=document.querySelector('div');
    const s=getComputedStyle(x);
    const result=[s.marginLeft,s.marginRight,s.paddingLeft];
    for(const q of ['[data-name=value I]','[data-name="value"S]','[data-name=va/**/i]',
      '[data-name^="va" \\69]','[data-name$=ue i ]','[title="ä" i]','[data-中文]',
      '[*|data-name]','[|data-name=VaLuE s]',':not(:is(undefined|div))',
      '[empty~=""]','[words~="a b"]','[words|="a"]','[empty^=""]']) result.push(x.matches(q));
    for(const q of ['.yes,#-3','.yes,[title=foo z]','.yes,[title=value i i]','.yes,undefined|div'])
      try{x.matches(q);result.push(false)}catch(e){result.push(e.name==='SyntaxError')}
    return result;
  })()`)).toEqual(['11px','0px','0px',true,false,false,true,true,false,true,true,true,true,false,false,false,false,
    true,true,true,true]);
 }finally{host.close();}
});

test('stylesheet rejection leaves future DOM queries strict and implicit attribute flags are HTML-only',async()=>{
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://attrs.test/',source:'<!doctype html>'+
      '<style>[lang|=en]{color:green}[type=ab]{margin-left:5px}[type=ab s]{margin-right:8px}</style>'+
      '<div type="AB" lang="EN-us"></div><svg><a type="AB"></a></svg>'});
    expect(await host.call('evaluate',`(()=>{
      const style=document.createElement('style');
      document.head.appendChild(style);
      const div=document.querySelector('div'),a=document.querySelector('svg a');
      const result=[getComputedStyle(div).color,getComputedStyle(div).marginLeft,getComputedStyle(div).marginRight,
        div.matches('[lang^=en]'),div.matches('[lang=EN-US s]'),a.matches('[type=ab]'),a.matches('[type=ab i]')];
      for(const q of ['[foo="bar" i i]','[foo= i "bar"]','[foo="abc" z]']){
        style.textContent=q+'{margin:1px}';
        result.push(style.sheet.cssRules.length);
        for(const query of [()=>document.querySelector(q),()=>document.querySelectorAll(q),()=>div.matches(q)])
          try{query();result.push(false)}catch(e){result.push(e instanceof DOMException && e.name==='SyntaxError')}
      }
      return result;
    })()`)).toEqual(['rgb(0, 128, 0)','5px','0px',true,false,false,true,
      0,true,true,true,0,true,true,true,0,true,true,true]);
  }finally{host.close();}
});

test('comments separate CSS tokens without changing quoted text or compound selectors',async()=>{
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://attrs.test/',source:'<!doctype html><style>'+
      '[foo=bar/**//**/i]{margin-left:4px} .a/**/.b[title="a/**/b"]{padding-left:5px}'+
      '[foo="bar" /**/ I]{margin-top:6px}</style><div class="a b" foo="BAR" title="a/**/b"></div>'});
    expect(await host.call('evaluate',`(()=>{
      const rules=document.styleSheets[0].cssRules,div=document.querySelector('div'),s=getComputedStyle(div);
      const values=[s.marginLeft,s.marginTop,s.paddingLeft,div.matches('[foo=bar/**/i]'),
        rules[0].selectorText,rules[1].selectorText,rules[2].selectorText];
      rules[2].selectorText='[foo="bar"/**/s]';
      return [...values,rules[2].selectorText,s.marginLeft,s.marginTop,s.paddingLeft];
    })()`)).toEqual(['4px','6px','5px',true,'[foo="bar" i]','.a.b[title="a/**/b"]','[foo="bar" i]',
      '[foo="bar" s]','4px','0px','5px']);
  }finally{host.close();}
});

test('DOM selector preprocessing closes EOF blocks without relaxing CSS rule validation',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://attrs.test/',source:'<!doctype html><style></style>'+
      '<p foo="bar" id="spaces"></p><b id="eof�"></b><i id="a�b"></i>'});
    expect(await host.call('evaluate',String.raw`(()=>{
      const result=[];
      for(const q of ["#spac\\65\r\ns","#eof\\","#a\0b","[foo='bar'","::slotted(p","::highlight(info)"])
        result.push(document.querySelector(q)?.localName??null);
      for(const q of ["::slotted(a b)","::slotted(,)","[foo=]","[foo='bar']]",":has(>)"])
        try{document.querySelector(q);result.push(false)}catch(e){result.push(e.name==='SyntaxError')}
      const style=document.querySelector('style');
      style.textContent="[foo='bar' {i}]{color:red}";
      return [...result,style.sheet.cssRules.length];
    })()`)).toEqual(['p','b','i','p',null,null,true,true,true,true,true,0]);
  }finally{host.close();}
},20000);

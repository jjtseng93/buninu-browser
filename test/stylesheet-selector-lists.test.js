import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {parseStyleSheet} from '../lib/style/computed-style.js';

test('ordinary selector lists are atomic before indexing and before expanding nested rules',()=>{
  for(const invalid of [':bogus',':unknown(1,2)','::bogus','.a::before.foo','[x=]','1x','#','a >','',
    'unbound|div',':not(:bogus)',':has(:bogus)',':has(> span,:bogus)',':not(.a,:bogus)',
    ':has(.a,123)',':not(:unknownpseudo,.a)',':has(>.a,)',':not(,.a)']) {
    for(const list of ['.ok,'+invalid,invalid+',.ok']) {
      expect(parseStyleSheet(list+' { color:red }')).toHaveLength(0);
      expect(parseStyleSheet(list+' { & span { color:red } }')).toHaveLength(0);
    }
  }
  for(const valid of ['.ok, div','.ok, [title="x,y"]','.ok, .a\\,b','.ok, :is(.a,:bogus)',
    '.ok, :where(.a,:bogus)','.ok, :has(> :is(span,:bogus))','.ok, :not(:where(.a,:bogus))',
    '.ok, :where(:not(.a,:bogus),.b)', '.ok, :is(:has(>.a, :bogus),.b)',
    '.ok, ::marker','.ok, :is(.a,unused|div)','.ok, :is([title=":bogus()"], :bogus)'])
    expect(parseStyleSheet(valid+'{color:green}')).toHaveLength(2);
  expect(parseStyleSheet('@namespace s "urn:svg";.ok,s|path {color:red}')).toHaveLength(2);
});

test('only :is and :where recover invalid alternatives in stylesheets and DOM queries',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://selector.test/',source:'<!doctype html><style>'+
      '#x,:bogus{background-color:red} #x,::bogus{color:red} .missing,:bogus,#x {padding-top:10px}'+
      ':is(#x,:bogus){margin-left:11px}:where(:bogus,#x){margin-right:12px}'+
      '#x:has(:bogus,> span){padding-left:13px}#x:not(.no,:bogus){padding-right:14px}'+
      ':is(#x,:bogus),:bogus {padding-bottom:15px} #x,:bogus{ & span{color:red} }'+
      '</style><div id=x><span></span></div>'});
    expect(await host.call('evaluate',`(()=>{
      const el=document.getElementById('x'),style=getComputedStyle(el),sheet=document.styleSheets[0];
      const result=[sheet.cssRules.length,style.backgroundColor,style.color,style.paddingTop,style.paddingBottom,
        style.marginLeft,style.marginRight,style.paddingLeft,style.paddingRight,getComputedStyle(el.firstChild).color];
      const error=f=>{try{f();return ''}catch(e){return e.name}};
      result.push(error(()=>sheet.insertRule('#x, :bad{color:red}')),
        error(()=>sheet.insertRule('#x, ::bad{color:red}')),
        error(()=>sheet.insertRule('#x:has(span,123){color:red}')),
        error(()=>sheet.insertRule('#x:not(.a,:bogus){color:red}')),
        error(()=>el.matches(':not(.no,:bogus)')),error(()=>document.querySelector(':has(span,:bogus)')),
        CSS.supports('selector(:is(#x,:bogus))'));
      const i=sheet.insertRule('#x, [title="x,y"]{color:blue}');
      sheet.cssRules[i].selectorText='#x, :bad';
      result.push(sheet.cssRules[i].selectorText,style.color);
      return result;
    })()`)).toEqual([2,'rgba(0, 0, 0, 0)','rgb(0, 0, 0)','0px','0px','11px','12px','0px','0px','rgb(0, 0, 0)',
      'SyntaxError','SyntaxError','SyntaxError','SyntaxError','SyntaxError','SyntaxError',false,'#x, [title="x,y"]','rgb(0, 0, 255)']);
  }finally{host.close();}
});

test('relative lists keep their combinators and sibling dependencies through forgiving inner functions',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://selector.test/',source:`<!doctype html><style>
      #x:has(> .absent, > :is(.ok, :bogus)) {margin-left:11px}
      #x:has(> :where(:bogus, .absent), + span.on > b) {margin-right:12px}
      #x:has(~ p) {padding-left:13px}
      #x:has(> .absent, .ok) {padding-right:14px}
      #x:has(> .ok .absent, .absent + b) {padding-top:15px}
      </style><main><div id=x><b class=ok></b></div><span><b></b></span><p></p></main>`});
    expect(await host.call('evaluate',`(()=>{
      const x=document.getElementById('x'),s=getComputedStyle(x),next=x.nextElementSibling;
      const result=[s.marginLeft,s.marginRight,s.paddingLeft,s.paddingRight,s.paddingTop];
      next.className='on';
      result.push(getComputedStyle(x).marginRight,x.matches(':has(>.bad, + span.on > b, ~ .missing)'));
      next.className='';
      result.push(getComputedStyle(x).marginRight,x.matches(':has(~ p)'),x.matches(':has(.ok .missing)'));
      const err=f=>{try{f();return ''}catch(e){return e.name}};
      x.matches(':has(*)');
      result.push(err(()=>x.matches(':has(:has(*))')),x.matches(':has(:is(:has(*),b))'),
        x.matches(':has(:is(:has(*)))'),x.matches(':has(*)'));
      const parent=x.parentElement;
      result.push(parent.querySelector('body:has(:scope) b')===x.firstElementChild,
        parent.querySelectorAll('body:has(:scope) b').length);
      return result;
    })()`)).toEqual(['11px','0px','13px','14px','0px','12px',true,'0px',true,false,
      'SyntaxError',true,false,true,true,2]);
  }finally{host.close();}
});

test('shadow host relative selectors operate inside the tree and do not borrow the host class',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://selector.test/',source:`<!doctype html><div class=outer id=x>
      <template shadowrootmode=open><style>
        :host:has(.child){padding-left:10px}
        :host:has(:is(.outer .child)){padding-right:12px}
      </style><div><span></span></div></template><span class=child></span></div>`});
    expect(await host.call('evaluate',`(()=>{
      const x=document.getElementById('x'),child=x.shadowRoot.querySelector('span');
      const read=()=>[getComputedStyle(x).paddingLeft,getComputedStyle(x).paddingRight];
      const result=read();
      child.className='child';
      result.push(...read());
      child.parentElement.className='outer';
      return result.concat(read());
    })()`)).toEqual(['0px','0px','10px','0px','10px','12px']);
  }finally{host.close();}
});

test('a changed relational match invalidates both earlier anchors and following subjects',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://selector.test/',source:`<!doctype html><style>
      main:has(+ aside){margin-left:9px}
      main:has(> .ok) + aside {margin-right:7px}
      main:has(.ok) ~ footer{padding-top:11px}
      </style><main><b></b></main><aside></aside><footer></footer>`});
    expect(await host.call('evaluate',`(()=>{
      const main=document.querySelector('main'),aside=main.nextElementSibling,footer=aside.nextElementSibling;
      const read=()=>[getComputedStyle(main).marginLeft,getComputedStyle(aside).marginRight,getComputedStyle(footer).paddingTop];
      const result=[read()];
      main.firstElementChild.className='ok';
      result.push(read());
      const divider=document.createElement('div');
      main.after(divider);
      result.push(read());
      divider.remove();
      main.firstElementChild.remove();
      return result.concat([read()]);
    })()`)).toEqual([['9px','0px','0px'],['9px','7px','11px'],['0px','0px','11px'],['9px','0px','0px']]);
  }finally{host.close();}
});

test('CSSOM distinguishes forgiving alternatives from invalid host and negation lists',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://selector.test/',source:'<!doctype html><style></style>'});
    expect(await host.call('evaluate',`(()=>{
      const sheet=document.styleSheets[0], result=[];
      for(const selector of [':not(::before)',':host(:not(.one .two))']) {
        for(const operation of [()=>document.querySelector(selector),()=>sheet.insertRule(selector+'{}')]) {
          try{operation();result.push(false)}catch(e){result.push(e.name==='SyntaxError')}
        }
      }
      for(const selector of [':host(:is(.one .two))',':is(::before:HOVER, .ok)',':has(*|*)',':not([a],[b])']){
        sheet.insertRule(selector+'{}');
        result.push(sheet.cssRules[0].selectorText,CSS.supports('selector('+selector+')'));
      }
      return result;
    })()`)).toEqual([true,true,true,true,':host(:is(.one .two))',false,':is(::before:HOVER, .ok)',false,
      ':has(*)',true,':not([a], [b])',true]);
  }finally{host.close();}
});

test('overlapping relative searches visit a failed subtree once and still find the next branch',async()=>{
  const {parseHTMLDocument}=await import('../lib/happy-dom/parser.js');
  const depth=36;
  const {document,window}=parseHTMLDocument('<div>'.repeat(depth)+'</div>'.repeat(depth)+
    '<section><div><div><div><b id=found></b></div></div></div></section>'+
    '<i></i><i></i><em></em><i></i><b></b>');
  try {
    let reads=0;
    for(const node of document.body.firstElementChild.querySelectorAll('div')){
      Object.defineProperty(node,'id',{get(){reads++;return '';}});
    }
    expect(document.body.matches(':has(div div div #missing)')).toBeFalse();
    expect(reads).toBeLessThanOrEqual(depth);
    expect(document.body.matches(':has(div div div #found)')).toBeTrue();
    const first=document.querySelector('i');
    expect(first.matches(':has(~ i ~ em)')).toBeTrue();
    expect(first.matches(':has(~ i ~ u)')).toBeFalse();
    expect(first.matches(':has(~ i + b)')).toBeTrue();
    expect(document.body.matches(':has(div > b)')).toBeTrue();
  }finally{window.happyDOM.close();}
});

test('class prefixes require a nonempty suffix after exactly the requested dashes',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://selector.test/',source:'<!doctype html><style>'+
      '.row-*{color:red}.row--*{color:blue}.row-* .child{margin-left:6px}'+
      '.row-* + .sibling{padding-top:5px}main:has(>.row-*){margin-top:4px}'+
      '</style><main><div><span class="child"></span></div><i class="sibling"></i></main>'});
    expect(await host.call('evaluate',String.raw`(()=>{
      const main=document.querySelector('main'),row=main.firstChild,child=row.firstChild,other=row.nextSibling;
      const state=value=>{
        row.className=value;
        return [row.matches('.row-*'),row.matches('.row--*'),getComputedStyle(row).color,
          getComputedStyle(child).marginLeft,getComputedStyle(other).paddingTop,getComputedStyle(main).marginTop];
      };
      const a=state('row-'),b=state('row-x row-y'),c=state('row--x'),d=state('row-* tag-b');
      return [a,b,c,d,row.matches('.row-\\*'),row.matches('.tag-*.row-*'),row.matches(':is(.invalid*,.row-*)'),
        document.querySelectorAll('i.row-*, div.tag-*').length,CSS.supports('selector(.row-*)'),
        CSS.supports('selector(.row*)'),CSS.supports('selector(.row-**)')];
    })()`)).toEqual([
      [false,false,'rgb(0, 0, 0)','0px','0px','0px'],[true,false,'rgb(255, 0, 0)','6px','5px','4px'],
      [false,true,'rgb(0, 0, 255)','0px','0px','0px'],[true,false,'rgb(255, 0, 0)','6px','5px','4px'],
      true,true,true,1,true,false,false]);
  }finally{host.close();}
});

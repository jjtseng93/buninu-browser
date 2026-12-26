import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {parseStyleSheet} from '../lib/style/computed-style.js';

test('ordinary selector lists are atomic before indexing and before expanding nested rules',()=>{
  for(const invalid of [':bogus',':unknown(1,2)','::bogus','.a::before.foo','[x=]','1x','#','a >','',
    'unbound|div',':not(:bogus)',':has(:bogus)']) {
    for(const list of ['.ok,'+invalid,invalid+',.ok']) {
      expect(parseStyleSheet(list+' { color:red }')).toHaveLength(0);
      expect(parseStyleSheet(list+' { & span { color:red } }')).toHaveLength(0);
    }
  }
  for(const valid of ['.ok, div','.ok, [title="x,y"]','.ok, .a\\,b','.ok, :is(.a,:bogus)',
    '.ok, :where(.a,:bogus)','.ok, :has(> span,:bogus)','.ok, :not(.a,:bogus)',
    '.ok, ::marker','.ok, :is(.a,unused|div)','.ok, :is([title=":bogus()"], :bogus)'])
    expect(parseStyleSheet(valid+'{color:green}')).toHaveLength(2);
  expect(parseStyleSheet('@namespace s "urn:svg";.ok,s|path {color:red}')).toHaveLength(2);
});

test('stylesheet recovery is scoped to functional arguments and never changes DOM queries',async()=>{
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
        error(()=>el.matches(':not(.no,:bogus)')),error(()=>document.querySelector(':has(span,:bogus)')),
        CSS.supports('selector(:is(#x,:bogus))'));
      const i=sheet.insertRule('#x, [title="x,y"]{color:blue}');
      sheet.cssRules[i].selectorText='#x, :bad';
      result.push(sheet.cssRules[i].selectorText,style.color);
      return result;
    })()`)).toEqual([4,'rgba(0, 0, 0, 0)','rgb(0, 0, 0)','0px','0px','11px','12px','13px','14px','rgb(0, 0, 0)',
      'SyntaxError','SyntaxError','SyntaxError','SyntaxError',false,'#x, [title="x,y"]','rgb(0, 0, 255)']);
  }finally{host.close();}
});

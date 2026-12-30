import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {normalizeKeywordProperty} from '../lib/style/keyword-properties.js';

test('a flow shorthand serializes even when its longhands are the only declarations',()=>{
  const {window,document}=parseHTMLDocument('');
  try{
    for(const [name,value] of [['white-space','pre'],['white-space','normal'],['text-wrap','nowrap'],
      ['font-synthesis','none'],['flex-flow','column wrap'],['text-box','normal']]){
      const element=document.createElement('span');
      element.style.setProperty(name,value);
      expect(element.style.cssText).toBe(name+': '+value+';');
      expect(element.getAttribute('style')).toBe(element.style.cssText);
    }
    const style=document.createElement('span').style;
    style.cssText='white-space-collapse:preserve; text-wrap-mode:nowrap !important; white-space-trim:none';
    expect(style.cssText).toBe('white-space-collapse: preserve; text-wrap-mode: nowrap !important; white-space-trim: none;');
  }finally{window.happyDOM.abort();}
});

test('keyword grammars enforce complete tokens and canonicalize unordered pairs',()=>{
  for(const [name,value,expected] of [
    ['break-inside','aVoId-Page','avoid-page'],['break-inside','avoid page',null],
    ['font-kerning','n\\6f ne','none'],['text-decoration-skip-spaces','end start','start end'],
    ['scrollbar-gutter','both-edges STABLE','stable both-edges'],['scrollbar-gutter','both-edges',null],
    ['ruby-overhang','none','spaces'],['resize','none auto',null],
    ['nav-up','#MixedCase ROOT','#MixedCase root'],['nav-down',"#foo 'Here'",'#foo "Here"'],
    ['nav-left','#42',null],['nav-right','#\\34 2','#\\34 2'],['nav-left','#target extra',null],
    ['nav-left','#target current root',null],['nav-down','url(#go)',null],
    ['widows','0',null],['column-count','1.2',null],['orphans','+02','2'],
    ['orphans','calc(10px + 1px)',null],['text-combine-upright','var(--pending)','var(--pending)'],
  ]) expect(normalizeKeywordProperty(name,value,true)).toBe(expected);
});

test('keyword longhands follow inheritance, CSS-wide resets and live declaration changes',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://keywords.test/',source:`<!doctype html>
    <style>section {font-kerning:none; break-inside:avoid; --n: 4; widows:calc(var(--n) + 2)}
    p {break-before:avoid-page; orphans:var(--invalid);}</style>
    <section><p></p></section>`});
    await host.call('whenLoaded');
    const values=await host.call('evaluate',`(()=>{
      const p=document.querySelector('p'), parent=p.parentElement;
      const css=getComputedStyle(p), list=[css.fontKerning,css.breakInside,css.breakBefore,css.widows,css.orphans];
      p.style.breakInside='inherit';
      parent.style.fontKerning='normal';
      parent.style.setProperty('--n','7');
      p.style.breakBefore='bogus';
      list.push(css.fontKerning,css.breakInside,css.breakBefore,css.widows);
      p.style.fontKerning='initial'; p.style.breakInside='unset';
      p.style.textDecorationSkipSpaces='end start';
      list.push(css.fontKerning,css.breakInside,p.style.textDecorationSkipSpaces,css.textDecorationSkipSpaces,
        CSS.supports('resize','vertical'),CSS.supports('resize','none both'));
      return list;
    })()`);
    expect(values).toEqual(['none','auto','avoid-page','6','2','normal','avoid','avoid-page','9',
      'auto','auto','start end','start end',true,false]);
  }finally{host.close()}
});

test('logical floats align to their edge and collapsed boxes keep geometry without receiving hits',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://boxes.test/',source:`<!doctype html>
      <style>body{margin:0}section{width:200px;height:40px}
      i{display:block;width:30px;height:30px;float:inline-end}
      #box{visibility:collapse;width:100px;height:50px}
      b{display:block;width:20px;height:20px;visibility:visible}</style>
      <section><i></i></section><section dir=rtl><i></i></section><div id=box><b></b></div>`});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(()=>{
      const [a,b]=document.querySelectorAll('i'), box=document.getElementById('box');
      const style=getComputedStyle(box);
      const values=[a.offsetLeft,b.offsetLeft,getComputedStyle(b).float,style.visibility,
        box.offsetHeight,document.elementFromPoint(40,94)===box,document.elementFromPoint(5,86)?.tagName];
      box.style.visibility='visible';
      values.push(style.visibility,document.elementFromPoint(40,94)===box);
      return values;
    })()`)).toEqual([170,0,'inline-end','collapse',50,false,'B','visible',true]);
  } finally {host.close()}
});

test('white-space and text-wrap share the mode without resetting each other’s other longhands',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://wrap.test/',source:`<!doctype html>
      <style>section{font:16px/20px monospace;width:38px;text-wrap:balance}
      div{--space:pre;white-space:var(--space)}pre{margin:0;font:inherit}</style>
      <section><div>abc def</div><pre>abc def</pre></section>`});
    await host.call('whenLoaded');
    const values=await host.call('evaluate',`(()=>{
      const el=document.querySelector('div'), pre=document.querySelector('pre');
      const css=getComputedStyle(el);
      const row=()=>[css.whiteSpace,css.whiteSpaceCollapse,css.textWrap,el.offsetHeight];
      const rows=[row()];
      el.style.textWrapMode='wrap'; rows.push(row());
      el.style.textWrap='nowrap pretty'; rows.push(row());
      el.style.whiteSpace='normal'; rows.push(row());
      el.style.whiteSpace='discard-before preserve nowrap';
      rows.push([el.style.whiteSpace,css.textWrap,css.whiteSpaceTrim]);
      pre.style.textWrapMode='wrap';
      rows.push([getComputedStyle(pre).whiteSpace,pre.offsetHeight]);
      el.style.fontSynthesis='position weight oblique-only';
      rows.push([css.fontSynthesis,css.fontSynthesisSmallCaps,el.style.fontSynthesisStyle]);
      el.style.cssText='white-space:pre; font-synthesis:none; all:initial';
      rows.push([css.whiteSpace,css.textWrap,css.fontSynthesisStyle]);
      return rows;
    })()`);
    expect(values).toEqual([
      ['pre','preserve','nowrap balance',20],['pre-wrap','preserve','balance',40],
      ['pre','preserve','nowrap pretty',20],['normal','collapse','pretty',40],
      ['preserve nowrap discard-before','nowrap pretty','discard-before'],
      ['pre-wrap',40],['weight oblique-only position','none','oblique-only'],['normal','wrap','auto'],
    ]);
  }finally{host.close()}
});

test('OpenType settings normalize in computed style and re-shape both layout and retained paint', async()=>{
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://font.test/',source:`<!doctype html>
      <style>span{font-size:44px;font-family:sans-serif}body{font-variant-numeric:ordinal tabular-nums}</style>
      <span id="t">AVAVAV fi fi</span>`});
    await host.call('whenLoaded');
    const measure=()=>host.call('evaluate',`document.querySelector('span').getBoundingClientRect().width`);
    const width=await measure(),before=await host.call('screenshot');
    expect(await host.call('evaluate',`(()=>{
      const t=document.querySelector('span'),s=getComputedStyle(t);
      t.style.fontFeatureSettings='"liga" on, "kern" off, "liga" 0';
      t.style.fontFeatureSettings='"invalid"';
      t.style.fontVariantNumeric='lining-nums oldstyle-nums';
      return [s.fontFeatureSettings,s.fontVariantNumeric,t.style.fontVariantNumeric];
    })()`)).toEqual(['"kern" 0, "liga" 0','tabular-nums ordinal','']);
    expect(await measure()).toBeGreaterThan(width);
    expect(await host.call('screenshot')).not.toBe(before);
    await host.call('evaluate',`document.querySelector('span').style.fontFeatureSettings='normal'`);
    expect(await measure()).toBe(width);
    expect(await host.call('screenshot')).toBe(before);
  }finally{host.close();}
},30000);

test('typographic keyword sets reject conflicts and preserve CSS strings',()=>{
  expect(normalizeKeywordProperty('font-variant-east-asian','ruby full-width jis78')).toBe('jis78 full-width ruby');
  expect(normalizeKeywordProperty('font-variant-ligatures','contextual no-contextual')).toBeNull();
  expect(normalizeKeywordProperty('font-variation-settings','"wdth" 120, "wght" 1e2')).toBe('"wdth" 120, "wght" 100');
  expect(normalizeKeywordProperty('font-language-override','"ENG "')).toBe('"ENG"');
  expect(normalizeKeywordProperty('text-autospace','replace')).toBe('replace');
  expect(normalizeKeywordProperty('hyphenate-limit-chars','5 2 2')).toBe('5 2');
});

test('text box and spacing shorthands expand independently and retain pending variables',async()=>{
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://text.test/',source:'<span></span>'});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(()=>{
      const el=document.querySelector('span'),s=el.style,c=getComputedStyle(el);
      s.textBox='cap alphabetic trim-start';
      s.textBox='cap trim-end alphabetic';
      s.textSpacing='no-autospace space-all';
      const values=[s.textBox,c.textBoxTrim,c.textBoxEdge,s.textSpacing,c.textSpacingTrim,c.textAutospace];
      s.setProperty('--t','trim-end ex');
      s.textBox='var(--t)';
      s.textSpacing='normal';
      return values.concat([s.textBox,c.textBox,c.textSpacingTrim,c.textAutospace]);
    })()`)).toEqual(['trim-start cap alphabetic','trim-start','cap alphabetic','none','space-all','no-autospace',
      'var(--t)','trim-end ex','normal','normal']);
  }finally{host.close();}
},30000);

test('font resets independent feature properties and aliases font stretch to width',async()=>{
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://font.test/',source:`<style>
      div{font-kerning:none;font-variant-numeric:tabular-nums;font:italic 20px serif}
    </style><div></div>`});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(()=>{
      const node=document.querySelector('div'),s=node.style,c=getComputedStyle(node);
      const result=[c.fontKerning,c.fontVariantNumeric];
      s.font='16px sans-serif';
      s.fontVariant='ordinal small-caps';
      result.push(s.fontVariant,s.font,c.fontVariantNumeric);
      s.font='oblique 15deg small-caps 600 16px serif';
      result.push(c.fontStyle,c.fontVariantNumeric,s.fontVariantCaps);
      s.fontWidth='calc(50% + 25%)';
      result.push(s.fontStretch,c.fontWidth,c.fontStretch);
      s.font='menu';
      return result.concat([s.font,s.fontVariant,s.fontVariantCaps]);
    })()`)).toEqual(['auto','normal','small-caps ordinal','','ordinal','oblique 15deg','normal','small-caps',
      'calc(75%)','75%','75%','menu','','']);
  }finally{host.close();}
},30000);

test('oblique and width animations interpolate through normal and follow inherited angles',async()=>{
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://font.test/',source:'<div style="font-style:oblique 20deg"><span>x</span></div>'});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(()=>{
      const span=document.querySelector('span'),style=getComputedStyle(span);
      const anim=span.animate({fontStyle:['oblique -20deg','inherit'],fontStretch:['75%','125%']},1000);
      anim.pause();
      anim.currentTime=500;
      const result=[style.fontStyle,style.fontStretch];
      span.parentNode.style.fontStyle='oblique 10deg';
      result.push(style.fontStyle);
      anim.cancel();
      span.style.fontStyle='oblique 0.785398165rad';
      return result.concat(style.fontStyle);
    })()`)).toEqual(['normal','100%','oblique -5deg','oblique 45deg']);
  }finally{host.close();}
},30000);

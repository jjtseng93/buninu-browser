import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {StyleEngine,supportsDeclaration} from '../lib/style/computed-style.js';
import {RenderTreeBuilder} from '../lib/render-tree/index.js';
import {LayoutEngine} from '../lib/layout/text-layout.js';
import {RendererHost} from '../lib/renderer/host.js';

function fixture(html, run) {
  const {window,document}=parseHTMLDocument('<!doctype html>'+html);
  try {
    const sheets=Array.from(document.querySelectorAll('style'),e=>e.textContent);
    const styles=new StyleEngine().compute(document,sheets);
    const tree=new RenderTreeBuilder().build(document,styles);
    const layout=new LayoutEngine().layout(tree,{x:0,y:0,width:320});
    const element=id=>document.getElementById(id);
    const size=id=>{
      const box=layout.boxes.find(box=>tree.nodesById.get(box.nodeId)?.domNode===element(id));
      return [box.width,box.height];
    };
    run({styles,size,element});
  } finally {window.happyDOM.close();}
}

test('intrinsic size expands per-axis auto qualifiers and rejects invalid values atomically',()=>{
  fixture('<main id=outer style="contain-intrinsic-size:auto 1em 30px;font-size:20px"><div id=inner style="contain-intrinsic-size:inherit;writing-mode:vertical-lr;contain-intrinsic-inline-size:5px"></div></main>',
    ({styles,element})=>{
      const inner=styles.get(element('inner'));
      expect(inner.containIntrinsicWidth).toEqual({auto:true,length:20});
      expect(inner.containIntrinsicHeight).toEqual({auto:false,length:5});
      const css=element('outer').style;
      expect(css.containIntrinsicWidth).toBe('auto 1em');
      expect(css.containIntrinsicHeight).toBe('30px');
      css.containIntrinsicSize='auto none auto none';
      expect(css.containIntrinsicSize).toBe('auto none');
      for (const invalid of ['1px auto','-1px','2%','calc(2% + 1px)','auto none 2px 3px']) {
        css.containIntrinsicSize=invalid;
        expect(css.containIntrinsicSize).toBe('auto none');
        expect(supportsDeclaration('contain-intrinsic-size',invalid)).toBeFalse();
      }
    });
});

test('size containment replaces intrinsic dimensions independently while preserving definite sizes and edges',()=>{
  fixture(`<style>
    main > div {width:max-content;contain-intrinsic-size:68px 42px;padding:2px;border:1px solid}
    article {width:40px;height:20px}
    #x {contain:inline-size}
    #y {writing-mode:vertical-rl;contain:inline-size}
    #both {content-visibility:hidden}
    #explicit {width:100px;height:80px;contain:size}
    canvas {display:block;contain:inline-size;contain-intrinsic-size:35px 90px}
  </style>
  <main>
    <div id=x><article></article></div>
    <div id=y><article></article></div>
    <div id=both><article></article></div>
    <div id=explicit><article></article></div>
    <canvas id=image width=60 height=20></canvas>
  </main>`,({size})=>{
    expect(size('x')).toEqual([74,26]);
    expect(size('y')).toEqual([46,48]);
    expect(size('both')).toEqual([74,48]);
    expect(size('explicit')).toEqual([106,86]);
    expect(size('image')).toEqual([35,20]);
  });
});

test('last remembered dimensions follow resize delivery and survive synchronous reads and a temporary inline box',async()=>{
  const host=new RendererHost({timeout:30000});
  try {
    await host.call('loadDocument',{url:'https://intrinsic.test/',source:`<!doctype html>
      <main style="width:max-content;height:max-content;padding:2px;border:3px solid">
        <div style="width:80px;height:30px"></div>
      </main>`});
    await host.call('whenLoaded');
    const sizes=await host.call('evaluate',`(async()=>{
      const target=document.querySelector('main'), child=target.firstElementChild;
      const size=()=>[target.clientWidth,target.clientHeight];
      const frame=()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
      target.style.containIntrinsicSize='auto 1px auto 2px';
      target.style.contentVisibility='hidden';
      const values=[size()];
      target.style.contentVisibility='visible';
      await new Promise(done=>{
        const observer=new ResizeObserver(()=>{
          observer.disconnect();
          target.style.contentVisibility='hidden';
          values.push(size());
          done();
        });
        observer.observe(target);
      });
      target.style.contentVisibility='visible';
      child.style.width='90px';
      values.push(size());
      target.style.contentVisibility='hidden';
      values.push(size());
      target.style.display='inline';
      values.push(size());
      await frame();
      target.style.display='block';
      target.style.writingMode='vertical-lr';
      values.push(size());
      target.style.containIntrinsicSize='none';
      values.push(size());
      target.style.containIntrinsicSize='auto 1px auto 2px';
      values.push(size());
      return values;
    })()`);
    expect(sizes).toEqual([[5,6],[84,34],[94,34],[84,34],[0,0],[34,84],[4,4],[5,6]]);
  } finally {await host.close();}
},40000);

test('detaching a remembered subtree for a rendering opportunity discards its previous fallback',async()=>{
  const host=new RendererHost({timeout:30000});
  try {
    await host.call('loadDocument',{url:'https://intrinsic.test/',source:`<!doctype html>
      <section><main style="width:max-content;contain-intrinsic-size:auto 6px">
        <div style="width:70px;height:24px"></div>
      </main></section>`});
    await host.call('whenLoaded');
    const widths=await host.call('evaluate',`(async()=>{
      const section=document.querySelector('section'), target=section.firstElementChild;
      const frame=()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
      const widths=[target.clientWidth];
      await frame();
      target.style.contentVisibility='hidden';
      widths.push(target.clientWidth);
      section.remove();
      document.body.append(section);
      widths.push(target.clientWidth);
      section.remove();
      await frame();
      document.body.append(section);
      widths.push(target.clientWidth);
      return widths;
    })()`);
    expect(widths).toEqual([70,70,70,6]);
  } finally {await host.close();}
},40000);

test('multicol intrinsic contributions include gaps unless an explicit fallback supplies the whole size',()=>{
  fixture(`<style>
    section{width:max-content;column-count:3;column-gap:12px}
    div{width:40px}
    #empty{contain:size;column-width:30px}
    #override{contain:size;column-width:30px;contain-intrinsic-width:60px}
    #unmeasured{content-visibility:hidden;contain-intrinsic-size:auto none}
    #minimum{width:min-content;column-width:30px}
  </style>
  <section id=natural><div></div></section>
  <section id=empty><div></div></section>
  <section id=override><div></div></section>
  <section id=unmeasured><div></div></section>
  <section id=minimum><div></div></section>`,({size})=>{
    expect(['natural','empty','override','unmeasured','minimum'].map(id=>size(id)[0]))
      .toEqual([144,114,60,24,30]);
  });
});

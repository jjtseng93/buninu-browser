import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {StyleEngine,supportsDeclaration} from '../lib/style/computed-style.js';
import {RenderTreeBuilder} from '../lib/render-tree/index.js';
import {LayoutEngine} from '../lib/layout/text-layout.js';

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

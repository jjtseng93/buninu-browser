import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {StyleEngine,parseDeclarations,supportsDeclaration} from '../lib/style/computed-style.js';
import {normalizeSizingValue,computedSizingValue} from '../lib/style/sizing-values.js';
import {RenderTreeBuilder} from '../lib/render-tree/index.js';
import {LayoutEngine} from '../lib/layout/text-layout.js';

const names=['width','height','min-width','min-height','max-width','max-height','inline-size','block-size','min-inline-size','min-block-size','max-inline-size','max-block-size'];

test('sizing declarations reject invalid dimensions without replacing CSSOM values or priority',()=>{
  const {window,document}=parseHTMLDocument('<div></div>');
  try {
    const style=document.querySelector('div').style;
    for(const name of names) {
      const initial=name.startsWith('max-')?'none':'auto';
      for(const [input,expected] of [['0','0px'],['.5PX','0.5px'],['1e2%','100%'],['10px/**/','10px'],['calc(1in + 2px)','calc(98px)'],['calc(50% - 2em)','calc(50% - 2em)'],[initial.toUpperCase(),initial]]) {
        style.setProperty(name,input);
        expect(style.getPropertyValue(name)).toBe(expected);
        expect(parseDeclarations(`${name}:${input}`).get(name)?.value).toBe(expected);
        expect(supportsDeclaration(name,input)).toBeTrue();
      }
      for(const input of ['-1px','-2%','3','1.','1px 2%','10px border-box','available','complex','"2px"','calc(1px + 2)','calc(1 / 2px)','calc(1px+2px)','var(foo)','var(--)','fit-content(-2px)',initial==='auto'?'none':'auto']) {
        style.setProperty(name,'40px','important');style.setProperty(name,input);
        expect(style.getPropertyValue(name)).toBe('40px');
        expect(style.getPropertyPriority(name)).toBe('important');
        expect(parseDeclarations(`${name}:40px;${name}:${input}`).get(name)?.value).toBe('40px');
        expect(supportsDeclaration(name,input)).toBeFalse();
      }
      for(const input of ['initial','inherit','unset','revert','revert-layer','var(--日本)','VAR(--x)','env(unknown, 20px)']) {
        style.setProperty(name,input);expect(style.getPropertyValue(name)).toBe(input);
      }
      style.setProperty(name,'40px');expect(style.removeProperty(name)).toBe('40px');
      expect(style.getPropertyValue(name)).toBe('');
      // Sizes supported by layout must also be accepted here.
      for(const input of ['1cap','1ic','1rch','1ex','1lh','1rlh','min-content','max-content','fit-content','fit-content(20%)','stretch','-webkit-fill-available']) {
        style.setProperty(name,input);expect(style.getPropertyValue(name)).toBe(input);
        expect(supportsDeclaration(name,input)).toBeTrue();
      }
    }
  } finally {window.happyDOM.close();}
});

test('sizing computes math ranges and pending substitutions without reviving earlier declarations',()=>{
  const {window,document}=parseHTMLDocument('<main id=p><div id=a></div><div id=b></div><div id=c></div></main>');
  try {
    const p=document.getElementById('p'),a=document.getElementById('a'),b=document.getElementById('b'),c=document.getElementById('c');
    p.style.cssText='width:200px;height:120px;min-width:30px;max-height:90px;font-size:20px';
    a.style.cssText='width:80px;width:calc(-2px);height:calc(2em / 1em * 3px);min-width:calc(-20px);max-height:calc(2px - .5em)';
    b.style.cssText='width:80px;width:VAR(--日本);min-width:70px;min-width:var(--日本);max-height:60px;max-height:var(--日本);--日本:-2%';
    c.style.cssText='width:inherit;height:inherit;min-width:inherit;max-height:inherit';
    let styles=new StyleEngine().compute(document),values=e=>{const s=styles.get(e);return [s.width,s.height,s.minWidth,s.maxHeight]};
    expect(values(a)).toEqual([0,6,0,0]);
    expect(values(b)).toEqual(['auto','auto','auto','none']);
    expect(values(c)).toEqual([200,120,30,90]);
    a.style.cssText='--日本:23px;width:VAR(--日本);height:var(--missing, 7px);min-width:80px;min-width:auto';
    styles=new StyleEngine().compute(document);expect(values(a)).toEqual([23,7,'auto','none']);
    a.style.cssText='inline-size:33px;block-size:44px;min-inline-size:12px;max-block-size:55px';
    styles=new StyleEngine().compute(document);expect(values(a)).toEqual([33,44,12,55]);
    a.style.cssText+=';all:unset';styles=new StyleEngine().compute(document);expect(values(a)).toEqual(['auto','auto','auto','none']);
    a.style.cssText='width:calc(NaN * 1px);height:calc(infinity * 1px)';styles=new StyleEngine().compute(document);
    expect(styles.get(a).width).toBe(0);expect(Number.isFinite(styles.get(a).height)).toBeTrue();
    const invalid=normalizeSizingValue('width','calc(1px + 2)');expect(invalid).toBeNull();
    expect(computedSizingValue('1ex',()=>NaN)).toBeNaN();
    // This dimensionally valid advanced percentage division has no used-value
    // evaluator yet; CSS.supports must not advertise it just because it parses.
    expect(normalizeSizingValue('width','calc(10% / 2px * 3px)')).not.toBeNull();
    expect(supportsDeclaration('width','calc(10% / 2px * 3px)')).toBeFalse();
  } finally {window.happyDOM.close();}
});

test('percentage math clamps at used size across block, flex, grid and canvas without changing offsets',()=>{
  const {window,document}=parseHTMLDocument(`<body style="margin:0"><main style="position:relative;height:200px">
    <div id=block style="width:calc(10% - 30px);height:calc(10% - 30px)"></div>
    <div id=clamped style="width:100px;max-width:calc(10% - 30px);height:100px;max-height:calc(10% - 30px)"></div>
    <div id=minimum style="width:0;height:0;min-width:calc(50% - 30px);min-height:calc(50% - 30px)"></div>
    <div style="display:flex"><div id=flex style="width:calc(10% - 30px);height:10px;min-width:0;flex-shrink:0"></div><div id=next style="width:20px;height:10px"></div></div>
    <div style="display:grid;grid-template-columns:100%"><div id=grid style="width:calc(10% - 30px);height:10px;min-width:0"></div></div>
    <canvas id=canvas width=40 height=20 style="display:block;width:calc(10% - 30px);height:10px"></canvas>
    <div id=negative style="position:absolute;left:calc(10% - 30px);top:0;width:10px;height:10px;margin-left:-5px"></div>
  </main></body>`);
  try {
    const tree=new RenderTreeBuilder().build(document,new StyleEngine().compute(document)),engine=new LayoutEngine();
    for(const width of [200,400,200]) {
      const layout=engine.layout(tree,{x:0,y:0,width,measureText:text=>text.length*10,fontMetrics:()=>({ascent:8,height:10})});
      const box=id=>layout.boxes.find(box=>tree.nodesById.get(box.nodeId)?.domNode?.id===id),used=Math.max(0,width*.1-30);
      for(const id of ['block','clamped','flex','grid','canvas'])expect(box(id).width).toBe(used);
      expect(box('block').height).toBe(0);expect(box('clamped').height).toBe(0);
      expect([box('minimum').width,box('minimum').height]).toEqual([width*.5-30,70]);
      expect(box('next').x).toBe(used);
      expect(box('negative').x).toBe(width*.1-35);
    }
    const huge=document.createElement('div');huge.id='huge';
    huge.style.cssText='width:calc(1e308% * 1e308 - 1px);height:1px';document.body.appendChild(huge);
    const overflowTree=new RenderTreeBuilder().build(document,new StyleEngine().compute(document));
    const overflowLayout=new LayoutEngine().layout(overflowTree,{x:0,y:0,width:200});
    expect(overflowLayout.boxes.find(box=>overflowTree.nodesById.get(box.nodeId)?.domNode===huge).width).toBe(3.4028234663852886e38);
  } finally {window.happyDOM.close();}
});

test('intrinsic constraints measure the contents, and stretch fills the available margin box',()=>{
  const {window,document}=parseHTMLDocument(`<!doctype html><style>
    body{margin:0}main{height:150px}div{font:20px/25px monospace;padding:4px;border:1px solid}
    i{display:inline-block;width:45px;height:20px;vertical-align:top}
  </style><main>
    <div id=min style="width:min-content"><i></i><wbr><i></i></div>
    <div id=max style="width:max-content"><i></i><wbr><i></i></div>
    <div id=fit style="width:fit-content(30%)"><i></i><wbr><i></i></div>
    <div id=limit style="width:40px;min-width:max-content"><i></i><wbr><i></i></div>
    <div id=cap style="width:180px;max-width:min-content"><i></i><wbr><i></i></div>
    <div id=fill style="height:stretch;width:-webkit-fill-available;margin:5px"></div>
    <canvas id=c style="display:block;inline-size:stretch;block-size:20px;padding:2px;border:3px solid;margin-inline:2px 3px"></canvas>
  </main>`);
  try {
    const tree=new RenderTreeBuilder().build(document,new StyleEngine().compute(document,[document.querySelector("style").textContent])),engine=new LayoutEngine();
    for(const width of [200,400,120,200]){
      const layout=engine.layout(tree,{x:0,y:0,width,measureText:text=>text.length*10,fontMetrics:()=>({ascent:8,height:10})});
      const box=id=>layout.boxes.find(box=>tree.nodesById.get(box.nodeId)?.domNode?.id===id);
      expect(['min','max','fit','limit','cap'].map(id=>box(id).width)).toEqual([55,100,Math.max(55,Math.min(100,width*.3+10)),100,55]);
      // Main has no block-axis border, padding, or independent formatting
      // context. Only the inline-axis margins reduce the stretch size.
      expect([box('fill').width,box('fill').height]).toEqual([width-10,150]);
      expect(box('c').width).toBe(width-5);
    }
  } finally {window.happyDOM.close();}
});

test('positioned stretch uses the inset-modified containing block and the static position',()=>{
  const {window,document}=parseHTMLDocument(`<!doctype html><style>
    body{margin:0}main{position:relative;width:120px;height:80px;padding:10px}
    main>*{position:absolute;padding:2px;border:1px solid;margin:5px}
    #auto{width:stretch;height:stretch}
    #edges{right:15px;bottom:20px;width:0;height:0;min-width:stretch;min-height:stretch;box-sizing:border-box}
    #max{left:20px;top:90px;width:200px;height:200px;max-inline-size:stretch;max-block-size:-webkit-fill-available}
    #percent{left:10%;right:20%;width:stretch;bottom:0;height:50%;padding-inline:5%}
    canvas{inset:10px;width:stretch;height:stretch}
  </style><main><div id=auto></div><div id=edges></div><div id=max></div><div id=percent></div><canvas id=image></canvas></main>`);
  try {
    const tree=new RenderTreeBuilder().build(document,new StyleEngine().compute(document,[document.querySelector('style').textContent]));
    const layout=new LayoutEngine().layout(tree,{x:0,y:0,width:320});
    const bounds=id=>{
      const {x,y,width,height}=layout.boxes.find(box=>tree.nodesById.get(box.nodeId)?.domNode?.id===id);
      return [x,y,width,height];
    };
    expect(bounds('auto')).toEqual([15,15,120,80]);
    expect(bounds('edges')).toEqual([5,5,115,70]);
    expect(bounds('max')).toEqual([25,95,110,6]);
    expect(bounds('percent')).toEqual([19,39,88,56]);
    expect(bounds('image')).toEqual([15,15,110,70]);
    expect([...tree.nodesById.values()].find(node=>node.domNode?.id==='auto').style.width).toBe('stretch');
  } finally {window.happyDOM.close();}
});

test('stretch sizing constrains both flex main axes and follows the final cross size of wrapped lines',()=>{
  const {window,document}=parseHTMLDocument(`<!doctype html><style>
    main{display:flex;width:100px;height:80px;flex-wrap:wrap}
    .column{flex-direction:column}
    main>div{padding:4px;border:1px solid;margin:5px}
    #row{width:0;min-width:stretch}
    #col{height:130px;max-height:stretch;box-sizing:border-box}
    #cross{height:200px;max-height:stretch}
  </style>
  <main><div id=row></div></main>
  <main class=column><div id=col></div></main>
  <main><div id=cross></div><aside style="height:120px"></aside></main>`);
  try {
    const tree=new RenderTreeBuilder().build(document,new StyleEngine().compute(document,[document.querySelector('style').textContent]));
    const layout=new LayoutEngine().layout(tree,{x:0,y:0,width:320});
    const box=id=>layout.boxes.find(box=>tree.nodesById.get(box.nodeId)?.domNode?.id===id);
    expect(box('row').width).toBe(90);
    expect(box('col').height).toBe(70);
    expect(box('cross').height).toBe(110);
  } finally {window.happyDOM.close();}
});

test('stretch excludes potentially collapsing block margins regardless of sibling placement',()=>{
  const {window,document}=parseHTMLDocument(`<!doctype html><style>
    main{height:90px;width:120px}div{height:stretch;margin:4px 6px 8px 10px}
    .vertical{writing-mode:vertical-rl;border-right:1px solid}
    .vertical div{width:stretch;height:20px}
  </style>
  <main><aside style="height:2px"></aside><div id=plain></div></main>
  <main style="border-bottom:1px solid"><div id=bottom></div></main>
  <main style="padding-top:1px"><div id=top></div></main>
  <main style="display:flow-root"><div id=bfc></div></main>
  <main class=vertical><div id=orthogonal style="writing-mode:horizontal-tb"></div></main>
  <main style="display:flex;flex-direction:column;height:auto;min-height:70px">
    <section id=indefinite style="min-height:stretch;flex-basis:0">text</section>
  </main>`);
  try {
    const tree=new RenderTreeBuilder().build(document,new StyleEngine().compute(document,[document.querySelector('style').textContent]));
    const layout=new LayoutEngine().layout(tree,{x:0,y:0,width:320,measureText:text=>text.length*8});
    const box=id=>layout.boxes.find(box=>tree.nodesById.get(box.nodeId)?.domNode?.id===id);
    expect(['plain','bottom','top','bfc','indefinite'].map(id=>box(id).height)).toEqual([90,82,86,78,0]);
    expect(box('orthogonal').width).toBe(114);
  } finally {window.happyDOM.close();}
});

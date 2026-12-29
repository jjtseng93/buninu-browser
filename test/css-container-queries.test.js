import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {StyleEngine,parseDeclarations,supportsDeclaration} from '../lib/style/computed-style.js';
import {containerConditions} from '../lib/style/container-queries.js';

function fixture(source,css,run) {
  const {window,document}=parseHTMLDocument(source);
  try{
    const engine=new StyleEngine(),sheets=[css],viewport={width:800,height:600};
    const byId=id=>document.getElementById(id);
    const refresh=(id)=>engine.compute(document,sheets,viewport,new Set(),new Set([byId(id)]));
    engine.compute(document,sheets,viewport);
    run({engine,byId,style:id=>engine.get(byId(id)),refresh});
  }finally{window.happyDOM.close()}
}

test('container shorthand preserves custom identifier case, rejects reserved names, and resets the type',()=>{
  const {window,document}=parseHTMLDocument('<main></main>');
  try{
    const s=document.querySelector('main').style;
    s.container='first CARD/size';expect(s.container).toBe('first CARD / size');
    expect(s.containerType).toBe('size');expect(s.containerName).toBe('first CARD');
    for(const value of ['and','none name','Foo / normal size','foo / none','foo, bar']){
      expect(supportsDeclaration('container',value)).toBe(false);
      s.container=value;expect(s.container).toBe('first CARD / size');
    }
    s.container='inline-size';expect(s.containerType).toBe('normal');
    expect(s.containerName).toBe('inline-size');expect(s.removeProperty('container')).toBe('inline-size');
    expect(s.containerType).toBe('');expect(s.containerName).toBe('');
    expect(parseDeclarations('container: first CARD / size;container-type: inline-size').get('container-name').value).toBe('first CARD');
    expect(containerConditions('CARD ( 100px<=Width<400px), STYLE(--x:a,b)',true)).toEqual([
      {name:'CARD',query:'(100px <= width < 400px)'},{name:'',query:'style(--x: a,b)'}]);
  }finally{window.happyDOM.close()}
});

test('one query selects a single ancestor across axes while container units select independently',()=>{
  fixture('<main id=outer><div id=inner><b id=leaf></b></div></main><aside id=unrelated></aside>',`
    #outer { container: CARD / size; width:200px;height:150px;--limit:170px }
    #inner { container: CARD / inline-size; width:50%;height:20px }
    #leaf { padding:10cqw 10cqh 10cqmin 10cqmax }
    @container CARD (width > var(--limit)) and (height = 150px) { #leaf { margin-left:2px } }
    @container CARD (90px <= width < 120px) { @container (height = 150px) { #leaf { margin-right:4px } } }
    @container (width = 100px) and (height = 150px) { #leaf { margin-top:10px } }
    @container card (width) { #leaf { margin-top:20px } }
    @container not (unknown) { #leaf { margin-top:30px } }
  `,({style,refresh,byId,engine})=>{
    const before=style('unrelated');
    expect(style('leaf').padding).toEqual([10,15,10,15]);
    expect(style('leaf').margin).toEqual([0,4,0,2]);
    byId('outer').style.width='300px';refresh('outer');
    expect(style('leaf').padding).toEqual([15,15,15,15]);
    expect(style('leaf').margin).toEqual([0,0,0,2]);
    expect(style('unrelated')).toBe(before);
    expect(engine.restyled).toBe(3);
    byId('inner').style.containerType='normal';refresh('inner');
    expect(style('leaf').padding).toEqual([30,15,15,30]);
  });
});

test('style queries reevaluate custom properties and query units use the ancestor of the container',()=>{
  fixture('<article id=root><div id=box><p id=target></p></div></article>',`
    article { width:300px;container-type:inline-size }
    #box { width:150px;height:50px;container-type:size;--mode:on }
    @container (width = 50cqw) { @container style(--mode: on) { p {width:10cqw} } }
  `,({style,refresh,byId})=>{
    expect(style('target').width).toBe(15);
    byId('box').style.setProperty('--mode','off');refresh('box');
    expect(style('target').width).toBe('auto');
  });
});

test('logical container units use the subject writing mode and physical containment axes',()=>{
  fixture('<main id=outer><div id=inner><p id=target></p></div></main>',`
    #outer{width:500px;height:400px;container-type:size}
    #inner{width:300px;height:200px;container-type:inline-size}
    #target{writing-mode:vertical-rl;padding:10cqi 10cqb 10cqw 10cqh}
    @media (width:100cqw) and (height:100cqmin){#target{margin-top:1px}}
  `,({style,refresh,byId})=>{
    expect(style('target').padding).toEqual([40,30,30,40]);
    expect(style('target').margin[0]).toBe(1);
    byId('inner').style.writingMode='vertical-lr';refresh('inner');
    expect(style('target').padding).toEqual([20,50,50,20]);
  });
});

test('scroll-state preserves size containment and selects a single eligible ancestor for mixed queries',()=>{
  for(const value of ['normal scroll-state','scroll-state scroll-state','size inline-size scroll-state','size / scroll-state'])
    expect(supportsDeclaration('container-type',value)).toBe(false);
  expect(containerConditions('card scroll-STATE( (SCROLLED: LEFT) OR (snapped: both) )',true)).toEqual([
    {name:'card',query:'scroll-state((scrolled: left) or (snapped: both))'}]);
  expect(containerConditions('scroll-STATE(stuck:  )',true)[0].query).toBe('scroll-STATE(stuck:  )');
  fixture('<main id=outer><div id=inner><p id=target></p></div></main>',`
    #outer{container:card / scroll-state size;width:300px;height:100px;--edge:right}
    #inner{container:card / scroll-state;width:50px}
    p{width:10cqw;margin:0}
    @container card (width > 200px) and scroll-state(scrollable: var(--edge)) {p{margin-left:1px}}
    @container card scroll-state(scrollable: none) {p{margin-top:2px}}
    @container card not scroll-state(stuck: unknown) {p{margin-bottom:3px}}
  `,({style,engine,byId,refresh})=>{
    expect(style('outer').containerType).toBe('size scroll-state');
    expect(style('target').width).toBe(30);
    expect(style('target').margin).toEqual([2,0,0,0]);
    const read=node=>node===byId('outer')?{geometry:{x:0,y:0,maxX:20,maxY:0,user:{x:true}}}:{};
    const changed=[];
    expect(engine.scrollStates.snapshot(read,node=>changed.push(node.id))).toBe(true);
    expect(changed).toEqual(['outer']);
    refresh('target');
    expect(style('target').margin).toEqual([2,0,0,1]);
    expect(engine.scrollStates.snapshot(read,()=>{throw Error('unchanged geometry')})).toBe(false);
  });
});

test('style queries compare computed typed properties and preserve the token text of unregistered properties',()=>{
  fixture('<main id=box data-label=title><p id=target></p></main>',`
    @property --gap { syntax:"<length>"; initial-value:10px; inherits:false }
    @property --ink { syntax:"<color>"; initial-value:red; inherits:false }
    #box{font-size:16px;--gap:20px;--spaces:a   b;--label:"title";--ink:light-dark(white,black);color-scheme:dark}
    p{margin:0}
    @container style(--gap:calc(1em + 4px)) {p{margin-top:1px}}
    @container style(--spaces:a   b) {p{margin-right:2px}}
    @container style(--spaces:a b) {p{margin-right:9px}}
    @container style(--label:attr(data-label)) {p{margin-bottom:3px}}
    @container style(--ink:black) {p{margin-left:4px}}
  `,({style,byId,refresh})=>{
    expect(style('target').margin).toEqual([1,2,3,4]);
    byId('box').style.fontSize='10px';
    byId('box').setAttribute('data-label','other');
    refresh('box');
    expect(style('target').margin).toEqual([0,2,0,4]);
  });
});

test('style ranges compare compatible dimensions in the container, independent of unknown size',()=>{
  fixture('<main id=box data-limit="3px"><p id=target></p></main>',`
    #box{display:contents;container-type:inline-size;--n:2;--limit:1em;font-size:20px}
    p{margin:0}
    @container (width > 0px) or style(mod(var(--n),2) = 0) {p{margin-top:1px}}
    @container style(19px < --limit <= 20px) {p{margin-right:2px}}
    @container style(0 < attr(data-limit type(<length>)) < 5px) {p{margin-bottom:3px}}
    @container style(0.5turn = 180deg) and style(1000ms >= 1s) {p{margin-left:4px}}
    @container style(1deg = 1px) {p{margin-left:9px}}
    @container not style(1px < 3px > 4px) {p{margin-left:8px}}
  `,({style,byId,refresh})=>{
    expect(style('target').margin).toEqual([1,2,3,4]);
    byId('box').style.setProperty('--n','3');
    refresh('box');
    expect(style('target').margin).toEqual([0,2,3,4]);
  });
});

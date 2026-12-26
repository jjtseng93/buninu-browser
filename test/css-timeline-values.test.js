import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {StyleEngine,parseDeclarations,supportsDeclaration} from '../lib/style/computed-style.js';
import {timelineValue} from '../lib/style/animation-timeline-values.js';
import {RendererHost} from '../lib/renderer/host.js';

test('timeline lists validate as a whole and serialize axes, offsets and names',()=>{
  const {window,document}=parseHTMLDocument('<div></div>');
  try {
    const style=document.querySelector('div').style;
    for(const [name,input,expected,bad] of [
      ['scroll-timeline','--X block, --Y y','--X, --Y y','--X, y --Y'],
      ['view-timeline','--v 10% 10% x','--v x 10%','--v 10% x 20%'],
      ['animation-timeline','scroll(y root), view(auto block)','scroll(root y), view()','scroll(), scroll(root self)'],
      ['animation-range','entry 0% entry 100%, normal 0','entry, normal 0px','cover 1s'],
      ['timeline-trigger','--go view() entry / cover 10%','--go view() entry / cover 10%','--go view() /'],
      ['animation-trigger','--go play reset','--go play reset','--go play --go reset'],
      ['timeline-scope','--a, --B','--a, --B','all, --B'],
    ]) {
      expect(supportsDeclaration(name,input)).toBe(!['animation-timeline','scroll-timeline','view-timeline'].includes(name));
      expect(supportsDeclaration(name,bad)).toBe(false);
      style.setProperty(name,input);
      style.setProperty(name,bad);
      expect(style.getPropertyValue(name)).toBe(expected);
    }
    style.setProperty('view-timeline-axis','x, y');
    expect(style.getPropertyValue('view-timeline')).toBe('');
    expect(parseDeclarations('animation-range:entry 20%').get('animation-range-end').value).toBe('entry');
  } finally {window.happyDOM.close();}
});

test('deferred timeline shorthands resolve per element and only inherit on request',()=>{
  const {window,document}=parseHTMLDocument(`
    <div id="parent" style="font-size:10px; --v: --card inline 2em; view-timeline:var(--v); animation-timeline:view(1em)">
      <div id="child" style="font-size:20px;animation-timeline:inherit;animation-range:entry calc(1em + 5px) exit"></div>
    </div>`);
  try {
    const styles=new StyleEngine().compute(document);
    const value=(id,name)=>timelineValue(styles.get(document.getElementById(id)),name);
    expect(value('parent','view-timeline')).toBe('--card inline 20px');
    expect(value('child','view-timeline')).toBe('none');
    expect(value('child','animation-timeline')).toBe('view(10px)');
    expect(value('child','animation-range')).toBe('entry 25px exit');
  } finally {window.happyDOM.close();}
});

test('page CSSOM keeps unrendered timelines out of feature queries and computed maps',async()=>{
  const host=new RendererHost({timeout:15000,indexedDBDirectory:null});
  try {
    await host.start();
    await host.call('loadDocument',{url:'https://test.local/',contentType:'text/html',source:'<!doctype html><div style="font-size:12px"></div>'});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(()=>{
      const el=document.querySelector('div'),s=el.style;
      s.setProperty('view-timeline','--main 2em inline');
      s.animationRange='entry 0% exit 25%';
      const style=getComputedStyle(el);
      const keys=[...el.computedStyleMap().keys()];
      return [s.getPropertyValue('view-timeline'),keys.includes('view-timeline-inset'),CSS.supports('view-timeline-inset','1em'),
        'viewTimelineInset' in s,style.animationRange,style.animationRangeStart];
    })()`)).toEqual(['--main inline 2em',false,false,false,'entry exit 25%','entry']);
  } finally {host.close();}
});

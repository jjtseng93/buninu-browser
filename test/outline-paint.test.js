import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {StyleEngine,supportsDeclaration} from '../lib/style/computed-style.js';
import {RendererHost} from '../lib/renderer/host.js';
import {RenderTreeBuilder} from '../lib/render-tree/index.js';
import {layoutText} from '../lib/layout/text-layout.js';
import {buildDisplayList} from '../lib/paint/display-list.js';
function page(css,tag='div') {
 const {window,document}=parseHTMLDocument(`<!doctype html><body><${tag} id="box" style="width:100px;height:40px;color:red;${css}">text</${tag}></body>`);
 const tree=new RenderTreeBuilder().build(document,new StyleEngine().compute(document));
 const layout=layoutText(tree,{width:400});const id=[...tree.nodesById.values()].find(n=>n.domNode?.id==='box').id;
 const box=layout.boxes.find(b=>b.nodeId===id);const list=buildDisplayList(layout,tree);window.happyDOM.close();return {box,list};
}
test('outline defaults to currentColor, extends outside geometry and paints after text',()=>{
 const {box,list}=page('outline:2px solid;outline-offset:3px');
 const item=list.items.at(-1);expect(item.op).toBe('border');
 expect(item.colors).toEqual(Array(4).fill('rgba(255, 0, 0, 1)'));
 expect(item.rect).toEqual({x:box.x-5,y:box.y-5,width:box.width+10,height:box.height+10});
 expect(page('outline:none').list.items.some(i=>i.op==='border')).toBe(false);
 expect(page('outline:2px solid;opacity:0').list.items).toHaveLength(0);
});
test('outline decorates otherwise undecorated inline text and does not change layout',()=>{
 const plain=page('','span'),outlined=page('outline:1px solid blue','span');
 expect(outlined.list.items.some(i=>i.op==='border')).toBe(true);
 expect(outlined.list.items.find(i=>i.op==='drawText').bounds).toEqual(plain.list.items.find(i=>i.op==='drawText').bounds);
});

test('inset uses the actual width and clamps negative offsets independently on each axis',()=>{
 const {box,list}=page('outline:4px auto;outline-offset:inset');
 const item=list.items.at(-1);
 expect(item.rect).toEqual({x:box.x,y:box.y,width:box.width,height:box.height});
 expect(item.colors).toEqual(Array(4).fill('rgba(255, 0, 0, 1)'));
 const small=page('outline:3px solid;outline-offset:-45px');
 const rect=small.list.items.at(-1).rect;
 expect(rect.width).toBe(16);
 expect(rect.height).toBe(6);
 expect(rect.y).toBe(small.box.y+17);
});

test('outline grammar, cascade, auto color and pixel snapping agree across CSSOM and paint',async()=>{
 expect(supportsDeclaration('outline','solid 1px auto')).toBeTrue();
 expect(supportsDeclaration('outline','hidden 2px red')).toBeFalse();
 expect(supportsDeclaration('outline-offset','inset 2px')).toBeFalse();
 const host=new RendererHost();
 try{
   await host.start();
   await host.call('resize',320,240,1);
   await host.call('loadDocument',{url:'https://outline.test/',source:`<!doctype html>
     <style>div {color:lime;outline:var(--line, 2.5px auto);outline-offset:inset}</style><div id=target></div>`});
   await host.call('whenLoaded');
   const read=()=>host.call('evaluate','getComputedStyle(target).outline');
   expect(await read()).toBe('2px auto auto');
   await host.call('resize',320,240,2);
   expect(await read()).toBe('2.5px auto auto');
   expect(await host.call('evaluate',`(()=>{
     const s=target.style,c=getComputedStyle(target),values=[c.outlineOffset];
     s.setProperty('--line','solid 3px');
     values.push(c.outline);
     s.outline='red dotted 2px';
     s.outline='hidden';
     values.push(s.outline,c.outline);
     s.outline='auto currentcolor';
     values.push(c.outlineColor,s.outlineColor);
     return values;
   })()`)).toEqual(['inset','3px solid rgb(0, 255, 0)','2px dotted red','2px dotted rgb(255, 0, 0)','rgb(0, 255, 0)','currentcolor']);
 }finally{host.close()}
},25000);

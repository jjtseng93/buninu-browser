import {LayoutEngine} from '../../lib/layout/text-layout.js';
import {createPageRenderer} from '../../lib/renderer/page-renderer.js';
const write=process.stdout.write.bind(process.stdout);

let layouts=0;
const original=LayoutEngine.prototype.layout;
LayoutEngine.prototype.layout=function(...args){layouts++;return Reflect.apply(original,this,args);};
const renderer=await createPageRenderer({}),results=[];
try {
 renderer.setScripting('host');
 globalThis.__typedLayouts=()=>layouts;
 for(const width of [320,1920]){
  await renderer.resize(width,300,1);
  await renderer.loadDocument({url:'https://typed-computed.test/',contentType:'text/html',source:'<!doctype html><style>body{margin:0}</style><div id="box" style="width:40%;height:20px;--empty: "></div>'});
  await renderer.whenLoaded();
  const result=await renderer.evaluate(`(()=>{
   const box=document.getElementById('box'),map=box.computedStyleMap();
   const start=__typedLayouts();box.style.width='41%';box.style.paddingTop='3%';
   const computed=[String(map.get('width')),String(map.get('padding-top'))];
   const keys=[...map.keys()],size=map.size===keys.length;
   const before=__typedLayouts()-start,used=getComputedStyle(box).width;
   return {computed,keys:keys.includes('--empty'),size,layouts:before,used,usedLayouts:__typedLayouts()-start};
  })()`);
  results.push({width,...result});
 }
}finally{
 renderer.dispose();delete globalThis.__typedLayouts;LayoutEngine.prototype.layout=original;
}
write(JSON.stringify(results)+'\n');

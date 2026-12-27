// Host renderer state is isolated from the runner's intrinsic constructors.
import {strict as assert} from 'node:assert';
import {createPageRenderer} from '../../lib/renderer/page-renderer.js';
import {StyleEngine} from '../../lib/style/computed-style.js';

// The bundled Mono and Serif faces have equal line heights here, allowing
// the metric cache to skip a recascade. Use a face with different metrics.
const font=await Bun.file(new URL('../../usr/share/fonts/Roboto-Regular.ttf',import.meta.url)).bytes();
const originalCompute=StyleEngine.prototype.compute;
let document,computations=null;
StyleEngine.prototype.compute=function(...args){
 document=args[0];const result=originalCompute.apply(this,args);
 computations?.push({full:!this.incremental,count:this.restyled});return result;
};
const definition='@font-face{font-family:LineMetric;src:url(/font.ttf)}';
const source=faces=>`<!doctype html><style id=faces>${faces}</style><style>
 html{font:50px LineMetric,serif}body{margin:0;font:12px/9px monospace}
 #local{font:20px LineMetric,serif;width:2lh;height:1lh;background:green}
 #root{width:2rlh;height:1rlh;background:blue}
 </style><div id=local>Hg</div><div id=root>Hg</div>`;

async function open(faces,delay=false){
 let finish;const response=delay?new Promise(resolve=>finish=resolve):Promise.resolve({status:200,body:font});
 const renderer=await createPageRenderer({fetchResource:async url=>({ok:false,status:404,url,body:new Uint8Array()}),pageFetch:()=>response});
 renderer.resize(300,200,1);await renderer.loadDocument({url:'https://line-font.test/',contentType:'text/html',source:source(faces)});
 return {renderer,document,finish};
}
async function capture(renderer){
 const geometry=renderer.inspect('#local,#root',['width','height','lineHeight']);
 const image=await renderer.screenshot({format:'rgba'});
 return {geometry,pixels:Buffer.from(image.pixels)};
}
try {
 const live=await open(definition,true);
 try {
  const before=await capture(live.renderer);computations=[];
  live.finish({status:200,body:font});await live.renderer.whenLoaded();
  const loaded=await capture(live.renderer);
  assert.notDeepEqual(loaded.geometry,before.geometry,'the fixture must change line metrics');
  assert.ok(computations.some(item=>item.full),'font completion must recompute normal line-height lengths');
  computations=null;
  const fresh=await open(definition);
  try{await fresh.renderer.whenLoaded();assert.deepEqual(loaded,await capture(fresh.renderer),'completed font geometry and pixels match fresh layout');}
  finally{fresh.renderer.dispose();}

  computations=[];live.document.getElementById('faces').textContent='';live.renderer.resize(300,200,1);
  const removed=await capture(live.renderer);
  assert.ok(computations.some(item=>item.full),'font removal must recompute normal line-height lengths');
  computations=null;
  const fallback=await open('');
  try{assert.deepEqual(removed,await capture(fallback.renderer),'removed font geometry and pixels match fresh fallback');}
  finally{fallback.renderer.dispose();}
 }finally{computations=null;live.renderer.dispose();}
 process.stdout.write('line-height font invalidation passed\n');
}finally{StyleEngine.prototype.compute=originalCompute;}

import {strict as assert} from 'node:assert';
const {createPageRenderer}=await import('../../lib/renderer/page-renderer.js');
const bytes=await Bun.file(new URL('../../usr/share/fonts/DejaVuSansMono.ttf',import.meta.url)).bytes();let requests=0;
const renderer=await createPageRenderer({fetchResource:async url=>({ok:false,status:404,url,body:new Uint8Array()}),pageFetch:async()=>{requests++;return {status:200,body:bytes};}});
try {
  renderer.setScripting('host');
  await renderer.loadDocument({url:'https://font.test/',contentType:'text/html',source:`<!doctype html><style>@font-face{font-family:"sans-serif";src:url(/mono.ttf)}@font-face{font-family:A\\2c B;src:url(/mono.ttf)}span{font-size:30px}#generic{font-family:sans-serif}#custom{font-family:"sans-serif"}#escaped{font-family:A\\2c B}</style><span id=generic>iiii</span><span id=custom>iiii</span><span id=escaped>iiii</span><canvas id=c></canvas>`});await renderer.whenLoaded();
  const spans=renderer.inspect('span'),widths=spans.map(s=>s.box.width);assert.ok(widths[1]>widths[0]*2);assert.ok(Math.abs(widths[2]-widths[1])<0.000005);assert.equal(requests,1);
  const result=await renderer.evaluate(`(()=>{const ctx=document.getElementById('c').getContext('2d');ctx.font='30px sans-serif';const a=ctx.measureText('iiii').width;ctx.font='30px "sans-serif"';const b=ctx.measureText('iiii').width;return [getComputedStyle(document.getElementById('custom')).fontFamily,a,b]})()`);
  assert.equal(result[0],'"sans-serif"');assert.ok(result[2]>result[1]*2);
}finally{renderer.dispose();}

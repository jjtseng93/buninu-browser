import assert from 'node:assert/strict';
import {createPageRenderer} from '../../lib/renderer/page-renderer.js';

const renderer = await createPageRenderer({
  fetchResource: async url => ({url, ok:true, contentType:'video/webm', body:Uint8Array.of(1)}),
  videoDecoder: {
    probe: async () => ({duration:0.04, video:{width:2,height:2,fpsNum:20,fpsDen:1}}),
    decode: async () => {
      let count = 0;
      return {width:2,height:2,fps:20,close(){},seek(){count=0},
        nextFrame(){return count++ === 0 ? new Uint8Array(16) : null}};
    },
  },
});
try {
  renderer.setScripting('host');
  await renderer.loadDocument({url:'https://tail.test/',contentType:'text/html',source:'<video src="short.webm"></video>'});
  await renderer.evaluate("globalThis.v=document.querySelector('video');v.play()");
  for(let i=0;i<100 && !await renderer.evaluate('v.ended');i++) await Bun.sleep(10);
  assert.equal(await renderer.evaluate('v.ended'),true);
  assert.equal(await renderer.evaluate('v.currentTime'),0.04);
} finally { renderer.dispose(); }

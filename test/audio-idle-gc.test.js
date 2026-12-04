import {test, expect} from 'bun:test';
import {fileURLToPath} from 'node:url';

test('finished filter graphs are collectible without another audio pull', async()=>{
  // Isolate the graph from the test runner's own stack and JIT history.
  // Both the unchanged engine and the fixed engine run this exact fixture.
  const child=Bun.spawn([process.execPath,fileURLToPath(new URL('./fixtures/audio-idle-gc.js',import.meta.url)),
    new URL('../lib/audio/web-audio.js',import.meta.url).href],{stdout:'pipe',stderr:'pipe'});
  const timeout=setTimeout(()=>child.kill(),10000);
  try {
    const [code,out,error]=await Promise.all([child.exited,new Response(child.stdout).text(),new Response(child.stderr).text()]);
    expect({code,error}).toEqual({code:0,error:''});
    expect(JSON.parse(out)).toEqual({state:'running',collected:[true,true,true]});
  } finally {
    clearTimeout(timeout);
    if(child.exitCode===null&&child.signalCode===null)child.kill();
  }
},15000);

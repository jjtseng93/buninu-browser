import {test,expect} from 'bun:test';
import {fileURLToPath} from 'node:url';

for(const [mode,name] of [['coalesced','a final media tick followed by ended preserves skipped subtitle events'],['tail','the duration tail after audio drains preserves skipped subtitle events']])test(name,async()=>{
 const child=Bun.spawn([process.execPath,fileURLToPath(new URL('./fixtures/text-track-ended.js',import.meta.url)),mode],{stdout:'pipe',stderr:'pipe'});
 const timer=setTimeout(()=>child.kill(),15000);
 try{
  const [stdout,stderr,code]=await Promise.all([new Response(child.stdout).text(),new Response(child.stderr).text(),child.exited]);
  expect({code,stderr}).toEqual({code:0,stderr:''});expect(JSON.parse(stdout).pass).toBe(true);
 }finally{clearTimeout(timer);if(child.exitCode===null)child.kill();}
},20000);

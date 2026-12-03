import {test,expect} from 'bun:test';
import {mkdtempSync,rmSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const hostURL=new URL('../lib/renderer/host.js',import.meta.url).href;
const code=`import {RendererHost} from ${JSON.stringify(hostURL)};
 const r=new RendererHost({timeout:20000,indexedDBDirectory:process.argv[1]==='env'?undefined:process.argv[1]==='memory'?null:process.argv[1]});
 try{
 const write=process.argv[2]==='write';
 const source=\`const r=indexedDB.open('persistent');r.onerror=()=>globalThis.result={error:r.error.name};r.onupgradeneeded=()=>r.result.createObjectStore('s');r.onsuccess=()=>{const tx=r.result.transaction('s',\${JSON.stringify(write?'readwrite':'readonly')}),s=tx.objectStore('s');tx.onabort=()=>globalThis.result={error:tx.error?.name};\${write?"s.put({answer:42},'key');tx.oncomplete=()=>globalThis.result={written:true};":"const q=s.get('key');q.onsuccess=()=>globalThis.result={value:q.result??null};"}};\`;
 await r.call('loadDocument',{url:'https://persistent.test/',source:'<!doctype html><script>'+source+'</script>',contentType:'text/html',status:200});
 const end=Date.now()+12000;let value;
 while(Date.now()<end){value=await r.call('evaluate','globalThis.result??null');if(value)break;await Bun.sleep(20);}
 if(!value)throw Error('Timed out');console.log(JSON.stringify(value));
 }finally{r.close();}`;
async function run(directory,mode,envDirectory=null){
 const child=Bun.spawn([process.execPath,'-e',code,directory,mode],{stdout:'pipe',stderr:'pipe',env:{...process.env,BUNINU_INDEXEDDB_DIR:envDirectory??''}});
 const [exit,out,err]=await Promise.all([child.exited,new Response(child.stdout).text(),new Response(child.stderr).text()]);
 if(exit!==0)throw Error(err+'\n'+out);return JSON.parse(out.trim());
}
test('configured IndexedDB directory persists across browser processes and isolates profiles',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'idb-profile-'));
 try{
  const profile=join(dir,'one'),other=join(dir,'two');
  expect(await run(profile,'write')).toEqual({written:true});
  expect(await run('env','read',profile)).toEqual({value:{answer:42}});
  expect(await run(other,'read')).toEqual({value:null});
  expect(await run('memory','read',profile)).toEqual({value:null});
  expect(readdirSync(profile).some(name=>/^[a-f0-9]{64}\.sqlite$/.test(name))).toBe(true);
 }finally{rmSync(dir,{recursive:true,force:true});}
},60000);

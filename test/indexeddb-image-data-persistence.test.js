import {expect,test} from 'bun:test';
import {mkdtempSync,rmSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Database} from 'bun:sqlite';
async function run(directory,mode){
 const p=Bun.spawn([process.execPath,Bun.fileURLToPath(new URL('./fixtures/indexeddb-image-data-persistence.js',import.meta.url)),directory,mode],{stdin:'ignore',stdout:'pipe',stderr:'pipe'});
 const timer=setTimeout(()=>p.kill('SIGKILL'),25000);try{
  const [code,out,err]=await Promise.all([p.exited,new Response(p.stdout).text(),new Response(p.stderr).text()]);if(code)throw Error(err+'\n'+out);return JSON.parse(out.trim());
 }finally{clearTimeout(timer);}
}
test('ImageData storage survives independent processes without retaining writer objects',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'idb-image-profile-'));try{
  expect(await run(dir,'write')).toEqual({written:true});
  expect(await run(dir,'read')).toEqual({brand:true,pixels:[9,8,7,6],size:[1,1,'display-p3'],alias:true,independent:true});
  const files=readdirSync(dir).filter(f=>f.endsWith('.sqlite'));expect(files.length).toBe(1);
  const db=new Database(join(dir,files[0]),{readonly:true});try{expect(db.query('PRAGMA user_version').get().user_version).toBe(3);}finally{db.close();}
 }finally{rmSync(dir,{recursive:true,force:true});}
},60000);

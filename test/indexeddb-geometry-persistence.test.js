import {test,expect} from 'bun:test';
import {mkdtempSync,rmSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Database} from 'bun:sqlite';
async function run(directory,mode){
 const child=Bun.spawn([process.execPath,fileURLToPath(new URL('./fixtures/indexeddb-geometry-persistence.js',import.meta.url)),directory,mode],{stdin:'ignore',stdout:'pipe',stderr:'pipe'});
 const timer=setTimeout(()=>child.kill('SIGKILL'),25000);
 try{
  const [code,out,err]=await Promise.all([child.exited,new Response(child.stdout).text(),new Response(child.stderr).text()]);
  if(code!==0)throw Error(err+'\n'+out);return JSON.parse(out.trim());
 }finally{clearTimeout(timer);}
}
test('persistent geometry survives independent renderer and host processes with the receiving readonly brands',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'idb-geometry-profile-'));
 try{
  expect(await run(dir,'write')).toEqual({written:true});
  expect(await run(dir,'read')).toEqual({brands:[true,true,true,true,true,true],matrix:[23,24,false],readonly:true});
  const files=readdirSync(dir).filter(name=>name.endsWith('.sqlite'));expect(files.length).toBe(1);
  const sql=new Database(join(dir,files[0]),{readonly:true});try{expect(sql.query('PRAGMA user_version').get().user_version).toBe(4);}finally{sql.close();}
 }finally{rmSync(dir,{recursive:true,force:true});}
},60000);

import {realpath,stat} from 'node:fs/promises';
import {basename,isAbsolute,relative,sep} from 'node:path';

// Test-only grant for wptserve's fs_path() substitutions. Resolve symlinks
// before checking containment. No files from the runner, private metadata,
// server configuration or certificate trees are selectable by page script.
export async function publicFixtureFiles(root,paths){
  const invalid=()=>new Error('Expected a public WPT file fixture');
  if(!Array.isArray(paths)||!paths.length||paths.length>32)throw invalid();
  const directory=await realpath(root);
  const entries=[];
  let total=0;
  for(const name of paths){
    if(typeof name!=='string'||!isAbsolute(name))throw invalid();
    const path=await realpath(name).catch(()=>{throw invalid()});
    const rel=relative(directory,path),parts=rel.split(sep);
    if(!rel||isAbsolute(rel)||parts.some(part=>part.startsWith('.'))||parts[0]==='tools'||
        !parts.slice(0,-1).some(part=>['resources','support','files','fixtures'].includes(part))||
        /\.(?:key|pem|crt|pfx|p12)$/i.test(path))throw invalid();
    const info=await stat(path);
    total+=info.size;
    if(!info.isFile()||total>16*1024*1024)throw invalid();
    const file=Bun.file(path);
    entries.push({name:basename(path),lastModified:Math.trunc(info.mtimeMs),type:file.type.split(';')[0],data:await file.bytes()});
  }
  return entries;
}

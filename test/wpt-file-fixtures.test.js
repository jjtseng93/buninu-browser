import {test,expect} from 'bun:test';
import {mkdir,mkdtemp,rm,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {publicFixtureFiles} from './wpt/file-fixtures.js';
import {RendererHost} from '../lib/renderer/host.js';

test('WebDriver file selection is confined to public fixtures and sends bytes without host paths',async()=>{
  const parent=await mkdtemp(join(tmpdir(),'buninu-fixture-')),root=join(parent,'wpt');
  const resources=join(root,'files','resources');
  const valid=join(resources,'note.txt'),outside=join(parent,'private.txt'),link=join(resources,'link.txt');
  const host=new RendererHost({timeout:15000});
  try{
    await mkdir(resources,{recursive:true});
    await Bun.write(valid,'sample');
    await Bun.write(outside,'secret');
    await Bun.write(join(root,'config.json'),'{}');
    await symlink(outside,link);
    for(const path of [outside,link,join(root,'config.json'),'resources/note.txt'])
      await expect(publicFixtureFiles(root,[path])).rejects.toThrow('public WPT');
    const selected=await publicFixtureFiles(root,[valid]);
    expect(selected[0].name).toBe('note.txt');
    await host.call('loadDocument',{url:'https://fixture.test/',source:`<!doctype html><input><input type="file" id="file" multiple>
      <script>window.seen=[];for(const type of ['input','change'])document.addEventListener(type,e=>seen.push([type,e.isTrusted]))</script>`});
    await host.call('setInputFiles',1,selected);
    await host.call('setInputFiles',1,selected,true);
    expect(await host.call('evaluate',`(async()=>{
      const {value,files}=document.querySelector('#file');
      return [files.length,files[0] instanceof File,files[1].name,files[0].type,await files[0].text(),value,seen];
    })()`)).toEqual([2,true,'note.txt','text/plain','sample','C:\\fakepath\\note.txt',
      [['input',true],['change',true],['input',true],['change',true]]]);
  }finally{host.close();await rm(parent,{recursive:true,force:true})}
},25000);

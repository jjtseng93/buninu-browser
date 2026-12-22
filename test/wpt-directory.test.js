import {expect,test} from 'bun:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

test('targeted WPT directories keep every generated URL and reject a missing or ambiguous scope',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'buninu-wpt-scope-'));
  try{
    const path=join(dir,'manifest.json');
    const leaf=['hash',[null,{}]];
    const testharness={
      api:{
        nested:{'sample.any.js':['hash',['api/nested/sample.any.html?1',{}],
          ['/api/nested/sample.any.html?2',{}],['api/nested/sample.any.worker.html',{timeout:'long'}]]},
        'other.html':leaf,
      },
      'api-other':{'outside.html':leaf},
    };
    await Bun.write(path,JSON.stringify({items:{testharness,support:{api:{'extra.js':leaf}}}}));
    const select=(...args)=>Bun.spawnSync([process.execPath,join(import.meta.dir,'wpt','official.js'),
      '--manifest='+path,'--list-only',...args],{stdout:'pipe',stderr:'pipe'});
    const nested=select('--directory=/api/nested/');
    expect(nested.exitCode).toBe(0);
    const cases=JSON.parse(nested.stdout.toString());
    expect(cases).toEqual(['/api/nested/sample.any.html?1','/api/nested/sample.any.html?2',
      '/api/nested/sample.any.worker.html']);
    expect(JSON.parse(select('--directory=api').stdout.toString())).toEqual([...cases,'/api/other.html']);
    for(const arg of ['--directory','--directory=/','--directory=../api','--directory=missing'])
      expect(select(arg).exitCode).not.toBe(0);
    expect(select('--directory=api','--cases=other.json').exitCode).not.toBe(0);
  }finally{await rm(dir,{recursive:true,force:true})}
});

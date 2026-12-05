import {test,expect} from 'bun:test';
import {registeredCustomProperties} from '../lib/style/registered-custom-properties.js';
const registration=(name,inherits,initial)=>({name,inherits,initial,syntax:{universal:true}});
const run=(parent,entries,registrations)=>registeredCustomProperties(parent,new Map(entries.map(([name,value])=>[name,{name,value}])),new Map(registrations.map(r=>[r.name,r])),value=>value);

test('unchanged registered values reuse inheritance while overrides isolate siblings',()=>{
  const parent=new Map([['--ordinary','green'],['--registered','blue'],['--reset','0']]);
  const registry=[registration('--registered',true,'red'),registration('--reset',false,'0')];
  expect(run(parent,[],registry)).toBe(parent);
  expect(run(parent,[['--ordinary','green']],registry)).toBe(parent);
  const child=run(parent,[['--ordinary','purple'],['--registered','orange']],registry);
  expect(child).not.toBe(parent);
  expect([...child]).toEqual([['--ordinary','purple'],['--registered','orange'],['--reset','0']]);
  expect(run(parent,[],registry)).toBe(parent);
  expect(parent.get('--ordinary')).toBe('green');
  expect(parent.get('--registered')).toBe('blue');
});

test('non-inheriting defaults and initial deletion do not mutate the inherited map',()=>{
  const parent=new Map([['--reset','ancestor'],['--remove','ancestor'],['--ordinary','green']]);
  const child=run(parent,[['--ordinary','initial']],[registration('--reset',false,'default'),registration('--remove',false,undefined)]);
  expect([...child]).toEqual([['--reset','default']]);
  expect([...parent]).toEqual([['--reset','ancestor'],['--remove','ancestor'],['--ordinary','green']]);
});

import {RendererHost} from '../lib/renderer/host.js';
test('sharing an initial non-inheriting value does not inherit a later parent change',async()=>{
  const host=new RendererHost({timeout:20000});
  try {
    await host.call('loadDocument',{url:'https://sharing.test/',source:'<style>@property --reset{syntax:"<length>";inherits:false;initial-value:1px}</style><div id=p><div id=c></div></div>'});
    expect(await host.call('evaluate',`(()=>{
      const p=document.getElementById('p'),c=document.getElementById('c');
      const before=getComputedStyle(c).getPropertyValue('--reset');
      p.style.setProperty('--reset','2px');
      const parent=getComputedStyle(p).getPropertyValue('--reset');
      return [before,parent,getComputedStyle(c).getPropertyValue('--reset')];
    })()`)).toEqual(['1px','2px','1px']);
  }finally {await host.close();}
},30000);

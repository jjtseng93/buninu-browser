import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('registered properties invalidate styles and substitute computed tokens with inheritance',async()=>{
  const host=new RendererHost({timeout:20000});
  try {
    await host.call('loadDocument',{url:'https://registered.test/',source:'<div id=p><div id=c></div></div>'});
    expect(await host.call('evaluate',`(()=>{
      const p=document.getElementById('p'),c=document.getElementById('c');
      p.style.cssText='--distance:2in;--inherited:3in';
      c.style.cssText='--alias:var(--distance);width:var(--distance)';
      const before=getComputedStyle(c).width;
      CSS.registerProperty({name:'--distance',syntax:'<length>',inherits:false,initialValue:'1in'});
      CSS.registerProperty({name:'--inherited',syntax:'<length>',inherits:true,initialValue:'1px'});
      const read=()=>[getComputedStyle(c).width,getComputedStyle(c).getPropertyValue('--distance'),getComputedStyle(c).getPropertyValue('--alias'),getComputedStyle(c).getPropertyValue('--inherited')];
      const initial=read();c.style.setProperty('--distance','inherit');const inherited=read();
      c.style.setProperty('--distance','broken');const invalid=read();
      c.style.setProperty('--distance','calc(1in + 4px)');const explicit=read();
      p.style.fontSize='11px';p.style.setProperty('--inherited','10em');
      c.style.fontSize='22px';c.style.setProperty('--distance','10em');
      const relative=read();
      return {before,initial,inherited,invalid,explicit,relative};
    })()`)).toEqual({before:'192px',initial:['96px','96px','96px','288px'],inherited:['192px','192px','192px','288px'],invalid:['96px','96px','96px','288px'],explicit:['100px','100px','100px','288px'],relative:['220px','220px','220px','110px']});
  }finally{await host.close();}
},30000);

test('registration converts dictionary once and failed attempts leave no property',async()=>{
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://registered.test/',source:'<p></p>'});
    expect(await host.call('evaluate',`(()=>{
      const order=[];CSS.registerProperty({
        get inherits(){order.push('inherits');return false},
        get initialValue(){order.push('initialValue');return '2px'},
        get name(){order.push('name');return '--size'},
        get syntax(){order.push('syntax');return '<length>'}
      });
      const errors=[];
      for(const definition of [undefined,{},true,{name:'bad',inherits:false},{name:'--bad',syntax:'<length>',inherits:false,initialValue:'1em'},{name:'--size',syntax:'invalid syntax',inherits:false}])
        try{CSS.registerProperty(definition);errors.push('accepted')}catch(e){errors.push(e.name)}
      CSS.registerProperty({name:'--bad',syntax:'<length>',inherits:false,initialValue:'3px'});
      return [order,errors,getComputedStyle(document.querySelector('p')).getPropertyValue('--bad')];
    })()`)).toEqual([['inherits','initialValue','name','syntax'],['TypeError','TypeError','TypeError','SyntaxError','SyntaxError','InvalidModificationError'],'3px']);
  }finally{await host.close();}
},30000);

test('empty custom declarations survive cssText parsing and suppress var fallback',async()=>{
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://registered.test/',source:'<div id=box></div>'});
    expect(await host.call('evaluate',`(()=>{
      CSS.registerProperty({name:'--empty',syntax:'*',inherits:false});
      const box=document.getElementById('box');
      box.style.cssText='--empty:;--ordinary:;background-color:var(--empty, red) green';
      const first=getComputedStyle(box).backgroundColor;
      box.style.backgroundColor='var(--ordinary, red) blue';
      return [box.style.length,first,getComputedStyle(box).backgroundColor];
    })()`)).toEqual([3,'rgb(0, 128, 0)','rgb(0, 0, 255)']);
  }finally{await host.close();}
},30000);

test('property rules update registrations on stylesheet replacement and removal',async()=>{
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://registered.test/',source:'<style id=rules>@property --distance {syntax:"<length>";inherits:false;initial-value:12px}</style><div id=p style="--distance:30px"><div id=c style="width:var(--distance, 5px)"></div></div>'});
    expect(await host.call('evaluate',`(()=>{
      const rules=document.getElementById('rules'),c=document.getElementById('c');
      const read=()=>getComputedStyle(c).width;
      const initial=read();
      rules.textContent='@property --distance {syntax:"<length>";inherits:false;initial-value:20px}';
      const changed=read();rules.remove();const removed=read();
      document.head.append(rules);const restored=read();
      CSS.registerProperty({name:'--distance',syntax:'<length>',inherits:false,initialValue:'40px'});
      const js=read();rules.textContent='@property --distance {syntax:"<length>";inherits:false;initial-value:50px}';
      return [initial,changed,removed,restored,js,read()];
    })()`)).toEqual(['12px','20px','30px','20px','40px','40px']);
  }finally{await host.close();}
},30000);

test('property rule definitions follow layer order and ignore invalid later definitions',async()=>{
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://registered.test/',source:`<style>
      @layer a,b;
      @layer b { @property --size {syntax:"<length>";inherits:false;initial-value:20px} }
      @layer a { @property --size {syntax:"<length>";inherits:false;initial-value:10px} }
      @property --empty {syntax:"*";inherits:false;initial-value:;}
      @property --size {syntax:"<length>";inherits:false;initial-value:bad;}
      </style><div id=box style="width:var(--size);background-color:var(--empty, red) green"></div>`});
    expect(await host.call('evaluate',`(()=>{const s=getComputedStyle(document.getElementById('box'));return [s.width,s.backgroundColor]})()`))
      .toEqual(['20px','rgb(0, 128, 0)']);
  }finally{await host.close();}
},30000);

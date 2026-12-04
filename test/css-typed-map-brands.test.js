import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function evaluate(source) {
  const host=new RendererHost({timeout:15000});
  try {
    await host.call('loadDocument',{url:'https://typed-map.test/',source:'<!doctype html><div id="box" style="width:23px"></div>'});
    return await host.call('evaluate',source);
  } finally {await host.close();}
}

test('StylePropertyMap mutators reject readonly and forged receivers before author conversion',async()=>{
  expect(await evaluate(`(()=>{
    const failures=[],box=document.getElementById('box'),map=box.computedStyleMap();
    const methods=['set','append','delete','clear'];
    for(const receiver of [map,{},Object.create(StylePropertyMap.prototype),new Proxy(box.attributeStyleMap,{})]){
      for(const name of methods){
        let touched=0,error;
        const key={toString(){touched++;return 'animation-name';}};
        try{StylePropertyMap.prototype[name].call(receiver,key,'none');}catch(value){error=value;}
        if(!(error instanceof TypeError))failures.push(name+': error realm or absent');
        if(touched)failures.push(name+': author conversion before brand');
      }
    }
    if(box.style.width!=='23px'||map.get('width').value!==23)failures.push('readonly mutation');
    return failures;
  })()`)).toEqual([]);
},20000);

test('StylePropertyMap genuine receivers remain writable after visible prototype changes',async()=>{
  expect(await evaluate(`(()=>{
    const box=document.getElementById('box'),map=box.attributeStyleMap,proto=StylePropertyMap.prototype;
    const set=proto.set,del=proto.delete,clear=proto.clear;
    Object.setPrototypeOf(map,null);
    set.call(map,'width','42px');
    const width=box.style.width;
    del.call(map,'width');const deleted=box.style.width;
    set.call(map,'height','7px');clear.call(map);
    return [width,deleted,box.style.cssText];
  })()`)).toEqual(['42px','','']);
},20000);

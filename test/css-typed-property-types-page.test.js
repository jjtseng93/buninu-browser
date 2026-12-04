import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
test('numeric style-map brands cross realms while exceptions belong to the invoked method',async()=>{
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://typed-types.test/',source:'<!doctype html><div id=box></div>'});
    const out=await host.call('evaluate',`(()=>{
      const frame=document.createElement('iframe');document.body.append(frame);const other=frame.contentWindow;
      const element=document.getElementById('box'),map=element.attributeStyleMap;
      const value=other.CSS.px(12);let touches=0;
      Object.defineProperty(value,'toString',{get(){touches++;throw new Error('must not stringify a numeric platform object');}});
      map.set('width',value);
      let error;try{other.StylePropertyMap.prototype.set.call(map,'transform',CSS.px(0));}catch(e){error=e;}
      let brandError;try{other.StylePropertyMap.prototype.set.call({}, {toString(){touches++;return 'width';}},value);}catch(e){brandError=e;}
      return {width:element.style.width,touches,typeRealm:error&&Object.getPrototypeOf(error)===other.TypeError.prototype,brandRealm:brandError&&Object.getPrototypeOf(brandError)===other.TypeError.prototype};
    })()`);
    expect(out).toEqual({width:'12px',touches:0,typeRealm:true,brandRealm:true});
  }finally{await host.close();}
},30000);

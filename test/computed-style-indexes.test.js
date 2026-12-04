import {afterAll, beforeAll, expect, test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

let renderer;
beforeAll(async () => {
  renderer = new RendererHost({timeout:20_000});
  await renderer.start();
});
afterAll(() => renderer?.close());

async function evaluate(source) {
  await renderer.call('loadDocument', {url:'https://computed-indexes.test/', contentType:'text/html', status:200,
    source:'<!doctype html><div id="parent" style="--inherited:green"><div id="box" style="color:red;--own:blue"></div></div>'});
  await renderer.call('whenLoaded');
  return renderer.call('evaluate', `(() => {
    const box=document.getElementById('box'),parent=document.getElementById('parent'),style=getComputedStyle(box);
    ${source}
  })()`);
}

test('computed style indexes, item and iteration expose the same property names', async () => {
  expect(await evaluate(`
    const names=[...style],keys=Object.keys(style),length=style.length;
    const descriptor=Object.getOwnPropertyDescriptor(style,'0');
    const indexed=names.every((name,index)=>style[index]===name&&style.item(index)===name&&String(index) in style);
    const reflective=names.every((_,index)=>keys[index]===String(index));
    return {populated:length>20,indexed,reflective,length:names.length===length,
      iterator:style[Symbol.iterator]===Array.prototype.values,
      descriptor:descriptor.value===names[0]&&!descriptor.writable&&descriptor.enumerable&&descriptor.configurable,
      outOfRange:style[length]===undefined&&style.item(length)===''&&!(String(length) in style),
      conversion:style.item(0.8)===names[0]&&style.item(4294967296)===names[0]&&style.item(-1)==='',
      customs:names.includes('--inherited')&&names.includes('--own'),
      notNamed:!Object.hasOwn(style,'--own')};
  `)).toEqual({populated:true,indexed:true,reflective:true,length:true,iterator:true,descriptor:true,
    outOfRange:true,conversion:true,customs:true,notNamed:true});
});

test('computed index properties reject writes and do not shadow live values', async () => {
  expect(await evaluate(`
    const first=style[0],length=style.length;
    const outcomes=[Reflect.set(style,'0','wrong'),Reflect.defineProperty(style,'0',{value:'wrong'}),
      Reflect.deleteProperty(style,'0'),Reflect.set(style,String(length),'wrong'),
      Reflect.defineProperty(style,String(length),{value:'wrong'}),Reflect.deleteProperty(style,String(length)),
      Reflect.preventExtensions(style)];
    style['01']='leading zero';style['1.5']='fraction';style['0x1']='hex';style.extra=42;
    return {outcomes,stable:style[0]===first&&style.length===length,expandos:[style['01'],style['1.5'],style['0x1'],style.extra],
      extensible:Object.isExtensible(style)};
  `)).toEqual({outcomes:[false,false,false,false,false,true,false],stable:true,
    expandos:['leading zero','fraction','hex',42],extensible:true});
});

test('computed property names remain live across custom changes, detach and reattach', async () => {
  expect(await evaluate(`
    const count=style.length;
    box.style.setProperty('--added','var(--own)');
    box.style.setProperty('--empty',' ');
    box.style.setProperty('--invalid','var(--missing)');
    box.style.setProperty('--cycle','var(--cycle)');
    const names=[...style];
    const added={length:style.length===count+2,valid:names.includes('--added')&&names.includes('--empty'),
      invalid:!names.includes('--invalid')&&!names.includes('--cycle'),resolved:style.getPropertyValue('--added')};
    const iterator=style[Symbol.iterator]();
    const first=iterator.next();
    box.remove();
    const detached={length:style.length,item:style.item(0),index:style[0]===undefined,
      reflected:!Object.hasOwn(style,'0'),iterator:iterator.next().done,empty:[...style].length};
    box.style.removeProperty('--own');parent.append(box);
    const reattached=[...style];
    return {added,first:first.value===names[0]&&!first.done,detached,
      attached:reattached.includes('--inherited')&&!reattached.includes('--own')
        &&!reattached.includes('--added')&&reattached.includes('--empty'),
      exhausted:iterator.next().done};
  `)).toEqual({added:{length:true,valid:true,invalid:true,resolved:'blue'},first:true,
    detached:{length:0,item:'',index:true,reflected:true,iterator:true,empty:0},attached:true,exhausted:true});
});

test('computed style iteration uses page intrinsics and observes live length', async () => {
  expect(await evaluate(`
    const method=style[Symbol.iterator],iterator=method.call(style),sample=new Array().values();
    const initial=style.length;
    for(let i=0;i<initial;i++) iterator.next();
    box.style.setProperty('--last','value');
    const next=iterator.next(),done=iterator.next();
    const safeConstructor=fn=>{
      try{return Reflect.get(fn,'constructor')('return typeof Bun')()==='undefined'}
      catch(error){return String(error)==='TypeError: Function.prototype.constructor is not a valid constructor.'}
    };
    const realm={method:method===Array.prototype.values,prototype:Object.getPrototypeOf(iterator)===Object.getPrototypeOf(sample),
      result:Object.getPrototypeOf(next)===Object.prototype,
      functionRealm:safeConstructor(method),nextRealm:safeConstructor(iterator.next)};
    Array.prototype.values=function(){throw Error('author replacement')};
    const unchanged=style[Symbol.iterator]===method;
    return {realm,next:{value:next.value,done:next.done},done:done.done,unchanged};
  `)).toEqual({realm:{method:true,prototype:true,result:true,functionRealm:true,nextRealm:true},
    next:{value:'--last',done:false},done:true,unchanged:true});
});

test('computed item converts its index before reading live declaration state', async () => {
  expect(await evaluate(`
    let conversions=0;
    const detached=style.item({valueOf(){conversions++;box.remove();return 0}});
    const attached=style.item({valueOf(){conversions++;parent.append(box);return 0}});
    const custom=style.item({valueOf(){conversions++;box.style.setProperty('--last','value');return style.length-1}});
    return {detached,attached:attached===style[0],custom,conversions};
  `)).toEqual({detached:'',attached:true,custom:'--last',conversions:3});
});

test('unsupported computed indexes fall through to the instance prototype', async () => {
  expect(await evaluate(`
    const first=style[0],length=style.length,prototype=Object.create(Object.getPrototypeOf(style));
    Object.defineProperty(prototype,'0',{get(){return this===style?'detached':'wrong receiver'}});
    prototype[length]='inherited index';
    Object.setPrototypeOf(style,prototype);
    const attached={first:style[0]===first,value:style[length],present:String(length) in style,
      own:Object.hasOwn(style,String(length)),item:style.item(length)};
    box.remove();
    return {attached,detached:{value:style[0],present:'0' in style,own:Object.hasOwn(style,'0'),item:style.item(0)}};
  `)).toEqual({attached:{first:true,value:'inherited index',present:true,own:false,item:''},
    detached:{value:'detached',present:true,own:false,item:''}});
});

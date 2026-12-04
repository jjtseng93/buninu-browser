import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function page(source) {
 const host=new RendererHost({timeout:15000});
 try {
  await host.call('loadDocument',{url:'https://typed-value-realms.test/',source:'<!doctype html><div id="box"></div>'});
  return await host.call('evaluate',`(()=>{
   const frame=document.createElement('iframe');document.body.append(frame);
   const other=frame.contentWindow,box=document.getElementById('box');
   ${source}
  })()`);
 }finally{await host.close();}
}

test('Typed OM arithmetic accepts foreign numeric brands and creates results in the called method realm',async()=>{
 expect(await page(`
  const unit=other.CSS.px(12),foreignSum=new other.CSSMathSum(unit,other.CSS.px(3));
  const sum=new CSSMathSum(unit,CSS.px(4)),sum2=CSSNumericValue.prototype.add.call(unit,CSS.px(4));
  const converted=CSSNumericValue.prototype.to.call(foreignSum,'px');
  const foreignResult=other.CSSNumericValue.prototype.to.call(CSS.in(1),'px');
  const type=CSSNumericValue.prototype.type.call(foreignSum),typedSum=CSSNumericValue.prototype.toSum.call(foreignSum,'px');
  const get=Object.getOwnPropertyDescriptor(CSSUnitValue.prototype,'value').get;
  const set=Object.getOwnPropertyDescriptor(CSSUnitValue.prototype,'value').set;
  Object.setPrototypeOf(unit,null);set.call(unit,20);
  return {identities:[sum.values[0]===unit,Object.getPrototypeOf(sum.values)===CSSNumericArray.prototype],
   results:[sum2.value,converted.value,foreignResult.value,typedSum.values[0].value],
   realms:[Object.getPrototypeOf(sum2)===CSSUnitValue.prototype,Object.getPrototypeOf(converted)===CSSUnitValue.prototype,
    Object.getPrototypeOf(foreignResult)===other.CSSUnitValue.prototype,Object.getPrototypeOf(type)===Object.prototype,
    Object.getPrototypeOf(typedSum)===CSSMathSum.prototype],
   mutable:[get.call(unit),CSSNumericValue.prototype.to.call(foreignSum,'px').value]};
 `)).toEqual({identities:[true,true],results:[16,15,96,15],realms:[true,true,true,true,true],mutable:[20,23]});
},20000);

test('Typed OM transform lists retain foreign components and matrices without rebinding their prototypes',async()=>{
 expect(await page(`
  const x=other.CSS.px(10),translate=new CSSTranslate(x,other.CSS.px(20));
  const scale=new other.CSSScale(2,3),rotation=new other.CSSRotate(CSS.deg(90));
  const list=new CSSTransformValue([translate,scale]);
  list[2]=rotation;
  const otherList=new other.CSSTransformValue([new CSSScale(4,5)]);
  const borrowed=CSSTransformValue.prototype.toMatrix.call(otherList);
  const matrix=new CSSMatrixComponent(new other.DOMMatrix([1,0,0,1,7,9]));
  const perspective=new CSSPerspective(new other.CSSKeywordValue('none'));
  const before=list.toMatrix();x.value=30;
  return {identities:[translate.x===x,list[1]===scale,list[2]===rotation,
    Object.getPrototypeOf(scale)===other.CSSScale.prototype],
   values:[before.e,before.f,list.toMatrix().e,borrowed.a,borrowed.d,matrix.toMatrix().e],
   resultRealm:Object.getPrototypeOf(borrowed)===DOMMatrix.prototype,
   perspective:String(perspective),text:CSSTransformValue.prototype.toString.call(otherList)};
 `)).toEqual({identities:[true,true,true,true],values:[10,20,30,4,5,7],resultRealm:true,perspective:'perspective(none)',text:'scale(4, 5)'});
},20000);

test('Typed OM unparsed references and opaque property associations survive crossing an iframe',async()=>{
 expect(await page(`
  const fallback=new other.CSSUnparsedValue(['12px']);
  const reference=new CSSVariableReferenceValue('--size',fallback);
  const foreignReference=new other.CSSVariableReferenceValue('--other',new CSSUnparsedValue(['13px']));
  const unparsed=new CSSUnparsedValue([foreignReference]);
  const borrowed=CSSUnparsedValue.prototype.toString.call(fallback);
  const margin=other.CSSStyleValue.parse('margin','1px');
  let association=false;try{box.attributeStyleMap.set('padding',margin);}catch(error){association=Object.getPrototypeOf(error)===TypeError.prototype;}
  box.attributeStyleMap.set('margin',margin);
  box.attributeStyleMap.set('--local',fallback);
  return {identity:[reference.fallback===fallback,unparsed[0]===foreignReference],
    text:[borrowed,String(unparsed),String(new other.CSSUnparsedValue([reference])),box.style.margin,String(box.attributeStyleMap.get('--local'))],
    association,padding:box.style.padding};
 `)).toEqual({identity:[true,true],text:['12px','var(--other,13px)','var(--size,12px)','1px','12px'],association:true,padding:''});
},20000);

test('cross-realm Typed OM brands reject spoofed and wrapped values without consulting author properties',async()=>{
 expect(await page(`
  const failures=[],unit=other.CSS.px(7),translate=new other.CSSTranslate(unit,other.CSS.px(1));
  const localGet=Object.getOwnPropertyDescriptor(CSSUnitValue.prototype,'value').get;
  const remoteGet=Object.getOwnPropertyDescriptor(other.CSSUnitValue.prototype,'value').get;
  const sentinel=new Error('author trap');let touches=0;
  const handler={get(){touches++;throw sentinel;},getPrototypeOf(){touches++;throw sentinel;}};
  const revoked=Proxy.revocable(unit,{});revoked.revoke();
  for(const value of [{value:7,unit:'px'},Object.create(other.CSSUnitValue.prototype),new Proxy(unit,handler),revoked.proxy]){
   for(const [getter,prototype]of [[localGet,TypeError.prototype],[remoteGet,other.TypeError.prototype]]){
    let error;try{getter.call(value);}catch(e){error=e;}
    if(Object.getPrototypeOf(error)!==prototype)failures.push('numeric receiver');
   }
   let error;try{new CSSTranslate(value,CSS.px(1));}catch(e){error=e;}
   if(Object.getPrototypeOf(error)!==TypeError.prototype)failures.push('typed argument');
  }
  for(const value of [Object.create(other.CSSTranslate.prototype),new Proxy(translate,handler)]){
   let error;try{new CSSTransformValue([value]);}catch(e){error=e;}
   if(Object.getPrototypeOf(error)!==TypeError.prototype)failures.push('component argument');
  }
  if(touches)failures.push('author properties accessed');
  if(localGet.call(unit)!==7)failures.push('genuine foreign rejected');
  const old=other.TypeError;other.TypeError=function(){throw sentinel;};
  try{remoteGet.call({});}catch(e){if(Object.getPrototypeOf(e)!==old.prototype)failures.push('uncaptured intrinsic');}
  return failures;
 `)).toEqual([]);
},20000);

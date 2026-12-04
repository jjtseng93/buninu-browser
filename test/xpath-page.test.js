import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('XPath page API wraps nodes, converts results and invalidates only iterators synchronously',async()=>{
 const host=new RendererHost();
 try{
  await host.call('loadDocument',{url:'https://xpath.test/',source:'<ul><li id=a>3</li><li id=b>4</li></ul>'});await host.call('whenLoaded');
  expect(await host.call('evaluate',`(()=>{
   let constructorError=false;try{XPathEvaluator()}catch(e){constructorError=e instanceof TypeError}
   if(!constructorError)throw Error('wrong constructor exception realm');
   const evaluator=new XPathEvaluator(),expression=evaluator.createExpression('//li');
   const snapshot=expression.evaluate(document,XPathResult.ORDERED_NODE_SNAPSHOT_TYPE);
   const iterator=document.evaluate('//li',document);
   const found=iterator.iterateNext()===document.getElementById('a');
   document.getElementById('b').setAttribute('title','change');
   let invalid=false;try{iterator.iterateNext()}catch(e){invalid=e instanceof DOMException&&e.name==='InvalidStateError'}
   return [snapshot instanceof XPathResult,snapshot.snapshotLength,snapshot.snapshotItem(1)===document.getElementById('b'),found,iterator.invalidIteratorState,invalid,snapshot.invalidIteratorState,
    document.evaluate('sum(//li)',document,null,XPathResult.NUMBER_TYPE).numberValue,
    document.evaluate('//li[2]',document,null,XPathResult.FIRST_ORDERED_NODE_TYPE).singleNodeValue===document.getElementById('b'),
    document.createNSResolver(document)===document];
  })()`)).toEqual([true,2,true,true,true,true,false,7,true,true]);
  expect(await host.call('evaluate',`(()=>{
   const xml=new DOMParser().parseFromString('<root xmlns:x="urn:x"><x:item>value</x:item></root>','text/xml');
   const e=document.createExpression('//x:item',p=>'urn:x');
   const r=e.evaluate(xml,XPathResult.STRING_TYPE);
   let type=false;try{document.evaluate('1',document,null,XPathResult.ORDERED_NODE_SNAPSHOT_TYPE)}catch(e){type=e instanceof TypeError}
   return [r.stringValue,type,document.evaluate('//li',document).iterateNext() instanceof Node];
  })()`)).toEqual(['value',true,true]);
 }finally{await host.close();}
},30000);

test('XPath cross-realm evaluation preserves context node wrapper identity and detached mutations',async()=>{
 const host=new RendererHost();
 try{
  await host.call('loadDocument',{url:'https://xpath.test/',source:'<iframe srcdoc="<p>child</p>"></iframe><input type=checkbox>'});await host.call('whenLoaded');
  expect(await host.call('evaluate',`(()=>{
   const child=document.querySelector('iframe').contentWindow,doc=document.implementation.createHTMLDocument();
   const evaluator=new child.XPathEvaluator(),expression=evaluator.createExpression('//html');
   const result=expression.evaluate(doc,child.XPathResult.ORDERED_NODE_SNAPSHOT_TYPE);
   const iterator=document.evaluate('//input',document);document.querySelector('input').checked=true;
   const unchanged=!iterator.invalidIteratorState;
   document.createElement('span').setAttribute('title','detached');
   const invalid=iterator.invalidIteratorState;
   return [result.snapshotItem(0)===doc.documentElement,unchanged,invalid];
  })()`)).toEqual([true,true,true]);
 }finally{await host.close();}
},30000);

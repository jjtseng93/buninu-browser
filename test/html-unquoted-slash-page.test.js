import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('active documents, innerHTML and DOMParser retain an unquoted trailing slash',async()=>{
 const host=new RendererHost({timeout:15000});
 try{
  await host.call('loadDocument',{url:'https://slash.test/document/page',source:'<!doctype html><base href=/assets/><div id=original data-x=first/>'});
  expect(await host.call('evaluate',`(()=>{
   const div=document.createElement('div');div.innerHTML='<svg><g data-x=second/><path/></g></svg>';
   const parsed=new DOMParser().parseFromString('<div data-x=third/>','text/html');
   const xml=new DOMParser().parseFromString('<root><item data-x="fourth/"/><next/></root>','application/xml');
   return [document.baseURI,document.getElementById('original').getAttribute('data-x'),
    div.querySelector('g').getAttribute('data-x'),div.querySelector('path').parentNode.localName,
    parsed.querySelector('div').getAttribute('data-x'),xml.querySelector('item').getAttribute('data-x'),
    xml.querySelector('next').parentNode.localName];
  })()`)).toEqual(['https://slash.test/assets/','first/','second/','g','third/','fourth/','root']);
 }finally{await host.close();}
},30000);

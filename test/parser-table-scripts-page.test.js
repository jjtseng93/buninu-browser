import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function page(source,check,fetch=()=>new Response('',{status:404})){
  const host=new RendererHost({timeout:20000,fetch});
  try{
    await host.call('loadDocument',{url:'https://table-parser.test/',source:'<!doctype html><html><head></head><body>'+source+'</body></html>',contentType:'text/html',status:200});
    await host.call('whenLoaded');
    return await host.call('evaluate',check);
  }finally{await host.close();}
}

test('scripts in table contexts execute once in order while template scripts remain inert',async()=>{
  const contexts=[
    ['table','<table>','</table>'],
    ['tbody','<table><tbody>','</tbody></table>'],
    ['thead','<table><thead>','</thead></table>'],
    ['tfoot','<table><tfoot>','</tfoot></table>'],
    ['tr','<table><tbody><tr>','</tr></tbody></table>'],
    ['caption','<table><caption>','</caption></table>'],
    ['colgroup','<table><colgroup>','</colgroup></table>'],
  ];
  const source='<script>globalThis.tableEvents=[];globalThis.inertScriptRan=false;</script>'+contexts.map(([name,start,end],i)=>
    start+'<template><script>globalThis.inertScriptRan=true;</script><script src="/inert.js"></script></template>'+
    '<script>tableEvents.push("'+name+'");</script>'+
    '<style>#styled'+i+' { color: rgb(12, 34, 56); }</style>'+end+
    '<p id="styled'+i+'">styled</p>').join('')+'<script>tableEvents.push("after");</script>';
  const requests=[];
  const result=await page(source,String.raw`({events:tableEvents,inert:inertScriptRan,styles:Array.from({length:7},(_,i)=>getComputedStyle(document.getElementById('styled'+i)).color.replace(/\s/g,''))})`,url=>{
    requests.push(String(url));return new Response('globalThis.inertScriptRan=true;',{headers:{'content-type':'text/javascript'}});
  });
  expect(result.events).toEqual(['table','tbody','thead','tfoot','tr','caption','colgroup','after']);
  expect(result.inert).toBe(false);expect(requests).toEqual([]);
  expect(result.styles).toEqual(Array(7).fill('rgb(12,34,56)'));
},30000);

test('a parsed table script actually removes a form and clears its controls parser owner',async()=>{
  const result=await page('<table id="table"><form id="owner"><script>globalThis.removals=(globalThis.removals||0)+1;document.getElementById("table").removeChild(document.getElementById("owner"));</script><tr><td><input id="first"></td></tr><tr><td><input id="second"></td></tr></table><script>globalThis.afterRemoval=[document.getElementById("owner")===null,document.getElementById("first").form===null,document.getElementById("second").form===null];</script>',`({count:globalThis.removals,after:globalThis.afterRemoval})`);
  expect(result).toEqual({count:1,after:[true,true,true]});
},30000);
